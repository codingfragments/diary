// Diary 2027 Studio — Local Bun web server for interactive config, page picking,
// live Typst preview, iterative LLM page studio, feedback tracking, and PDF downloads.
// Binds strictly to 127.0.0.1.

import { mkdir, readdir, readFile, rename, rm, stat, copyFile, writeFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import {
  ALLOWED_PAGE_IDS,
  PAGE_CATALOG,
  computePageBreakdown,
  isValidSlug,
  normalizeConfig,
  validateConfig,
  validateProfile,
  type PlannerConfig,
} from "./config-utils.ts";

const SAFE_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const SAFE_FILE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const VALID_PROFILES = new Set(["manta", "rmpro"]);
const VALID_CATEGORIES = new Set(["layout", "navigation", "device", "feature", "bug", "general"]);
const VALID_DEVICES = new Set(["manta", "rmpro", "nomad", "all"]);
const VALID_PRIORITIES = new Set(["low", "normal", "high"]);

export interface FeedbackItem {
  id: string;
  createdAt: string;
  updatedAt: string;
  category: string;
  device: string;
  pageRef: string;
  priority: string;
  status: "open" | "resolved";
  title: string;
  details: string;
}

export interface LlmIteration {
  iter: number;
  timestamp: string;
  prompt: string;
  exitCode: number;
  compileOk: boolean;
  output: string;
  diffStat: string;
  afterPreviewUrl: string | null;
}

export interface PageRequest {
  id: string;
  createdAt: string;
  updatedAt: string;
  kind: "change" | "new_page";
  targetPage: string;
  title: string;
  prompt: string;
  profile: "manta" | "rmpro";
  status: "draft" | "running" | "preview_ready" | "applied" | "reverted" | "failed";
  beforePreviewUrl: string | null;
  iterations: LlmIteration[];
}

export interface BuildArtifact {
  filename: string;
  label: string;
  sizeBytes: number;
  url: string;
  kind: "pdf" | "json" | "png";
}

export interface BuildRecord {
  id: string;
  createdAt: string;
  mode: "full" | "sampler";
  profiles: string[];
  pageCount: number;
  parityOk: boolean;
  linkCounts: Record<string, number>;
  durationMs: number;
  artifacts: BuildArtifact[];
  log: string;
}

interface RequestSnapshot {
  trackedRoots: string[];
  beforeHashes: Record<string, string>; // relPath -> sha256
  touchedFiles: string[];               // files created or modified by this request
  afterHashes: Record<string, string>;  // relPath -> sha256 after last iteration of this request
}

async function runCmd(
  argv: string[],
  cwd: string,
  timeoutMs = 180_000,
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn(argv, {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try {
      proc.kill();
    } catch {
      // ignore
    }
  }, timeoutMs);

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  clearTimeout(timer);
  return {
    exitCode: timedOut ? 124 : exitCode,
    stdout,
    stderr: timedOut ? `${stderr}\nCommand timed out after ${timeoutMs}ms` : stderr,
  };
}

async function atomicWrite(filePath: string, content: string): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  await writeFile(tmp, content, "utf8");
  await rename(tmp, filePath);
}

// Strict JSON reader: returns fallback ONLY on ENOENT, throws on malformed JSON or I/O errors.
async function readJsonStore<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch (err: any) {
    if (err && err.code === "ENOENT") return fallback;
    throw new Error(`Failed reading JSON store ${path.basename(filePath)}: ${err?.message ?? err}`);
  }
}

async function sha256File(filePath: string): Promise<string | null> {
  try {
    const data = await readFile(filePath);
    return crypto.createHash("sha256").update(data).digest("hex");
  } catch (err: any) {
    if (err && err.code === "ENOENT") return null;
    throw err;
  }
}

async function countPdfLinks(pdfPath: string): Promise<number> {
  const buf = await readFile(pdfPath);
  const text = buf.toString("latin1");
  const matches = text.match(/\/Subtype\s*\/Link/g);
  return matches ? matches.length : 0;
}

function jsonRes(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function mimeFor(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".html") return "text/html; charset=utf-8";
  if (ext === ".css") return "text/css; charset=utf-8";
  if (ext === ".js") return "application/javascript; charset=utf-8";
  if (ext === ".json") return "application/json; charset=utf-8";
  if (ext === ".png") return "image/png";
  if (ext === ".pdf") return "application/pdf";
  if (ext === ".svg") return "image/svg+xml";
  return "application/octet-stream";
}

async function listRelativeFiles(dir: string, base = ""): Promise<string[]> {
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
      out.push(...(await listRelativeFiles(full, rel)));
    } else if (e.isFile()) {
      out.push(rel);
    }
  }
  return out;
}

// Per-key async promise queue for serializing JSON read-modify-write stores without losing updates.
function createKeyedMutex() {
  const chains = new Map<string, Promise<unknown>>();
  return async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = chains.get(key) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((res) => {
      release = res;
    });
    const combined = prev.then(() => next);
    chains.set(key, combined);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (chains.get(key) === combined) chains.delete(key);
    }
  };
}

