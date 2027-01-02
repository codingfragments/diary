// Portable ZIP bundle Export & Import for Diary 2027 Studio customizations.
// Zero external dependencies: pure TypeScript ZIP writer/reader using node:zlib (deflate/inflate) + CRC32.
// Supports selective export/import of:
//   - Crafted pages & layout alternatives (<dataDir>/crafted/)
//   - Private Typst template overrides (<dataDir>/templates/)
//   - Custom or overridden device profiles (<dataDir>/profiles/)
//   - Optional named YAML configurations (<dataDir>/configs/)

import { readFile } from "node:fs/promises";
import path from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import {
  isValidSlug,
  validateConfig,
  validateProfile,
} from "./config-utils.ts";
import {
  buildCraftedValidationContext,
  craftedItemFilePath,
  craftedVersionFilePath,
  loadCraftedManifest,
  readCraftedItemSource,
  saveCraftedManifest,
  upsertCraftedItemVersion,
  VALID_CRAFTED_CADENCES,
  VALID_CRAFTED_SLOTS,
  VALID_TEMPLATE_GROUPS,
  type CraftedItem,
} from "./crafted.ts";
import {
  atomicWriteFile,
  ensureDataHomeInitialized,
  isValidTemplateRelPath,
  listAllProfiles,
  listConfigNames,
  listPrivateTemplateOverrides,
  loadNamedConfig,
  SAFE_NAME_RE,
  saveNamedConfig,
  saveUserProfile,
  type DataHomePaths,
} from "./data-home.ts";
import {
  loadVersionMeta,
  saveTemplateVersion,
  switchTemplateVersion,
} from "./template-versions.ts";

// ---------- PURE TYPESCRIPT ZIP CODEC (STORE + DEFLATE, CENTRAL DIRECTORY READER) ----------

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipEntryInput {
  name: string;
  data: Uint8Array | string;
}

export function createZipArchive(entries: ZipEntryInput[]): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const e of entries) {
    const cleanName = e.name.replace(/^\/+/, "").replace(/\\/g, "/");
    if (!cleanName || cleanName.includes("..")) {
      throw new Error(`Invalid ZIP entry path: '${e.name}'`);
    }
    const nameBytes = new TextEncoder().encode(cleanName);
    const raw = typeof e.data === "string" ? new TextEncoder().encode(e.data) : e.data;
    const compressed = new Uint8Array(deflateRawSync(Buffer.from(raw), { level: 6 }));
    const useDeflate = compressed.length < raw.length;
    const body = useDeflate ? compressed : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);

    const localHdr = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHdr.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, method, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHdr.set(nameBytes, 30);

    localParts.push(localHdr, body);

    const centralHdr = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHdr.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHdr.set(nameBytes, 46);
    centralParts.push(centralHdr);

    offset += localHdr.length + body.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of [...localParts, ...centralParts, eocd]) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

const MAX_ZIP_ENTRIES = 500;
const MAX_UNCOMPRESSED_BYTES = 25 * 1024 * 1024; // 25 MB safety cap

