// User-crafted pages & layout alternatives registry (stored in <dataDir>/crafted/).
// Enables the embedded LLM (--enable-llm mode) to design new layout alternatives for
// week/month/notes/workday/weekend and new pages across templates, diary, and recurring
// calendar categories (yearly, quarterly, monthly, weekly) without modifying built-in files.

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { ALLOWED_TEMPLATE_SLUGS, isValidSlug } from "./config-utils.ts";
import { atomicWriteFile } from "./data-home.ts";

export type CraftedKind = "alternative" | "page";
export type CraftedAltSlot = "week" | "month" | "notes" | "workday" | "weekend" | "toc";
export type CraftedPageCadence = "template" | "diary" | "yearly" | "quarterly" | "monthly" | "weekly";
export type CraftedTemplateGroup = "Structured" | "Paper";

export const VALID_CRAFTED_SLOTS = new Set<CraftedAltSlot>(["week", "month", "notes", "workday", "weekend", "toc"]);
export const VALID_CRAFTED_CADENCES = new Set<CraftedPageCadence>([
  "template",
  "diary",
  "yearly",
  "quarterly",
  "monthly",
  "weekly",
]);
export const VALID_TEMPLATE_GROUPS = new Set<CraftedTemplateGroup>(["Structured", "Paper"]);

const RESERVED_VARIANT_IDS: Record<CraftedAltSlot, Set<string>> = {
  week: new Set(["classic", "compact-schedule"]),
  month: new Set(["classic"]),
  notes: new Set(["dotted", "lined", "blank"]),
  workday: new Set(["classic", "deep-work", "cornell", "reflection"]),
  weekend: new Set(["plans-diary", "open-journal", "same-as-workday"]),
  toc: new Set(["compact-24", "notes-12"]),
};

export interface CraftedVersionEntry {
  version: number;
  createdAt: string;
  summary: string;
  prompt: string;
  requestId?: string | null;
  /** What this operation authored. Absent on legacy entries (portrait-only, pre-L7). */
  orientation?: "portrait" | "landscape" | "both";
  /** Version that was active when this operation began (null for initial craft). */
  baseVersion?: number | null;
  /**
   * Complete source references for the whole item at this version: which
   * snapshot revision holds each orientation's module. Legacy entries without
   * this field mean portrait source at vN with portrait fallback for landscape.
   */
  sources?: { portrait: number; landscape?: number };
  /** Orientation whose renderer produced the historical preview PNGs. */
  previewOrientation?: "portrait" | "landscape";
}

export interface CraftedItem {
  slug: string;
  kind: CraftedKind;
  slot?: CraftedAltSlot;
  cadence?: CraftedPageCadence;
  templateGroup?: CraftedTemplateGroup;
  title: string;
  pillLabel: string;
  description: string;
  activeVersion: number;
  versions: CraftedVersionEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface CraftedManifest {
  schemaVersion: 1;
  items: CraftedItem[];
}

export interface CraftedValidationContext {
  alternatives: Record<CraftedAltSlot, string[]>;
  templates: string[];
  pages: Array<{ slug: string; cadence: CraftedPageCadence }>;
}

function manifestPath(craftedDir: string): string {
  return path.join(craftedDir, "manifest.json");
}

export type CraftedOrientation = "portrait" | "landscape";

export function craftedItemFilePath(craftedDir: string, slug: string, orientation: CraftedOrientation = "portrait"): string {
  return path.join(craftedDir, "items", orientation === "landscape" ? `${slug}.landscape.typ` : `${slug}.typ`);
}

export function craftedVersionFilePath(craftedDir: string, slug: string, version: number, orientation: CraftedOrientation = "portrait"): string {
  return path.join(craftedDir, "versions", slug, orientation === "landscape" ? `v${version}.landscape.typ` : `v${version}.typ`);
}

export function craftedItemRelPath(slug: string, orientation: CraftedOrientation = "portrait"): string {
  return `crafted/items/${orientation === "landscape" ? `${slug}.landscape` : slug}.typ`;
}

// Resolve the complete per-orientation source references for a version.
// Legacy entries (no `sources`) mean portrait at vN with landscape falling
// back to the portrait module (grandfathered single-file items).
export function resolveCraftedSources(item: Pick<CraftedItem, "versions">, version: number): { portrait: number; landscape?: number } {
  const entry = item.versions.find((v) => v.version === version);
  if (entry?.sources) return entry.sources;
  return { portrait: version };
}

export function sanitizePillLabel(raw: string, fallbackTitle: string): string {
  const base = (raw || fallbackTitle || "Custom")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (base.slice(0, 12) || "Custom").trim();
}

export function validateNewCraftSpec(input: {
  slug: string;
  kind: string;
  slot?: string;
  cadence?: string;
  templateGroup?: string;
  title: string;
  pillLabel?: string;
  description?: string;
  prompt: string;
}, existing?: CraftedManifest): { ok: true; normalized: {
  slug: string;
  kind: CraftedKind;
  slot?: CraftedAltSlot;
  cadence?: CraftedPageCadence;
  templateGroup?: CraftedTemplateGroup;
  title: string;
  pillLabel: string;
  description: string;
  prompt: string;
} } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const slug = String(input.slug || "").trim().toLowerCase();
  const kind = input.kind === "alternative" || input.kind === "page" ? input.kind : null;
  const title = String(input.title || "").trim();
  const prompt = String(input.prompt || "").trim();
  const description = String(input.description || "").trim().slice(0, 160);

