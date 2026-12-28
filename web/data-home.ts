// M1 User Data Home (~/.local/cf-diary/) & Ephemeral Typst Build Overlay.
// Decouples immutable built-in defaults (appRoot) from writable user data (dataDir):
//   <dataDir>/configs/      named personal YAML configs (2027.yaml, work-2027.yaml, ...)
//   <dataDir>/profiles/     user profile overrides & custom device profiles (*.yaml)
//   <dataDir>/templates/    private custom & LLM-modified Typst files (pages/*, lib/*, planner.typ)
//   <dataDir>/annotations/  graphical page markup artifacts (M3/M4)
//   <dataDir>/requests/     offline & audit request inbox
//   <dataDir>/builds/       generated PDFs, ZIPs, manifests, contact sheets
//   <dataDir>/tmp/          ephemeral overlay build sandboxes

import { copyFile, cp, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { isValidSlug, normalizeConfig, type PlannerConfig } from "./config-utils.ts";
import {
  craftedItemFilePath,
  generateCraftedRegistryTyp,
  loadCraftedManifest,
  type CraftedManifest,
} from "./crafted.ts";

export const SAFE_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const ALLOWED_TEMPLATE_ROOTS = ["pages", "lib"];
const ALLOWED_TEMPLATE_SINGLES = new Set(["planner.typ"]);

export interface ProfileSummary {
  name: string;
  device: string;
  color: boolean;
  source: "builtin" | "override" | "custom";
  profile: Record<string, any>;
}

export interface DataHomePaths {
  appRoot: string;
  dataDir: string;
  configsDir: string;
  profilesDir: string;
  templatesDir: string;
  craftedDir: string;
  annotationsDir: string;
  requestsDir: string;
  buildsDir: string;
  previewsDir: string;
  backupsDir: string;
  tmpDir: string;
  feedbackPath: string;
  requestsStorePath: string;
  llmConfigPath: string;
  studioStatePath: string;
  isRepoDataDir: boolean;
}

export async function atomicWriteFile(filePath: string, content: string): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  await writeFile(tmp, content, "utf8");
  await rename(tmp, filePath);
}

export async function listRelFiles(dir: string, base = ""): Promise<string[]> {
  const out: string[] = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const rel = base ? `${base}/${e.name}` : e.name;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      out.push(...(await listRelFiles(full, rel)));
    } else if (e.isFile()) {
      out.push(rel);
    }
  }
  return out;
}

export function resolveDataHomePaths(appRoot: string, dataDir: string): DataHomePaths {
  const normApp = path.resolve(appRoot);
  const normData = path.resolve(dataDir);
  const isRepoDataDir = normApp === normData;
  const studioRoot = isRepoDataDir ? path.join(normData, "studio") : normData;

  return {
    appRoot: normApp,
    dataDir: normData,
    configsDir: isRepoDataDir ? path.join(normData, "config") : path.join(normData, "configs"),
    profilesDir: path.join(normData, "profiles"),
    templatesDir: isRepoDataDir ? normData : path.join(normData, "templates"),
    craftedDir: path.join(studioRoot, "crafted"),
    annotationsDir: path.join(studioRoot, "annotations"),
    requestsDir: path.join(studioRoot, "requests"),
    buildsDir: path.join(studioRoot, "builds"),
    previewsDir: path.join(studioRoot, "previews"),
    backupsDir: path.join(studioRoot, "backups"),
    tmpDir: path.join(studioRoot, "tmp"),
    feedbackPath: path.join(studioRoot, "feedback.json"),
    requestsStorePath: path.join(studioRoot, "requests.json"),
    llmConfigPath: path.join(studioRoot, "llm-config.json"),
    studioStatePath: path.join(studioRoot, "studio.json"),
    isRepoDataDir,
  };
}

export function isValidTemplateRelPath(rel: string): boolean {
  const norm = rel.replace(/^\/+/, "").replace(/\\/g, "/");
  if (!norm || norm.includes("..")) return false;
  if (ALLOWED_TEMPLATE_SINGLES.has(norm)) return true;
  return ALLOWED_TEMPLATE_ROOTS.some((r) => norm.startsWith(`${r}/`) && norm.endsWith(".typ"));
}