export function createApp(repoRoot: string) {
  const publicDir = path.resolve(repoRoot, "web", "public");
  const studioDir = path.resolve(repoRoot, "studio");
  const tmpDir = path.join(studioDir, "tmp");
  const buildsDir = path.join(studioDir, "builds");
  const previewsDir = path.join(studioDir, "previews");
  const backupsDir = path.join(studioDir, "backups");
  const feedbackPath = path.join(studioDir, "feedback.json");
  const requestsPath = path.join(studioDir, "requests.json");
  const configPath = path.join(repoRoot, "config", "2027.yaml");

  const withStoreLock = createKeyedMutex();

  // Synchronous non-reentrant workspace locks (acquired before any await, released in finally).
  let workspaceBusy = false; // covers LLM runs, reverts, config/profile writes
  let buildBusy = false;

  async function ensureStudioDirs() {
    await Promise.all([
      mkdir(tmpDir, { recursive: true }),
      mkdir(buildsDir, { recursive: true }),
      mkdir(previewsDir, { recursive: true }),
      mkdir(backupsDir, { recursive: true }),
    ]);
  }

  async function loadConfig(): Promise<PlannerConfig> {
    const raw = await readFile(configPath, "utf8");
    return normalizeConfig(Bun.YAML.parse(raw));
  }

  async function loadProfile(name: string): Promise<Record<string, unknown>> {
    const p = path.join(repoRoot, "profiles", `${name}.yaml`);
    const raw = await readFile(p, "utf8");
    return Bun.YAML.parse(raw) as Record<string, unknown>;
  }

  async function listBuilds(): Promise<BuildRecord[]> {
    await ensureStudioDirs();
    const dirs = await readdir(buildsDir, { withFileTypes: true });
    const records: BuildRecord[] = [];
    for (const d of dirs) {
      if (!d.isDirectory()) continue;
      try {
        const meta = await readJsonStore<BuildRecord | null>(path.join(buildsDir, d.name, "meta.json"), null);
        if (meta) records.push(meta);
      } catch {
        // skip corrupted partial build dir
      }
    }
    records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return records.slice(0, 20);
  }

  function isValidPageType(pageType: string, cfg: PlannerConfig): boolean {
    if (ALLOWED_PAGE_IDS.has(pageType)) return true;
    if (pageType.startsWith("custom:")) {
      const slug = pageType.slice(7);
      if (!isValidSlug(slug)) return false;
      return cfg.options.custom_pages.some((c) => c.slug === slug && c.enabled !== false);
    }
    return false;
  }

  async function renderSinglePagePng(
    profile: string,
    pageType: string,
    cfgOverride?: PlannerConfig,
  ): Promise<{ ok: true; pngBytes: Uint8Array } | { ok: false; error: string }> {
    await ensureStudioDirs();
    const token = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    const pdfOut = path.join(tmpDir, `prev-${token}.pdf`);
    const pngPrefix = path.join(tmpDir, `prev-${token}`);
    let cfgArg = "config/2027.yaml";
    let tmpCfgPath: string | null = null;

    try {
      if (cfgOverride) {
        tmpCfgPath = path.join(tmpDir, `cfg-${token}.yaml`);
        await writeFile(tmpCfgPath, Bun.YAML.stringify(cfgOverride, null, 2), "utf8");
        cfgArg = path.relative(repoRoot, tmpCfgPath);
      }

      const comp = await runCmd(
        [
          "typst",
          "compile",
          "--input",
          `profile=${profile}`,
          "--input",
          `config=${cfgArg}`,
          "--input",
          "mode=page",
          "--input",
          `page_type=${pageType}`,
          "planner.typ",
          pdfOut,
        ],
        repoRoot,
        60_000,
      );
      if (comp.exitCode !== 0) {
        return { ok: false, error: comp.stderr || comp.stdout || "Typst compile failed" };
      }

      const ppm = await runCmd(["pdftoppm", "-r", "140", "-singlefile", "-png", pdfOut, pngPrefix], repoRoot, 30_000);
      if (ppm.exitCode !== 0) {
        return { ok: false, error: ppm.stderr || "pdftoppm failed" };
      }
      const pngBytes = new Uint8Array(await readFile(`${pngPrefix}.png`));
      return { ok: true, pngBytes };
    } finally {
      await Promise.all([
        rm(pdfOut, { force: true }),
        rm(`${pngPrefix}.png`, { force: true }),
        tmpCfgPath ? rm(tmpCfgPath, { force: true }) : Promise.resolve(),
      ]);
    }
  }

  async function scanWorkspaceHashes(trackedRoots: string[], singleFiles: string[]): Promise<Record<string, string>> {
    const files: string[] = [...singleFiles];
    for (const r of trackedRoots) {
      const sub = await listRelativeFiles(path.join(repoRoot, r));
      for (const rel of sub) files.push(`${r}/${rel}`);
    }
    const hashes: Record<string, string> = {};
    for (const rel of files) {
      const h = await sha256File(path.join(repoRoot, rel));
      if (h) hashes[rel] = h;
    }
    return hashes;
  }

  // Capture per-iteration pre-run workspace hashes and back up any newly-seen pre-iteration files
  // so only files actually changed DURING this iteration are attributed to this request.
  async function capturePreIterationState(reqId: string): Promise<{ snap: RequestSnapshot; iterPreHashes: Record<string, string> }> {
    const dest = path.join(backupsDir, reqId);
    const snapPath = path.join(dest, "snapshot.json");
    const trackedRoots = ["pages", "lib", "profiles"];
    const singleFiles = ["config/2027.yaml", "planner.typ"];
    const iterPreHashes = await scanWorkspaceHashes(trackedRoots, singleFiles);

    const existing = await readJsonStore<RequestSnapshot | null>(snapPath, null);
    if (!existing) {
      await mkdir(dest, { recursive: true });
      const snap: RequestSnapshot = {
        trackedRoots,
        beforeHashes: {},
        touchedFiles: [],
        afterHashes: {},
      };
      await atomicWrite(snapPath, JSON.stringify(snap, null, 2));
      return { snap, iterPreHashes };
    }
    return { snap: existing, iterPreHashes };
  }

  // Record ONLY files that changed between iterPreHashes and post-run hashes.
  // For each newly-touched file, back up its pre-iteration content (from iterPreCopies) so revert restores it cleanly
  // without ever absorbing unrelated user edits made between iterations.
  async function recordPostIterationChanges(
    reqId: string,
    snap: RequestSnapshot,
    iterPreHashes: Record<string, string>,
    iterPreBackupDir: string,
  ): Promise<RequestSnapshot> {
    const dest = path.join(backupsDir, reqId);
    const singleFiles = ["config/2027.yaml", "planner.typ"];
    const postHashes = await scanWorkspaceHashes(snap.trackedRoots, singleFiles);
    const touched = new Set<string>(snap.touchedFiles);
    const allKeys = new Set([...Object.keys(iterPreHashes), ...Object.keys(postHashes)]);

    for (const rel of allKeys) {
      if (iterPreHashes[rel] !== postHashes[rel]) {
        if (!touched.has(rel)) {
          touched.add(rel);
          if (rel in iterPreHashes) {
            snap.beforeHashes[rel] = iterPreHashes[rel]!;
            const srcBak = path.join(iterPreBackupDir, rel);
            const dstBak = path.join(dest, "files", rel);
            await mkdir(path.dirname(dstBak), { recursive: true });
            await copyFile(srcBak, dstBak);
          }
        }
        if (rel in postHashes) {
          snap.afterHashes[rel] = postHashes[rel]!;
        } else {
          delete snap.afterHashes[rel];
        }
      }
    }
    snap.touchedFiles = [...touched].sort();
    await atomicWrite(path.join(dest, "snapshot.json"), JSON.stringify(snap, null, 2));
    return snap;
  }

  // Safe scoped revert: only restores files touched by this request, and refuses (409) if any touched
  // file was modified externally since this request's last iteration.
  async function revertRequestSnapshot(
    reqId: string,
  ): Promise<{ ok: true; restoredFiles: string[] } | { ok: false; status: number; error: string; conflicts?: string[] }> {
    const dest = path.join(backupsDir, reqId);
    const snap = await readJsonStore<RequestSnapshot | null>(path.join(dest, "snapshot.json"), null);
    if (!snap) return { ok: false, status: 404, error: "No backup snapshot found for this request" };

    const conflicts: string[] = [];
    for (const rel of snap.touchedFiles) {
      const curHash = await sha256File(path.join(repoRoot, rel));
      const expectedAfter = snap.afterHashes[rel] ?? null;
      if (curHash !== expectedAfter) {
        conflicts.push(rel);
      }
    }
    if (conflicts.length > 0) {
      return {
        ok: false,
        status: 409,
        error: `Refusing revert: files were modified after this request (${conflicts.join(", ")})`,
        conflicts,
      };
    }

    for (const rel of snap.touchedFiles) {
      const target = path.join(repoRoot, rel);
      if (rel in snap.beforeHashes) {
        const bak = path.join(dest, "files", rel);
        await mkdir(path.dirname(target), { recursive: true });
        await copyFile(bak, target);
      } else {
        await rm(target, { force: true });
      }
    }
    return { ok: true, restoredFiles: snap.touchedFiles };
  }

  async function handleRequest(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const pathname = url.pathname;

    try {
      // ---------- API: STATE ----------
      if (req.method === "GET" && pathname === "/api/state") {
        await ensureStudioDirs();
        const [config, manta, rmpro, builds, requests, feedback] = await Promise.all([
          loadConfig(),
          loadProfile("manta"),
          loadProfile("rmpro"),
          listBuilds(),
          readJsonStore<PageRequest[]>(requestsPath, []),
          readJsonStore<FeedbackItem[]>(feedbackPath, []),
        ]);
        return jsonRes({
          config,
          profiles: { manta, rmpro },
          breakdown: computePageBreakdown(config),
          pageCatalog: PAGE_CATALOG,
          builds,
          requests,
          feedback,
          locks: { buildBusy, llmBusy: workspaceBusy },
        });
      }

      // ---------- API: BUILDS LIST ----------
      if (req.method === "GET" && pathname === "/api/builds") {
        return jsonRes({ builds: await listBuilds() });
      }

      // ---------- API: SAVE CONFIG ----------
      if (req.method === "PUT" && pathname === "/api/config") {
        if (workspaceBusy || buildBusy) return jsonRes({ error: "Workspace or build is busy" }, 409);
        workspaceBusy = true;
        try {
          const body = await req.json();
          const check = validateConfig(body);
          if (!check.ok) return jsonRes({ error: "Invalid configuration", errors: check.errors }, 400);
          const yamlOut = `# Diary 2027 configuration (managed via Diary Studio or edited by hand)\n${Bun.YAML.stringify(check.config, null, 2)}\n`;
          await atomicWrite(configPath, yamlOut);
          return jsonRes({
            ok: true,
            config: check.config,
            breakdown: computePageBreakdown(check.config),
          });
        } finally {
          workspaceBusy = false;
        }
      }

      // ---------- API: SAVE PROFILE ----------
      const profMatch = pathname.match(/^\/api\/profiles\/([a-z]+)$/);
      if (req.method === "PUT" && profMatch) {
        const name = profMatch[1]!;
        if (!VALID_PROFILES.has(name)) return jsonRes({ error: "Unknown profile" }, 404);
        if (workspaceBusy || buildBusy) return jsonRes({ error: "Workspace or build is busy" }, 409);
        workspaceBusy = true;
        try {
          const body = await req.json();
          const check = validateProfile(body);
          if (!check.ok) return jsonRes({ error: "Invalid profile", errors: check.errors }, 400);
          if (check.profile.name !== name) {
            return jsonRes({ error: "Profile name mismatch" }, 400);
          }
          const yamlOut = `# ${check.profile.device} profile (managed via Diary Studio)\n${Bun.YAML.stringify(check.profile, null, 2)}\n`;
          await atomicWrite(path.join(repoRoot, "profiles", `${name}.yaml`), yamlOut);
          return jsonRes({ ok: true, profile: check.profile });
        } finally {
          workspaceBusy = false;
        }
      }

      // ---------- API: LIVE SINGLE-PAGE PREVIEW ----------
      if (req.method === "POST" && pathname === "/api/preview") {
        const body = (await req.json()) as { profile?: string; pageType?: string; config?: unknown };
        const profile = body.profile ?? "rmpro";
        const pageType = body.pageType ?? "day-weekday";
        if (!VALID_PROFILES.has(profile)) return jsonRes({ error: "Invalid profile" }, 400);

        let cfgToUse: PlannerConfig;
        let cfgOverride: PlannerConfig | undefined;
        if (body.config !== undefined) {
          const check = validateConfig(body.config);
          if (!check.ok) return jsonRes({ error: "Invalid config for preview", errors: check.errors }, 400);
          cfgToUse = check.config;
          cfgOverride = check.config;
        } else {
          cfgToUse = await loadConfig();
        }

        if (!isValidPageType(pageType, cfgToUse)) {
          return jsonRes({ error: `Invalid pageType: ${pageType}` }, 400);
        }

        const rendered = await renderSinglePagePng(profile, pageType, cfgOverride);
        if (!rendered.ok) return jsonRes({ error: rendered.error }, 500);
        return new Response(rendered.pngBytes, {
          status: 200,
          headers: {
            "Content-Type": "image/png",
            "Cache-Control": "no-store",
          },
        });
      }

      // ---------- API: BUILD & DOWNLOAD PDFs ----------
      if (req.method === "POST" && pathname === "/api/build") {
        if (buildBusy || workspaceBusy) {
          return jsonRes({ error: "Another build or workspace edit is already running" }, 409);
        }
        // Acquire synchronously before any await
        buildBusy = true;
        try {
          const body = (await req.json()) as {
            mode?: "full" | "sampler";
            profiles?: string[];
            config?: unknown;
          };
          const mode = body.mode === "sampler" ? "sampler" : "full";
          const requestedProfiles = Array.isArray(body.profiles) && body.profiles.length > 0 ? body.profiles : ["manta", "rmpro"];
          const profiles = [...new Set(requestedProfiles)].filter((p) => VALID_PROFILES.has(p));
          if (profiles.length === 0) return jsonRes({ error: "Select at least one valid profile (manta, rmpro)" }, 400);

          let cfgToUse: PlannerConfig;
          if (body.config !== undefined) {
            const check = validateConfig(body.config);
            if (!check.ok) return jsonRes({ error: "Invalid config", errors: check.errors }, 400);
            cfgToUse = check.config;
          } else {
            cfgToUse = await loadConfig();
          }

          const started = Date.now();
          await ensureStudioDirs();
          const buildId = `b-${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}-${crypto.randomBytes(2).toString("hex")}`;
          const bdir = path.join(buildsDir, buildId);
          await mkdir(bdir, { recursive: true });
          const buildCfgPath = path.join(bdir, "config.yaml");
          await writeFile(buildCfgPath, Bun.YAML.stringify(cfgToUse, null, 2), "utf8");
          const cfgRel = path.relative(repoRoot, buildCfgPath);

          const logs: string[] = [];
          const manifests: Record<string, Array<{ id: string; page: number }>> = {};
          const linkCounts: Record<string, number> = {};
          const artifacts: BuildArtifact[] = [];

          for (const prof of profiles) {
            const pdfName = `diary-${cfgToUse.year}-${mode}-${prof}.pdf`;
            const pdfPath = path.join(bdir, pdfName);
            const comp = await runCmd(
              [
                "typst",
                "compile",
                "--input",
                `profile=${prof}`,
                "--input",
                `config=${cfgRel}`,
                "--input",
                `mode=${mode}`,
                "planner.typ",
                pdfPath,
              ],
              repoRoot,
              180_000,
            );
            logs.push(`[typst compile ${prof}/${mode}] exit=${comp.exitCode}`);
            if (comp.stderr.trim()) logs.push(comp.stderr.trim());
            if (comp.exitCode !== 0) {
              return jsonRes({ error: `Typst compile failed for ${prof}`, log: logs.join("\n") }, 500);
            }

            const ev = await runCmd(
              [
                "typst",
                "eval",
                "query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))",
                "--in",
                "planner.typ",
                "--input",
                `profile=${prof}`,
                "--input",
                `config=${cfgRel}`,
                "--input",
                `mode=${mode}`,
              ],
              repoRoot,
              60_000,
            );
            if (ev.exitCode !== 0) {
              return jsonRes({ error: `Manifest extraction failed for ${prof}`, log: ev.stderr }, 500);
            }
            const parsedManifest = JSON.parse(ev.stdout) as Array<{ id: string; page: number }>;
            manifests[prof] = parsedManifest;

            const st = await stat(pdfPath);
            linkCounts[prof] = await countPdfLinks(pdfPath);
            artifacts.push({
              filename: pdfName,
              label: `${prof === "manta" ? "Supernote Manta" : "reMarkable Paper Pro"} PDF (${mode})`,
              sizeBytes: st.size,
              url: `/api/builds/${buildId}/${pdfName}`,
              kind: "pdf",
            });

            if (mode === "sampler") {
              const prevPrefix = path.join(bdir, `prev-${prof}`);
              const ppm = await runCmd(["pdftoppm", "-r", "120", "-png", pdfPath, prevPrefix], repoRoot, 60_000);
              if (ppm.exitCode === 0) {
                const prevFiles = (await readdir(bdir))
                  .filter((f) => f.startsWith(`prev-${prof}-`) && f.endsWith(".png"))
                  .sort()
                  .map((f) => path.join(bdir, f));
                if (prevFiles.length > 0) {
                  const csName = `contact-sheet-${prof}.png`;
                  const csPath = path.join(bdir, csName);
                  const mont = await runCmd(
                    ["montage", ...prevFiles, "-tile", "4x", "-geometry", "360x+10+10", "-border", "1", "-bordercolor", "#cccccc", "-background", "#f5f5f5", csPath],
                    repoRoot,
                    60_000,
                  );
                  if (mont.exitCode === 0) {
                    const csStat = await stat(csPath);
                    artifacts.push({
                      filename: csName,
                      label: `${prof === "manta" ? "Manta" : "Paper Pro"} Contact Sheet`,
                      sizeBytes: csStat.size,
                      url: `/api/builds/${buildId}/${csName}`,
                      kind: "png",
                    });
                  }
                  await Promise.all(prevFiles.map((f) => rm(f, { force: true })));
                }
              }
            }
          }

          // Enforce full manifest invariants (matching CLI): non-empty, contiguous 1..N, unique IDs, cross-profile parity, full-build count match
          const firstProf = profiles[0]!;
          const firstManifest = manifests[firstProf] ?? [];
          if (firstManifest.length === 0) {
            return jsonRes({ error: "Generated manifest is empty", log: logs.join("\n") }, 500);
          }
          const uniqueIds = new Set(firstManifest.map((x) => x.id));
          if (uniqueIds.size !== firstManifest.length) {
            return jsonRes({ error: "Duplicate page label detected in manifest", log: logs.join("\n") }, 500);
          }
          const contiguous = firstManifest.every((x, i) => x.page === i + 1);
          if (!contiguous) {
            return jsonRes({ error: "Page numbering gap or overflow detected in manifest", log: logs.join("\n") }, 500);
          }
          if (mode === "full") {
            const expectedTotal = computePageBreakdown(cfgToUse).total;
            if (firstManifest.length !== expectedTotal) {
              return jsonRes(
                { error: `Full build produced ${firstManifest.length} pages, expected ${expectedTotal}`, log: logs.join("\n") },
                500,
              );
            }
          }

          let parityOk = true;
          const firstJson = JSON.stringify(firstManifest);
          for (const prof of profiles.slice(1)) {
            if (JSON.stringify(manifests[prof]) !== firstJson) {
              parityOk = false;
              logs.push(`ERROR: Manifest parity mismatch between ${firstProf} and ${prof}!`);
            }
          }
          if (!parityOk) {
            return jsonRes({ error: "Profile manifest parity mismatch (Manta != Paper Pro)", log: logs.join("\n") }, 500);
          }

          const manifestName = "manifest.json";
          const manifestPath = path.join(bdir, manifestName);
          await writeFile(manifestPath, JSON.stringify(firstManifest, null, 2), "utf8");
          const mStat = await stat(manifestPath);
          artifacts.push({
            filename: manifestName,
            label: "Manifest JSON (label -> page#)",
            sizeBytes: mStat.size,
            url: `/api/builds/${buildId}/${manifestName}`,
            kind: "json",
          });

          const record: BuildRecord = {
            id: buildId,
            createdAt: new Date().toISOString(),
            mode,
            profiles,
            pageCount: firstManifest.length,
            parityOk,
            linkCounts,
            durationMs: Date.now() - started,
            artifacts,
            log: logs.join("\n"),
          };
          await atomicWrite(path.join(bdir, "meta.json"), JSON.stringify(record, null, 2));
          return jsonRes({ ok: true, build: record });
        } finally {
          buildBusy = false;
        }
      }

      // ---------- API: STREAM BUILD ARTIFACT DOWNLOAD ----------
      const dlMatch = pathname.match(/^\/api\/builds\/([^/]+)\/([^/]+)$/);
      if (req.method === "GET" && dlMatch) {
        const buildId = dlMatch[1]!;
        const filename = dlMatch[2]!;
        if (!SAFE_ID_RE.test(buildId) || !SAFE_FILE_RE.test(filename)) {
          return jsonRes({ error: "Invalid artifact identifier" }, 400);
        }
        const target = path.resolve(buildsDir, buildId, filename);
        if (!target.startsWith(path.resolve(buildsDir, buildId) + path.sep)) {
          return jsonRes({ error: "Forbidden" }, 403);
        }
        const file = Bun.file(target);
        if (!(await file.exists())) {
          return jsonRes({ error: "Artifact not found" }, 404);
        }
        const headers: Record<string, string> = {
          "Content-Type": mimeFor(target),
          "Cache-Control": "no-store",
        };
        if (filename.endsWith(".pdf") || filename.endsWith(".json")) {
          headers["Content-Disposition"] = `attachment; filename="${filename}"`;
        }
        return new Response(file, { status: 200, headers });
      }

      // ---------- API: LLM PAGE REQUESTS ----------
      if (req.method === "GET" && pathname === "/api/requests") {
        const list = await readJsonStore<PageRequest[]>(requestsPath, []);
        return jsonRes({ requests: list });
      }

      if (req.method === "POST" && pathname === "/api/requests") {
        await ensureStudioDirs();
        const body = (await req.json()) as Partial<PageRequest>;
        const kind = body.kind === "new_page" ? "new_page" : "change";
        const targetPage = String(body.targetPage ?? "day-weekday").trim();
        const title = String(body.title ?? "").trim();
        const prompt = String(body.prompt ?? "").trim();
        const profile = body.profile === "manta" ? "manta" : "rmpro";

        if (!title || !prompt) {
          return jsonRes({ error: "title and prompt are required" }, 400);
        }
        const cfg = await loadConfig();
        if (kind === "change" && !isValidPageType(targetPage, cfg)) {
          return jsonRes({ error: `Unknown targetPage '${targetPage}'` }, 400);
        }
        if (kind === "new_page" && !isValidSlug(targetPage.replace(/^custom:/, ""))) {
          return jsonRes({ error: "For new_page, targetPage must be a valid slug (a-z, 0-9, -)" }, 400);
        }

        const item = await withStoreLock(requestsPath, async () => {
          const list = await readJsonStore<PageRequest[]>(requestsPath, []);
          const now = new Date().toISOString();
          const created: PageRequest = {
            id: `req-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`,
            createdAt: now,
            updatedAt: now,
            kind,
            targetPage,
            title: title.slice(0, 120),
            prompt: prompt.slice(0, 4000),
            profile,
            status: "draft",
            beforePreviewUrl: null,
            iterations: [],
          };
          list.unshift(created);
          await atomicWrite(requestsPath, JSON.stringify(list, null, 2));
          return created;
        });
        return jsonRes({ ok: true, request: item }, 201);
      }

      // Run one iterative LLM edit + compile + before/after preview cycle
      const runMatch = pathname.match(/^\/api\/requests\/([^/]+)\/run$/);
      if (req.method === "POST" && runMatch) {
        const reqId = runMatch[1]!;
        if (!SAFE_ID_RE.test(reqId)) return jsonRes({ error: "Invalid request id" }, 400);
        if (workspaceBusy || buildBusy) {
          return jsonRes({ error: "Workspace or build is already busy" }, 409);
        }
        // Acquire synchronously before any await
        workspaceBusy = true;
        try {
          const body = (await req.json().catch(() => ({}))) as { followupPrompt?: string };
          let prevStatus: PageRequest["status"] = "draft";
          const currentReq = await withStoreLock(requestsPath, async () => {
            const list = await readJsonStore<PageRequest[]>(requestsPath, []);
            const found = list.find((r) => r.id === reqId);
            if (!found) return null;
            prevStatus = found.status;
            found.status = "running";
            found.updatedAt = new Date().toISOString();
            await atomicWrite(requestsPath, JSON.stringify(list, null, 2));
            return structuredClone(found);
          });
          if (!currentReq) return jsonRes({ error: "Request not found" }, 404);

          const iterPrompt = (body.followupPrompt ?? "").trim() || currentReq.prompt;
          await ensureStudioDirs();
          const { snap, iterPreHashes } = await capturePreIterationState(currentReq.id);

          // Reject follow-up iteration if any file previously touched by this request was modified externally
          const preConflicts: string[] = [];
          for (const rel of snap.touchedFiles) {
            const curH = iterPreHashes[rel] ?? null;
            const prevAfter = snap.afterHashes[rel] ?? null;
            if (curH !== prevAfter) preConflicts.push(rel);
          }
          if (preConflicts.length > 0) {
            await withStoreLock(requestsPath, async () => {
              const list = await readJsonStore<PageRequest[]>(requestsPath, []);
              const target = list.find((r) => r.id === reqId);
              if (target) {
                target.status = prevStatus;
                target.updatedAt = new Date().toISOString();
                await atomicWrite(requestsPath, JSON.stringify(list, null, 2));
              }
            });
            return jsonRes(
              {
                error: `Refusing follow-up run: previously touched file(s) changed externally (${preConflicts.join(", ")})`,
                conflicts: preConflicts,
              },
              409,
            );
          }

          const iterPreBackupDir = path.join(tmpDir, `pre-${currentReq.id}-${Date.now()}`);
          try {
            await mkdir(iterPreBackupDir, { recursive: true });
            for (const rel of Object.keys(iterPreHashes)) {
              const dst = path.join(iterPreBackupDir, rel);
              await mkdir(path.dirname(dst), { recursive: true });
              await copyFile(path.join(repoRoot, rel), dst);
            }

            let beforePreviewUrl = currentReq.beforePreviewUrl;
            const cfgBefore = await loadConfig();
            if (!beforePreviewUrl && currentReq.kind === "change" && isValidPageType(currentReq.targetPage, cfgBefore)) {
              const beforePng = await renderSinglePagePng(currentReq.profile, currentReq.targetPage);
              if (beforePng.ok) {
                const beforeName = `${currentReq.id}-before.png`;
                await writeFile(path.join(previewsDir, beforeName), beforePng.pngBytes);
                beforePreviewUrl = `/api/previews/${beforeName}`;
              }
            }

            const pageMeta = PAGE_CATALOG.find((p) => p.id === currentReq.targetPage);
            const scopedPrompt = [
              "You are editing the Diary 2027 Typst planner inside this repository.",
              "Strict invariants from AGENTS.md and docs/SETUP.md:",
              "- Page size is 460.8 x 614.4 pt (portrait 3:4). Identical page order across manta and rmpro profiles.",
              "- Fonts: Poppins and Noto Sans Mono only. Never Inter, Roboto, or Arial.",
              "- Tap targets >= 20 pt (7 mm); keep left 40-42.5 pt, top-right 15x15 mm, and bottom 30 pt clear of tap targets.",
              "- Links must always use semantic Typst labels from lib/nav.typ, never page numbers.",
              "- Do NOT run git commit, git push, or modify web/ files. Only edit Typst templates (pages/, lib/, planner.typ) or config/2027.yaml.",
              "",
              `Request kind: ${currentReq.kind}`,
              `Target page: ${currentReq.targetPage}${pageMeta ? ` (${pageMeta.file})` : ""}`,
              `Title: ${currentReq.title}`,
              `User instruction (iteration ${currentReq.iterations.length + 1}):`,
              iterPrompt,
              "",
              "After making the edit, compile `typst compile --input profile=rmpro --input mode=sampler planner.typ out/studio-check.pdf` to verify zero errors and summarize what you changed concisely.",
            ].join("\n");

            const llmRes = await runCmd(["pi", "-p", scopedPrompt], repoRoot, 180_000);
            await recordPostIterationChanges(currentReq.id, snap, iterPreHashes, iterPreBackupDir);

            const compCheck = await runCmd(
              ["typst", "compile", "--input", `profile=${currentReq.profile}`, "--input", "mode=sampler", "planner.typ", path.join(tmpDir, `${currentReq.id}-verify.pdf`)],
              repoRoot,
              60_000,
            );
            await rm(path.join(tmpDir, `${currentReq.id}-verify.pdf`), { force: true });

            const diffStatRes = await runCmd(["git", "diff", "--stat", "pages", "lib", "config", "planner.typ"], repoRoot, 15_000);

            const iterNum = currentReq.iterations.length + 1;
            let afterPreviewUrl: string | null = null;
            let previewRendered = false;
            const cfgAfter = await loadConfig().catch(() => cfgBefore);

            // For new_page requests, require the exact custom:<slug> target (never silently fall back to an existing catalog page)
            const targetToRender =
              currentReq.kind === "new_page"
                ? (() => {
                    const exact = currentReq.targetPage.startsWith("custom:")
                      ? currentReq.targetPage
                      : `custom:${currentReq.targetPage}`;
                    return isValidPageType(exact, cfgAfter) ? exact : null;
                  })()
                : isValidPageType(currentReq.targetPage, cfgAfter)
                  ? currentReq.targetPage
                  : null;

            if (compCheck.exitCode === 0 && targetToRender) {
              const afterPng = await renderSinglePagePng(currentReq.profile, targetToRender);
              if (afterPng.ok) {
                const afterName = `${currentReq.id}-iter${iterNum}.png`;
                await writeFile(path.join(previewsDir, afterName), afterPng.pngBytes);
                afterPreviewUrl = `/api/previews/${afterName}`;
                previewRendered = true;
              }
            }

            const iteration: LlmIteration = {
              iter: iterNum,
              timestamp: new Date().toISOString(),
              prompt: iterPrompt,
              exitCode: llmRes.exitCode,
              compileOk: compCheck.exitCode === 0,
              output: (llmRes.stdout || llmRes.stderr || "(no output)").slice(0, 6000),
              diffStat: diffStatRes.stdout.trim() || "(no tracked file changes)",
              afterPreviewUrl,
            };

            const updated = await withStoreLock(requestsPath, async () => {
              const list = await readJsonStore<PageRequest[]>(requestsPath, []);
              const target = list.find((r) => r.id === reqId);
              if (!target) return null;
              target.beforePreviewUrl = beforePreviewUrl;
              target.iterations.push(iteration);
              target.status = llmRes.exitCode === 0 && compCheck.exitCode === 0 && previewRendered ? "preview_ready" : "failed";
              target.updatedAt = new Date().toISOString();
              await atomicWrite(requestsPath, JSON.stringify(list, null, 2));
              return target;
            });
            return jsonRes({ ok: true, request: updated });
          } finally {
            await rm(iterPreBackupDir, { recursive: true, force: true });
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          await withStoreLock(requestsPath, async () => {
            const list = await readJsonStore<PageRequest[]>(requestsPath, []);
            const target = list.find((r) => r.id === reqId);
            if (target) {
              target.status = "failed";
              target.updatedAt = new Date().toISOString();
              target.iterations.push({
                iter: target.iterations.length + 1,
                timestamp: target.updatedAt,
                prompt: target.prompt,
                exitCode: 1,
                compileOk: false,
                output: `Run error: ${msg}`,
                diffStat: "",
                afterPreviewUrl: null,
              });
              await atomicWrite(requestsPath, JSON.stringify(list, null, 2));
            }
          }).catch(() => undefined);
          return jsonRes({ error: msg }, 500);
        } finally {
          workspaceBusy = false;
        }
      }

      const acceptMatch = pathname.match(/^\/api\/requests\/([^/]+)\/accept$/);
      if (req.method === "POST" && acceptMatch) {
        const reqId = acceptMatch[1]!;
        if (!SAFE_ID_RE.test(reqId)) return jsonRes({ error: "Invalid request id" }, 400);
        const updated = await withStoreLock(requestsPath, async () => {
          const list = await readJsonStore<PageRequest[]>(requestsPath, []);
          const item = list.find((r) => r.id === reqId);
          if (!item) return null;
          item.status = "applied";
          item.updatedAt = new Date().toISOString();
          await atomicWrite(requestsPath, JSON.stringify(list, null, 2));
          return item;
        });
        if (!updated) return jsonRes({ error: "Request not found" }, 404);
        return jsonRes({ ok: true, request: updated });
      }

      const revertMatch = pathname.match(/^\/api\/requests\/([^/]+)\/revert$/);
      if (req.method === "POST" && revertMatch) {
        const reqId = revertMatch[1]!;
        if (!SAFE_ID_RE.test(reqId)) return jsonRes({ error: "Invalid request id" }, 400);
        if (workspaceBusy || buildBusy) return jsonRes({ error: "Workspace is busy" }, 409);
        workspaceBusy = true;
        try {
          const exists = await withStoreLock(requestsPath, async () => {
            const list = await readJsonStore<PageRequest[]>(requestsPath, []);
            return list.some((r) => r.id === reqId);
          });
          if (!exists) return jsonRes({ error: "Request not found" }, 404);

          const resRev = await revertRequestSnapshot(reqId);
          if (!resRev.ok) return jsonRes({ error: resRev.error, conflicts: resRev.conflicts }, resRev.status);

          const updated = await withStoreLock(requestsPath, async () => {
            const list = await readJsonStore<PageRequest[]>(requestsPath, []);
            const item = list.find((r) => r.id === reqId);
            if (!item) return null;
            item.status = "reverted";
            item.updatedAt = new Date().toISOString();
            await atomicWrite(requestsPath, JSON.stringify(list, null, 2));
            return item;
          });
          return jsonRes({ ok: true, request: updated, restoredFiles: resRev.restoredFiles });
        } finally {
          workspaceBusy = false;
        }
      }

      // ---------- API: PREVIEW IMAGES (LLM before/after) ----------
      const prevImgMatch = pathname.match(/^\/api\/previews\/([^/]+)$/);
      if (req.method === "GET" && prevImgMatch) {
        const filename = prevImgMatch[1]!;
        if (!SAFE_FILE_RE.test(filename) || !filename.endsWith(".png")) {
          return jsonRes({ error: "Invalid preview filename" }, 400);
        }
        const target = path.resolve(previewsDir, filename);
        if (!target.startsWith(path.resolve(previewsDir) + path.sep)) {
          return jsonRes({ error: "Forbidden" }, 403);
        }
        const file = Bun.file(target);
        if (!(await file.exists())) return jsonRes({ error: "Preview not found" }, 404);
        return new Response(file, { status: 200, headers: { "Content-Type": "image/png", "Cache-Control": "no-store" } });
      }

      // ---------- API: PROJECT FEEDBACK ----------
      if (req.method === "GET" && pathname === "/api/feedback") {
        const items = await readJsonStore<FeedbackItem[]>(feedbackPath, []);
        return jsonRes({ feedback: items });
      }

      if (req.method === "GET" && pathname === "/api/feedback/export") {
        const items = await readJsonStore<FeedbackItem[]>(feedbackPath, []);
        const lines = ["# Diary 2027 Project Feedback", ""];
        if (items.length === 0) {
          lines.push("_No feedback logged yet._");
        } else {
          for (const f of items) {
            lines.push(`## [${f.status.toUpperCase()}] ${f.title}`);
            lines.push(`- **ID:** \`${f.id}\` | **Category:** ${f.category} | **Device:** ${f.device} | **Priority:** ${f.priority}${f.pageRef ? ` | **Page:** \`${f.pageRef}\`` : ""}`);
            lines.push(`- **Logged:** ${f.createdAt}`);
            if (f.details) lines.push("", f.details);
            lines.push("");
          }
        }
        return new Response(lines.join("\n"), {
          status: 200,
          headers: {
            "Content-Type": "text/markdown; charset=utf-8",
            "Content-Disposition": 'attachment; filename="diary-2027-feedback.md"',
          },
        });
      }

      if (req.method === "POST" && pathname === "/api/feedback") {
        await ensureStudioDirs();
        const body = (await req.json()) as Partial<FeedbackItem>;
        const title = String(body.title ?? "").trim();
        const details = String(body.details ?? "").trim();
        const category = VALID_CATEGORIES.has(String(body.category)) ? String(body.category) : "general";
        const device = VALID_DEVICES.has(String(body.device)) ? String(body.device) : "all";
        const priority = VALID_PRIORITIES.has(String(body.priority)) ? String(body.priority) : "normal";
        const pageRef = String(body.pageRef ?? "").trim().slice(0, 64);

        if (!title) return jsonRes({ error: "Feedback title is required" }, 400);

        const entry = await withStoreLock(feedbackPath, async () => {
          const items = await readJsonStore<FeedbackItem[]>(feedbackPath, []);
          const now = new Date().toISOString();
          const created: FeedbackItem = {
            id: `fb-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`,
            createdAt: now,
            updatedAt: now,
            category,
            device,
            pageRef,
            priority,
            status: "open",
            title: title.slice(0, 140),
            details: details.slice(0, 4000),
          };
          items.unshift(created);
          await atomicWrite(feedbackPath, JSON.stringify(items, null, 2));
          return created;
        });
        return jsonRes({ ok: true, item: entry }, 201);
      }

      const fbMatch = pathname.match(/^\/api\/feedback\/([^/]+)$/);
      if (fbMatch && (req.method === "PATCH" || req.method === "DELETE")) {
        const id = fbMatch[1]!;
        if (!SAFE_ID_RE.test(id)) return jsonRes({ error: "Invalid feedback id" }, 400);
        const patchBody = req.method === "PATCH" ? ((await req.json()) as Partial<FeedbackItem>) : null;

        const result = await withStoreLock(feedbackPath, async () => {
          const items = await readJsonStore<FeedbackItem[]>(feedbackPath, []);
          const idx = items.findIndex((f) => f.id === id);
          if (idx === -1) return null;

          if (req.method === "DELETE") {
            items.splice(idx, 1);
            await atomicWrite(feedbackPath, JSON.stringify(items, null, 2));
            return { deleted: true };
          }

          const target = items[idx]!;
          if (patchBody?.status === "open" || patchBody?.status === "resolved") target.status = patchBody.status;
          if (typeof patchBody?.title === "string" && patchBody.title.trim()) target.title = patchBody.title.trim().slice(0, 140);
          if (typeof patchBody?.details === "string") target.details = patchBody.details.trim().slice(0, 4000);
          if (VALID_PRIORITIES.has(String(patchBody?.priority))) target.priority = String(patchBody?.priority);
          target.updatedAt = new Date().toISOString();
          await atomicWrite(feedbackPath, JSON.stringify(items, null, 2));
          return { item: target };
        });

        if (!result) return jsonRes({ error: "Feedback item not found" }, 404);
        return jsonRes({ ok: true, ...result });
      }

      // ---------- STATIC UI FILES ----------
      if (req.method === "GET") {
        const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
        const resolved = path.resolve(publicDir, rel);
        if (resolved !== publicDir && !resolved.startsWith(publicDir + path.sep)) {
          return jsonRes({ error: "Forbidden" }, 403);
        }
        const file = Bun.file(resolved);
        if (!(await file.exists())) return jsonRes({ error: "Not found" }, 404);
        return new Response(file, {
          status: 200,
          headers: {
            "Content-Type": mimeFor(resolved),
            "Cache-Control": "no-store",
          },
        });
      }

      return jsonRes({ error: "Method not allowed" }, 405);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return jsonRes({ error: msg }, 500);
    }
  }

  return { handleRequest };
}

if (import.meta.main) {
  const repoRoot = path.resolve(import.meta.dir, "..");
  const port = Number(process.env.PORT ?? "4270");
  const app = createApp(repoRoot);
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    fetch: app.handleRequest,
  });
  console.log(`Diary 2027 Studio running at http://127.0.0.1:${server.port}`);
}