  if (!isValidSlug(slug)) {
    errors.push("slug must match ^[a-z0-9][a-z0-9-]{0,47}$");
  }
  if (!kind) {
    errors.push("kind must be 'alternative' or 'page'");
  }
  if (!title || title.length > 64) {
    errors.push("title is required (1..64 characters)");
  }
  if (!prompt || prompt.length < 4) {
    errors.push("design prompt is required");
  }

  let slot: CraftedAltSlot | undefined;
  let cadence: CraftedPageCadence | undefined;
  let templateGroup: CraftedTemplateGroup | undefined;

  if (kind === "alternative") {
    const rawSlot = String(input.slot || "").trim() as CraftedAltSlot;
    if (!VALID_CRAFTED_SLOTS.has(rawSlot)) {
      errors.push("slot must be one of: week, month, notes, workday, weekend, toc");
    } else {
      slot = rawSlot;
      if (RESERVED_VARIANT_IDS[rawSlot].has(slug)) {
        errors.push(`slug '${slug}' conflicts with a built-in ${rawSlot} layout`);
      }
    }
  } else if (kind === "page") {
    const rawCad = String(input.cadence || "").trim() as CraftedPageCadence;
    if (!VALID_CRAFTED_CADENCES.has(rawCad)) {
      errors.push("cadence must be one of: template, diary, yearly, quarterly, monthly, weekly");
    } else {
      cadence = rawCad;
      if (rawCad === "template") {
        if (ALLOWED_TEMPLATE_SLUGS.has(slug)) {
          errors.push(`slug '${slug}' conflicts with a built-in template`);
        }
        const rawGrp = String(input.templateGroup || "Structured").trim() as CraftedTemplateGroup;
        templateGroup = VALID_TEMPLATE_GROUPS.has(rawGrp) ? rawGrp : "Structured";
      }
    }
  }

  if (existing && existing.items.some((it) => it.slug === slug)) {
    errors.push(`a crafted item with slug '${slug}' already exists (use Refine to iterate on it)`);
  }

  if (errors.length > 0 || !kind) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    normalized: {
      slug,
      kind,
      slot,
      cadence,
      templateGroup,
      title,
      pillLabel: sanitizePillLabel(input.pillLabel || "", title),
      description,
      prompt,
    },
  };
}

export async function loadCraftedManifest(craftedDir: string): Promise<CraftedManifest> {
  try {
    const raw = await readFile(manifestPath(craftedDir), "utf8");
    const parsed = JSON.parse(raw) as Partial<CraftedManifest>;
    if (!parsed || !Array.isArray(parsed.items)) {
      return { schemaVersion: 1, items: [] };
    }
    return { schemaVersion: 1, items: parsed.items as CraftedItem[] };
  } catch (err: any) {
    if (err?.code === "ENOENT") return { schemaVersion: 1, items: [] };
    throw err;
  }
}

export async function saveCraftedManifest(craftedDir: string, manifest: CraftedManifest): Promise<void> {
  await mkdir(craftedDir, { recursive: true });
  await atomicWriteFile(manifestPath(craftedDir), JSON.stringify(manifest, null, 2) + "\n");
}

export function buildCraftedValidationContext(manifest: CraftedManifest): CraftedValidationContext {
  const alternatives: Record<CraftedAltSlot, string[]> = {
    week: [],
    month: [],
    notes: [],
    workday: [],
    weekend: [],
    toc: [],
  };
  const templates: string[] = [];
  const pages: Array<{ slug: string; cadence: CraftedPageCadence }> = [];

  for (const it of manifest.items) {
    if (it.kind === "alternative" && it.slot && VALID_CRAFTED_SLOTS.has(it.slot)) {
      alternatives[it.slot].push(it.slug);
    } else if (it.kind === "page" && it.cadence) {
      if (it.cadence === "template") {
        templates.push(it.slug);
      } else {
        pages.push({ slug: it.slug, cadence: it.cadence });
      }
    }
  }
  return { alternatives, templates, pages };
}