export async function ensureDataHomeInitialized(paths: DataHomePaths): Promise<{ seededConfig: boolean }> {
  await Promise.all([
    mkdir(paths.configsDir, { recursive: true }),
    mkdir(paths.profilesDir, { recursive: true }),
    mkdir(paths.templatesDir, { recursive: true }),
    mkdir(paths.craftedDir, { recursive: true }),
    mkdir(paths.annotationsDir, { recursive: true }),
    mkdir(paths.requestsDir, { recursive: true }),
    mkdir(paths.buildsDir, { recursive: true }),
    mkdir(paths.previewsDir, { recursive: true }),
    mkdir(paths.backupsDir, { recursive: true }),
    mkdir(paths.tmpDir, { recursive: true }),
  ]);

  let seededConfig = false;
  if (!paths.isRepoDataDir) {
    const existingConfigs = (await readdir(paths.configsDir)).filter((f) => f.endsWith(".yaml"));
    if (existingConfigs.length === 0) {
      const builtinCfg = path.join(paths.appRoot, "config", "2027.yaml");
      try {
        await copyFile(builtinCfg, path.join(paths.configsDir, "2027.yaml"));
        seededConfig = true;
      } catch {
        // ignore if builtin missing in minimal test
      }
    }
  }
  return { seededConfig };
}

export async function listConfigNames(paths: DataHomePaths): Promise<string[]> {
  await ensureDataHomeInitialized(paths);
  const files = (await readdir(paths.configsDir))
    .filter((f) => f.endsWith(".yaml"))
    .map((f) => f.slice(0, -5))
    .filter((n) => SAFE_NAME_RE.test(n))
    .sort();
  return files;
}

export async function loadNamedConfig(paths: DataHomePaths, name: string): Promise<PlannerConfig> {
  if (!SAFE_NAME_RE.test(name)) throw new Error(`Invalid config name '${name}'`);
  const target = path.resolve(paths.configsDir, `${name}.yaml`);
  if (!target.startsWith(path.resolve(paths.configsDir) + path.sep)) throw new Error("Forbidden config path");
  const raw = await readFile(target, "utf8");
  return normalizeConfig(Bun.YAML.parse(raw));
}

export async function saveNamedConfig(paths: DataHomePaths, name: string, cfg: PlannerConfig): Promise<void> {
  if (!SAFE_NAME_RE.test(name)) throw new Error(`Invalid config name '${name}'`);
  const target = path.resolve(paths.configsDir, `${name}.yaml`);
  if (!target.startsWith(path.resolve(paths.configsDir) + path.sep)) throw new Error("Forbidden config path");
  const yamlOut = `# Diary ${cfg.year} configuration '${name}' (managed via cf-diary Studio)\n${Bun.YAML.stringify(cfg, null, 2)}\n`;
  await atomicWriteFile(target, yamlOut);
}

export async function deleteNamedConfig(paths: DataHomePaths, name: string): Promise<boolean> {
  if (!SAFE_NAME_RE.test(name)) throw new Error(`Invalid config name '${name}'`);
  const names = await listConfigNames(paths);
  if (names.length <= 1) throw new Error("Cannot delete the last remaining config");
  const target = path.resolve(paths.configsDir, `${name}.yaml`);
  if (!target.startsWith(path.resolve(paths.configsDir) + path.sep)) throw new Error("Forbidden config path");
  try {
    await stat(target);
  } catch {
    return false;
  }
  await rm(target, { force: true });
  return true;
}

