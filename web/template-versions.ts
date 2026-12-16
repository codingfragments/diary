// M4: Explicit Template Versioning in the user data home.
// Saves Vision-LLM-generated template revisions as versions (v1, v2, v3...) in
// <dataDir>/templates/ with side-by-side comparison, active version switcher, and rollback.

import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { atomicWriteFile, listRelFiles, type DataHomePaths } from "./data-home.ts";

export interface TemplateVersion {
  version: number; // 1, 2, 3...
  createdAt: string;
  sourceRequest: string | null;
  annotationId: string | null;
  summary: string | null;
}

export interface TemplateVersionMeta {
  templatePath: string; // e.g. "pages/day.typ"
  activeVersion: number; // 0 = built-in default
  versions: TemplateVersion[];
  updatedAt: string;
}

// Versioned template history is stored in <templatesDir>/.versions/<base>/ alongside active overrides.
// The .versions/ prefix is excluded from listPrivateTemplateOverrides so history never leaks
// into the editable overlay or the Reset UI.
const VERSIONS_DIR = ".versions";

export async function listVersionedTemplates(paths: DataHomePaths): Promise<TemplateVersionMeta[]> {
  if (paths.isRepoDataDir) return [];
  await mkdir(paths.templatesDir, { recursive: true });

  // Scan for *.versions.json metadata files directly (version .typ files live in .versions/ subdirs
  // which are excluded from listPrivateTemplateOverrides)
  const all = await listRelFiles(paths.templatesDir);
  const metas: TemplateVersionMeta[] = [];
  for (const rel of all) {
    if (!rel.endsWith(".versions.json")) continue;
    const metaPath = path.join(paths.templatesDir, rel);
    try {
      const raw = await readFile(metaPath, "utf8");
      const meta = JSON.parse(raw) as TemplateVersionMeta;
      if (meta?.templatePath && Array.isArray(meta.versions)) {
        metas.push(meta);
      }
    } catch {
      // skip malformed metadata
    }
  }
  // Sort by template path for deterministic UI ordering
  metas.sort((a, b) => a.templatePath.localeCompare(b.templatePath));
  return metas;
}

export async function loadVersionMeta(paths: DataHomePaths, templateRel: string): Promise<TemplateVersionMeta | null> {
  if (paths.isRepoDataDir) return null;
  const norm = templateRel.replace(/^\/+/, "");
  const dir = path.dirname(norm);
  const base = path.basename(norm).replace(/\.v\d{2,3}\.typ$/, "").replace(/\.typ$/, "");
  const metaPath = path.join(paths.templatesDir, dir, `${base}.versions.json`);
  try {
    const raw = await readFile(metaPath, "utf8");
    return JSON.parse(raw) as TemplateVersionMeta;
  } catch {
    return null;
  }
}

async function saveVersionMeta(paths: DataHomePaths, meta: TemplateVersionMeta): Promise<void> {
  const norm = meta.templatePath.replace(/^\/+/, "");
  const dir = path.dirname(norm);
  const base = path.basename(norm).replace(/\.typ$/, "");
  const metaPath = path.join(paths.templatesDir, dir, `${base}.versions.json`);
  meta.updatedAt = new Date().toISOString();
  await atomicWriteFile(metaPath, JSON.stringify(meta, null, 2));
}