export function readZipArchive(zipBytes: Uint8Array): Map<string, Uint8Array> {
  if (!zipBytes || zipBytes.length < 22) {
    throw new Error("Invalid ZIP bundle (file too small)");
  }
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);

  // Locate End of Central Directory (EOCD) signature 0x06054b50 scanning backward
  let eocdOff = -1;
  const minSearch = Math.max(0, zipBytes.length - 65557);
  for (let i = zipBytes.length - 22; i >= minSearch; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOff = i;
      break;
    }
  }
  if (eocdOff < 0) {
    throw new Error("Invalid ZIP bundle (missing End of Central Directory)");
  }

  const totalEntries = view.getUint16(eocdOff + 10, true);
  const centralSize = view.getUint32(eocdOff + 12, true);
  const centralOffset = view.getUint32(eocdOff + 16, true);
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(`ZIP bundle exceeds maximum entry count (${MAX_ZIP_ENTRIES})`);
  }
  if (centralOffset + centralSize > zipBytes.length) {
    throw new Error("Invalid ZIP bundle (corrupted central directory bounds)");
  }

  const files = new Map<string, Uint8Array>();
  let totalUncompressed = 0;
  let cdPos = centralOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (cdPos + 46 > zipBytes.length || view.getUint32(cdPos, true) !== 0x02014b50) {
      throw new Error("Invalid ZIP bundle (corrupted central directory header)");
    }
    const method = view.getUint16(cdPos + 10, true);
    const expectedCrc = view.getUint32(cdPos + 16, true);
    const compSize = view.getUint32(cdPos + 20, true);
    const uncompSize = view.getUint32(cdPos + 24, true);
    const nameLen = view.getUint16(cdPos + 28, true);
    const extraLen = view.getUint16(cdPos + 30, true);
    const commentLen = view.getUint16(cdPos + 32, true);
    const localHeaderOffset = view.getUint32(cdPos + 42, true);

    const nameRaw = new TextDecoder().decode(zipBytes.subarray(cdPos + 46, cdPos + 46 + nameLen));
    cdPos += 46 + nameLen + extraLen + commentLen;

    // Skip directory entries
    if (nameRaw.endsWith("/")) continue;

    // Strict zip-slip guard
    const norm = nameRaw.replace(/\\/g, "/");
    if (!norm || norm.startsWith("/") || norm.includes("..") || norm.includes("\0")) {
      throw new Error(`Rejected unsafe ZIP entry path: '${nameRaw}'`);
    }

    totalUncompressed += uncompSize;
    if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
      throw new Error("ZIP bundle exceeds 25 MB uncompressed size cap");
    }

    if (localHeaderOffset + 30 > zipBytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      throw new Error(`Corrupted local header for '${norm}'`);
    }
    const lNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > zipBytes.length) {
      throw new Error(`Truncated compressed data for '${norm}'`);
    }

    const compSlice = zipBytes.subarray(dataStart, dataEnd);
    let raw: Uint8Array;
    if (method === 0) {
      raw = new Uint8Array(compSlice);
    } else if (method === 8) {
      raw = new Uint8Array(inflateRawSync(Buffer.from(compSlice)));
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) for '${norm}'`);
    }

    if (raw.length !== uncompSize) {
      throw new Error(`Size mismatch for '${norm}'`);
    }
    if (crc32(raw) !== expectedCrc) {
      throw new Error(`CRC32 checksum mismatch for '${norm}'`);
    }
    files.set(norm, raw);
  }

  return files;
}

// ---------- BUNDLE SCHEMA & EXPORT / INSPECT / IMPORT ----------

export interface BundleCraftedEntry {
  slug: string;
  kind: "alternative" | "page";
  slot?: "week" | "month" | "notes" | "workday" | "weekend" | "toc";
  cadence?: "template" | "diary" | "yearly" | "quarterly" | "monthly" | "weekly";
  templateGroup?: "Structured" | "Paper";
  title: string;
  pillLabel: string;
  description: string;
  activeVersion: number;
  versions: Array<{
    version: number;
    createdAt: string;
    summary: string;
    prompt: string;
    /** L7 per-orientation module metadata (absent on legacy bundles). */
    orientation?: "portrait" | "landscape" | "both";
    baseVersion?: number | null;
    sources?: { portrait: number; landscape?: number };
    previewOrientation?: "portrait" | "landscape";
  }>;
  includesHistory: boolean;
}

export interface BundleTemplateEntry {
  relPath: string;
  activeVersion: number;
  summary: string;
}

export interface BundleProfileEntry {
  name: string;
  device: string;
  source: "override" | "custom";
}

export interface BundleConfigEntry {
  name: string;
  year: number;
  isActiveAtExport: boolean;
}

export interface CustomizationBundleManifest {
  format: "cf-diary-bundle";
  schemaVersion: 1;
  createdAt: string;
  includeVersions: boolean;
  crafted: BundleCraftedEntry[];
  templates: BundleTemplateEntry[];
  profiles: BundleProfileEntry[];
  configs: BundleConfigEntry[];
}

export interface ExportBundleSelection {
  craftedSlugs?: string[] | "all" | "none";
  templatePaths?: string[] | "all" | "none";
  profileNames?: string[] | "all" | "none";
  configNames?: string[] | "current" | "all" | "none";
  activeConfigName?: string;
  includeVersions?: boolean;
}

export type ConflictPolicy = "version" | "skip" | "overwrite";

export interface InspectBundleResult {
  manifest: CustomizationBundleManifest;
  items: {
    crafted: Array<BundleCraftedEntry & { conflict: boolean; localVersion: number | null }>;
    templates: Array<BundleTemplateEntry & { conflict: boolean; localActiveVersion: number | null }>;
    profiles: Array<BundleProfileEntry & { conflict: boolean; localSource: string | null }>;
    configs: Array<BundleConfigEntry & { conflict: boolean; suggestedName: string }>;
  };
  warnings: string[];
}

export interface ApplyBundleOptions {
  craftedSlugs?: string[] | "all" | "none";
  templatePaths?: string[] | "all" | "none";
  profileNames?: string[] | "all" | "none";
  configNames?: string[] | "all" | "none";
  conflictPolicy?: ConflictPolicy;
  configRename?: Record<string, string>;
  activateConfig?: string | null;
}

export interface ApplyBundleSummary {
  imported: string[];
  versioned: string[];
  skipped: string[];
  renamedConfigs: Array<{ from: string; to: string }>;
  activatedConfig: string | null;
}

function matchSelection(allIds: string[], sel: string[] | "all" | "none" | undefined, defaultAll: boolean): string[] {
  if (sel === "none") return [];
  if (sel === "all") return [...allIds];
  if (Array.isArray(sel)) {
    const allowed = new Set(allIds);
    const seen = new Set<string>();
    const out: string[] = [];
    for (const id of sel) {
      if (allowed.has(id) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  }
  return defaultAll ? [...allIds] : [];
}

function suggestUniqueConfigName(base: string, existingSet: Set<string>): string {
  if (!existingSet.has(base)) return base;
  const clean = base.replace(/-imported(-\d+)?$/, "").slice(0, 34) || "config";
  let candidate = `${clean}-imported`;
  let n = 2;
  while (existingSet.has(candidate)) {
    candidate = `${clean}-imported-${n++}`;
  }
  return candidate.slice(0, 48);
}

export async function exportCustomizationBundle(
  paths: DataHomePaths,
  selection: ExportBundleSelection = {},
): Promise<{ zipBytes: Uint8Array; filename: string; manifest: CustomizationBundleManifest }> {
  await ensureDataHomeInitialized(paths);

  const includeVersions = Boolean(selection.includeVersions);
  const craftedManifest = await loadCraftedManifest(paths.craftedDir);
  const allOverrides = await listPrivateTemplateOverrides(paths);
  const allProfiles = (await listAllProfiles(paths)).filter((p) => p.source !== "builtin");
  const allConfigs = await listConfigNames(paths);
  const activeCfg = selection.activeConfigName || allConfigs[0] || "2027";

  const selectedCrafted = matchSelection(
    craftedManifest.items.map((it) => it.slug),
    selection.craftedSlugs,
    true,
  );
  const selectedTemplates = matchSelection(allOverrides, selection.templatePaths, true);
  const selectedProfiles = matchSelection(
    allProfiles.map((p) => p.name),
    selection.profileNames,
    true,
  );

  let selectedConfigs: string[] = [];
  if (selection.configNames === "current") {
    selectedConfigs = allConfigs.includes(activeCfg) ? [activeCfg] : [];
  } else if (selection.configNames === "all") {
    selectedConfigs = [...allConfigs];
  } else if (Array.isArray(selection.configNames)) {
    selectedConfigs = matchSelection(allConfigs, selection.configNames, false);
  } else {
    selectedConfigs = []; // default: do NOT include config unless asked
  }

  const zipEntries: ZipEntryInput[] = [];
  const manifestCrafted: BundleCraftedEntry[] = [];
  const manifestTemplates: BundleTemplateEntry[] = [];
  const manifestProfiles: BundleProfileEntry[] = [];
  const manifestConfigs: BundleConfigEntry[] = [];

  // 1. Crafted pages & alternatives
  for (const slug of selectedCrafted) {
    const item = craftedManifest.items.find((it) => it.slug === slug);
    if (!item) continue;
    const activeSrc = await readCraftedItemSource(paths.craftedDir, slug, undefined, "portrait");
    if (activeSrc === null) continue;
    zipEntries.push({ name: `crafted/items/${slug}.typ`, data: activeSrc });
    // L7 (SETUP.md section 7): carry the landscape module when one exists
    const activeLs = await readCraftedItemSource(paths.craftedDir, slug, undefined, "landscape");
    const hasLandscapeModule = activeLs !== null && activeLs !== activeSrc;
    if (hasLandscapeModule) {
      zipEntries.push({ name: `crafted/items/${slug}.landscape.typ`, data: activeLs! });
    }

    let copiedHistory = false;
    if (includeVersions && item.versions.length > 0) {
      for (const v of item.versions) {
        // Portrait snapshot
        try {
          const vSrc = await readFile(craftedVersionFilePath(paths.craftedDir, slug, v.version, "portrait"), "utf8");
          zipEntries.push({ name: `crafted/versions/${slug}/v${v.version}.typ`, data: vSrc });
          copiedHistory = true;
        } catch {
          // skip missing historical file
        }
        // Landscape snapshot (per-orientation modules)
        try {
          const vSrcLs = await readFile(craftedVersionFilePath(paths.craftedDir, slug, v.version, "landscape"), "utf8");
          zipEntries.push({ name: `crafted/versions/${slug}/v${v.version}.landscape.typ`, data: vSrcLs });
          copiedHistory = true;
        } catch {
          // skip missing historical landscape file
        }
      }
    }

    manifestCrafted.push({
      slug: item.slug,
      kind: item.kind,
      slot: item.slot,
      cadence: item.cadence,
      templateGroup: item.templateGroup,
      title: item.title,
      pillLabel: item.pillLabel,
      description: item.description,
      activeVersion: item.activeVersion,
      versions: item.versions.map((v) => ({
        version: v.version,
        createdAt: v.createdAt,
        summary: v.summary,
        prompt: v.prompt,
        orientation: v.orientation,
        baseVersion: v.baseVersion,
        sources: v.sources,
        previewOrientation: v.previewOrientation,
      })),
      includesHistory: copiedHistory,
    });
  }

  // 2. Private template overrides
  for (const rel of selectedTemplates) {
    if (!isValidTemplateRelPath(rel)) continue;
    const abs = path.join(paths.templatesDir, rel);
    let content: string;
    try {
      content = await readFile(abs, "utf8");
    } catch {
      continue;
    }
    zipEntries.push({ name: `templates/${rel}`, data: content });
    const vMeta = await loadVersionMeta(paths, rel).catch(() => null);
    const activeVer = vMeta?.activeVersion ?? 1;
    const latestSummary = vMeta?.versions?.find((v) => v.version === activeVer)?.summary || "Private template override";
    manifestTemplates.push({
      relPath: rel,
      activeVersion: activeVer,
      summary: latestSummary,
    });
  }

  // 3. Custom / overridden device profiles
  for (const pname of selectedProfiles) {
    const pMeta = allProfiles.find((p) => p.name === pname);
    if (!pMeta) continue;
    const pPath = path.join(paths.profilesDir, `${pname}.yaml`);
    let yamlText: string;
    try {
      yamlText = await readFile(pPath, "utf8");
    } catch {
      yamlText = Bun.YAML.stringify(pMeta.profile, null, 2);
    }
    zipEntries.push({ name: `profiles/${pname}.yaml`, data: yamlText });
    manifestProfiles.push({
      name: pMeta.name,
      device: pMeta.device,
      source: pMeta.source === "custom" ? "custom" : "override",
    });
  }

  // 4. Optional named YAML configs
  for (const cname of selectedConfigs) {
    if (!SAFE_NAME_RE.test(cname)) continue;
    const cPath = path.join(paths.configsDir, `${cname}.yaml`);
    let yamlText: string;
    try {
      yamlText = await readFile(cPath, "utf8");
    } catch {
      continue;
    }
    const parsed = await loadNamedConfig(paths, cname);
    zipEntries.push({ name: `configs/${cname}.yaml`, data: yamlText });
    manifestConfigs.push({
      name: cname,
      year: parsed.year || 2027,
      isActiveAtExport: cname === activeCfg,
    });
  }

  if (
    manifestCrafted.length === 0 &&
    manifestTemplates.length === 0 &&
    manifestProfiles.length === 0 &&
    manifestConfigs.length === 0
  ) {
    throw new Error("Nothing selected to export (select at least one crafted item, template override, profile, or config)");
  }

  const manifest: CustomizationBundleManifest = {
    format: "cf-diary-bundle",
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    includeVersions,
    crafted: manifestCrafted,
    templates: manifestTemplates,
    profiles: manifestProfiles,
    configs: manifestConfigs,
  };

  zipEntries.unshift({ name: "bundle.json", data: JSON.stringify(manifest, null, 2) + "\n" });
  const zipBytes = createZipArchive(zipEntries);
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 12);
  const filename = `cf-diary-bundle-${stamp}.zip`;
  return { zipBytes, filename, manifest };
}

function parseBundleManifestFromZip(files: Map<string, Uint8Array>): CustomizationBundleManifest {
  const rawManifest = files.get("bundle.json");
  if (!rawManifest) {
    throw new Error("Invalid bundle: missing bundle.json");
  }
  let parsed: any;
  try {
    parsed = JSON.parse(new TextDecoder().decode(rawManifest));
  } catch (err) {
    throw new Error(`Invalid bundle.json: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (parsed?.format !== "cf-diary-bundle" || parsed?.schemaVersion !== 1) {
    throw new Error("Unsupported bundle format or schemaVersion (expected cf-diary-bundle v1)");
  }
  return {
    format: "cf-diary-bundle",
    schemaVersion: 1,
    createdAt: String(parsed.createdAt || ""),
    includeVersions: Boolean(parsed.includeVersions),
    crafted: Array.isArray(parsed.crafted) ? parsed.crafted : [],
    templates: Array.isArray(parsed.templates) ? parsed.templates : [],
    profiles: Array.isArray(parsed.profiles) ? parsed.profiles : [],
    configs: Array.isArray(parsed.configs) ? parsed.configs : [],
  };
}