export function craftedPreviewPageId(item: Pick<CraftedItem, "slug" | "kind" | "slot" | "cadence">): string {
  if (item.kind === "alternative") {
    if (item.slot === "week") return `week-alt:${item.slug}`;
    if (item.slot === "month") return `month-alt:${item.slug}`;
    if (item.slot === "workday") return `workday-alt:${item.slug}`;
    if (item.slot === "weekend") return `weekend-alt:${item.slug}`;
    if (item.slot === "toc") return `toc-alt:${item.slug}`;
    return `notes-alt:${item.slug}`;
  }
  if (item.cadence === "template") return `tpl:${item.slug}`;
  return `crafted:${item.slug}`;
}

export function referenceFileForCraft(kind: CraftedKind, slot?: CraftedAltSlot, cadence?: CraftedPageCadence): string {
  if (kind === "alternative") {
    if (slot === "week") return "pages/week.typ";
    if (slot === "month") return "pages/month.typ";
    if (slot === "toc") return "pages/sections.typ";
    if (slot === "notes") return "pages/sections.typ";
    return "pages/day.typ";
  }
  if (cadence === "template") return "pages/templates.typ";
  if (cadence === "diary") return "pages/sections.typ";
  return "pages/extras.typ";
}

function escapeTypstString(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, " ");
}

function safeTypstIdent(slug: string): string {
  return `c_${slug.replace(/[^a-z0-9]/gi, "_")}`;
}