// Save a NEW version of a template (the content being the LLM-generated revision)
// and returns the updated metadata. Version numbers start at 1 and increment.
export async function saveTemplateVersion(
  paths: DataHomePaths,
  templateRel: string,
  content: string,
  sourceRequest: string | null,
  annotationId: string | null,
  summary: string | null,
): Promise<TemplateVersionMeta> {
  if (paths.isRepoDataDir) throw new Error("Template versioning requires a separated user data home (--data-dir)");
  const norm = templateRel.replace(/^\/+/, "");
  const dir = path.dirname(norm);
  const base = path.basename(norm).replace(/\.typ$/, "");

  let meta = await loadVersionMeta(paths, norm);
  const now = new Date().toISOString();
  if (!meta) {
    meta = {
      templatePath: norm,
      activeVersion: 0,
      versions: [],
      updatedAt: now,
    };
  }

  const nextVersion = meta.versions.length + 1;
  const versionFile = `${base}.v${String(nextVersion).padStart(2, "0")}.typ`;
  // Store history inside .versions/ subdirectory (excluded from listPrivateTemplateOverrides)
  const versionPath = path.join(paths.templatesDir, dir, VERSIONS_DIR, versionFile);
  await mkdir(path.dirname(versionPath), { recursive: true });
  await atomicWriteFile(versionPath, content);

  meta.versions.push({
    version: nextVersion,
    createdAt: now,
    sourceRequest,
    annotationId,
    summary,
  });
  await saveVersionMeta(paths, meta);
  return meta;
}

// Switch the ACTIVE version of a template (0 = built-in default, N = version N).
// Copies the selected version's content to the canonical template path (or removes it for 0).
export async function switchTemplateVersion(
  paths: DataHomePaths,
  templateRel: string,
  version: number,
): Promise<TemplateVersionMeta> {
  const meta = await loadVersionMeta(paths, templateRel);
  if (!meta) throw new Error(`No version metadata for '${templateRel}'`);
  if (version !== 0 && !meta.versions.some((v) => v.version === version)) {
    throw new Error(`Version ${version} does not exist for '${templateRel}' (available: 0 (default), ${meta.versions.map((v) => v.version).join(", ")})`);
  }

  const norm = templateRel.replace(/^\/+/, "");
  const activePath = path.join(paths.templatesDir, norm);

  if (version === 0) {
    // Remove the private override to restore the built-in default
    await rm(activePath, { force: true }).catch(() => undefined);
  } else {
    const dir = path.dirname(norm);
    const base = path.basename(norm).replace(/\.typ$/, "");
    const versionFile = `${base}.v${String(version).padStart(2, "0")}.typ`;
    const versionPath = path.join(paths.templatesDir, dir, VERSIONS_DIR, versionFile);
    const content = await readFile(versionPath, "utf8");
    await mkdir(path.dirname(activePath), { recursive: true });
    await atomicWriteFile(activePath, content);
  }

  meta.activeVersion = version;
  await saveVersionMeta(paths, meta);
  return meta;
}

// Read the content of a specific version (0 = built-in from appRoot)
export async function readTemplateVersionContent(
  paths: DataHomePaths,
  templateRel: string,
  version: number,
): Promise<string> {
  const norm = templateRel.replace(/^\/+/, "");
  if (version === 0) {
    return readFile(path.join(paths.appRoot, norm), "utf8");
  }
  const meta = await loadVersionMeta(paths, norm);
  if (!meta || !meta.versions.some((v) => v.version === version)) {
    throw new Error(`Version ${version} not found for '${templateRel}'`);
  }
  const dir = path.dirname(norm);
  const base = path.basename(norm).replace(/\.typ$/, "");
  const versionPath = path.join(paths.templatesDir, dir, VERSIONS_DIR, `${base}.v${String(version).padStart(2, "0")}.typ`);
  return readFile(versionPath, "utf8");
}

// Render a two-column side-by-side comparison of two versions as plain text for the LLM prompt
export function compareTemplateVersions(
  templateRel: string,
  leftVersion: number,
  leftContent: string,
  rightVersion: number,
  rightContent: string,
): string {
  const label = (v: number) => (v === 0 ? "built-in default" : `v${v}`);
  return [
    `Template: ${templateRel}`,
    `LEFT (${label(leftVersion)}):`,
    "```typst",
    leftContent,
    "```",
    "",
    `RIGHT (${label(rightVersion)}):`,
    "```typst",
    rightContent,
    "```",
  ].join("\n");
}