// Merge built-in profiles (<appRoot>/profiles/*.yaml) with user profiles (<dataDir>/profiles/*.yaml).
export async function listAllProfiles(paths: DataHomePaths): Promise<ProfileSummary[]> {
  await ensureDataHomeInitialized(paths);
  const builtinDir = path.join(paths.appRoot, "profiles");
  const builtinMap = new Map<string, Record<string, any>>();
  try {
    for (const f of (await readdir(builtinDir)).filter((x) => x.endsWith(".yaml")).sort()) {
      const slug = f.slice(0, -5);
      if (!isValidSlug(slug)) continue;
      try {
        const parsed = Bun.YAML.parse(await readFile(path.join(builtinDir, f), "utf8")) as Record<string, any>;
        if (parsed && typeof parsed === "object") builtinMap.set(slug, parsed);
      } catch (err) {
        console.warn(`Skipping malformed built-in profile ${f}: ${err instanceof Error ? err.message : err}`);
      }
    }
  } catch {
    // ignore missing dir
  }

  const userMap = new Map<string, Record<string, any>>();
  if (!paths.isRepoDataDir) {
    try {
      for (const f of (await readdir(paths.profilesDir)).filter((x) => x.endsWith(".yaml")).sort()) {
        const slug = f.slice(0, -5);
        if (!isValidSlug(slug)) continue;
        try {
          const parsed = Bun.YAML.parse(await readFile(path.join(paths.profilesDir, f), "utf8")) as Record<string, any>;
          if (parsed && typeof parsed === "object") userMap.set(slug, parsed);
        } catch (err) {
          console.warn(`Skipping malformed user profile ${f}: ${err instanceof Error ? err.message : err}`);
        }
      }
    } catch {
      // ignore missing dir
    }
  }

  const allNames = [...new Set([...builtinMap.keys(), ...userMap.keys()])].sort((a, b) => {
    const order = ["manta", "rmpro", "nomad"];
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    return a.localeCompare(b);
  });

  return allNames.map((slug) => {
    const hasBuiltin = builtinMap.has(slug);
    const hasUser = userMap.has(slug);
    const prof = (hasUser ? userMap.get(slug) : builtinMap.get(slug))!;
    const source: ProfileSummary["source"] = hasBuiltin ? (hasUser ? "override" : "builtin") : "custom";
    return {
      name: slug,
      device: String(prof.device ?? slug),
      color: Boolean(prof.color),
      source,
      profile: prof,
    };
  });
}

export async function saveUserProfile(paths: DataHomePaths, slug: string, prof: Record<string, unknown>): Promise<void> {
  if (!isValidSlug(slug)) throw new Error(`Invalid profile slug '${slug}'`);
  const target = path.resolve(paths.profilesDir, `${slug}.yaml`);
  if (!target.startsWith(path.resolve(paths.profilesDir) + path.sep)) throw new Error("Forbidden profile path");
  const yamlOut = `# ${String((prof as any).device ?? slug)} profile (managed via cf-diary Studio)\n${Bun.YAML.stringify(prof, null, 2)}\n`;
  await atomicWriteFile(target, yamlOut);
}

// Deletes a custom profile, OR resets a built-in profile override back to built-in default.
export async function deleteOrResetProfile(
  paths: DataHomePaths,
  slug: string,
): Promise<{ ok: true; action: "deleted" | "reset" } | { ok: false; status: number; error: string }> {
  if (!isValidSlug(slug)) return { ok: false, status: 400, error: "Invalid profile slug" };
  const builtinPath = path.join(paths.appRoot, "profiles", `${slug}.yaml`);
  let hasBuiltin = false;
  try {
    await stat(builtinPath);
    hasBuiltin = true;
  } catch {
    hasBuiltin = false;
  }

  if (paths.isRepoDataDir) {
    if (hasBuiltin && ["manta", "rmpro", "nomad"].includes(slug)) {
      return { ok: false, status: 400, error: "Built-in profiles cannot be deleted in repo-local mode" };
    }
  }

  const userPath = path.resolve(paths.profilesDir, `${slug}.yaml`);
  if (!userPath.startsWith(path.resolve(paths.profilesDir) + path.sep)) {
    return { ok: false, status: 403, error: "Forbidden" };
  }
  try {
    await stat(userPath);
  } catch {
    return { ok: false, status: 404, error: hasBuiltin ? "Profile has no user override to reset" : "Profile not found" };
  }
  await rm(userPath, { force: true });
  return { ok: true, action: hasBuiltin ? "reset" : "deleted" };
}

export async function listPrivateTemplateOverrides(paths: DataHomePaths): Promise<string[]> {
  if (paths.isRepoDataDir) return [];
  await ensureDataHomeInitialized(paths);
  const all = await listRelFiles(paths.templatesDir);
  return all.filter((rel) => isValidTemplateRelPath(rel) && !rel.includes("/.versions/")).sort();
}

