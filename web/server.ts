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

async function readJsonFile<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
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

  let buildBusy = false;
  let llmBusy = false;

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
    return Bun.YAML.parse(raw) as PlannerConfig;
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
      const meta = await readJsonFile<BuildRecord | null>(path.join(buildsDir, d.name, "meta.json"), null);
      if (meta) records.push(meta);
    }
    records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return records.slice(0, 20);
  }

  function isValidPageType(pageType: string, cfg: PlannerConfig): boolean {
    if (ALLOWED_PAGE_IDS.has(pageType)) return true;
    if (pageType.startsWith("custom:")) {
      const slug = pageType.slice(7);
      if (!isValidSlug(slug)) return false;
      return (cfg.options?.custom_pages ?? []).some((c) => c.slug === slug && c.enabled !== false);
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

  // Backup editable Typst & config files before an LLM loop run so Revert is 100% deterministic.
  async function snapshotForRequest(reqId: string): Promise<void> {
    const dest = path.join(backupsDir, reqId);
    try {
      await stat(path.join(dest, "snapshot.json"));
      return; // baseline already captured before iteration 1
    } catch {
      // create fresh snapshot
    }
    await mkdir(dest, { recursive: true });
    const trackedRoots = ["pages", "lib", "profiles"];
    const singleFiles = ["config/2027.yaml", "planner.typ"];
    const files: string[] = [...singleFiles];
    for (const r of trackedRoots) {
      const sub = await listRelativeFiles(path.join(repoRoot, r));
      for (const rel of sub) files.push(`${r}/${rel}`);
    }
    for (const rel of files) {
      const src = path.join(repoRoot, rel);
      const out = path.join(dest, "files", rel);
      await mkdir(path.dirname(out), { recursive: true });
      await copyFile(src, out);
    }
    await atomicWrite(path.join(dest, "snapshot.json"), JSON.stringify({ files, trackedRoots }, null, 2));
  }

  async function revertRequestSnapshot(reqId: string): Promise<boolean> {
    const dest = path.join(backupsDir, reqId);
    const snap = await readJsonFile<{ files: string[]; trackedRoots: string[] } | null>(
      path.join(dest, "snapshot.json"),
      null,
    );
    if (!snap) return false;

    const origSet = new Set(snap.files);
    // Delete any new files created inside pages/, lib/, profiles/ during LLM run
    for (const r of snap.trackedRoots) {
      const cur = await listRelativeFiles(path.join(repoRoot, r));
      for (const rel of cur) {
        const fullRel = `${r}/${rel}`;
        if (!origSet.has(fullRel)) {
          await rm(path.join(repoRoot, fullRel), { force: true });
        }
      }
    }
    // Restore original files
    for (const rel of snap.files) {
      const bak = path.join(dest, "files", rel);
      const target = path.join(repoRoot, rel);
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(bak, target);
    }
    return true;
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
          readJsonFile<PageRequest[]>(requestsPath, []),
          readJsonFile<FeedbackItem[]>(feedbackPath, []),
        ]);
        return jsonRes({
          config,
          profiles: { manta, rmpro },
          breakdown: computePageBreakdown(config),
          pageCatalog: PAGE_CATALOG,
          builds,
          requests,
          feedback,
          locks: { buildBusy, llmBusy },
        });
      }

      // ---------- API: SAVE CONFIG ----------
      if (req.method === "PUT" && pathname === "/api/config") {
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
      }

      // ---------- API: SAVE PROFILE ----------
      const profMatch = pathname.match(/^\/api\/profiles\/([a-z]+)$/);
      if (req.method === "PUT" && profMatch) {
        const name = profMatch[1]!;
        if (!VALID_PROFILES.has(name)) return jsonRes({ error: "Unknown profile" }, 404);
        const body = await req.json();
        const check = validateProfile(body);
        if (!check.ok) return jsonRes({ error: "Invalid profile", errors: check.errors }, 400);
        if (check.profile.name !== name) {
          return jsonRes({ error: "Profile name mismatch" }, 400);
        }
        const yamlOut = `# ${check.profile.device} profile (managed via Diary Studio)\n${Bun.YAML.stringify(check.profile, null, 2)}\n`;
        await atomicWrite(path.join(repoRoot, "profiles", `${name}.yaml`), yamlOut);
        return jsonRes({ ok: true, profile: check.profile });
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
        if (buildBusy) return jsonRes({ error: "Another build is already running" }, 409);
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

        buildBusy = true;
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

        try {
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

            // For sampler mode, also generate a crisp contact sheet PNG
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

          // Check manifest parity across selected profiles
          let parityOk = true;
          const firstProf = profiles[0]!;
          const firstManifest = manifests[firstProf] ?? [];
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

      // ---------- API: DOWNLOAD BUILD ARTIFACT ----------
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
        try {
          const data = await readFile(target);
          const headers: Record<string, string> = {
            "Content-Type": mimeFor(target),
            "Cache-Control": "no-store",
          };
          if (filename.endsWith(".pdf") || filename.endsWith(".json")) {
            headers["Content-Disposition"] = `attachment; filename="${filename}"`;
          }
          return new Response(data, { status: 200, headers });
        } catch {
          return jsonRes({ error: "Artifact not found" }, 404);
        }
      }

      // ---------- API: LLM PAGE REQUESTS ----------
      if (req.method === "GET" && pathname === "/api/requests") {
        const list = await readJsonFile<PageRequest[]>(requestsPath, []);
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

        const list = await readJsonFile<PageRequest[]>(requestsPath, []);
        const now = new Date().toISOString();
        const item: PageRequest = {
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
        list.unshift(item);
        await atomicWrite(requestsPath, JSON.stringify(list, null, 2));
        return jsonRes({ ok: true, request: item }, 201);
      }

      // Run one iterative LLM edit + compile + before/after preview cycle
      const runMatch = pathname.match(/^\/api\/requests\/([^/]+)\/run$/);
      if (req.method === "POST" && runMatch) {
        if (llmBusy) return jsonRes({ error: "An LLM studio run is already in progress" }, 409);
        const reqId = runMatch[1]!;
        if (!SAFE_ID_RE.test(reqId)) return jsonRes({ error: "Invalid request id" }, 400);

        const list = await readJsonFile<PageRequest[]>(requestsPath, []);
        const item = list.find((r) => r.id === reqId);
        if (!item) return jsonRes({ error: "Request not found" }, 404);

        const body = (await req.json().catch(() => ({}))) as { followupPrompt?: string };
        const iterPrompt = (body.followupPrompt ?? "").trim() || item.prompt;

        llmBusy = true;
        item.status = "running";
        item.updatedAt = new Date().toISOString();
        await atomicWrite(requestsPath, JSON.stringify(list, null, 2));

        try {
          await ensureStudioDirs();
          await snapshotForRequest(item.id);

          // Capture Before preview once for existing pages
          const cfgBefore = await loadConfig();
          if (!item.beforePreviewUrl && isValidPageType(item.targetPage, cfgBefore)) {
            const beforePng = await renderSinglePagePng(item.profile, item.targetPage);
            if (beforePng.ok) {
              const beforeName = `${item.id}-before.png`;
              await writeFile(path.join(previewsDir, beforeName), beforePng.pngBytes);
              item.beforePreviewUrl = `/api/previews/${beforeName}`;
            }
          }

          const pageMeta = PAGE_CATALOG.find((p) => p.id === item.targetPage);
          const scopedPrompt = [
            "You are editing the Diary 2027 Typst planner inside this repository.",
            "Strict invariants from AGENTS.md and docs/SETUP.md:",
            "- Page size is 460.8 x 614.4 pt (portrait 3:4). Identical page order across manta and rmpro profiles.",
            "- Fonts: Poppins and Noto Sans Mono only. Never Inter, Roboto, or Arial.",
            "- Tap targets >= 20 pt (7 mm); keep left 40-42.5 pt, top-right 15x15 mm, and bottom 30 pt clear of tap targets.",
            "- Links must always use semantic Typst labels from lib/nav.typ, never page numbers.",
            "- Do NOT run git commit, git push, or modify web/ files. Only edit Typst templates (pages/, lib/, planner.typ) or config/2027.yaml.",
            "",
            `Request kind: ${item.kind}`,
            `Target page: ${item.targetPage}${pageMeta ? ` (${pageMeta.file})` : ""}`,
            `Title: ${item.title}`,
            `User instruction (iteration ${item.iterations.length + 1}):`,
            iterPrompt,
            "",
            "After making the edit, compile `typst compile --input profile=rmpro --input mode=sampler planner.typ out/studio-check.pdf` to verify zero errors and summarize what you changed concisely.",
          ].join("\n");

          const llmRes = await runCmd(["pi", "-p", scopedPrompt], repoRoot, 180_000);

          // Verify compilation cleanly
          const compCheck = await runCmd(
            ["typst", "compile", "--input", `profile=${item.profile}`, "--input", "mode=sampler", "planner.typ", path.join(tmpDir, `${item.id}-verify.pdf`)],
            repoRoot,
            60_000,
          );
          await rm(path.join(tmpDir, `${item.id}-verify.pdf`), { force: true });

          const diffStatRes = await runCmd(["git", "diff", "--stat", "pages", "lib", "config", "planner.typ"], repoRoot, 15_000);

          const iterNum = item.iterations.length + 1;
          let afterPreviewUrl: string | null = null;
          const cfgAfter = await loadConfig().catch(() => cfgBefore);
          const previewTarget = isValidPageType(item.targetPage, cfgAfter) ? item.targetPage : "day-weekday";
          if (compCheck.exitCode === 0) {
            const afterPng = await renderSinglePagePng(item.profile, previewTarget);
            if (afterPng.ok) {
              const afterName = `${item.id}-iter${iterNum}.png`;
              await writeFile(path.join(previewsDir, afterName), afterPng.pngBytes);
              afterPreviewUrl = `/api/previews/${afterName}`;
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
          item.iterations.push(iteration);
          item.status = llmRes.exitCode === 0 && compCheck.exitCode === 0 ? "preview_ready" : "failed";
          item.updatedAt = new Date().toISOString();
          await atomicWrite(requestsPath, JSON.stringify(list, null, 2));
          return jsonRes({ ok: true, request: item });
        } finally {
          llmBusy = false;
        }
      }

      const acceptMatch = pathname.match(/^\/api\/requests\/([^/]+)\/accept$/);
      if (req.method === "POST" && acceptMatch) {
        const reqId = acceptMatch[1]!;
        if (!SAFE_ID_RE.test(reqId)) return jsonRes({ error: "Invalid request id" }, 400);
        const list = await readJsonFile<PageRequest[]>(requestsPath, []);
        const item = list.find((r) => r.id === reqId);
        if (!item) return jsonRes({ error: "Request not found" }, 404);
        item.status = "applied";
        item.updatedAt = new Date().toISOString();
        await atomicWrite(requestsPath, JSON.stringify(list, null, 2));
        return jsonRes({ ok: true, request: item });
      }

      const revertMatch = pathname.match(/^\/api\/requests\/([^/]+)\/revert$/);
      if (req.method === "POST" && revertMatch) {
        if (llmBusy) return jsonRes({ error: "Cannot revert while an LLM run is active" }, 409);
        const reqId = revertMatch[1]!;
        if (!SAFE_ID_RE.test(reqId)) return jsonRes({ error: "Invalid request id" }, 400);
        const list = await readJsonFile<PageRequest[]>(requestsPath, []);
        const item = list.find((r) => r.id === reqId);
        if (!item) return jsonRes({ error: "Request not found" }, 404);
        const restored = await revertRequestSnapshot(reqId);
        if (!restored) return jsonRes({ error: "No backup snapshot found for this request" }, 404);
        item.status = "reverted";
        item.updatedAt = new Date().toISOString();
        await atomicWrite(requestsPath, JSON.stringify(list, null, 2));
        return jsonRes({ ok: true, request: item });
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
        try {
          const data = await readFile(target);
          return new Response(data, { status: 200, headers: { "Content-Type": "image/png", "Cache-Control": "no-store" } });
        } catch {
          return jsonRes({ error: "Preview not found" }, 404);
        }
      }

      // ---------- API: PROJECT FEEDBACK ----------
      if (req.method === "GET" && pathname === "/api/feedback") {
        const items = await readJsonFile<FeedbackItem[]>(feedbackPath, []);
        return jsonRes({ feedback: items });
      }

      if (req.method === "GET" && pathname === "/api/feedback/export") {
        const items = await readJsonFile<FeedbackItem[]>(feedbackPath, []);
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

        const items = await readJsonFile<FeedbackItem[]>(feedbackPath, []);
        const now = new Date().toISOString();
        const entry: FeedbackItem = {
          id: `fb-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`,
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
        items.unshift(entry);
        await atomicWrite(feedbackPath, JSON.stringify(items, null, 2));
        return jsonRes({ ok: true, item: entry }, 201);
      }

      const fbMatch = pathname.match(/^\/api\/feedback\/([^/]+)$/);
      if (fbMatch && (req.method === "PATCH" || req.method === "DELETE")) {
        const id = fbMatch[1]!;
        if (!SAFE_ID_RE.test(id)) return jsonRes({ error: "Invalid feedback id" }, 400);
        const items = await readJsonFile<FeedbackItem[]>(feedbackPath, []);
        const idx = items.findIndex((f) => f.id === id);
        if (idx === -1) return jsonRes({ error: "Feedback item not found" }, 404);

        if (req.method === "DELETE") {
          items.splice(idx, 1);
          await atomicWrite(feedbackPath, JSON.stringify(items, null, 2));
          return jsonRes({ ok: true });
        }

        const body = (await req.json()) as Partial<FeedbackItem>;
        const target = items[idx]!;
        if (body.status === "open" || body.status === "resolved") target.status = body.status;
        if (typeof body.title === "string" && body.title.trim()) target.title = body.title.trim().slice(0, 140);
        if (typeof body.details === "string") target.details = body.details.trim().slice(0, 4000);
        if (VALID_PRIORITIES.has(String(body.priority))) target.priority = String(body.priority);
        target.updatedAt = new Date().toISOString();
        await atomicWrite(feedbackPath, JSON.stringify(items, null, 2));
        return jsonRes({ ok: true, item: target });
      }

      // ---------- STATIC UI FILES ----------
      if (req.method === "GET") {
        const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
        const resolved = path.resolve(publicDir, rel);
        if (resolved !== publicDir && !resolved.startsWith(publicDir + path.sep)) {
          return jsonRes({ error: "Forbidden" }, 403);
        }
        try {
          const data = await readFile(resolved);
          return new Response(data, {
            status: 200,
            headers: {
              "Content-Type": mimeFor(resolved),
              "Cache-Control": "no-store",
            },
          });
        } catch {
          return jsonRes({ error: "Not found" }, 404);
        }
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