// Deterministically generate crafted/registry.typ for the ephemeral Typst overlay sandbox.
// landscapeSlugs: slugs that have a dedicated landscape module (crafted/items/<slug>.landscape.typ)
// present in the workspace AFTER copying and seeding. The registry dispatches to the landscape
// module by FULL PAGE DIMENSIONS (f.pw > f.ph / ctx.pw > ctx.ph) - not body aspect, which varies
// by host - and falls back to the portrait module when no landscape module exists (grandfathered).
export function generateCraftedRegistryTyp(manifest: CraftedManifest, landscapeSlugs?: Set<string>): string {
  const lsSet = landscapeSlugs ?? new Set<string>();
  const items = manifest.items || [];
  if (items.length === 0) {
    return `// Auto-generated empty crafted registry.
#let CRAFTED_ALTERNATIVES = (week: (), month: (), notes: (), workday: (), weekend: (), toc: ())
#let CRAFTED_TEMPLATES = ()
#let CRAFTED_PAGES = ()
#let crafted-alt-meta(slot, id) = none
#let crafted-page-meta(slug) = none
#let crafted-pages-enabled(cfg, category: none, cadence: none) = ()
#let render-crafted-alternative(slot, id, prof, cfg, ctx) = none
#let render-crafted-template(slug, prof, f) = none
#let render-crafted-page(slug, prof, cfg, ctx) = none
`;
  }

  const imports: string[] = [];
  const altsBySlot: Record<CraftedAltSlot, CraftedItem[]> = {
    week: [],
    month: [],
    notes: [],
    workday: [],
    weekend: [],
    toc: [],
  };
  const templates: CraftedItem[] = [];
  const pages: CraftedItem[] = [];

  for (const it of items) {
    if (!isValidSlug(it.slug)) continue;
    const mod = safeTypstIdent(it.slug);
    const lsMod = `ls_${safeTypstIdent(it.slug)}`; // distinct prefix: a real slug "x-landscape" must never collide
    imports.push(`#import "items/${it.slug}.typ" as ${mod}`);
    const hasLs = lsSet.has(it.slug);
    const lsInfo = hasLs ? ` (landscape module: ls_${mod})` : "";
    if (hasLs) imports.push(`#import "items/${it.slug}.landscape.typ" as ${lsMod}`);
    if (it.kind === "alternative" && it.slot && VALID_CRAFTED_SLOTS.has(it.slot)) {
      altsBySlot[it.slot].push(it);
    } else if (it.kind === "page" && it.cadence === "template") {
      templates.push(it);
    } else if (it.kind === "page" && it.cadence) {
      pages.push(it);
    }
    if (lsInfo) imports.push(`// slug ${it.slug}: landscape dispatch enabled${lsInfo}`);
  }

  const fmtTuple = (arr: string[]) => (arr.length === 0 ? "()" : `(${arr.join(", ")},)`);

  const altDictEntries = (["week", "month", "notes", "workday", "weekend", "toc"] as CraftedAltSlot[]).map((slot) => {
    const entries = altsBySlot[slot].map(
      (it) =>
        `(id: "${escapeTypstString(it.slug)}", title: "${escapeTypstString(it.title)}", description: "${escapeTypstString(it.description)}")`,
    );
    return `  ${slot}: ${fmtTuple(entries)},`;
  });

  const tplEntries = templates.map(
    (it) =>
      `(slug: "${escapeTypstString(it.slug)}", title: "${escapeTypstString(it.title)}", group: "${escapeTypstString(it.templateGroup || "Structured")}", crafted: true)`,
  );

  const pageEntries = pages.map((it) => {
    const cat = it.cadence === "diary" ? "diary" : "calendar";
    return `(slug: "${escapeTypstString(it.slug)}", title: "${escapeTypstString(it.title)}", pill_label: "${escapeTypstString(it.pillLabel)}", description: "${escapeTypstString(it.description)}", category: "${cat}", cadence: "${escapeTypstString(it.cadence || "diary")}")`;
  });

  const dispatch = (slug: string, call: string, cond: string): string => {
    const mod = safeTypstIdent(slug);
    const lsMod = `ls_${safeTypstIdent(slug)}`;
    if (lsSet.has(slug)) {
      return `  if slug == "${escapeTypstString(slug)}" { if ${cond} { return ${lsMod}.${call} }; return ${mod}.${call} }`;
    }
    return `  if slug == "${escapeTypstString(slug)}" { return ${mod}.${call} }`;
  };

  const altBranches: string[] = [];
  for (const slot of ["week", "month", "notes", "workday", "weekend", "toc"] as CraftedAltSlot[]) {
    for (const it of altsBySlot[slot]) {
      const mod = safeTypstIdent(it.slug);
      const lsMod = `ls_${safeTypstIdent(it.slug)}`;
      const sel = lsSet.has(it.slug)
        ? `if ctx.pw > ctx.ph { return ${lsMod}.render(prof, cfg, ctx) }; return ${mod}.render(prof, cfg, ctx)`
        : `return ${mod}.render(prof, cfg, ctx)`;
      altBranches.push(`  if slot == "${slot}" and id == "${escapeTypstString(it.slug)}" { ${sel} }`);
    }
  }

  const tplBranches = templates.map((it) => dispatch(it.slug, "render(prof, f)", "f.pw > f.ph"));

  const pageBranches = pages.map((it) => dispatch(it.slug, "render(prof, cfg, ctx)", "ctx.pw > ctx.ph"));

  return `// Auto-generated by Diary Studio overlay from ~/.local/cf-diary/crafted/manifest.json.
${imports.join("\n")}

#let CRAFTED_ALTERNATIVES = (
${altDictEntries.join("\n")}
)

#let CRAFTED_TEMPLATES = ${fmtTuple(tplEntries)}

#let CRAFTED_PAGES = ${fmtTuple(pageEntries)}

#let crafted-alt-meta(slot, id) = {
  for item in CRAFTED_ALTERNATIVES.at(slot, default: ()) {
    if item.id == id { return item }
  }
  none
}

#let crafted-page-meta(slug) = {
  for item in CRAFTED_PAGES {
    if item.slug == slug { return item }
  }
  none
}

#let crafted-pages-enabled(cfg, category: none, cadence: none) = {
  let opts = cfg.at("options", default: (:))
  let enabled = opts.at("enabled_crafted_pages", default: ())
  CRAFTED_PAGES.filter(it =>
    (it.slug in enabled) and
    (category == none or it.category == category) and
    (cadence == none or it.cadence == cadence)
  )
}

#let render-crafted-alternative(slot, id, prof, cfg, ctx) = {
${altBranches.join("\n")}
  none
}

#let render-crafted-template(slug, prof, f) = {
${tplBranches.join("\n")}
  none
}

#let render-crafted-page(slug, prof, cfg, ctx) = {
${pageBranches.join("\n")}
  none
}
`;
}

export interface UpsertCraftedOpts {
  /** What this operation authors. "portrait" keeps a legacy single-string source call working. */
  orientation?: "portrait" | "landscape" | "both";
  /** Version that was active when the operation began (null for initial craft). */
  baseVersion?: number | null;
  /** Orientation whose renderer produced the preview PNGs. */
  previewOrientation?: "portrait" | "landscape";
}