export async function inspectCustomizationBundle(
  paths: DataHomePaths,
  zipBytes: Uint8Array,
): Promise<InspectBundleResult> {
  await ensureDataHomeInitialized(paths);
  const files = readZipArchive(zipBytes);
  const manifest = parseBundleManifestFromZip(files);
  const warnings: string[] = [];

  const [localCrafted, localOverrides, localProfiles, localConfigs] = await Promise.all([
    loadCraftedManifest(paths.craftedDir),
    listPrivateTemplateOverrides(paths),
    listAllProfiles(paths),
    listConfigNames(paths),
  ]);

  const localCraftedMap = new Map(localCrafted.items.map((it) => [it.slug, it]));
  const localOverrideSet = new Set(localOverrides);
  const localProfileMap = new Map(localProfiles.map((p) => [p.name, p]));
  const localConfigSet = new Set(localConfigs);

  const crafted: InspectBundleResult["items"]["crafted"] = [];
  for (const c of manifest.crafted) {
    if (!isValidSlug(c.slug)) {
      warnings.push(`Skipped crafted entry with invalid slug '${c.slug}'`);
      continue;
    }
    if (!files.has(`crafted/items/${c.slug}.typ`)) {
      warnings.push(`Missing .typ file for crafted item '${c.slug}'`);
      continue;
    }
    const existing = localCraftedMap.get(c.slug);
    crafted.push({
      ...c,
      conflict: Boolean(existing),
      localVersion: existing ? existing.activeVersion : null,
    });
  }

  const templates: InspectBundleResult["items"]["templates"] = [];
  for (const t of manifest.templates) {
    if (!isValidTemplateRelPath(t.relPath)) {
      warnings.push(`Skipped invalid template path '${t.relPath}'`);
      continue;
    }
    if (!files.has(`templates/${t.relPath}`)) {
      warnings.push(`Missing .typ file for template override '${t.relPath}'`);
      continue;
    }
    const exists = localOverrideSet.has(t.relPath);
    const vMeta = exists ? await loadVersionMeta(paths, t.relPath).catch(() => null) : null;
    templates.push({
      ...t,
      conflict: exists,
      localActiveVersion: exists ? (vMeta?.activeVersion ?? 1) : null,
    });
  }

  const profiles: InspectBundleResult["items"]["profiles"] = [];
  for (const p of manifest.profiles) {
    if (!isValidSlug(p.name)) {
      warnings.push(`Skipped invalid profile name '${p.name}'`);
      continue;
    }
    if (!files.has(`profiles/${p.name}.yaml`)) {
      warnings.push(`Missing YAML for profile '${p.name}'`);
      continue;
    }
    const existing = localProfileMap.get(p.name);
    const isConflict = Boolean(existing && existing.source !== "builtin");
    profiles.push({
      ...p,
      conflict: isConflict,
      localSource: existing ? existing.source : null,
    });
  }

  const configs: InspectBundleResult["items"]["configs"] = [];
  for (const cfg of manifest.configs) {
    if (!SAFE_NAME_RE.test(cfg.name)) {
      warnings.push(`Skipped invalid config name '${cfg.name}'`);
      continue;
    }
    if (!files.has(`configs/${cfg.name}.yaml`)) {
      warnings.push(`Missing YAML for config '${cfg.name}'`);
      continue;
    }
    const conflict = localConfigSet.has(cfg.name);
    configs.push({
      ...cfg,
      conflict,
      suggestedName: conflict ? suggestUniqueConfigName(cfg.name, localConfigSet) : cfg.name,
    });
  }

  return {
    manifest,
    items: { crafted, templates, profiles, configs },
    warnings,
  };
}