export async function resetPrivateTemplateOverride(paths: DataHomePaths, relPath: string): Promise<boolean> {
  if (paths.isRepoDataDir) return false;
  const norm = relPath.replace(/^\/+/, "").replace(/\\/g, "/");
  if (!isValidTemplateRelPath(norm)) throw new Error(`Invalid template path '${relPath}'`);
  // Restrict strictly to currently enumerated non-symlink private overrides
  const enumerated = await listPrivateTemplateOverrides(paths);
  if (!enumerated.includes(norm)) return false;

  const target = path.resolve(paths.templatesDir, norm);
  const realBase = await realpath(paths.templatesDir);
  const lst = await lstat(target);
  if (lst.isSymbolicLink() || !lst.isFile()) {
    throw new Error("Refusing to remove symlink or non-file override");
  }
  const realTarget = await realpath(target);
  if (!realTarget.startsWith(realBase + path.sep)) {
    throw new Error("Refusing to remove file outside templates directory");
  }
  await rm(realTarget, { force: true });
  return true;
}

export interface TypstOverlayOptions {
  craftedManifestOverride?: CraftedManifest;
  seedCraftedFiles?: Record<string, string>;
  extraProfiles?: Record<string, string>;
  immutableSymlink?: boolean;
}

// Build an ephemeral Typst workspace combining immutable built-ins from appRoot
// with user overrides from <dataDir>/templates/, <dataDir>/profiles/, and <dataDir>/crafted/.
// In hosted mode (`immutableSymlink: true`), symlinks immutable built-in dirs for ultra-fast concurrent compiles.
export async function withTypstOverlay<T>(
  paths: DataHomePaths,
  fn: (workRoot: string) => Promise<T>,
  extraConfig?: { relPath: string; content: string },
  overlayOpts?: TypstOverlayOptions,
): Promise<T> {
  const immutable = Boolean(overlayOpts?.immutableSymlink);
  const craftedManifest = immutable
    ? { schemaVersion: 1 as const, items: [] }
    : (overlayOpts?.craftedManifestOverride ?? (await loadCraftedManifest(paths.craftedDir)));
  const hasCrafted =
    !immutable &&
    (craftedManifest.items.length > 0 ||
      Boolean(overlayOpts?.craftedManifestOverride) ||
      Boolean(overlayOpts?.seedCraftedFiles && Object.keys(overlayOpts.seedCraftedFiles).length > 0));
  const hasExtraProfs = Boolean(overlayOpts?.extraProfiles && Object.keys(overlayOpts.extraProfiles).length > 0);

  if (paths.isRepoDataDir && !extraConfig && !hasCrafted && !hasExtraProfs && !immutable) {
    return fn(paths.appRoot);
  }

  await ensureDataHomeInitialized(paths);
  const wsDir = path.join(paths.tmpDir, `ovl-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`);
  await mkdir(wsDir, { recursive: true });

  try {
    if (immutable) {
      // Zero-copy fast path for hosted stateless multi-user compiles
      for (const dir of ["crafted", "lib", "pages", "assets"]) {
        const src = path.join(paths.appRoot, dir);
        try {
          await stat(src);
          await symlink(src, path.join(wsDir, dir), "dir");
        } catch {
          // optional
        }
      }
      await cp(path.join(paths.appRoot, "profiles"), path.join(wsDir, "profiles"), { recursive: true });
      await copyFile(path.join(paths.appRoot, "planner.typ"), path.join(wsDir, "planner.typ"));
      await mkdir(path.join(wsDir, "config"), { recursive: true });
    } else {
      // Copy built-in Typst sources & profiles into ephemeral workspace (small text files, < 10 ms)
      for (const dir of ["crafted", "lib", "pages", "profiles"]) {
        const src = path.join(paths.appRoot, dir);
        try {
          await stat(src);
          await cp(src, path.join(wsDir, dir), { recursive: true });
        } catch {
          await mkdir(path.join(wsDir, dir), { recursive: true });
        }
      }
      await copyFile(path.join(paths.appRoot, "planner.typ"), path.join(wsDir, "planner.typ"));

      // Overlay user-crafted Typst items and dynamically generated crafted/registry.typ.
      // L7 (SETUP.md section 7): items may carry per-orientation modules
      // (<slug>.typ portrait + <slug>.landscape.typ landscape). Seeds may target
      // either orientation via a "<slug>.landscape" key. The registry dispatches
      // to landscape modules by full page dimensions when one is PRESENT after
      // copying and seeding; grandfathered single-file items fall back to the
      // portrait module in both orientations.
      if (hasCrafted) {
        const itemsDir = path.join(wsDir, "crafted", "items");
        await mkdir(itemsDir, { recursive: true });
        for (const item of craftedManifest.items) {
          const dstP = path.join(itemsDir, `${item.slug}.typ`);
          try {
            await copyFile(craftedItemFilePath(paths.craftedDir, item.slug, "portrait"), dstP);
          } catch {
            // May be provided via seedCraftedFiles below
          }
          const dstL = path.join(itemsDir, `${item.slug}.landscape.typ`);
          try {
            await copyFile(craftedItemFilePath(paths.craftedDir, item.slug, "landscape"), dstL);
          } catch {
            // Landscape module is optional (grandfathered single-file items)
          }
        }
        if (overlayOpts?.seedCraftedFiles) {
          for (const [key, content] of Object.entries(overlayOpts.seedCraftedFiles)) {
            const isLandscape = key.endsWith(".landscape");
            const slug = isLandscape ? key.slice(0, -".landscape".length) : key;
            const dst = path.join(itemsDir, isLandscape ? `${slug}.landscape.typ` : `${slug}.typ`);
            await writeFile(dst, content, "utf8");
          }
        }
        // Presence-based landscape dispatch set, computed AFTER seeding
        const landscapeSlugs = new Set<string>();
        for (const item of craftedManifest.items) {
          try {
            await stat(path.join(itemsDir, `${item.slug}.landscape.typ`));
            landscapeSlugs.add(item.slug);
          } catch {
            // no dedicated landscape module: portrait fallback
          }
        }
        await writeFile(path.join(wsDir, "crafted", "registry.typ"), generateCraftedRegistryTyp(craftedManifest, landscapeSlugs), "utf8");
      }

      // Symlink assets/ if present (fonts, etc.)
      const assetsSrc = path.join(paths.appRoot, "assets");
      try {
        await stat(assetsSrc);
        await symlink(assetsSrc, path.join(wsDir, "assets"), "dir");
      } catch {
        // optional
      }

      // Overlay user configs dir so relative config/<name>.yaml resolves cleanly
      await mkdir(path.join(wsDir, "config"), { recursive: true });
      const cfgFiles = await readdir(paths.configsDir);
      for (const f of cfgFiles) {
        if (f.endsWith(".yaml")) {
          await copyFile(path.join(paths.configsDir, f), path.join(wsDir, "config", f));
        }
      }

      // Overlay user profiles & private templates when separated from appRoot
      if (!paths.isRepoDataDir) {
        const userProfs = await readdir(paths.profilesDir);
        for (const f of userProfs) {
          if (f.endsWith(".yaml")) {
            await copyFile(path.join(paths.profilesDir, f), path.join(wsDir, "profiles", f));
          }
        }
        const userTpls = await listPrivateTemplateOverrides(paths);
        for (const rel of userTpls) {
          const dst = path.join(wsDir, rel);
          await mkdir(path.dirname(dst), { recursive: true });
          await copyFile(path.join(paths.templatesDir, rel), dst);
        }
      }
    }

    if (overlayOpts?.extraProfiles) {
      await mkdir(path.join(wsDir, "profiles"), { recursive: true });
      for (const [slug, yamlText] of Object.entries(overlayOpts.extraProfiles)) {
        if (!isValidSlug(slug)) continue;
        await writeFile(path.join(wsDir, "profiles", `${slug}.yaml`), yamlText, "utf8");
      }
    }

    if (extraConfig) {
      const dst = path.resolve(wsDir, extraConfig.relPath);
      if (!dst.startsWith(path.resolve(wsDir) + path.sep)) {
        throw new Error("Forbidden overlay config path");
      }
      await mkdir(path.dirname(dst), { recursive: true });
      await writeFile(dst, extraConfig.content, "utf8");
    }

    return await fn(wsDir);
  } finally {
    await rm(wsDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