// Persist one orientation-scoped operation on a crafted item (L7, SETUP.md
// section 7): a refine writes and snapshots ONLY the requested orientation's
// module and inherits the other orientation's source reference from the active
// version, so any version remains a fully restorable whole-item design.
// Legacy callers may pass a plain string (portrait-only source).
export async function upsertCraftedItemVersion(
  craftedDir: string,
  meta: {
    slug: string;
    kind: CraftedKind;
    slot?: CraftedAltSlot;
    cadence?: CraftedPageCadence;
    templateGroup?: CraftedTemplateGroup;
    title: string;
    pillLabel: string;
    description: string;
  },
  typstSource: string | { portrait?: string; landscape?: string },
  prompt: string,
  summary: string,
  requestId: string | null = null,
  opts: UpsertCraftedOpts = {},
): Promise<CraftedItem> {
  const manifest = await loadCraftedManifest(craftedDir);
  const now = new Date().toISOString();
  let item = manifest.items.find((it) => it.slug === meta.slug);

  const legacyString = typeof typstSource === "string";
  const orientation: "portrait" | "landscape" | "both" =
    opts.orientation ?? (legacyString ? "portrait" : "both");
  const portraitSource = legacyString ? (typstSource as string) : (typstSource as any).portrait;
  const landscapeSource = legacyString ? undefined : (typstSource as any).landscape;

  let nextVersion = 1;
  let inherited: { portrait: number; landscape?: number } = { portrait: 1 };
  if (item) {
    const maxV = item.versions.reduce((acc, v) => Math.max(acc, v.version), 0);
    nextVersion = maxV + 1;
    inherited = resolveCraftedSources(item, item.activeVersion);
    item.title = meta.title;
    item.pillLabel = meta.pillLabel;
    item.description = meta.description;
    item.activeVersion = nextVersion;
    item.updatedAt = now;
  } else {
    item = {
      slug: meta.slug,
      kind: meta.kind,
      slot: meta.slot,
      cadence: meta.cadence,
      templateGroup: meta.templateGroup,
      title: meta.title,
      pillLabel: meta.pillLabel,
      description: meta.description,
      activeVersion: 1,
      versions: [],
      createdAt: now,
      updatedAt: now,
    };
    manifest.items.push(item);
  }

  const sources: { portrait: number; landscape?: number } = { portrait: inherited.portrait };
  await mkdir(path.join(craftedDir, "items"), { recursive: true });
  await mkdir(path.join(craftedDir, "versions", meta.slug), { recursive: true });

  if (orientation === "both") {
    if (portraitSource === undefined || landscapeSource === undefined) {
      throw new Error("orientation 'both' requires both portrait and landscape sources");
    }
    sources.portrait = nextVersion;
    sources.landscape = nextVersion;
    await atomicWriteFile(craftedVersionFilePath(craftedDir, meta.slug, nextVersion, "portrait"), portraitSource);
    await atomicWriteFile(craftedVersionFilePath(craftedDir, meta.slug, nextVersion, "landscape"), landscapeSource);
    await atomicWriteFile(craftedItemFilePath(craftedDir, meta.slug, "portrait"), portraitSource);
    await atomicWriteFile(craftedItemFilePath(craftedDir, meta.slug, "landscape"), landscapeSource);
  } else if (orientation === "landscape") {
    if (landscapeSource === undefined) throw new Error("orientation 'landscape' requires a landscape source");
    sources.landscape = nextVersion;
    await atomicWriteFile(craftedVersionFilePath(craftedDir, meta.slug, nextVersion, "landscape"), landscapeSource);
    await atomicWriteFile(craftedItemFilePath(craftedDir, meta.slug, "landscape"), landscapeSource);
    // Portrait module stays at its inherited revision (untouched file, no snapshot)
  } else {
    if (portraitSource === undefined) throw new Error("orientation 'portrait' requires a portrait source");
    sources.portrait = nextVersion;
    await atomicWriteFile(craftedVersionFilePath(craftedDir, meta.slug, nextVersion, "portrait"), portraitSource);
    await atomicWriteFile(craftedItemFilePath(craftedDir, meta.slug, "portrait"), portraitSource);
    if (inherited.landscape !== undefined && !legacyString) {
      sources.landscape = inherited.landscape;
    }
  }

  item.versions.push({
    version: nextVersion,
    createdAt: now,
    summary: summary.slice(0, 200),
    prompt,
    requestId,
    orientation,
    baseVersion: opts.baseVersion ?? null,
    sources,
    previewOrientation: opts.previewOrientation,
  });
  await saveCraftedManifest(craftedDir, manifest);
  return item;
}