export async function applyCustomizationBundle(
  paths: DataHomePaths,
  zipBytes: Uint8Array,
  opts: ApplyBundleOptions = {},
): Promise<ApplyBundleSummary> {
  await ensureDataHomeInitialized(paths);
  const files = readZipArchive(zipBytes);
  const inspected = await inspectCustomizationBundle(paths, zipBytes);
  const policy: ConflictPolicy = opts.conflictPolicy || "version";
  const dec = new TextDecoder();

  const summary: ApplyBundleSummary = {
    imported: [],
    versioned: [],
    skipped: [],
    renamedConfigs: [],
    activatedConfig: null,
  };

  // 1. Import selected Crafted items FIRST so any imported config referencing them validates cleanly!
  const selCrafted = matchSelection(
    inspected.items.crafted.map((c) => c.slug),
    opts.craftedSlugs,
    true,
  );
  for (const slug of selCrafted) {
    const entry = inspected.items.crafted.find((c) => c.slug === slug);
    const rawTyp = files.get(`crafted/items/${slug}.typ`);
    // L7: per-orientation modules — a landscape module rides along when present
    const rawTypLs = files.get(`crafted/items/${slug}.landscape.typ`);
    if (!entry || !rawTyp) continue;

    if (entry.kind !== "alternative" && entry.kind !== "page") continue;
    if (entry.kind === "alternative" && (!entry.slot || !VALID_CRAFTED_SLOTS.has(entry.slot))) continue;
    if (entry.kind === "page" && (!entry.cadence || !VALID_CRAFTED_CADENCES.has(entry.cadence))) continue;
    const tplGroup =
      entry.templateGroup && VALID_TEMPLATE_GROUPS.has(entry.templateGroup) ? entry.templateGroup : "Structured";

    const typSource = dec.decode(rawTyp);
    if (entry.conflict && policy === "skip") {
      summary.skipped.push(`crafted:${slug}`);
      continue;
    }

    if (entry.conflict && policy === "overwrite") {
      // Replace active item cleanly while preserving manifest structure
      const manifest = await loadCraftedManifest(paths.craftedDir);
      const now = new Date().toISOString();
      const idx = manifest.items.findIndex((it) => it.slug === slug);
      const nextItem: CraftedItem = {
        slug: entry.slug,
        kind: entry.kind,
        slot: entry.slot,
        cadence: entry.cadence,
        templateGroup: entry.cadence === "template" ? tplGroup : undefined,
        title: entry.title,
        pillLabel: entry.pillLabel,
        description: entry.description,
        activeVersion: 1,
        versions: [
          {
            version: 1,
            createdAt: now,
            summary: `Imported (overwritten) from bundle`,
            prompt: entry.versions?.[entry.versions.length - 1]?.prompt || "Imported from bundle",
            requestId: null,
          },
        ],
        createdAt: now,
        updatedAt: now,
      };
      nextItem.versions[0]!.orientation = rawTypLs ? "both" : "portrait";
      nextItem.versions[0]!.sources = { portrait: 1, ...(rawTypLs ? { landscape: 1 } : {}) };
      if (idx >= 0) manifest.items[idx] = nextItem;
      else manifest.items.push(nextItem);
      await atomicWriteFile(craftedVersionFilePath(paths.craftedDir, slug, 1, "portrait"), typSource);
      await atomicWriteFile(craftedItemFilePath(paths.craftedDir, slug, "portrait"), typSource);
      if (rawTypLs) {
        const typSourceLs = dec.decode(rawTypLs);
        await atomicWriteFile(craftedVersionFilePath(paths.craftedDir, slug, 1, "landscape"), typSourceLs);
        await atomicWriteFile(craftedItemFilePath(paths.craftedDir, slug, "landscape"), typSourceLs);
      } else {
        await rm(craftedItemFilePath(paths.craftedDir, slug, "landscape"), { force: true }).catch(() => undefined);
      }
      await saveCraftedManifest(paths.craftedDir, manifest);
      summary.imported.push(`crafted:${slug}${rawTypLs ? " (portrait + landscape)" : ""}`);
    } else {
      // New item OR conflict with policy === "version" (appends as next vN+1 without losing local history!)
      const saved = await upsertCraftedItemVersion(
        paths.craftedDir,
        {
          slug: entry.slug,
          kind: entry.kind,
          slot: entry.slot,
          cadence: entry.cadence,
          templateGroup: entry.cadence === "template" ? tplGroup : undefined,
          title: entry.title,
          pillLabel: entry.pillLabel,
          description: entry.description,
        },
        rawTypLs ? { portrait: typSource, landscape: dec.decode(rawTypLs) } : typSource,
        entry.versions?.[entry.versions.length - 1]?.prompt || "Imported from bundle",
        entry.conflict ? "Imported from bundle (new version)" : "Imported from bundle",
        null,
        { orientation: rawTypLs ? "both" : "portrait", baseVersion: entry.conflict ? null : null },
      );
      if (entry.conflict) {
        summary.versioned.push(`crafted:${slug} (v${saved.activeVersion})`);
      } else {
        summary.imported.push(`crafted:${slug}`);
      }
    }
  }

  // 2. Import selected Private Template Overrides
  const selTemplates = matchSelection(
    inspected.items.templates.map((t) => t.relPath),
    opts.templatePaths,
    true,
  );
  for (const rel of selTemplates) {
    const entry = inspected.items.templates.find((t) => t.relPath === rel);
    const rawTyp = files.get(`templates/${rel}`);
    if (!entry || !rawTyp) continue;
    if (entry.conflict && policy === "skip") {
      summary.skipped.push(`template:${rel}`);
      continue;
    }
    const content = dec.decode(rawTyp);
    const savedMeta = await saveTemplateVersion(
      paths,
      rel,
      content,
      "bundle-import",
      null,
      entry.summary || "Imported from bundle",
    );
    const newVer = savedMeta.versions[savedMeta.versions.length - 1]?.version ?? 1;
    await switchTemplateVersion(paths, rel, newVer);
    if (entry.conflict && policy === "version") {
      summary.versioned.push(`template:${rel} (v${newVer})`);
    } else {
      summary.imported.push(`template:${rel}`);
    }
  }

  // 3. Import selected Custom / Overridden Device Profiles
  const selProfiles = matchSelection(
    inspected.items.profiles.map((p) => p.name),
    opts.profileNames,
    true,
  );
  for (const pname of selProfiles) {
    const entry = inspected.items.profiles.find((p) => p.name === pname);
    const rawYaml = files.get(`profiles/${pname}.yaml`);
    if (!entry || !rawYaml) continue;
    if (entry.conflict && policy === "skip") {
      summary.skipped.push(`profile:${pname}`);
      continue;
    }
    let parsedProf: unknown;
    try {
      parsedProf = Bun.YAML.parse(dec.decode(rawYaml));
    } catch (err) {
      throw new Error(`Invalid profile YAML for '${pname}': ${err instanceof Error ? err.message : String(err)}`);
    }
    const check = validateProfile(parsedProf);
    if (!check.ok) {
      throw new Error(`Invalid profile '${pname}': ${check.errors.join("; ")}`);
    }
    await saveUserProfile(paths, pname, parsedProf as Record<string, unknown>);
    summary.imported.push(`profile:${pname}`);
  }

  // 4. Import selected Named Configurations (validated against POST-import crafted registry!)
  const selConfigs = matchSelection(
    inspected.items.configs.map((c) => c.name),
    opts.configNames,
    true,
  );
  const postCraftedManifest = await loadCraftedManifest(paths.craftedDir);
  const postCraftedCtx = buildCraftedValidationContext(postCraftedManifest);
  const existingCfgSet = new Set(await listConfigNames(paths));
  const importedConfigs: Array<{ orig: string; target: string; isActiveAtExport: boolean }> = [];

  for (const origName of selConfigs) {
    const entry = inspected.items.configs.find((c) => c.name === origName);
    const rawYaml = files.get(`configs/${origName}.yaml`);
    if (!entry || !rawYaml) continue;

    const requestedRename = opts.configRename?.[origName]?.trim();
    let targetName = requestedRename || origName;
    if (!SAFE_NAME_RE.test(targetName)) {
      throw new Error(`Invalid target config name '${targetName}'`);
    }

    const existsAtTarget = existingCfgSet.has(targetName);
    if (existsAtTarget) {
      if (policy === "skip") {
        summary.skipped.push(`config:${origName}`);
        continue;
      }
      if (policy === "version" && !requestedRename) {
        targetName = suggestUniqueConfigName(origName, existingCfgSet);
      }
    }

    let parsedCfg: unknown;
    try {
      parsedCfg = Bun.YAML.parse(dec.decode(rawYaml));
    } catch (err) {
      throw new Error(`Invalid config YAML for '${origName}': ${err instanceof Error ? err.message : String(err)}`);
    }
    const check = validateConfig(parsedCfg, postCraftedCtx);
    if (!check.ok) {
      throw new Error(`Invalid config '${origName}': ${check.errors.join("; ")}`);
    }

    await saveNamedConfig(paths, targetName, check.config);
    existingCfgSet.add(targetName);
    importedConfigs.push({ orig: origName, target: targetName, isActiveAtExport: Boolean(entry.isActiveAtExport) });
    if (targetName !== origName) {
      summary.renamedConfigs.push({ from: origName, to: targetName });
      summary.imported.push(`config:${origName} -> ${targetName}`);
    } else {
      summary.imported.push(`config:${targetName}`);
    }
  }

  // Activate explicitly requested config, or by default (when activateConfig is undefined)
  // automatically activate the imported config (preferring the one marked active at export).
  if (typeof opts.activateConfig === "string" && SAFE_NAME_RE.test(opts.activateConfig) && existingCfgSet.has(opts.activateConfig)) {
    summary.activatedConfig = opts.activateConfig;
  } else if (opts.activateConfig === undefined && importedConfigs.length > 0) {
    const preferred = importedConfigs.find((c) => c.isActiveAtExport) ?? importedConfigs[0]!;
    summary.activatedConfig = preferred.target;
  }

  return summary;
}