export async function switchCraftedItemVersion(
  craftedDir: string,
  slug: string,
  version: number,
): Promise<CraftedItem | null> {
  const manifest = await loadCraftedManifest(craftedDir);
  const item = manifest.items.find((it) => it.slug === slug);
  if (!item) return null;
  if (!item.versions.some((v) => v.version === version)) return null;

  // Restore the COMPLETE whole-item design at this version: each orientation's
  // module comes from its own source reference (legacy versions have portrait
  // only; switching to them removes a landscape module that did not exist then).
  const refs = resolveCraftedSources(item, version);
  const portrait = await readFile(craftedVersionFilePath(craftedDir, slug, refs.portrait, "portrait"), "utf8");
  await atomicWriteFile(craftedItemFilePath(craftedDir, slug, "portrait"), portrait);
  if (refs.landscape !== undefined) {
    const landscape = await readFile(craftedVersionFilePath(craftedDir, slug, refs.landscape, "landscape"), "utf8");
    await atomicWriteFile(craftedItemFilePath(craftedDir, slug, "landscape"), landscape);
  } else {
    await rm(craftedItemFilePath(craftedDir, slug, "landscape"), { force: true }).catch(() => undefined);
  }
  item.activeVersion = version;
  item.updatedAt = new Date().toISOString();
  await saveCraftedManifest(craftedDir, manifest);
  return item;
}

export async function readCraftedItemSource(
  craftedDir: string,
  slug: string,
  version?: number,
  orientation: CraftedOrientation = "portrait",
): Promise<string | null> {
  try {
    if (typeof version === "number" && Number.isInteger(version) && version >= 1) {
      try {
        return await readFile(craftedVersionFilePath(craftedDir, slug, version, orientation), "utf8");
      } catch (err: any) {
        // Legacy versions have no dedicated landscape snapshot; the portrait
        // module is the documented fallback for grandfathered items.
        if (orientation === "landscape" && err?.code === "ENOENT") {
          return await readFile(craftedVersionFilePath(craftedDir, slug, version, "portrait"), "utf8");
        }
        throw err;
      }
    }
    return await readFile(craftedItemFilePath(craftedDir, slug, orientation), "utf8");
  } catch (err: any) {
    if (err?.code === "ENOENT") return null;
    throw err;
  }
}

export async function deleteCraftedItem(craftedDir: string, slug: string): Promise<CraftedItem | null> {
  const manifest = await loadCraftedManifest(craftedDir);
  const idx = manifest.items.findIndex((it) => it.slug === slug);
  if (idx < 0) return null;
  const [removed] = manifest.items.splice(idx, 1);
  await saveCraftedManifest(craftedDir, manifest);
  await rm(craftedItemFilePath(craftedDir, slug, "portrait"), { force: true }).catch(() => undefined);
  await rm(craftedItemFilePath(craftedDir, slug, "landscape"), { force: true }).catch(() => undefined);
  await rm(path.join(craftedDir, "versions", slug), { recursive: true, force: true }).catch(() => undefined);
  return removed ?? null;
}

// Build a focused, self-contained Typst authoring prompt for the embedded LLM.
// The LLM ONLY edits modules under `crafted/items/` and never needs to touch
// planner.typ or built-in pages. L7 (SETUP.md section 7): crafted items have
// PER-ORIENTATION modules - <slug>.typ (portrait) and <slug>.landscape.typ
// (landscape) - kept in sync at creation, refined strictly per orientation.
export type CraftOperation = "initial" | "refine-portrait" | "refine-landscape" | "first-landscape";

export function buildCraftLlmPrompt(opts: {
  item: {
    slug: string;
    kind: CraftedKind;
    slot?: CraftedAltSlot;
    cadence?: CraftedPageCadence;
    templateGroup?: CraftedTemplateGroup;
    title: string;
    pillLabel: string;
    description: string;
  };
  userPrompt: string;
  isRefine: boolean;
  useReferenceLayout?: boolean;
  previewPageId: string;
  profile: string;
  configName?: string;
  operation?: CraftOperation;
}): string {
  const { item, userPrompt, isRefine, useReferenceLayout, previewPageId, profile } = opts;
  const configName = opts.configName || "2027";
  const operation: CraftOperation =
    opts.operation ?? (isRefine ? "refine-portrait" : "initial");
  const portraitFile = craftedItemRelPath(item.slug, "portrait");
  const landscapeFile = craftedItemRelPath(item.slug, "landscape");
  const isTemplate = item.kind === "page" && item.cadence === "template";
  const refFile = referenceFileForCraft(item.kind, item.slot, item.cadence);

  const orientationInvariants = [
    "- Modules are ORIENTATION-SPECIFIC: `" + portraitFile + "` renders portrait (460.8 x 614.4 pt); `" + landscapeFile + "` renders landscape (614.4 x 460.8 pt). The registry dispatches to your module by the page's full dimensions, so each file renders exactly ONE orientation - no internal orientation branching.",
    "- Portrait and landscape are different coordinate systems. Design an intentional layout for YOUR orientation's page size; do not rotate or uniformly scale the other orientation's layout.",
    "- Derive columns, rows, spacing, label widths and detail from the supplied frame dimensions and check the last element against the frame bottom. Never hardcode coordinates, heights or fixed row counts that overflow a host frame.",
    "- The same module must work in all three host frames: standalone headerless export, diary Templates section, and a section item below its header. Frames differ even when the page size does not.",
    "- Keep all ink strictly inside the supplied body bounds in your orientation. Tap targets at least 20 pt (7 mm), no overlapping labels, respect the host navigation and footer areas.",
    "- Preserve the same logical content and semantic link targets as the sibling module (when one exists). Render exactly one page of content.",
  ];

  const ctxFields =
    item.slot === "week"
      ? ", week (has .iso_year, .iso_week, .days array of 7 datetimes), owner_month, week_start, weekday_shorts, prev_week_lbl, next_week_lbl, holidays"
      : item.slot === "month"
        ? ", month, month_name, week_start, rows (2D array of datetimes), holidays, month_holidays"
        : item.slot === "workday" || item.slot === "weekend"
          ? ", date, month, day, weekday, holidays"
          : item.slot === "toc"
            ? ", title, kicker, items (array of (badge, title, meta, dest, accent)), all_items, page_num, total_pages"
            : item.cadence === "quarterly"
              ? ", slug, title, subtitle, quarter (1..4)"
              : item.cadence === "monthly"
                ? ", slug, title, subtitle, month (1..12), month_name"
                : item.cadence === "weekly"
                  ? ", slug, title, subtitle, week, owner_month"
                  : ", slug, title, subtitle (year only where the host provides it)";

  const yourPageSize = operation === "refine-portrait" ? "460.8 x 614.4 pt (portrait)" : operation === "initial" ? "460.8 x 614.4 pt (portrait) for the portrait module, 614.4 x 460.8 pt (landscape) for the landscape module" : "614.4 x 460.8 pt (landscape)";

  const contractLines = isTemplate
    ? [
        `Your module exports EXACTLY one Typst function:`,
        `  #let render(prof, f) = { ... }`,
        "- f is a frame dictionary containing pw, ph, ml, mr, w, top, bot and h. These dimensions are Typst lengths.",
        `- f.pw x f.ph is the full page size of YOUR orientation: ${yourPageSize}. f.w x f.h is the actual available drawing frame.`,
        "- Derive column widths from f.w and row counts, spacing and detail from f.h. Check the last element against f.bot.",
        "- Render strictly inside x in [f.ml .. f.ml + f.w] and y in [f.top .. f.bot].",
        "- The host ALREADY renders page-anchor and header nav (when headerless: false) or pure canvas (when headerless: true). Do NOT call page-anchor, top-nav, or page-footer.",
        "- Import helpers from `../../lib/components.typ` (p-pt, p-mm, p-col, sans, mono, hrule, vrule, section-label, lined-block, task-list-block, priorities-block, dot-grid-box, dot-notes-block, habit-tracker-block).",
      ]
    : [
        `Your module exports EXACTLY one Typst function:`,
        `  #let render(prof, cfg, ctx) = { ... }`,
        "- ctx supplies pw, ph, ml, mr, body_top, body_bot, body_w, body_h and available, plus the context fields for this page or alternative. Geometry values are Typst lengths.",
        `- ctx.pw x ctx.ph is the full page size of YOUR orientation: ${yourPageSize}.`,
        "- Use ctx.body_top as the starting y coordinate and ctx.body_bot as the final limit. Adapt rows, columns and spacing so the last element fits, including labels and strokes.",
        "- Render strictly inside x in [ctx.ml .. ctx.ml + ctx.body_w] and y in [ctx.body_top .. ctx.body_bot].",
        "- The host ALREADY renders page-anchor, top-nav, page header, reciprocal nav pills, and page-footer. Do NOT call page-anchor, top-nav, or page-footer.",
        `- ctx also provides the context fields for this item:${ctxFields}.`,
        "- Import helpers from `../../lib/components.typ`, `../../lib/calendar.typ`, and `../../lib/nav.typ` (note two `../..` because file lives in `crafted/items/`).",
        "- Any internal link MUST use `safe-link(dest, ctx.available, ...)` with semantic labels from `../../lib/nav.typ` and tap targets at least 20 pt tall.",
      ];

  const operationLines: string[] = [];
  if (operation === "initial") {
    operationLines.push(
      `Write BOTH module files from ONE coherent design:`,
      `  1. \`${portraitFile}\` - the portrait module`,
      `  2. \`${landscapeFile}\` - the landscape module`,
      "- Same content, visual language and semantic destinations; each an intentional layout for its own page size and all three host frames.",
      "- BOTH files must be written; a missing module fails verification.",
    );
  } else if (operation === "refine-portrait") {
    operationLines.push(
      `Edit ONLY \`${portraitFile}\` (the portrait module).`,
      `- \`${landscapeFile}\` (if present) is read-only design context; do NOT create, modify or delete it.`,
      "Do not create a landscape module if none exists (this item falls back to the portrait module in landscape until a landscape refinement happens).",
    );
  } else if (operation === "refine-landscape") {
    operationLines.push(
      `Edit ONLY \`${landscapeFile}\` (the landscape module).`,
      `- \`${portraitFile}\` is read-only design context; do NOT modify it.`,
    );
  } else if (operation === "first-landscape") {
    operationLines.push(
      `\`${landscapeFile}\` has been seeded with a copy of the portrait source as DESIGN REFERENCE ONLY.`,
      `Rework it into a proper landscape layout (portrait and landscape are different coordinate systems).`,
      `Edit ONLY \`${landscapeFile}\`; do NOT modify \`${portraitFile}\`.`,
      "Merely leaving the seeded copy in place is not a completed refinement.",
    );
  }

  const verifyProfiles = [...new Set(["manta", "rmpro", profile])];
  const verifyCommands = verifyProfiles
    .flatMap((p) => [
      `  typst compile --font-path assets/fonts --input profile=${p} --input config=config/${configName}.yaml --input mode=page --input page_type=${previewPageId} --input orientation=portrait planner.typ /tmp/craft-check.pdf`,
      `  typst compile --font-path assets/fonts --input profile=${p} --input config=config/${configName}.yaml --input mode=page --input page_type=${previewPageId} --input orientation=landscape planner.typ /tmp/craft-check.pdf`,
    ])
    .join("\n");

  const lines = [
    "You are the embedded Diary 2027 Typst page designer.",
    `Task: ${isRefine ? "Refine" : "Craft"} a ${
      item.kind === "alternative"
        ? `layout alternative for '${item.slot}'`
        : item.cadence === "template"
          ? `new '${item.templateGroup || "Structured"}' template page`
          : `new '${item.cadence}' diary page`
    }.`,
    `Title: ${item.title} (slug: ${item.slug}, nav pill: ${item.pillLabel})`,
    item.description ? `Description: ${item.description}` : "",
    "",
    "Strict design & safety invariants:",
    `- ONLY create or edit modules under \`crafted/items/\`. Do NOT modify \`planner.typ\`, \`pages/*.typ\`, \`lib/*.typ\`, \`config/*.yaml\`, or \`crafted/registry.typ\`.`,
    ...operationLines,
    ...orientationInvariants,
    "- Must look crisp and clean on BOTH Supernote Manta (grayscale) and reMarkable Paper Pro (subtle color accent via p-col(prof, \"accent\")).",
    "- Fonts: Poppins (via sans(...)) and Noto Sans Mono (via mono(...)) ONLY. Never hardcode Inter, Roboto, or Arial.",
    "- Colors: ALWAYS use p-col(prof, \"ink\" | \"mid\" | \"line\" | \"faint\" | \"accent\" | \"dot\" | \"base\"); never hardcode raw RGB colors except ultra-subtle shading if needed.",
    "- Use Typst `place(top + left, dx: ..., dy: ...)` layout style matching the existing planner pages so content never overflows onto a second page.",
    "",
    "Module contract:",
    ...contractLines,
    "",
    useReferenceLayout
      ? `Reference idiom: inspect \`${refFile}\` and \`lib/components.typ\` first to match the planner's visual language, typography hierarchy, and spacing.`
      : `Tip: inspect \`lib/components.typ\` (and optionally \`${refFile}\`) for reusable block helpers and visual style.`,
    "",
    `After writing the module file(s), if shell commands are available, verify the exact preview page in BOTH orientations (each compile exercises its own module) with:`,
    verifyCommands,
    "If your compile tool only supports sampler mode, do not claim that it verified the preview page or both orientations. Diary Studio independently runs the mandatory verification matrix (profiles x orientations) and blocks saving on any failure.",
    "Do NOT render PNGs yourself (Diary Studio compiles and renders previews automatically). Summarize the design concisely.",
    "",
    `User design brief (${isRefine ? "refinement" : "initial craft"}):`,
    userPrompt,
  ].filter((x) => x !== undefined);

  return lines.join("\n");
}
