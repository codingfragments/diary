// Diary 2027 Studio — Local Bun web server for interactive config, page picking,
// live Typst preview, offline request inbox (~/.local/cf-diary), optional configurable LLM loop
// (bare `pi` via AI Gateway or Direct OpenAI-compatible Gateway HTTP), SSE live logs & progress,
// feedback tracking, and PDF downloads. Binds strictly to 127.0.0.1.

import { mkdir, readdir, readFile, rename, rm, stat, copyFile, writeFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { deflateRawSync } from "node:zlib";

// Pure-Bun ZIP writer helpers (no python3 runtime dependency in template ZIP export)
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();
// Parse and validate the build orientation selection (SETUP.md section 7):
// template-producing modes (templates, templates-all, all) default to both and
// accept any explicit value; full and sampler stay portrait until L5.
function parseBuildOrientation(
  body: { orientation?: unknown },
  mode: "all" | "full" | "sampler" | "templates" | "templates-all",
): { ok: true; value: "both" | "portrait" | "landscape" } | { ok: false; error: string } {
  const tplProducing = mode === "templates" || mode === "templates-all" || mode === "all";
  if (body.orientation === undefined) return { ok: true, value: tplProducing ? "both" : "portrait" };
  const v = String(body.orientation);
  if (v !== "both" && v !== "portrait" && v !== "landscape") {
    return { ok: false, error: "Invalid orientation: must be 'both', 'portrait' or 'landscape'" };
  }
  if (!tplProducing && v !== "portrait") {
    return { ok: false, error: "Landscape or both orientation is not supported for full and sampler builds yet (landscape full diary ships in phase L5)" };
  }
  return { ok: true, value: v };
}

// Crafted Before/After snapshot filename convention (SETUP.md section 7):
// portrait keeps the historical names; landscape gets a -landscape suffix so one
// orientation never overwrites the other's snapshots.
function craftedSnapshotName(
  slug: string,
  version: number,
  kind: "before" | "after",
  orientation: "portrait" | "landscape" = "portrait",
): string {
  const suffix = orientation === "landscape" ? "-landscape" : "";
  return kind === "before"
    ? `crafted-${slug}-v${version}-before${suffix}.png`
    : `crafted-${slug}-v${version}${suffix}.png`;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}
const zlibDeflateRaw = (data: Buffer): Buffer => deflateRawSync(data, { level: 6 });
import {
  ALLOWED_PAGE_IDS,
  ALLOWED_TEMPLATE_SLUGS,
  PAGE_CATALOG,
  TEMPLATE_CATALOG,
  computePageBreakdown,
  nativeTemplatePpi,
  isValidSlug,
  normalizeConfig,
  validateConfig,
  validateProfile,
  type PlannerConfig,
} from "./config-utils.ts";
import {
  CLI_USAGE,
  defaultStudioCliConfig,
  parseStudioCliArgs,
  validateLlmConfig,
  type LlmRunnerConfig,
  type StudioCliConfig,
} from "./cli-config.ts";
import { listAvailablePiModels, runLlmRequest } from "./llm-runner.ts";
import { renderTypstContactSheet } from "./contact-sheet.ts";
import { annotationsToPromptText, validateAnnotationSession, type AnnotationSession } from "./annotations.ts";
import {
  compareTemplateVersions,
  listVersionedTemplates,
  loadVersionMeta as loadVersionMetaFor,
  readTemplateVersionContent,
  saveTemplateVersion,
  switchTemplateVersion,
} from "./template-versions.ts";
import {
  buildCraftLlmPrompt,
  buildCraftedValidationContext,
  craftedItemFilePath,
  craftedItemRelPath,
  craftedPreviewPageId,
  deleteCraftedItem,
  loadCraftedManifest,
  readCraftedItemSource,
  sanitizePillLabel,
  switchCraftedItemVersion,
  upsertCraftedItemVersion,
  validateNewCraftSpec,
  type CraftedItem,
  type CraftedManifest,
  type CraftedValidationContext,
} from "./crafted.ts";
import { computeUnifiedDiff, formatDiffStat, type FileDiffRecord } from "./diff-utils.ts";
import {
  applyCustomizationBundle,
  createZipArchive,
  exportCustomizationBundle,
  inspectCustomizationBundle,
  type ConflictPolicy,
} from "./bundle.ts";
import {
  BoundedBuildQueue,
  ConcurrencySemaphore,
  SlidingWindowRateLimiter,
  extractClientIp,
} from "./queue.ts";
import { PreviewCache, computePreviewCacheKey } from "./preview-cache.ts";
import {
  SAFE_NAME_RE,
  deleteNamedConfig,
  deleteOrResetProfile,
  ensureDataHomeInitialized,
  isValidTemplateRelPath,
  listAllProfiles,
  listConfigNames,
  listPrivateTemplateOverrides,
  loadNamedConfig,
  resetPrivateTemplateOverride,
  resolveDataHomePaths,
  saveNamedConfig,
  saveUserProfile,
  withTypstOverlay,
} from "./data-home.ts";

const SAFE_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const STUDIO_BUILD_ID_RE = /^b-\d{14}-[a-f0-9]{4}$/;
const SAFE_FILE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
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

export interface OverlayChangeRecord {
  kind: "template" | "crafted";
  path: string;
  slug?: string;
  prevVersion: number;
  newVersion: number;
}

export interface LlmIteration {
  iter: number;
  timestamp: string;
  prompt: string;
  exitCode: number;
  compileOk: boolean;
  output: string;
  diffStat: string;
  diffFiles?: FileDiffRecord[];
  overlayChanges?: OverlayChangeRecord[];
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
  profile: string;
  // Orientation the request targets (SETUP.md section 7). Omitted legacy
  // requests normalize to portrait. Orientation-scoped LLM changes (landscape
  // adjustments that never touch the other orientation) require the
  // per-orientation crafted modules and the portrait pixel-identity guard
  // (L7 part 2); until then landscape requests are rejected at creation.
  orientation?: "portrait" | "landscape";
  status: "draft" | "saved" | "running" | "preview_ready" | "applied" | "reverted" | "failed" | "cancelled";
  savedPath: string | null;
  beforePreviewUrl: string | null;
  iterations: LlmIteration[];
}

export interface BuildArtifact {
  filename: string;
  label: string;
  sizeBytes: number;
  url: string;
  kind: "pdf" | "json" | "png" | "zip";
}

export interface BuildRecord {
  id: string;
  createdAt: string;
  mode: "all" | "full" | "sampler" | "templates" | "templates-all";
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
  beforeHashes: Record<string, string>;
  touchedFiles: string[];
  afterHashes: Record<string, string>;
}

interface RunEvent {
  type: "queue" | "progress" | "log" | "done" | "error";
  ts: string;
  pct?: number;
  stage?: string;
  line?: string;
  payload?: unknown;
  error?: string;
}

interface LiveRun {
  id: string;
  kind: "llm" | "build";
  startedAt: number;
  pct: number;
  stage: string;
  events: RunEvent[];
  finalizing: boolean;
  done: boolean;
  abortController: AbortController;
  subscribers: Set<(ev: RunEvent) => void>;
}

async function runCmd(
  argv: string[],
  cwd: string,
  timeoutMs = 180_000,
  signal?: AbortSignal,
): Promise<{ exitCode: number; stdout: string; stderr: string; aborted: boolean }> {
  const proc = Bun.spawn(argv, {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  let timedOut = false;
  let aborted = false;

  const killProc = () => {
    try {
      proc.kill("SIGTERM");
    } catch {
      // ignore
    }
  };

  const onAbort = () => {
    aborted = true;
    killProc();
  };
  if (signal?.aborted) onAbort();
  else signal?.addEventListener("abort", onAbort, { once: true });

  const timer = setTimeout(() => {
    timedOut = true;
    killProc();
  }, timeoutMs);

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  clearTimeout(timer);
  signal?.removeEventListener("abort", onAbort);
  return {
    exitCode: aborted ? 130 : timedOut ? 124 : exitCode,
    stdout,
    stderr: timedOut ? `${stderr}\nCommand timed out after ${timeoutMs}ms` : stderr,
    aborted,
  };
}

async function atomicWrite(filePath: string, content: string): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  await writeFile(tmp, content, "utf8");
  await rename(tmp, filePath);
}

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

export const SPA_TAB_ROUTES = new Set(["/", "/pages", "/content", "/profiles", "/studio", "/feedback"]);

function mimeFor(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".html") return "text/html; charset=utf-8";
  if (ext === ".css") return "text/css; charset=utf-8";
  if (ext === ".js") return "application/javascript; charset=utf-8";
  if (ext === ".json") return "application/json; charset=utf-8";
  if (ext === ".png") return "image/png";
  if (ext === ".pdf") return "application/pdf";
  if (ext === ".zip") return "application/zip";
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

export function createApp(repoRoot: string, cliOverride?: Partial<StudioCliConfig>) {
  const baseCli = defaultStudioCliConfig();
  const cli: StudioCliConfig = {
    ...baseCli,
    ...cliOverride,
    hostedConfig: {
      ...baseCli.hostedConfig,
      ...(cliOverride?.hostedConfig ?? {}),
    },
    llm: {
      ...baseCli.llm,
      ...(cliOverride?.llm ?? {}),
    },
    cliLlmOverrides: {
      ...(cliOverride?.cliLlmOverrides ?? (cliOverride?.llm ? cliOverride.llm : {})),
    },
  };
  if (cli.hosted) {
    // Hard invariant: LLM features are strictly disabled in hosted mode
    cli.llmEnabled = false;
  }

  const dataPaths = resolveDataHomePaths(repoRoot, cli.dataDir);
  const publicDir = path.resolve(repoRoot, "web", "public");
  const tmpDir = dataPaths.tmpDir;
  const buildsDir = dataPaths.buildsDir;
  const previewsDir = dataPaths.previewsDir;
  const backupsDir = dataPaths.backupsDir;
  const feedbackPath = dataPaths.feedbackPath;
  const requestsPath = dataPaths.requestsStorePath;
  const llmConfigPath = dataPaths.llmConfigPath;
  const inboxRequestsDir = path.join(cli.inboxDir, "requests");

  const withStoreLock = createKeyedMutex();

  // Hosted multi-user infrastructure: bounded build queue, preview semaphore, rate limiters,
  // heavy preview cache (L1 LRU + L2 disk + singleflight), capability tokens, and TTL reaper.
  const hc = cli.hostedConfig;
  const buildQueue = new BoundedBuildQueue({
    maxConcurrency: hc.buildConcurrency,
    maxQueueLength: hc.queueMax,
    maxActivePerClient: 1,
  });
  const previewSemaphore = new ConcurrencySemaphore(hc.previewConcurrency);
  const buildRateLimiter = new SlidingWindowRateLimiter(hc.rateLimitBuilds, hc.rateLimitWindowSec * 1000);
  const previewRateLimiter = new SlidingWindowRateLimiter(hc.rateLimitPreviews, 60_000);
  const previewCache = new PreviewCache({
    maxEntries: hc.previewCacheEntries,
    maxBytes: hc.previewCacheMaxMb * 1024 * 1024,
    diskDir: cli.hosted ? path.join(tmpDir, "preview-cache") : null,
  });
  const cacheVersion = `v0.2.0-${crypto.createHash("sha1").update(repoRoot).digest("hex").slice(0, 8)}`;
  const runTokens = new Map<string, string>();
  const buildTokens = new Map<string, { token: string; expiresAt: number }>();

  let reaperTimer: ReturnType<typeof setInterval> | null = null;
  if (cli.hosted) {
    reaperTimer = setInterval(async () => {
      const now = Date.now();
      for (const [bid, meta] of buildTokens) {
        if (meta.expiresAt <= now) {
          buildTokens.delete(bid);
          await rm(path.join(buildsDir, bid), { recursive: true, force: true }).catch(() => undefined);
        }
      }
      // Also sweep any old build directories left on disk beyond TTL
      try {
        const ttlMs = hc.buildTtlMin * 60_000;
        const dirs = await readdir(buildsDir);
        for (const d of dirs) {
          if (!STUDIO_BUILD_ID_RE.test(d)) continue;
          const full = path.join(buildsDir, d);
          const st = await stat(full).catch(() => null);
          if (st && now - st.mtimeMs > ttlMs) {
            buildTokens.delete(d);
            await rm(full, { recursive: true, force: true }).catch(() => undefined);
          }
        }
      } catch {
        // ignore if buildsDir doesn't exist yet
      }
    }, 60_000);
    if (typeof (reaperTimer as any)?.unref === "function") (reaperTimer as any).unref();
  }

  let workspaceBusy = false;
  let activeLlmRequestId: string | null = null;
  let buildBusy = false;
  let cachedPiModels: string[] | null = null;
  let llmConfigLoaded = false;
  let activeConfigName = "2027";
  let studioStateLoaded = false;
  let activeLlmConfig: LlmRunnerConfig = { ...cli.llm };

  async function typstFontFlags(): Promise<string[]> {
    const bundled = path.join(repoRoot, "assets", "fonts");
    try {
      await stat(bundled);
      return ["--font-path", bundled];
    } catch {
      return [];
    }
  }

  async function resolveActiveConfigName(): Promise<string> {
    await ensureDataHomeInitialized(dataPaths);
    if (!studioStateLoaded) {
      studioStateLoaded = true;
      try {
        const saved = await readJsonStore<{ activeConfig?: string } | null>(dataPaths.studioStatePath, null);
        if (saved?.activeConfig && SAFE_NAME_RE.test(saved.activeConfig)) {
          activeConfigName = saved.activeConfig;
        }
      } catch {
        // default 2027
      }
    }
    const available = await listConfigNames(dataPaths);
    if (!available.includes(activeConfigName)) {
      activeConfigName = available[0] ?? "2027";
    }
    return activeConfigName;
  }

  async function setActiveConfigName(name: string): Promise<void> {
    activeConfigName = name;
    studioStateLoaded = true;
    await atomicWrite(dataPaths.studioStatePath, JSON.stringify({ activeConfig: name }, null, 2));
  }

  const runs = new Map<string, LiveRun>();

  function createLiveRun(kind: "llm" | "build"): LiveRun {
    // Prune oldest completed runs if > 30
    if (runs.size > 30) {
      for (const [k, v] of runs) {
        if (v.done) {
          runs.delete(k);
          if (runs.size <= 24) break;
        }
      }
    }
    const id = `run-${kind}-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`;
    const run: LiveRun = {
      id,
      kind,
      startedAt: Date.now(),
      pct: 0,
      stage: "Starting...",
      events: [],
      finalizing: false,
      done: false,
      abortController: new AbortController(),
      subscribers: new Set(),
    };
    runs.set(id, run);
    return run;
  }

  function emitRunEvent(run: LiveRun, ev: Omit<RunEvent, "ts">) {
    const full: RunEvent = { ...ev, ts: new Date().toISOString() };
    if (typeof ev.pct === "number") run.pct = ev.pct;
    if (typeof ev.stage === "string") run.stage = ev.stage;
    if (ev.type === "done" || ev.type === "error") run.done = true;
    run.events.push(full);
    if (run.events.length > 400) run.events.shift();
    for (const sub of run.subscribers) {
      try {
        sub(full);
      } catch {
        // ignore closed subscriber
      }
    }
  }

  async function ensureStudioDirs() {
    await Promise.all([
      ensureDataHomeInitialized(dataPaths),
      mkdir(inboxRequestsDir, { recursive: true }),
    ]);
  }

  async function loadPersistedLlmConfig(): Promise<LlmRunnerConfig> {
    if (llmConfigLoaded) return activeLlmConfig;
    llmConfigLoaded = true;
    try {
      const saved = await readJsonStore<LlmRunnerConfig | null>(llmConfigPath, null);
      if (saved) {
        // Merge: persisted studio/llm-config.json underneath explicitly passed CLI flags
        const merged = { ...saved, ...cli.cliLlmOverrides };
        const checked = validateLlmConfig(merged);
        if (checked.ok) activeLlmConfig = checked.config;
      }
    } catch {
      // keep active CLI config
    }
    return activeLlmConfig;
  }

  // Persist every page request cleanly to <inboxDir>/requests/<id>.md and <id>.json
  async function saveRequestToInbox(item: PageRequest): Promise<string> {
    await mkdir(inboxRequestsDir, { recursive: true });
    const pageMeta = PAGE_CATALOG.find((p) => p.id === item.targetPage);
    const mdLines = [
      `# ${item.title}`,
      "",
      `- **Request ID:** \`${item.id}\``,
      `- **Kind:** ${item.kind}`,
      `- **Target Page:** \`${item.targetPage}\`${pageMeta ? ` (\`${pageMeta.file}\`)` : ""}`,
      `- **Profile:** ${item.profile}`,
      `- **Orientation:** ${item.orientation === "landscape" ? "landscape" : "portrait"}`,
      `- **Created:** ${item.createdAt}`,
      `- **Repo:** \`${repoRoot}\``,
      "",
      "## Instructions",
      "",
      item.prompt,
      "",
    ];
    const mdPath = path.join(inboxRequestsDir, `${item.id}.md`);
    const jsonPath = path.join(inboxRequestsDir, `${item.id}.json`);
    // Track pre-existence so a re-save failure NEVER deletes a prior audit copy
    let mdExisted = false;
    let jsonExisted = false;
    try {
      await stat(mdPath);
      mdExisted = true;
    } catch (err: any) {
      if (err?.code !== "ENOENT") throw err; // propagate permission/IO errors; only ENOENT means absent
    }
    try {
      await stat(jsonPath);
      jsonExisted = true;
    } catch (err: any) {
      if (err?.code !== "ENOENT") throw err;
    }
    // Await both writes independently: if either fails, the caller can derive BOTH paths
    // for cleanup from item.id without relying on which write succeeded.
    const [mdRes, jsonRes] = await Promise.allSettled([
      atomicWrite(mdPath, mdLines.join("\n")),
      atomicWrite(jsonPath, JSON.stringify(item, null, 2)),
    ]);
    if (mdRes.status === "rejected" || jsonRes.status === "rejected") {
      const firstErr = mdRes.status === "rejected" ? mdRes.reason : jsonRes.reason;
      // Clean up ONLY NEWLY created files; preserve any pre-existing audit copies
      if (!mdExisted) await rm(mdPath, { force: true }).catch(() => undefined);
      if (!jsonExisted) await rm(jsonPath, { force: true }).catch(() => undefined);
      throw firstErr instanceof Error ? firstErr : new Error(String(firstErr));
    }
    return mdPath;
  }

  async function loadConfig(): Promise<PlannerConfig> {
    const name = await resolveActiveConfigName();
    return loadNamedConfig(dataPaths, name);
  }

  async function isKnownProfile(name: string): Promise<boolean> {
    if (!isValidSlug(name)) return false;
    const all = await listAllProfiles(dataPaths);
    return all.some((p) => p.name === name);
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
        // skip partial build dir
      }
    }
    records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return records.slice(0, 20);
  }

  async function getCraftedContext(): Promise<{ manifest: CraftedManifest; ctx: CraftedValidationContext }> {
    const manifest = await loadCraftedManifest(dataPaths.craftedDir);
    return { manifest, ctx: buildCraftedValidationContext(manifest) };
  }

  function mergedTemplateCatalog(manifest: CraftedManifest) {
    const builtIn = TEMPLATE_CATALOG.map((t) => ({ ...t, crafted: false }));
    const crafted = manifest.items
      .filter((it) => it.kind === "page" && it.cadence === "template")
      .map((it) => ({
        slug: it.slug,
        title: it.title,
        group: it.templateGroup || "Structured",
        crafted: true,
      }));
    return [...builtIn, ...crafted];
  }

  function resolveTargetFileHint(targetPage: string, cfg: PlannerConfig, manifest: CraftedManifest): string {
    const findCrafted = (slug: string) => manifest.items.find((it) => it.slug === slug);
    const altHint = (slot: string, activeId: string | undefined, baseFile: string) => {
      if (activeId) {
        const c = findCrafted(activeId);
        if (c && c.kind === "alternative" && c.slot === slot) {
          return `ACTIVE ${slot}_variant is crafted alternative '${c.slug}' (${c.title}) -> edit ${craftedItemRelPath(c.slug)} (NOT ${baseFile} unless changing shared header/chrome).`;
        }
      }
      return baseFile;
    };

    if (targetPage.startsWith("crafted:")) {
      const slug = targetPage.slice(8);
      return craftedItemRelPath(slug);
    }
    if (targetPage.startsWith("tpl:") || targetPage.startsWith("tpl-bare:")) {
      const slug = targetPage.replace(/^tpl(-bare)?:/, "");
      if (findCrafted(slug)) return craftedItemRelPath(slug);
      return "pages/templates.typ";
    }
    const altMatch = targetPage.match(/^(week|month|workday|weekend|notes|day-notes|toc)-alt:(.+)$/);
    if (altMatch) {
      const slug = altMatch[2]!;
      if (findCrafted(slug)) return craftedItemRelPath(slug);
      if (altMatch[1] === "toc") return "pages/sections.typ";
    }
    if (targetPage === "sections-others" || targetPage.startsWith("sections-others:")) {
      const ov = cfg.sections_nav?.others_toc_variant;
      if (ov && findCrafted(ov)) return craftedItemRelPath(ov);
      return "pages/sections.typ";
    }
    if (targetPage.startsWith("sec-toc:")) {
      const slug = targetPage.slice(8).split(":")[0] || "";
      const sec = (cfg.sections || []).find((s) => s.slug === slug);
      if (sec?.toc_variant && findCrafted(sec.toc_variant)) return craftedItemRelPath(sec.toc_variant);
      return "pages/sections.typ";
    }
    if (targetPage.startsWith("sec-page:")) {
      const parts = targetPage.slice(9).split(":");
      const slug = parts[0] || "";
      const sec = (cfg.sections || []).find((s) => s.slug === slug);
      if (sec) {
        const idx = Math.max(1, Number(parts[1] || "1"));
        const flat: string[] = [];
        for (const p of sec.pages || []) {
          for (let k = 0; k < Math.max(1, p.copies || 1); k++) flat.push(p.template);
        }
        const tpl = flat[idx - 1] || "paper-dotted";
        if (findCrafted(tpl)) return `section '${slug}' page ${idx} uses crafted '${tpl}' -> ${craftedItemRelPath(tpl)}`;
        if (ALLOWED_TEMPLATE_SLUGS.has(tpl)) return `section '${slug}' page ${idx} embeds template '${tpl}' (pages/templates.typ / pages/sections.typ)`;
      }
      return "pages/sections.typ";
    }
    if (targetPage === "week") return altHint("week", cfg.options.week_variant, "pages/week.typ");
    if (targetPage === "month-jan" || targetPage === "month-may") return altHint("month", cfg.options.month_variant, "pages/month.typ");
    if (targetPage === "day-weekday") return altHint("workday", cfg.options.workday_variant, "pages/day.typ");
    // same-as-workday delegates to the ACTIVE workday body (L7 triage finding)
    if (targetPage === "day-weekend") {
      const wev = cfg.options.weekend_variant === "same-as-workday" ? cfg.options.workday_variant : cfg.options.weekend_variant;
      return altHint("weekend", wev, "pages/day.typ");
    }
    if (targetPage === "day-notes") return altHint("notes", cfg.options.weekday_notes_style, "pages/day.typ");

    const pageMeta = PAGE_CATALOG.find((p) => p.id === targetPage);
    return pageMeta ? pageMeta.file : targetPage;
  }

  function isValidPageType(pageType: string, cfg: PlannerConfig, craftedCtx?: CraftedValidationContext): boolean {
    if (ALLOWED_PAGE_IDS.has(pageType) || pageType === "hub") return true;
    const extraTemplates = new Set(craftedCtx?.templates || []);
    if (pageType.startsWith("tpl-bare:")) {
      const s = pageType.slice(9);
      return ALLOWED_TEMPLATE_SLUGS.has(s) || extraTemplates.has(s);
    }
    if (pageType.startsWith("tpl:")) {
      const s = pageType.slice(4);
      return ALLOWED_TEMPLATE_SLUGS.has(s) || extraTemplates.has(s);
    }
    if (pageType === "sections-others") return true;
    if (pageType.startsWith("sections-others:")) {
      const n = Number(pageType.slice(16));
      return Number.isInteger(n) && n >= 1 && n <= 20;
    }
    if (pageType.startsWith("sec-toc:")) {
      const parts = pageType.slice(8).split(":");
      const slug = parts[0] || "";
      if (!isValidSlug(slug)) return false;
      const sec = (cfg.sections || []).find((s) => s.slug === slug && s.enabled !== false);
      if (!sec) return false;
      if (parts.length > 1) {
        const p = Number(parts[1]);
        return Number.isInteger(p) && p >= 1 && p <= 20;
      }
      return true;
    }
    if (pageType.startsWith("sec-page:")) {
      const parts = pageType.slice(9).split(":");
      const slug = parts[0] || "";
      if (!isValidSlug(slug)) return false;
      const sec = (cfg.sections || []).find((s) => s.slug === slug && s.enabled !== false);
      if (!sec) return false;
      if (parts.length > 1) {
        const idx = Number(parts[1]);
        const maxP = (sec.pages || []).reduce((a, p) => a + Math.max(0, p.copies || 0), 0);
        return Number.isInteger(idx) && idx >= 1 && idx <= Math.max(1, maxP);
      }
      return true;
    }
    if (pageType.startsWith("toc-alt:")) {
      const id = pageType.slice(8);
      return ["compact-24", "notes-12", "brainstorm-shortlist"].includes(id) || (craftedCtx?.alternatives.toc || []).includes(id);
    }
    if (pageType.startsWith("week-alt:")) {
      const id = pageType.slice(9);
      return ["classic", "compact-schedule"].includes(id) || (craftedCtx?.alternatives.week || []).includes(id);
    }
    if (pageType.startsWith("month-alt:")) {
      const id = pageType.slice(10);
      return ["classic", "simple-vertical-month"].includes(id) || (craftedCtx?.alternatives.month || []).includes(id);
    }
    if (pageType.startsWith("workday-alt:")) {
      const id = pageType.slice(12);
      return ["classic", "deep-work", "cornell", "reflection"].includes(id) || (craftedCtx?.alternatives.workday || []).includes(id);
    }
    if (pageType.startsWith("weekend-alt:")) {
      const id = pageType.slice(12);
      return ["plans-diary", "open-journal", "same-as-workday"].includes(id) || (craftedCtx?.alternatives.weekend || []).includes(id);
    }
    if (pageType.startsWith("notes-alt:") || pageType.startsWith("day-notes-alt:")) {
      const id = pageType.startsWith("day-notes-alt:") ? pageType.slice(14) : pageType.slice(10);
      return ["dotted", "lined", "blank"].includes(id) || (craftedCtx?.alternatives.notes || []).includes(id);
    }
    if (pageType.startsWith("crafted:")) {
      const slug = pageType.slice(8);
      return (craftedCtx?.pages || []).some((p) => p.slug === slug);
    }
    return false;
  }

  // L7 part 3 (SETUP.md section 7): render pages/samplers directly from a given
  // workspace directory (candidate overlay or repo root) for the portrait
  // pixel-identity guard. Deterministic Typst renders make byte-identical PNGs
  // the proof that portrait pixels did not change.
  async function renderPagePngFromDir(
    dir: string,
    profile: string,
    pageType: string,
    configArg: string,
    fontFlags: string[],
    orientation: "portrait" | "landscape" = "portrait",
  ): Promise<{ ok: true; pngBytes: Uint8Array } | { ok: false; error: string }> {
    const token = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    const pdfOut = path.join(tmpDir, `guard-${token}.pdf`);
    const pngPrefix = path.join(tmpDir, `guard-${token}`);
    try {
      const comp = await runCmd(
        [
          "typst", "compile", ...fontFlags,
          "--input", `profile=${profile}`,
          "--input", `config=${configArg}`,
          "--input", "mode=page",
          "--input", `page_type=${pageType}`,
          "--input", `orientation=${orientation}`,
          "planner.typ", pdfOut,
        ],
        dir, 60_000,
      );
      if (comp.exitCode !== 0) return { ok: false, error: comp.stderr || comp.stdout || "Typst compile failed" };
      const ppm = await runCmd(["pdftoppm", "-r", "140", "-singlefile", "-png", pdfOut, pngPrefix], dir, 30_000);
      if (ppm.exitCode !== 0) return { ok: false, error: ppm.stderr || "pdftoppm failed" };
      return { ok: true, pngBytes: new Uint8Array(await readFile(`${pngPrefix}.png`)) };
    } finally {
      await rm(pdfOut, { force: true }).catch(() => undefined);
      await rm(`${pngPrefix}.png`, { force: true }).catch(() => undefined);
    }
  }

  async function renderSamplerPngsFromDir(
    dir: string,
    profile: string,
    configArg: string,
    fontFlags: string[],
  ): Promise<{ ok: true; pages: Uint8Array[] } | { ok: false; error: string }> {
    const token = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    const pdfOut = path.join(tmpDir, `guards-${token}.pdf`);
    const pngDir = path.join(tmpDir, `guards-${token}`);
    try {
      const comp = await runCmd(
        [
          "typst", "compile", ...fontFlags,
          "--input", `profile=${profile}`,
          "--input", `config=${configArg}`,
          "--input", "mode=sampler",
          "--input", "orientation=portrait",
          "planner.typ", pdfOut,
        ],
        dir, 120_000,
      );
      if (comp.exitCode !== 0) return { ok: false, error: comp.stderr || comp.stdout || "Typst sampler compile failed" };
      await mkdir(pngDir, { recursive: true });
      const ppm = await runCmd(["pdftoppm", "-r", "100", "-png", pdfOut, path.join(pngDir, "p")], dir, 60_000);
      if (ppm.exitCode !== 0) return { ok: false, error: ppm.stderr || "pdftoppm failed" };
      const files = (await readdir(pngDir)).filter((f) => f.endsWith(".png")).sort((a, b) =>
        Number.parseInt(a.replace(/\D+/g, ""), 10) - Number.parseInt(b.replace(/\D+/g, ""), 10));
      const pages: Uint8Array[] = [];
      for (const f of files) pages.push(new Uint8Array(await readFile(path.join(pngDir, f))));
      if (pages.length === 0) return { ok: false, error: "sampler rendered 0 pages" };
      return { ok: true, pages };
    } finally {
      await rm(pdfOut, { force: true }).catch(() => undefined);
      await rm(pngDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  const pngBytesEqual = (a: Uint8Array, b: Uint8Array): boolean =>
    a.length === b.length && a.every((v, i) => v === b[i]);

  async function renderSinglePagePng(
    profile: string,
    pageType: string,
    cfgOverride?: PlannerConfig,
    extraProfiles?: Record<string, string>,
    orientation: "portrait" | "landscape" = "portrait",
  ): Promise<{ ok: true; pngBytes: Uint8Array } | { ok: false; error: string }> {
    await ensureStudioDirs();
    const token = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    const pdfOut = path.join(tmpDir, `prev-${token}.pdf`);
    const pngPrefix = path.join(tmpDir, `prev-${token}`);
    const activeName = cli.hosted ? "2027" : await resolveActiveConfigName();
    const fontFlags = await typstFontFlags();

    try {
      const extraCfg = cfgOverride
        ? { relPath: `config/__preview-${token}.yaml`, content: Bun.YAML.stringify(cfgOverride, null, 2) }
        : undefined;
      const cfgArg = extraCfg ? extraCfg.relPath : `config/${activeName}.yaml`;

      const comp = await withTypstOverlay(
        dataPaths,
        (workRoot) =>
          runCmd(
            [
              "typst",
              "compile",
              ...fontFlags,
              "--input",
              `profile=${profile}`,
              "--input",
              `config=${cfgArg}`,
              "--input",
              "mode=page",
              "--input",
              `page_type=${pageType}`,
              "--input",
              `orientation=${orientation}`,
              "planner.typ",
              pdfOut,
            ],
            workRoot,
            60_000,
          ),
        extraCfg,
        cli.hosted || extraProfiles
          ? { immutableSymlink: cli.hosted, extraProfiles }
          : undefined,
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

  // Shared PDF build execution used by synchronous POST /api/build and streaming POST /api/build/start.
  // orientationSel selects the template export orientations (SETUP.md section 7): the full
  // diary and sampler stay portrait in L4; the landscape full diary ships in L5.
  async function executePdfBuild(
    mode: "all" | "full" | "sampler" | "templates" | "templates-all",
    profiles: string[],
    cfgToUse: PlannerConfig,
    onProgress?: (pct: number, stage: string, line?: string) => void,
    signal?: AbortSignal,
    onBeginFinalize?: () => void,
    extraProfiles?: Record<string, string>,
    downloadToken?: string,
    orientationSel: "both" | "portrait" | "landscape" = "both",
  ): Promise<{ ok: true; build: BuildRecord } | { ok: false; status: number; error: string; log?: string }> {
    const isAllKit = mode === "all";
    const isTplExport = mode === "templates" || mode === "templates-all";
    if (!isTplExport && !isAllKit && orientationSel === "landscape") {
      return {
        ok: false,
        status: 400,
        error: "Landscape orientation is not supported for full and sampler builds yet (landscape full diary ships in phase L5).",
      };
    }
    const { manifest: craftedManifest, ctx: craftedCtx } = cli.hosted
      ? { manifest: { schemaVersion: 1 as const, items: [] }, ctx: undefined }
      : await getCraftedContext();
    const primaryTypstMode = isAllKit ? "full" : mode;
    const includeTemplatesExport = isTplExport || isAllKit;
    const tplOrientations: Array<"portrait" | "landscape"> = includeTemplatesExport
      ? orientationSel === "both"
        ? ["portrait", "landscape"]
        : [orientationSel]
      : [];
    const tplSlugs =
      mode === "templates-all" || isAllKit
        ? mergedTemplateCatalog(craftedManifest).map((t) => t.slug)
        : cfgToUse.options.enabled_templates;
    if (mode === "templates" && tplSlugs.length === 0) {
      return {
        ok: false,
        status: 400,
        error: "Select at least one template in the Templates section, or choose 'All Templates (No Header)'.",
      };
    }
    const started = Date.now();
    await ensureStudioDirs();
    const buildId = `b-${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}-${crypto.randomBytes(2).toString("hex")}`;
    const bdir = path.join(buildsDir, buildId);
    await mkdir(bdir, { recursive: true });
    const buildCfgPath = path.join(bdir, "config.yaml");
    const buildCfgYaml = Bun.YAML.stringify(cfgToUse, null, 2);
    await writeFile(buildCfgPath, buildCfgYaml, "utf8");
    const cfgRel = "config/__build.yaml";
    const fontFlags = await typstFontFlags();
    const allProfsMeta = await listAllProfiles(dataPaths);
    const profLabel = (slug: string) => allProfsMeta.find((p) => p.name === slug)?.device ?? slug;

    const logs: string[] = [];
    const manifests: Record<string, Array<{ id: string; page: number }>> = {};
    const linkCounts: Record<string, number> = {};
    const artifacts: BuildArtifact[] = [];

    onProgress?.(5, `Preparing ${mode} build (${profiles.join(", ")})...`, `Build ${buildId} started (${mode}, ${profiles.join(", ")})`);

    const perProfWeight = 75 / profiles.length;

    const buildLoopErr = await withTypstOverlay(
      dataPaths,
      async (workRoot) => {
        for (let idx = 0; idx < profiles.length; idx++) {
          if (signal?.aborted) {
            return { ok: false as const, status: 499, error: "Build cancelled by user", log: logs.join("\n") };
          }
          const prof = profiles[idx]!;
          const basePct = 10 + Math.round(idx * perProfWeight);

          if (!isTplExport) {
            // ---- Primary diary / sampler document (portrait; the landscape full diary ships in L5) ----
            const pdfName = `diary-${cfgToUse.year}-${primaryTypstMode}-${prof}.pdf`;
            const pdfPath = path.join(bdir, pdfName);

            onProgress?.(basePct, `Compiling ${prof} (${primaryTypstMode})...`, `typst compile --input profile=${prof} --input mode=${primaryTypstMode} planner.typ`);
            const comp = await runCmd(
              [
                "typst",
                "compile",
                ...fontFlags,
                "--input",
                `profile=${prof}`,
                "--input",
                `config=${cfgRel}`,
                "--input",
                `mode=${primaryTypstMode}`,
                "planner.typ",
                pdfPath,
              ],
              workRoot,
              180_000,
              signal,
            );
            logs.push(`[typst compile ${prof}/${primaryTypstMode}] exit=${comp.exitCode}`);
            if (comp.stderr.trim()) logs.push(comp.stderr.trim());
            if (comp.aborted) {
              return { ok: false as const, status: 499, error: "Build cancelled by user", log: logs.join("\n") };
            }
            if (comp.exitCode !== 0) {
              return { ok: false as const, status: 500, error: `Typst compile failed for ${prof}`, log: logs.join("\n") };
            }

            onProgress?.(
              basePct + Math.round(perProfWeight * 0.4),
              `Extracting ${prof} manifest & counting links...`,
              `Compiled ${pdfName} cleanly; extracting manifest...`,
            );
            const ev = await runCmd(
              [
                "typst",
                "eval",
                ...fontFlags,
                "query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))",
                "--in",
                "planner.typ",
                "--input",
                `profile=${prof}`,
                "--input",
                `config=${cfgRel}`,
                "--input",
                `mode=${primaryTypstMode}`,
              ],
              workRoot,
              60_000,
              signal,
            );
            if (ev.aborted) {
              return { ok: false as const, status: 499, error: "Build cancelled by user", log: logs.join("\n") };
            }
            if (ev.exitCode !== 0) {
              return { ok: false as const, status: 500, error: `Manifest extraction failed for ${prof}`, log: ev.stderr };
            }
            const parsedManifest = JSON.parse(ev.stdout) as Array<{ id: string; page: number }>;
            manifests[prof] = parsedManifest;

            const st = await stat(pdfPath);
            linkCounts[prof] = await countPdfLinks(pdfPath);
            onProgress?.(
              basePct + Math.round(perProfWeight * 0.8),
              `Verified ${prof} (${parsedManifest.length} pages, ${linkCounts[prof]} links)`,
              `${prof}: ${parsedManifest.length} pages, ${linkCounts[prof]} links (${Math.round(st.size / 1024)} KB)`,
            );
            artifacts.push({
              filename: pdfName,
              label: isAllKit
                ? `${profLabel(prof)} Full Diary PDF`
                : `${profLabel(prof)} PDF (${mode})`,
              sizeBytes: st.size,
              url: `/api/builds/${buildId}/${pdfName}`,
              kind: "pdf",
            });

            if (mode === "sampler") {
              onProgress?.(basePct + Math.round(perProfWeight * 0.9), `Rendering ${prof} contact sheet...`, `Rendering contact sheet for ${prof}...`);
              const prevPrefix = path.join(bdir, `prev-${prof}`);
              const ppm = await runCmd(["pdftoppm", "-r", "120", "-png", pdfPath, prevPrefix], workRoot, 60_000, signal);
              if (ppm.aborted || signal?.aborted) {
                return { ok: false as const, status: 499, error: "Build cancelled by user", log: logs.join("\n") };
              }
              if (ppm.exitCode === 0) {
                const prevFiles = (await readdir(bdir))
                  .filter((f) => f.startsWith(`prev-${prof}-`) && f.endsWith(".png"))
                  .sort()
                  .map((f) => path.join(bdir, f));
                if (prevFiles.length > 0) {
                  const csName = `contact-sheet-${prof}.png`;
                  const csPath = path.join(bdir, csName);
                  const csRes = await renderTypstContactSheet(repoRoot, prevFiles, csPath, 4, signal);
                  await Promise.all(prevFiles.map((f) => rm(f, { force: true })));
                  if ((!csRes.ok && csRes.aborted) || signal?.aborted) {
                    return { ok: false as const, status: 499, error: "Build cancelled by user", log: logs.join("\n") };
                  }
                  if (!csRes.ok) {
                    logs.push(`WARNING: native Typst contact sheet failed for ${prof}: ${csRes.error}`);
                  }
                  if (csRes.ok) {
                    const csStat = await stat(csPath);
                    artifacts.push({
                      filename: csName,
                      label: `${profLabel(prof)} Contact Sheet`,
                      sizeBytes: csStat.size,
                      url: `/api/builds/${buildId}/${csName}`,
                      kind: "png",
                    });
                  }
                }
              }
            }
          }

          if (includeTemplatesExport) {
            // ---- Template exports: one pass per selected orientation (SETUP.md section 7) ----
            for (const tplOrientation of tplOrientations) {
              if (signal?.aborted) {
                return { ok: false as const, status: 499, error: "Build cancelled by user", log: logs.join("\n") };
              }
              const sfx = tplOrientation === "landscape" ? "-landscape" : "";
              const orientLabel = tplOrientation === "landscape" ? " (Landscape)" : "";
              const scopeName = mode === "templates" ? "enabled" : "all";
              const tplTypstMode = mode === "templates" ? "templates" : "templates-all";

              // 1. Combined headerless templates PDF (the primary document for standalone template modes)
              const tplPdfName = `templates-${cfgToUse.year}-${scopeName}-${prof}-no-header${sfx}.pdf`;
              const tplPdfPath = path.join(bdir, tplPdfName);
              onProgress?.(
                basePct + Math.round(perProfWeight * 0.5),
                `Compiling ${prof} combined headerless templates${sfx}...`,
                `Compiling ${tplPdfName} (${tplSlugs.length} templates, ${tplOrientation})...`,
              );
              const tplComp = await runCmd(
                [
                  "typst",
                  "compile",
                  ...fontFlags,
                  "--input",
                  `profile=${prof}`,
                  "--input",
                  `config=${cfgRel}`,
                  "--input",
                  `mode=${tplTypstMode}`,
                  "--input",
                  `orientation=${tplOrientation}`,
                  "planner.typ",
                  tplPdfPath,
                ],
                workRoot,
                120_000,
                signal,
              );
              logs.push(`[typst compile ${prof}/${tplTypstMode}${sfx}] exit=${tplComp.exitCode}`);
              if (tplComp.stderr.trim()) logs.push(tplComp.stderr.trim());
              if (tplComp.aborted || signal?.aborted) {
                return { ok: false as const, status: 499, error: "Build cancelled by user", log: logs.join("\n") };
              }
              if (tplComp.exitCode !== 0) {
                return { ok: false as const, status: 500, error: `Templates compile failed for ${prof} (${tplOrientation})`, log: logs.join("\n") };
              }
              const tStat = await stat(tplPdfPath);
              // Synthetic manifest for headerless template pages (they deliberately carry no anchors)
              const mkey = isTplExport ? `${prof}${sfx}` : `templates-${prof}${sfx}`;
              manifests[mkey] = tplSlugs.map((slug, i) => ({
                id: `template-bare-${slug}`,
                page: i + 1,
              }));
              linkCounts[mkey] = await countPdfLinks(tplPdfPath);
              artifacts.push({
                filename: tplPdfName,
                label: `${profLabel(prof)} Combined Templates PDF (No Header)${orientLabel}`,
                sizeBytes: tStat.size,
                url: `/api/builds/${buildId}/${tplPdfName}`,
                kind: "pdf",
              });

              // 2. Individual single-page headerless PDFs ZIP
              onProgress?.(
                basePct + Math.round(perProfWeight * 0.8),
                `Packaging individual ${prof} template PDFs${sfx} into ZIP...`,
                `Compiling ${tplSlugs.length} individual headerless PDFs for ${prof}${sfx}...`,
              );
              const indivDir = path.join(bdir, `indiv-${prof}${sfx}`);
              await mkdir(indivDir, { recursive: true });
              try {
                for (const slug of tplSlugs) {
                  if (signal?.aborted) {
                    return { ok: false as const, status: 499, error: "Build cancelled by user", log: logs.join("\n") };
                  }
                  const singlePdf = path.join(indivDir, `${slug}-${prof}${sfx}.pdf`);
                  const sc = await runCmd(
                    [
                      "typst",
                      "compile",
                      ...fontFlags,
                      "--input",
                      `profile=${prof}`,
                      "--input",
                      `config=${cfgRel}`,
                      "--input",
                      "mode=page",
                      "--input",
                      `page_type=tpl-bare:${slug}`,
                      "--input",
                      `orientation=${tplOrientation}`,
                      "planner.typ",
                      singlePdf,
                    ],
                    workRoot,
                    60_000,
                    signal,
                  );
                  if (sc.aborted || signal?.aborted) {
                    return { ok: false as const, status: 499, error: "Build cancelled by user", log: logs.join("\n") };
                  }
                  if (sc.exitCode !== 0) {
                    return { ok: false as const, status: 500, error: `Failed compiling individual template ${slug} (${prof}${sfx})`, log: sc.stderr };
                  }
                }
                const zipName = `templates-${cfgToUse.year}-${scopeName}-${prof}-individual${sfx}.zip`;
                const zipPath = path.join(bdir, zipName);
                // Bundle ZIP creation via pure-Bun ZIP writer (no python3 runtime dependency)
                try {
                  const files = (await readdir(indivDir)).filter((f) => f.endsWith(".pdf")).sort();
                  const bufs: Buffer[] = [];
                  const central: Buffer[] = [];
                  let offset = 0;
                  for (const fn of files) {
                    const data = await readFile(path.join(indivDir, fn));
                    const nameBuf = Buffer.from(fn, "utf8");
                    const crc = crc32(data);
                    const compressed = zlibDeflateRaw(data);
                    const lh = Buffer.alloc(30);
                    lh.writeUInt32LE(0x04034b50, 0);
                    lh.writeUInt16LE(20, 4); // version needed
                    lh.writeUInt16LE(0x0800, 6); // UTF-8 flag
                    lh.writeUInt16LE(8, 8); // deflate
                    lh.writeUInt32LE(crc, 14);
                    lh.writeUInt32LE(compressed.length, 18);
                    lh.writeUInt32LE(data.length, 22);
                    lh.writeUInt16LE(nameBuf.length, 26);
                    bufs.push(lh, nameBuf, compressed);
                    const ch = Buffer.alloc(46);
                    ch.writeUInt32LE(0x02014b50, 0);
                    ch.writeUInt16LE(20, 4);
                    ch.writeUInt16LE(20, 6);
                    ch.writeUInt16LE(0x0800, 8);
                    ch.writeUInt16LE(8, 10);
                    ch.writeUInt32LE(crc, 16);
                    ch.writeUInt32LE(compressed.length, 20);
                    ch.writeUInt32LE(data.length, 24);
                    ch.writeUInt16LE(nameBuf.length, 28);
                    ch.writeUInt32LE(offset, 42);
                    central.push(ch, nameBuf);
                    offset += 30 + nameBuf.length + compressed.length;
                  }
                  const cdStart = offset;
                  const eocd = Buffer.alloc(22);
                  eocd.writeUInt32LE(0x06054b50, 0);
                  eocd.writeUInt16LE(files.length, 8);
                  eocd.writeUInt16LE(files.length, 10);
                  eocd.writeUInt32LE(central.reduce((s, b) => s + b.length, 0), 12);
                  eocd.writeUInt32LE(cdStart, 16);
                  const out = Buffer.concat([...bufs, ...central, eocd]);
                  await writeFile(zipPath, out);
                } catch (zipErr: any) {
                  return { ok: false as const, status: 500, error: `Failed creating template ZIP (${prof}${sfx}): ${zipErr?.message ?? zipErr}`, log: logs.join("\n") };
                }
                const zStat = await stat(zipPath);
                artifacts.push({
                  filename: zipName,
                  label: `${profLabel(prof)} Individual PDFs (ZIP)${orientLabel}`,
                  sizeBytes: zStat.size,
                  url: `/api/builds/${buildId}/${zipName}`,
                  kind: "zip",
                });
              } finally {
                await rm(indivDir, { recursive: true, force: true }).catch(() => undefined);
              }

              // 3. Individual native-resolution headerless PNGs ZIP (Supernote MyStyle / tablet templates)
              const pngPpi = nativeTemplatePpi(prof);
              onProgress?.(
                basePct + Math.round(perProfWeight * 0.88),
                `Packaging individual ${prof} template PNGs${sfx} into ZIP (${tplSlugs.length} files)...`,
                `Rendering ${tplSlugs.length} native-resolution PNG templates for ${prof}${sfx} (${pngPpi} PPI)...`,
              );
              const indivPngDir = path.join(bdir, `indiv-png-${prof}${sfx}`);
              await mkdir(indivPngDir, { recursive: true });
              try {
                const pc = await runCmd(
                  [
                    "typst",
                    "compile",
                    ...fontFlags,
                    "--format",
                    "png",
                    "--ppi",
                    String(pngPpi),
                    "--input",
                    `profile=${prof}`,
                    "--input",
                    `config=${cfgRel}`,
                    "--input",
                    `mode=${tplTypstMode}`,
                    "--input",
                    `orientation=${tplOrientation}`,
                    "planner.typ",
                    path.join(indivPngDir, "page-{0p}.png"),
                  ],
                  workRoot,
                  120_000,
                  signal,
                );
                if (pc.aborted || signal?.aborted) {
                  return { ok: false as const, status: 499, error: "Build cancelled by user", log: logs.join("\n") };
                }
                if (pc.exitCode !== 0) {
                  logs.push(pc.stderr.trim());
                  return { ok: false as const, status: 500, error: `Failed rendering template PNGs (${prof}${sfx})`, log: logs.join("\n") };
                }
                const renderedPngs = (await readdir(indivPngDir))
                  .filter((f) => f.endsWith(".png"))
                  .sort((a, b) => Number.parseInt(a.replace(/\D+/g, ""), 10) - Number.parseInt(b.replace(/\D+/g, ""), 10));
                if (renderedPngs.length !== tplSlugs.length) {
                  return {
                    ok: false as const,
                    status: 500,
                    error: `Template PNG count mismatch for ${prof}${sfx}: expected ${tplSlugs.length}, got ${renderedPngs.length}`,
                    log: logs.join("\n"),
                  };
                }
                const pngZipEntries: Array<{ name: string; data: Uint8Array }> = [];
                for (let ti = 0; ti < tplSlugs.length; ti++) {
                  const pngData = new Uint8Array(await readFile(path.join(indivPngDir, renderedPngs[ti]!)));
                  pngZipEntries.push({ name: `${tplSlugs[ti]}-${prof}${sfx}.png`, data: pngData });
                }
                const pngZipName = `templates-${cfgToUse.year}-${scopeName}-${prof}-individual-png${sfx}.zip`;
                const pngZipPath = path.join(bdir, pngZipName);
                const pngZipBytes = createZipArchive(pngZipEntries);
                await writeFile(pngZipPath, pngZipBytes);
                artifacts.push({
                  filename: pngZipName,
                  label: `${profLabel(prof)} Individual PNGs (ZIP)${orientLabel}`,
                  sizeBytes: pngZipBytes.length,
                  url: `/api/builds/${buildId}/${pngZipName}`,
                  kind: "zip",
                });
              } finally {
                await rm(indivPngDir, { recursive: true, force: true }).catch(() => undefined);
              }

              // 4. Contact sheet for standalone template modes (one per orientation)
              if (isTplExport) {
                onProgress?.(basePct + Math.round(perProfWeight * 0.9), `Rendering ${prof}${sfx} contact sheet...`, `Rendering contact sheet for ${prof}${sfx}...`);
                const prevPrefix = path.join(bdir, `prev-${prof}${sfx}`);
                const ppm = await runCmd(["pdftoppm", "-r", "120", "-png", tplPdfPath, prevPrefix], workRoot, 60_000, signal);
                if (ppm.aborted || signal?.aborted) {
                  return { ok: false as const, status: 499, error: "Build cancelled by user", log: logs.join("\n") };
                }
                if (ppm.exitCode === 0) {
                  const prevFiles = (await readdir(bdir))
                    .filter((f) => f.startsWith(`prev-${prof}${sfx}-`) && f.endsWith(".png"))
                    .sort()
                    .map((f) => path.join(bdir, f));
                  if (prevFiles.length > 0) {
                    const csName = `contact-sheet-${prof}${sfx}.png`;
                    const csPath = path.join(bdir, csName);
                    const csRes = await renderTypstContactSheet(repoRoot, prevFiles, csPath, 4, signal);
                    await Promise.all(prevFiles.map((f) => rm(f, { force: true })));
                    if ((!csRes.ok && csRes.aborted) || signal?.aborted) {
                      return { ok: false as const, status: 499, error: "Build cancelled by user", log: logs.join("\n") };
                    }
                    if (!csRes.ok) {
                      logs.push(`WARNING: native Typst contact sheet failed for ${prof}${sfx}: ${csRes.error}`);
                    }
                    if (csRes.ok) {
                      const csStat = await stat(csPath);
                      artifacts.push({
                        filename: csName,
                        label: `${profLabel(prof)} Contact Sheet${orientLabel}`,
                        sizeBytes: csStat.size,
                        url: `/api/builds/${buildId}/${csName}`,
                        kind: "png",
                      });
                    }
                  }
                }
              }
            }
          }
        }
        return null;
      },
      { relPath: cfgRel, content: buildCfgYaml },
      cli.hosted || extraProfiles
        ? { immutableSymlink: cli.hosted, extraProfiles }
        : undefined,
    );
    if (buildLoopErr) return buildLoopErr;

    if (signal?.aborted) {
      return { ok: false, status: 499, error: "Build cancelled by user", log: logs.join("\n") };
    }

    onProgress?.(90, "Verifying manifest invariants & profile parity...", "Checking manifest sequence, uniqueness, and profile parity...");

    const firstProf = profiles[0]!;
    // Primary document family per orientation (standalone template builds key by
    // profile + orientation; diary and sampler builds key by profile alone).
    const primaryKeys: string[] = isTplExport
      ? tplOrientations.map((o) => `${firstProf}${o === "landscape" ? "-landscape" : ""}`)
      : [firstProf];
    const firstManifest = manifests[primaryKeys[0]!] ?? [];
    if (firstManifest.length === 0) {
      return { ok: false, status: 500, error: "Generated manifest is empty", log: logs.join("\n") };
    }
    const uniqueIds = new Set(firstManifest.map((x) => x.id));
    if (uniqueIds.size !== firstManifest.length) {
      return { ok: false, status: 500, error: "Duplicate page label detected in manifest", log: logs.join("\n") };
    }
    if (!firstManifest.every((x, i) => x.page === i + 1)) {
      return { ok: false, status: 500, error: "Page numbering gap or overflow detected in manifest", log: logs.join("\n") };
    }
    if (mode === "full" || isAllKit) {
      const expectedTotal = computePageBreakdown(cfgToUse, craftedCtx).total;
      if (firstManifest.length !== expectedTotal) {
        return {
          ok: false,
          status: 500,
          error: `Full build produced ${firstManifest.length} pages, expected ${expectedTotal}`,
          log: logs.join("\n"),
        };
      }
    }

    let parityOk = true;
    for (let ki = 0; ki < primaryKeys.length; ki++) {
      const keyJson = JSON.stringify(manifests[primaryKeys[ki]!]);
      const orientSfx = isTplExport ? (tplOrientations[ki] === "landscape" ? "-landscape" : "") : "";
      for (const prof of profiles.slice(1)) {
        if (JSON.stringify(manifests[`${prof}${orientSfx}`]) !== keyJson) {
          parityOk = false;
          logs.push(`ERROR: Manifest parity mismatch between ${firstProf} and ${prof} (${primaryKeys[ki]})!`);
        }
      }
    }
    if (!parityOk) {
      return { ok: false, status: 500, error: "Profile manifest parity mismatch (Manta != Paper Pro)", log: logs.join("\n") };
    }

    // Point of no return: check cancellation one final time before entering final persistence
    if (signal?.aborted) {
      return { ok: false, status: 499, error: "Build cancelled by user", log: logs.join("\n") };
    }
    onBeginFinalize?.();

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

    // For `all` mode, package every generated artifact into one convenience Complete Kit ZIP
    if (isAllKit) {
      onProgress?.(95, "Packaging Complete Kit bundle (.zip)...", "Bundling diary PDFs, combined templates, individual template ZIPs & manifest...");
      const bundleEntries: Array<{ name: string; data: Uint8Array }> = [];
      for (const art of artifacts) {
        const bytes = new Uint8Array(await readFile(path.join(bdir, art.filename)));
        bundleEntries.push({ name: art.filename, data: bytes });
      }
      const kitZipName = `diary-${cfgToUse.year}-complete-bundle.zip`;
      const kitZipPath = path.join(bdir, kitZipName);
      const kitBytes = createZipArchive(bundleEntries);
      await writeFile(kitZipPath, kitBytes);
      artifacts.unshift({
        filename: kitZipName,
        label: "Complete Kit Bundle (All PDFs + ZIPs)",
        sizeBytes: kitBytes.length,
        url: `/api/builds/${buildId}/${kitZipName}`,
        kind: "zip",
      });
    }

    const finalArtifacts = downloadToken
      ? artifacts.map((a) => ({ ...a, url: `${a.url}?token=${encodeURIComponent(downloadToken)}` }))
      : artifacts;

    const record: BuildRecord = {
      id: buildId,
      createdAt: new Date().toISOString(),
      mode,
      profiles,
      pageCount: firstManifest.length,
      parityOk,
      linkCounts,
      durationMs: Date.now() - started,
      artifacts: finalArtifacts,
      log: logs.join("\n"),
    };
    await atomicWrite(path.join(bdir, "meta.json"), JSON.stringify(record, null, 2));
    if (downloadToken) {
      buildTokens.set(buildId, { token: downloadToken, expiresAt: Date.now() + hc.buildTtlMin * 60_000 });
    }
    onProgress?.(100, `Build complete (${record.pageCount} pages, parity OK)`, `Done in ${(record.durationMs / 1000).toFixed(1)}s — ${record.pageCount} pages ready.`);
    return { ok: true, build: record };
  }

  async function loadBuiltinHostedDefaults() {
    const builtinCfgRaw = await readFile(path.join(dataPaths.appRoot, "config", "2027.yaml"), "utf8");
    const config = normalizeConfig(Bun.YAML.parse(builtinCfgRaw));
    const profDir = path.join(dataPaths.appRoot, "profiles");
    const pFiles = (await readdir(profDir)).filter((f) => f.endsWith(".yaml")).sort();
    const profileList = [];
    const profilesMap: Record<string, Record<string, any>> = {};
    for (const f of pFiles) {
      const slug = f.replace(/\.yaml$/, "");
      const prof = Bun.YAML.parse(await readFile(path.join(profDir, f), "utf8")) as Record<string, any>;
      profilesMap[slug] = prof;
      profileList.push({ name: slug, device: String(prof.device || slug), color: Boolean(prof.color), source: "builtin" as const, profile: prof });
    }
    return { config, profileList, profilesMap };
  }

  function isHostedBlockedRoute(method: string, pathname: string): boolean {
    if (!pathname.startsWith("/api/")) return false;
    if (pathname === "/api/state" && method === "GET") return false;
    if (pathname === "/api/preview" && method === "POST") return false;
    if ((pathname === "/api/build" || pathname === "/api/build/start") && method === "POST") return false;
    if (/^\/api\/runs\/[^/]+\/events$/.test(pathname) && method === "GET") return false;
    if (/^\/api\/runs\/[^/]+\/cancel$/.test(pathname) && method === "POST") return false;
    if (/^\/api\/builds\/[^/]+\/[^/]+$/.test(pathname) && method === "GET") return false;
    // All other /api/* routes (LLM, annotations, crafted, server configs/profiles, feedback, builds list/delete, templates-overrides, bundle) are disabled in hosted mode
    return true;
  }

  async function handleRequest(req: Request, serverRef?: { requestIP?: (r: Request) => { address: string } | null }): Promise<Response> {
    const url = new URL(req.url);
    const pathname = url.pathname;
    const peerIp = serverRef?.requestIP?.(req)?.address || "local";
    const clientIp = extractClientIp(req, hc.trustProxy, peerIp);

    try {
      // ---------- HEALTHCHECK (DOCKER / K8S) ----------
      if (req.method === "GET" && pathname === "/healthz") {
        return jsonRes({
          ok: true,
          hosted: cli.hosted,
          queue: buildQueue.getStats(),
          previews: previewSemaphore.getStats(),
          cache: previewCache.getStats(),
        });
      }

      if (cli.hosted && isHostedBlockedRoute(req.method, pathname)) {
        return jsonRes({ error: "This feature is disabled in hosted multi-user mode." }, 403);
      }

      // ---------- API: STATE ----------
      if (req.method === "GET" && pathname === "/api/state") {
        if (cli.hosted) {
          const { config, profileList, profilesMap } = await loadBuiltinHostedDefaults();
          return jsonRes({
            activeConfig: "2027",
            configNames: ["2027"],
            config,
            profiles: profilesMap,
            profileList,
            templateOverrides: [],
            templateVersions: [],
            crafted: [],
            breakdown: computePageBreakdown(config),
            pageCatalog: PAGE_CATALOG,
            templateCatalog: TEMPLATE_CATALOG.map((t) => ({ ...t, crafted: false })),
            builds: [],
            requests: [],
            feedback: [],
            studio: {
              hosted: true,
              dataDir: "browser-local",
              isRepoDataDir: false,
              llmEnabled: false,
              inboxDir: "",
              llmConfig: null,
              apiKeyPresent: false,
              queue: buildQueue.getStats(),
              limits: {
                buildConcurrency: hc.buildConcurrency,
                previewConcurrency: hc.previewConcurrency,
                queueMax: hc.queueMax,
                rateLimitBuilds: hc.rateLimitBuilds,
                rateLimitWindowSec: hc.rateLimitWindowSec,
                buildTtlMin: hc.buildTtlMin,
              },
            },
            locks: { buildBusy: false, llmBusy: false },
          });
        }

        await ensureStudioDirs();
        const [activeCfg, configNames, profileList, builds, requests, feedback, templateOverrides, tplVersions, craftedRes] = await Promise.all([
          resolveActiveConfigName(),
          listConfigNames(dataPaths),
          listAllProfiles(dataPaths),
          listBuilds(),
          readJsonStore<PageRequest[]>(requestsPath, []),
          readJsonStore<FeedbackItem[]>(feedbackPath, []),
          listPrivateTemplateOverrides(dataPaths),
          listVersionedTemplates(dataPaths),
          getCraftedContext(),
        ]);
        const config = await loadNamedConfig(dataPaths, activeCfg);
        const profilesMap: Record<string, Record<string, any>> = {};
        for (const p of profileList) profilesMap[p.name] = p.profile;
        const llmCfg = await loadPersistedLlmConfig();
        return jsonRes({
          activeConfig: activeCfg,
          configNames,
          config,
          profiles: profilesMap,
          profileList,
          templateOverrides,
          templateVersions: tplVersions,
          crafted: craftedRes.manifest.items,
          breakdown: computePageBreakdown(config, craftedRes.ctx),
          pageCatalog: PAGE_CATALOG,
          templateCatalog: mergedTemplateCatalog(craftedRes.manifest),
          builds,
          requests,
          feedback,
          studio: {
            dataDir: dataPaths.dataDir,
            isRepoDataDir: dataPaths.isRepoDataDir,
            llmEnabled: cli.llmEnabled,
            inboxDir: inboxRequestsDir,
            llmConfig: llmCfg,
            apiKeyPresent: Boolean(process.env[llmCfg.apiKeyEnv]),
          },
          locks: { buildBusy, llmBusy: workspaceBusy },
        });
      }

      // ---------- API: NAMED CONFIGS (M1) ----------
      if (req.method === "GET" && pathname === "/api/configs") {
        const [activeCfg, configNames] = await Promise.all([resolveActiveConfigName(), listConfigNames(dataPaths)]);
        return jsonRes({ activeConfig: activeCfg, configs: configNames });
      }

      if (req.method === "POST" && pathname === "/api/configs") {
        if (workspaceBusy || buildBusy) return jsonRes({ error: "Workspace or build is busy" }, 409);
        workspaceBusy = true;
        try {
          const body = (await req.json()) as { name?: string; fromConfig?: string };
          const name = String(body.name ?? "").trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
          if (!SAFE_NAME_RE.test(name)) {
            return jsonRes({ error: "Config name must match [a-z0-9_-] (e.g. work-2027)" }, 400);
          }
          const existing = await listConfigNames(dataPaths);
          if (existing.includes(name)) return jsonRes({ error: `Config '${name}' already exists` }, 409);
          const sourceName = body.fromConfig && existing.includes(body.fromConfig) ? body.fromConfig : await resolveActiveConfigName();
          const baseCfg = await loadNamedConfig(dataPaths, sourceName);
          await saveNamedConfig(dataPaths, name, baseCfg);
          await setActiveConfigName(name);
          const { ctx: craftedCtx } = await getCraftedContext();
          return jsonRes({ ok: true, activeConfig: name, configNames: await listConfigNames(dataPaths), config: baseCfg, breakdown: computePageBreakdown(baseCfg, craftedCtx) }, 201);
        } finally {
          workspaceBusy = false;
        }
      }

      const selCfgMatch = pathname.match(/^\/api\/configs\/([^/]+)\/select$/);
      if (req.method === "PUT" && selCfgMatch) {
        const name = selCfgMatch[1]!;
        if (!SAFE_NAME_RE.test(name)) return jsonRes({ error: "Invalid config name" }, 400);
        if (workspaceBusy || buildBusy) return jsonRes({ error: "Workspace or build is busy" }, 409);
        workspaceBusy = true;
        try {
          const existing = await listConfigNames(dataPaths);
          if (!existing.includes(name)) return jsonRes({ error: `Config '${name}' not found` }, 404);
          await setActiveConfigName(name);
          const config = await loadNamedConfig(dataPaths, name);
          const { ctx: craftedCtx } = await getCraftedContext();
          return jsonRes({ ok: true, activeConfig: name, config, breakdown: computePageBreakdown(config, craftedCtx) });
        } finally {
          workspaceBusy = false;
        }
      }

      const delCfgMatch = pathname.match(/^\/api\/configs\/([^/]+)$/);
      if (req.method === "DELETE" && delCfgMatch) {
        const name = delCfgMatch[1]!;
        if (!SAFE_NAME_RE.test(name)) return jsonRes({ error: "Invalid config name" }, 400);
        if (workspaceBusy || buildBusy) return jsonRes({ error: "Workspace or build is busy" }, 409);
        workspaceBusy = true;
        try {
          const deleted = await deleteNamedConfig(dataPaths, name);
          if (!deleted) return jsonRes({ error: `Config '${name}' not found` }, 404);
          const remaining = await listConfigNames(dataPaths);
          const nextActive = remaining[0] ?? "2027";
          if (activeConfigName === name) await setActiveConfigName(nextActive);
          const config = await loadNamedConfig(dataPaths, await resolveActiveConfigName());
          const { ctx: craftedCtx } = await getCraftedContext();
          return jsonRes({ ok: true, activeConfig: await resolveActiveConfigName(), configNames: remaining, config, breakdown: computePageBreakdown(config, craftedCtx) });
        } catch (err) {
          return jsonRes({ error: err instanceof Error ? err.message : String(err) }, 400);
        } finally {
          workspaceBusy = false;
        }
      }

      // ---------- API: PRIVATE TEMPLATE OVERRIDES (M1) ----------
      if (req.method === "GET" && pathname === "/api/templates-overrides") {
        return jsonRes({ overrides: await listPrivateTemplateOverrides(dataPaths) });
      }

      if (req.method === "DELETE" && pathname === "/api/templates-overrides") {
        if (workspaceBusy || buildBusy) return jsonRes({ error: "Workspace or build is busy" }, 409);
        const rel = url.searchParams.get("path") ?? "";
        workspaceBusy = true;
        try {
          const removed = await resetPrivateTemplateOverride(dataPaths, rel);
          if (!removed) return jsonRes({ error: `No private override found for '${rel}'` }, 404);
          return jsonRes({ ok: true, overrides: await listPrivateTemplateOverrides(dataPaths) });
        } catch (err) {
          return jsonRes({ error: err instanceof Error ? err.message : String(err) }, 400);
        } finally {
          workspaceBusy = false;
        }
      }

      // ---------- API: LLM CONFIG ----------
      if (req.method === "GET" && pathname === "/api/llm-config") {
        const llmCfg = await loadPersistedLlmConfig();
        if (cli.llmEnabled && cachedPiModels === null) {
          cachedPiModels = await listAvailablePiModels();
        }
        return jsonRes({
          llmEnabled: cli.llmEnabled,
          inboxDir: inboxRequestsDir,
          llmConfig: llmCfg,
          apiKeyPresent: Boolean(process.env[llmCfg.apiKeyEnv]),
          availableModels: cachedPiModels ?? [],
        });
      }

      if (req.method === "PUT" && pathname === "/api/llm-config") {
        if (!cli.llmEnabled) {
          return jsonRes({ error: "LLM functions are disabled. Start server with --enable-llm to configure or run LLM loops." }, 403);
        }
        const body = await req.json();
        const checked = validateLlmConfig(body);
        if (!checked.ok) return jsonRes({ error: "Invalid LLM config", errors: checked.errors }, 400);
        activeLlmConfig = checked.config;
        await atomicWrite(llmConfigPath, JSON.stringify(activeLlmConfig, null, 2));
        return jsonRes({
          ok: true,
          llmConfig: activeLlmConfig,
          apiKeyPresent: Boolean(process.env[activeLlmConfig.apiKeyEnv]),
        });
      }

      // ---------- API: ANNOTATIONS (M3) ----------
      // Save a graphical annotation session: annotated.png (optional) + annotations.json + ready-to-run prompt.
      // When LLM is disabled, saves to the offline inbox; when enabled (and repo-local), queues as a request.
      if (req.method === "POST" && pathname === "/api/annotations") {
        await ensureStudioDirs();
        const body = (await req.json()) as {
          session?: unknown;
          annotatedPngBase64?: string;
        };
        const check = validateAnnotationSession(body.session);
        if (!check.ok) return jsonRes({ error: "Invalid annotation session", errors: check.errors }, 400);
        const session = check.session;

        // Validate profile and pageType against the SAME rules as preview/requests before persisting anything
        if (!(await isKnownProfile(session.profile))) {
          return jsonRes({ error: `Unknown profile '${session.profile}'` }, 400);
        }
        const curCfg = await loadConfig();
        const { ctx: craftedCtx } = await getCraftedContext();
        if (!isValidPageType(session.pageType, curCfg, craftedCtx)) {
          return jsonRes({ error: `Invalid pageType '${session.pageType}'` }, 400);
        }

        // Validate the composite PNG completely BEFORE writing anything to disk
        let pngBytes: Buffer | null = null;
        if (typeof body.annotatedPngBase64 === "string" && body.annotatedPngBase64.length > 0) {
          const PNG_RE = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
          if (!PNG_RE.test(body.annotatedPngBase64) || body.annotatedPngBase64.length > 12_000_000) {
            return jsonRes({ error: "annotatedPngBase64 must be a data:image/png base64 string under 12 MB" }, 400);
          }
          pngBytes = Buffer.from(body.annotatedPngBase64.slice("data:image/png;base64,".length), "base64");
          // Full 8-byte PNG signature check
          const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
          if (pngBytes.length < 8 || !pngBytes.subarray(0, 8).equals(PNG_SIG)) {
            return jsonRes({ error: "annotatedPngBase64 does not decode to a PNG (invalid signature)" }, 400);
          }
        }

        const now = new Date().toISOString();
        const annId = `ann-${Date.now().toString(36)}-${crypto.randomBytes(2).toString("hex")}`;
        const annDir = path.join(dataPaths.annotationsDir, annId);
        await mkdir(annDir, { recursive: true });
        try {
          await atomicWrite(path.join(annDir, "annotations.json"), JSON.stringify(session, null, 2));
          if (pngBytes) {
            await writeFile(path.join(annDir, "annotated.png"), pngBytes);
          }
        } catch (writeErr) {
          // Clean up the partially-written annotation dir on failure
          await rm(annDir, { recursive: true, force: true }).catch(() => undefined);
          throw writeErr;
        }

        // Build the ready-to-run prompt text from exact pt coordinates
        const promptText = annotationsToPromptText(session);
        const annRequest: PageRequest = {
          id: `req-${annId}`,
          createdAt: now,
          updatedAt: now,
          kind: "change",
          targetPage: session.pageType,
          title: `Annotated: ${session.pageType}`,
          prompt: promptText,
          profile: session.profile,
          orientation: session.orientation ?? "portrait",
          status: cli.llmEnabled ? "draft" : "saved",
          savedPath: null,
          beforePreviewUrl: null,
          iterations: [],
        };
        try {
          const inboxMd = await saveRequestToInbox(annRequest);
          annRequest.savedPath = inboxMd;
          await withStoreLock(requestsPath, async () => {
            const list = await readJsonStore<PageRequest[]>(requestsPath, []);
            list.unshift(annRequest);
            await atomicWrite(requestsPath, JSON.stringify(list, null, 2));
          });
        } catch (persistErr) {
          // Roll back annotation dir AND BOTH inbox paths derived independently from the request id
          await rm(annDir, { recursive: true, force: true }).catch(() => undefined);
          const mdPath = path.join(inboxRequestsDir, `${annRequest.id}.md`);
          const jsonPath = path.join(inboxRequestsDir, `${annRequest.id}.json`);
          await rm(mdPath, { force: true }).catch(() => undefined);
          await rm(jsonPath, { force: true }).catch(() => undefined);
          throw persistErr;
        }
        return jsonRes(
          {
            ok: true,
            annotationId: annId,
            annotationsDir: path.join(dataPaths.annotationsDir, annId),
            request: annRequest,
            llmEnabled: cli.llmEnabled,
          },
          201,
        );
      }

      // ---------- API: TEMPLATE VERSIONS (M4) ----------
      if (req.method === "GET" && pathname === "/api/template-versions") {
        const list = await listVersionedTemplates(dataPaths);
        return jsonRes({ templates: list });
      }

      const tvSwitch = pathname.match(/^\/api\/template-versions\/switch$/);
      if (req.method === "PUT" && tvSwitch) {
        if (workspaceBusy || buildBusy) return jsonRes({ error: "Workspace or build is busy" }, 409);
        workspaceBusy = true;
        try {
          const body = (await req.json()) as { templatePath?: string; version?: number };
          const rel = String(body.templatePath ?? "").replace(/\\/g, "/");
          if (!isValidTemplateRelPath(rel)) return jsonRes({ error: `Invalid template path '${rel}'` }, 400);
          const version = Number(body.version);
          if (!Number.isInteger(version) || version < 0) {
            return jsonRes({ error: "version must be 0 (default) or a positive integer" }, 400);
          }
          const meta = await switchTemplateVersion(dataPaths, rel, version);
          return jsonRes({ ok: true, meta });
        } catch (err) {
          return jsonRes({ error: err instanceof Error ? err.message : String(err) }, 400);
        } finally {
          workspaceBusy = false;
        }
      }

      const tvRead = pathname.match(/^\/api\/template-versions\/content$/);
      if (req.method === "POST" && tvRead) {
        const body = (await req.json()) as { templatePath?: string; version?: number };
        const rel = String(body.templatePath ?? "").replace(/\\/g, "/");
        if (!isValidTemplateRelPath(rel)) return jsonRes({ error: `Invalid template path '${rel}'` }, 400);
        const version = Number(body.version ?? 0);
        if (!Number.isInteger(version) || version < 0) return jsonRes({ error: "version must be >= 0" }, 400);
        try {
          const content = await readTemplateVersionContent(dataPaths, rel, version);
          return jsonRes({ ok: true, content });
        } catch (err) {
          return jsonRes({ error: err instanceof Error ? err.message : String(err) }, 404);
        }
      }

      // ---------- API: CRAFTED PAGES & LAYOUT ALTERNATIVES (LLM-MODE DESIGNER) ----------
      if (req.method === "GET" && pathname === "/api/crafted") {
        const { manifest } = await getCraftedContext();
        return jsonRes({ items: manifest.items });
      }

      const craftedDiffMatch = pathname.match(/^\/api\/crafted\/([a-z0-9-]+)\/diff$/);
      if (req.method === "GET" && craftedDiffMatch) {
        const slug = craftedDiffMatch[1]!;
        const { manifest } = await getCraftedContext();
        const item = manifest.items.find((it) => it.slug === slug);
        if (!item) return jsonRes({ error: `Crafted item '${slug}' not found` }, 404);
        const vParam = url.searchParams.get("version");
        const ver = vParam ? Number(vParam) : item.activeVersion;
        if (!Number.isInteger(ver) || ver < 1) return jsonRes({ error: "Invalid version" }, 400);
        const entry = item.versions.find((v) => v.version === ver);
        const operationOrientation = entry?.orientation ?? "portrait";

        // L7 (SETUP.md section 7): the diff shows the module(s) this operation
        // actually changed. The parent of each orientation's source is the most
        // recent earlier snapshot whose source REFERENCE differs, so legacy ver-1
        // assumptions and cross-orientation refinements both resolve correctly.
        const prevRefFor = (orientation: "portrait" | "landscape"): number | undefined => {
          const curRef = orientation === "landscape" ? entry?.sources?.landscape : entry?.sources?.portrait;
          const earlier = item.versions
            .filter((v) => v.version < ver)
            .slice()
            .sort((a, b) => b.version - a.version);
          for (const v of earlier) {
            const ref = orientation === "landscape" ? v.sources?.landscape : (v.sources?.portrait ?? v.version);
            if (curRef !== undefined && ref === curRef) continue; // unchanged since then
            return ref;
          }
          return undefined;
        };

        const files: FileDiffRecord[] = [];
        const orientationsToDiff: Array<"portrait" | "landscape"> =
          operationOrientation === "both" ? ["portrait", "landscape"] : [operationOrientation === "landscape" ? "landscape" : "portrait"];
        for (const orientation of orientationsToDiff) {
          const curSrc = await readCraftedItemSource(dataPaths.craftedDir, slug, ver, orientation);
          if (curSrc === null) continue;
          const prevRef = prevRefFor(orientation);
          const prevSrc = prevRef !== undefined ? await readCraftedItemSource(dataPaths.craftedDir, slug, prevRef, orientation) : undefined;
          const diff = computeUnifiedDiff(craftedItemRelPath(slug, orientation), prevSrc ?? undefined, curSrc);
          if (diff) files.push(diff);
        }
        const curSrcCheck = await readCraftedItemSource(dataPaths.craftedDir, slug, ver, "portrait");
        if (curSrcCheck === null && files.length === 0) return jsonRes({ error: "Version v" + String(ver) + " not found" }, 404);

        // Resolve the snapshot that actually exists for this version: prefer the
        // orientation whose renderer produced the historical PNGs, then probe the other.
        const resolveSnapshot = async (kind: "before" | "after", v: number): Promise<string | null> => {
          const pref = entry?.previewOrientation === "landscape" ? "landscape" : "portrait";
          const order = pref === "landscape" ? (["landscape", "portrait"] as const) : (["portrait", "landscape"] as const);
          for (const orientation of order) {
            const name = craftedSnapshotName(slug, v, kind, orientation);
            try {
              await stat(path.join(previewsDir, name));
              return `/api/previews/${name}`;
            } catch {
              // try the next orientation
            }
          }
          return null;
        };
        const beforeUrl = ver > 1 ? await resolveSnapshot("before", ver - 1) : null;
        const afterUrl = (await resolveSnapshot("after", ver)) ?? `/api/previews/${craftedSnapshotName(slug, ver, "after", entry?.previewOrientation ?? "portrait")}`;
        const orientLabel = operationOrientation === "both" ? " (both orientations)" : operationOrientation === "landscape" ? " (landscape module)" : "";
        return jsonRes({
          ok: true,
          title: `${item.title} (v${ver})`,
          subtitle: ver > 1 ? `Crafted ${item.kind} diff: v${ver - 1} -> v${ver}${orientLabel}` : `Crafted ${item.kind}: initial v${ver}${orientLabel}`,
          version: ver,
          orientation: operationOrientation,
          diffStat: formatDiffStat(files),
          files,
          beforePreviewUrl: beforeUrl,
          afterPreviewUrl: afterUrl,
        });
      }

      const craftedSrcMatch = pathname.match(/^\/api\/crafted\/([a-z0-9-]+)\/source$/);
      if (req.method === "GET" && craftedSrcMatch) {
        const slug = craftedSrcMatch[1]!;
        const vRaw = url.searchParams.get("version");
        const ver = vRaw ? Number(vRaw) : undefined;
        // L7 (SETUP.md section 7): orientation selects the module; landscape reads
        // fall back to the portrait source for grandfathered single-file items.
        const oRaw = url.searchParams.get("orientation");
        if (oRaw !== null && oRaw !== "portrait" && oRaw !== "landscape") {
          return jsonRes({ error: "Invalid orientation: must be 'portrait' or 'landscape'" }, 400);
        }
        const orientation = oRaw === "landscape" ? "landscape" : "portrait";
        const content = await readCraftedItemSource(dataPaths.craftedDir, slug, Number.isInteger(ver) ? ver : undefined, orientation);
        if (content === null) return jsonRes({ error: `Crafted item '${slug}' not found` }, 404);
        let landscapeModule = false;
        try {
          await stat(craftedItemFilePath(dataPaths.craftedDir, slug, "landscape"));
          landscapeModule = true;
        } catch {
          // no dedicated landscape module
        }
        const fallback = orientation === "landscape" && !landscapeModule;
        return jsonRes({ ok: true, slug, version: ver ?? null, orientation, landscapeModule, fallback, content });
      }

      const craftedVerMatch = pathname.match(/^\/api\/crafted\/([a-z0-9-]+)\/version$/);
      if (req.method === "PUT" && craftedVerMatch) {
        if (workspaceBusy || buildBusy) return jsonRes({ error: "Workspace or build is busy" }, 409);
        workspaceBusy = true;
        try {
          const slug = craftedVerMatch[1]!;
          const body = (await req.json()) as { version?: number };
          const ver = Number(body.version);
          if (!Number.isInteger(ver) || ver < 1) return jsonRes({ error: "version must be a positive integer" }, 400);
          const item = await switchCraftedItemVersion(dataPaths.craftedDir, slug, ver);
          if (!item) return jsonRes({ error: `Version v${ver} not found for '${slug}'` }, 404);
          const { manifest } = await getCraftedContext();
          return jsonRes({ ok: true, item, items: manifest.items });
        } finally {
          workspaceBusy = false;
        }
      }

      const craftedDelMatch = pathname.match(/^\/api\/crafted\/([a-z0-9-]+)$/);
      if (req.method === "DELETE" && craftedDelMatch) {
        if (workspaceBusy || buildBusy) return jsonRes({ error: "Workspace or build is busy" }, 409);
        workspaceBusy = true;
        try {
          const slug = craftedDelMatch[1]!;
          const removed = await deleteCraftedItem(dataPaths.craftedDir, slug);
          if (!removed) return jsonRes({ error: `Crafted item '${slug}' not found` }, 404);
          // Prune references from the active config so it stays 100% valid
          const activeName = await resolveActiveConfigName();
          const cfg = await loadNamedConfig(dataPaths, activeName);
          let pruned = false;
          if (removed.kind === "alternative") {
            if (removed.slot === "week" && cfg.options.week_variant === slug) { cfg.options.week_variant = "classic"; pruned = true; }
            if (removed.slot === "month" && cfg.options.month_variant === slug) { cfg.options.month_variant = "classic"; pruned = true; }
            if (removed.slot === "workday" && cfg.options.workday_variant === slug) { cfg.options.workday_variant = "classic"; pruned = true; }
            if (removed.slot === "weekend" && cfg.options.weekend_variant === slug) { cfg.options.weekend_variant = "plans-diary"; pruned = true; }
            if (removed.slot === "toc") {
              if (cfg.sections_nav.others_toc_variant === slug) { cfg.sections_nav.others_toc_variant = "compact-24"; pruned = true; }
              for (const sec of cfg.sections || []) {
                if (sec.toc_variant === slug) { sec.toc_variant = "compact-24"; pruned = true; }
              }
            }
            if (removed.slot === "notes") {
              if (cfg.options.weekday_notes_style === slug) { cfg.options.weekday_notes_style = "dotted"; pruned = true; }
              for (const sec of cfg.sections || []) {
                for (const p of sec.pages || []) {
                  if (p.template === slug) { p.template = "paper-dotted"; pruned = true; }
                }
              }
            }
          } else if (removed.cadence === "template") {
            const before = cfg.options.enabled_templates.length;
            cfg.options.enabled_templates = cfg.options.enabled_templates.filter((s) => s !== slug);
            if (cfg.options.enabled_templates.length !== before) pruned = true;
            for (const sec of cfg.sections || []) {
              for (const p of sec.pages || []) {
                if (p.template === slug) { p.template = "paper-dotted"; pruned = true; }
              }
            }
          } else {
            const before = cfg.options.enabled_crafted_pages.length;
            cfg.options.enabled_crafted_pages = cfg.options.enabled_crafted_pages.filter((s) => s !== slug);
            if (cfg.options.enabled_crafted_pages.length !== before) pruned = true;
          }
          if (pruned) await saveNamedConfig(dataPaths, activeName, cfg);
          const { manifest, ctx } = await getCraftedContext();
          return jsonRes({
            ok: true,
            deleted: removed,
            items: manifest.items,
            templateCatalog: mergedTemplateCatalog(manifest),
            config: cfg,
            breakdown: computePageBreakdown(cfg, ctx),
          });
        } finally {
          workspaceBusy = false;
        }
      }

      const craftedRefineMatch = pathname.match(/^\/api\/crafted\/([a-z0-9-]+)\/refine$/);
      if (req.method === "POST" && (pathname === "/api/crafted/craft" || craftedRefineMatch)) {
        if (!cli.llmEnabled) {
          return jsonRes(
            { error: "Crafting new pages and alternatives is only available in LLM mode (--enable-llm)." },
            403,
          );
        }
        if (workspaceBusy || buildBusy) return jsonRes({ error: "Another build or LLM task is already running" }, 409);

        const isRefine = Boolean(craftedRefineMatch);
        const body = (await req.json()) as Record<string, any>;
        const { manifest: currentManifest } = await getCraftedContext();
        const availableProfs = new Set((await listAllProfiles(dataPaths)).map((p) => p.name));
        const profile = typeof body.profile === "string" && availableProfs.has(body.profile) ? body.profile : "rmpro";
        const orientationRaw = body.orientation === undefined ? "portrait" : String(body.orientation);
        if (orientationRaw !== "portrait" && orientationRaw !== "landscape") {
          return jsonRes({ error: "Invalid orientation: must be 'portrait' or 'landscape'" }, 400);
        }
        const orientation: "portrait" | "landscape" = orientationRaw;

        let targetSpec: {
          slug: string;
          kind: "alternative" | "page";
          slot?: "week" | "month" | "notes" | "workday" | "weekend" | "toc";
          cadence?: "template" | "diary" | "yearly" | "quarterly" | "monthly" | "weekly";
          templateGroup?: "Structured" | "Paper";
          title: string;
          pillLabel: string;
          description: string;
          prompt: string;
        };

        let existingItem: CraftedItem | undefined;
        if (isRefine) {
          const slug = craftedRefineMatch![1]!;
          existingItem = currentManifest.items.find((it) => it.slug === slug);
          if (!existingItem) return jsonRes({ error: `Crafted item '${slug}' not found` }, 404);
          const prompt = String(body.prompt || "").trim();
          if (prompt.length < 4) return jsonRes({ error: "Refinement prompt is required" }, 400);
          targetSpec = {
            slug: existingItem.slug,
            kind: existingItem.kind,
            slot: existingItem.slot,
            cadence: existingItem.cadence,
            templateGroup: existingItem.templateGroup,
            title: typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 64) : existingItem.title,
            pillLabel:
              typeof body.pillLabel === "string" && body.pillLabel.trim()
                ? sanitizePillLabel(body.pillLabel, existingItem.title)
                : existingItem.pillLabel,
            description:
              typeof body.description === "string"
                ? body.description.trim().slice(0, 160)
                : existingItem.description,
            prompt,
          };
        } else {
          const check = validateNewCraftSpec(
            {
              slug: body.slug,
              kind: body.kind,
              slot: body.slot,
              cadence: body.cadence,
              templateGroup: body.templateGroup,
              title: body.title,
              pillLabel: body.pillLabel,
              description: body.description,
              prompt: body.prompt,
            },
            currentManifest,
          );
          if (!check.ok) return jsonRes({ error: "Invalid craft request", errors: check.errors }, 400);
          targetSpec = check.normalized;
        }

        const useReferenceLayout = body.useReferenceLayout !== false;
        const autoEnable = body.autoEnable !== false;
        const previewPageId = craftedPreviewPageId(targetSpec);
        const run = createLiveRun("llm");
        workspaceBusy = true;

        (async () => {
          let terminal: { type: "done"; stage: string; payload: any } | { type: "error"; error: string } = {
            type: "error",
            error: "Craft failed unexpectedly",
          };
          try {
            await ensureStudioDirs();
            const llmCfg = await loadPersistedLlmConfig();
            const fontFlags = await typstFontFlags();
            const activeName = await resolveActiveConfigName();

            // Capture before-preview PNG when refining an existing crafted item
            let beforePreviewUrl: string | null = null;
            if (isRefine && existingItem) {
              emitRunEvent(run, { type: "progress", pct: 6, stage: "Capturing Before preview..." });
              const beforePng = await renderSinglePagePng(profile, previewPageId, undefined, undefined, orientation);
              if (beforePng.ok) {
                const bName = craftedSnapshotName(targetSpec.slug, existingItem.activeVersion, "before", orientation);
                await writeFile(path.join(previewsDir, bName), beforePng.pngBytes);
                beforePreviewUrl = `/api/previews/${bName}`;
              }
            }

            const nowIso = new Date().toISOString();
            const prospectiveItem: CraftedItem = existingItem
              ? { ...existingItem, title: targetSpec.title, pillLabel: targetSpec.pillLabel, description: targetSpec.description }
              : {
                  slug: targetSpec.slug,
                  kind: targetSpec.kind,
                  slot: targetSpec.slot,
                  cadence: targetSpec.cadence,
                  templateGroup: targetSpec.templateGroup,
                  title: targetSpec.title,
                  pillLabel: targetSpec.pillLabel,
                  description: targetSpec.description,
                  activeVersion: 1,
                  versions: [],
                  createdAt: nowIso,
                  updatedAt: nowIso,
                };
            const prospectiveManifest: CraftedManifest = {
              schemaVersion: 1,
              items: existingItem
                ? currentManifest.items.map((it) => (it.slug === targetSpec.slug ? prospectiveItem : it))
                : [...currentManifest.items, prospectiveItem],
            };

            const isTemplate = targetSpec.kind === "page" && targetSpec.cadence === "template";
            const placeholderStub = isTemplate
              ? `// Placeholder stub for crafted template '${targetSpec.slug}'\n#let render(prof, f) = {}\n`
              : `// Placeholder stub for crafted page/alternative '${targetSpec.slug}'\n#let render(prof, cfg, ctx) = {}\n`;

            // L7 (SETUP.md section 7): per-orientation modules. Initial craft writes BOTH
            // (portrait + landscape) from one design; refine edits ONLY the requested
            // orientation's module; the first landscape refine seeds the landscape module
            // from the portrait source (which itself stays untouched).
            const hasPersistentLandscape = await (async () => {
              try {
                await stat(craftedItemFilePath(dataPaths.craftedDir, targetSpec.slug, "landscape"));
                return true;
              } catch {
                return false;
              }
            })();
            const craftOperation: "initial" | "refine-portrait" | "refine-landscape" | "first-landscape" = isRefine
              ? orientation === "landscape"
                ? hasPersistentLandscape
                  ? "refine-landscape"
                  : "first-landscape"
                : "refine-portrait"
              : "initial";

            const prePortraitSource = isRefine
              ? (await readCraftedItemSource(dataPaths.craftedDir, targetSpec.slug, undefined, "portrait")) ?? placeholderStub
              : placeholderStub;
            const seedMap: Record<string, string> = {};
            if (craftOperation === "initial") {
              seedMap[targetSpec.slug] = placeholderStub;
              seedMap[`${targetSpec.slug}.landscape`] = placeholderStub;
            } else if (craftOperation === "first-landscape") {
              // Seed the landscape module with the portrait source as design reference
              seedMap[`${targetSpec.slug}.landscape`] = prePortraitSource;
            }

            // Sibling hash guards: the module this operation must NOT touch stays
            // byte-identical from before the LLM run to after it (checked in the overlay).
            const guardedPortraitHash = craftOperation === "refine-landscape" || craftOperation === "first-landscape"
              ? await sha256File(craftedItemFilePath(dataPaths.craftedDir, targetSpec.slug, "portrait"))
              : null;
            const guardedLandscapeHash = craftOperation === "refine-portrait" && hasPersistentLandscape
              ? await sha256File(craftedItemFilePath(dataPaths.craftedDir, targetSpec.slug, "landscape"))
              : null;

            const promptText = buildCraftLlmPrompt({
              item: targetSpec,
              userPrompt: targetSpec.prompt,
              isRefine,
              useReferenceLayout,
              previewPageId,
              profile,
              configName: activeName,
              operation: craftOperation,
            });

            let generatedPortrait: string | null = null;
            let generatedLandscape: string | null = null;
            let llmOutput = "";

            await withTypstOverlay(
              dataPaths,
              async (wsRoot) => {
                emitRunEvent(run, {
                  type: "progress",
                  pct: 15,
                  stage: isRefine ? `Refining '${targetSpec.title}' with embedded LLM...` : `Designing '${targetSpec.title}' with embedded LLM...`,
                });
                const llmRes = await runLlmRequest(
                  wsRoot,
                  promptText,
                  llmCfg,
                  {
                    onLog: (line) => emitRunEvent(run, { type: "log", line }),
                    onProgress: (pct, stage) => emitRunEvent(run, { type: "progress", pct: Math.min(72, pct), stage }),
                  },
                  run.abortController.signal,
                );
                llmOutput = llmRes.output;
                if (llmRes.aborted) {
                  throw new Error("Craft run cancelled by user");
                }
                if (llmRes.exitCode !== 0) {
                  throw new Error(`Embedded LLM exited with code ${llmRes.exitCode}: ${llmRes.output.slice(-400)}`);
                }

                const portraitAbs = path.join(wsRoot, craftedItemRelPath(targetSpec.slug, "portrait"));
                const landscapeAbs = path.join(wsRoot, craftedItemRelPath(targetSpec.slug, "landscape"));
                const readModule = async (abs: string, label: string): Promise<string> => {
                  try {
                    return await readFile(abs, "utf8");
                  } catch {
                    throw new Error(`Embedded LLM did not write ${label}`);
                  }
                };
                const readOptional = async (abs: string): Promise<string | null> => {
                  try {
                    return await readFile(abs, "utf8");
                  } catch {
                    return null;
                  }
                };

                if (craftOperation === "initial") {
                  const postP = await readModule(portraitAbs, craftedItemRelPath(targetSpec.slug, "portrait"));
                  const postL = await readModule(landscapeAbs, craftedItemRelPath(targetSpec.slug, "landscape"));
                  if (!postP.trim() || postP === placeholderStub || !postL.trim() || postL === placeholderStub) {
                    throw new Error("Embedded LLM left a module unchanged from the placeholder stub");
                  }
                  generatedPortrait = postP;
                  generatedLandscape = postL;
                } else if (craftOperation === "refine-portrait") {
                  const postP = await readModule(portraitAbs, craftedItemRelPath(targetSpec.slug, "portrait"));
                  if (!postP.trim() || postP === placeholderStub) {
                    throw new Error(`Embedded LLM left ${craftedItemRelPath(targetSpec.slug, "portrait")} unchanged from placeholder`);
                  }
                  // Sibling guard: the landscape module (when present) must be untouched
                  if (guardedLandscapeHash !== null) {
                    const overlayLs = await readOptional(landscapeAbs);
                    const overlayLsHash = overlayLs === null ? null : crypto.createHash("sha256").update(overlayLs, "utf8").digest("hex");
                    if (overlayLsHash !== guardedLandscapeHash) {
                      throw new Error("Orientation guard violated: the landscape module was modified during a portrait refinement");
                    }
                  }
                  generatedPortrait = postP;
                } else {
                  // refine-landscape | first-landscape
                  const postL = await readModule(landscapeAbs, craftedItemRelPath(targetSpec.slug, "landscape"));
                  if (!postL.trim() || postL === placeholderStub) {
                    throw new Error(`Embedded LLM left ${craftedItemRelPath(targetSpec.slug, "landscape")} unchanged from placeholder`);
                  }
                  if (craftOperation === "first-landscape" && postL === prePortraitSource) {
                    throw new Error("First landscape refinement left the seeded portrait copy unchanged; it must be reworked into a landscape layout");
                  }
                  // Sibling guard: the portrait module must be untouched
                  const overlayP = await readOptional(portraitAbs);
                  const overlayPHash = overlayP === null ? null : crypto.createHash("sha256").update(overlayP, "utf8").digest("hex");
                  if (overlayPHash !== guardedPortraitHash) {
                    throw new Error("Orientation guard violated: the portrait module was modified during a landscape refinement");
                  }
                  generatedLandscape = postL;
                }

                // Verify Typst compiles cleanly on the mandatory matrix:
                // (manta, rmpro, selected profile) x (portrait, landscape), inside the overlay sandbox.
                // Failure blocks save (generatedSource stays unset and the run errors out).
                emitRunEvent(run, { type: "progress", pct: 78, stage: "Verifying Typst compilation (profiles x orientations)..." });
                const checkProfiles = [...new Set(["manta", "rmpro", profile])];
                const orientations = ["portrait", "landscape"] as const;
                for (const profName of checkProfiles) {
                  for (const orientationName of orientations) {
                    const checkPdf = path.join(tmpDir, `craft-verify-${targetSpec.slug}-${profName}-${orientationName}-${Date.now()}.pdf`);
                    try {
                      const comp = await runCmd(
                        [
                          "typst",
                          "compile",
                          ...fontFlags,
                          "--input",
                          `profile=${profName}`,
                          "--input",
                          `config=config/${activeName}.yaml`,
                          "--input",
                          "mode=page",
                          "--input",
                          `page_type=${previewPageId}`,
                          "--input",
                          `orientation=${orientationName}`,
                          "planner.typ",
                          checkPdf,
                        ],
                        wsRoot,
                        60_000,
                        run.abortController.signal,
                      );
                      if (comp.exitCode !== 0) {
                        throw new Error(`Typst verification failed for '${profName}' (${orientationName}): ${(comp.stderr || comp.stdout).slice(0, 600)}`);
                      }
                      emitRunEvent(run, { type: "log", line: `Verified Typst compile OK on ${profName} (${orientationName})` });
                    } finally {
                      await rm(checkPdf, { force: true }).catch(() => undefined);
                    }
                  }
                }
              },
              undefined,
              {
                craftedManifestOverride: prospectiveManifest,
                seedCraftedFiles: seedMap,
              },
            );

            if (generatedPortrait === null && generatedLandscape === null) {
              throw new Error("Crafted source was not produced");
            }

            emitRunEvent(run, { type: "progress", pct: 88, stage: "Saving versioned crafted item..." });
            const baseVersion = existingItem ? existingItem.activeVersion : null;
            const savedItem = await upsertCraftedItemVersion(
              dataPaths.craftedDir,
              {
                slug: targetSpec.slug,
                kind: targetSpec.kind,
                slot: targetSpec.slot,
                cadence: targetSpec.cadence,
                templateGroup: targetSpec.templateGroup,
                title: targetSpec.title,
                pillLabel: targetSpec.pillLabel,
                description: targetSpec.description,
              },
              craftOperation === "initial"
                ? { portrait: generatedPortrait!, landscape: generatedLandscape! }
                : craftOperation === "refine-portrait"
                  ? { portrait: generatedPortrait! }
                  : { landscape: generatedLandscape! },
              targetSpec.prompt,
              llmOutput.split("\n").find((l) => l.trim().length > 0) || targetSpec.prompt,
              null,
              {
                orientation: craftOperation === "initial" ? "both" : craftOperation === "refine-portrait" ? "portrait" : "landscape",
                baseVersion,
                previewOrientation: orientation,
              },
            );

            // Auto-enable newly crafted item in the active config when requested
            const cfg = await loadNamedConfig(dataPaths, activeName);
            if (autoEnable && !isRefine) {
              if (savedItem.kind === "alternative") {
                if (savedItem.slot === "week") cfg.options.week_variant = savedItem.slug;
                else if (savedItem.slot === "month") cfg.options.month_variant = savedItem.slug;
                else if (savedItem.slot === "workday") cfg.options.workday_variant = savedItem.slug;
                else if (savedItem.slot === "weekend") cfg.options.weekend_variant = savedItem.slug;
                else if (savedItem.slot === "notes") cfg.options.weekday_notes_style = savedItem.slug;
                else if (savedItem.slot === "toc" && cfg.sections.length > 0) cfg.sections[0]!.toc_variant = savedItem.slug;
              } else if (savedItem.cadence === "template") {
                if (!cfg.options.enabled_templates.includes(savedItem.slug)) {
                  cfg.options.enabled_templates.push(savedItem.slug);
                }
              } else {
                if (!cfg.options.enabled_crafted_pages.includes(savedItem.slug)) {
                  cfg.options.enabled_crafted_pages.push(savedItem.slug);
                }
              }
              await saveNamedConfig(dataPaths, activeName, cfg);
            }

            emitRunEvent(run, { type: "progress", pct: 94, stage: "Rendering live preview..." });
            let afterPreviewUrl: string | null = null;
            const afterPng = await renderSinglePagePng(profile, previewPageId, cfg, undefined, orientation);
            if (afterPng.ok) {
              const aName = craftedSnapshotName(savedItem.slug, savedItem.activeVersion, "after", orientation);
              await writeFile(path.join(previewsDir, aName), afterPng.pngBytes);
              afterPreviewUrl = `/api/previews/${aName}`;
            }

            const { manifest: nextManifest, ctx: nextCtx } = await getCraftedContext();
            // Diffs: initial craft shows BOTH added modules; refine shows only the
            // orientation-specific module that changed (SETUP.md section 7).
            const craftedDiffFiles = [];
            if (craftOperation === "initial") {
              const dP = computeUnifiedDiff(craftedItemRelPath(savedItem.slug, "portrait"), undefined, generatedPortrait!);
              const dL = computeUnifiedDiff(craftedItemRelPath(savedItem.slug, "landscape"), undefined, generatedLandscape!);
              if (dP) craftedDiffFiles.push(dP);
              if (dL) craftedDiffFiles.push(dL);
            } else if (craftOperation === "refine-portrait") {
              const dP = computeUnifiedDiff(craftedItemRelPath(savedItem.slug, "portrait"), prePortraitSource, generatedPortrait!);
              if (dP) craftedDiffFiles.push(dP);
            } else {
              const preL = craftOperation === "first-landscape" ? prePortraitSource : undefined;
              const dL = computeUnifiedDiff(craftedItemRelPath(savedItem.slug, "landscape"), preL, generatedLandscape!);
              if (dL) craftedDiffFiles.push(dL);
            }
            terminal = {
              type: "done",
              stage: isRefine ? `Refined '${savedItem.title}' (v${savedItem.activeVersion})` : `Crafted '${savedItem.title}' (v${savedItem.activeVersion})`,
              payload: {
                item: savedItem,
                items: nextManifest.items,
                templateCatalog: mergedTemplateCatalog(nextManifest),
                config: cfg,
                breakdown: computePageBreakdown(cfg, nextCtx),
                previewPageId,
                beforePreviewUrl,
                afterPreviewUrl,
                diffStat: formatDiffStat(craftedDiffFiles),
                diffFiles: craftedDiffFiles,
                output: llmOutput,
              },
            };
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            terminal = { type: "error", error: run.abortController.signal.aborted ? "Craft run cancelled" : msg };
          } finally {
            workspaceBusy = false;
          }
          if (terminal.type === "done") {
            emitRunEvent(run, { type: "done", pct: 100, stage: terminal.stage, payload: terminal.payload });
          } else {
            emitRunEvent(run, { type: "error", error: terminal.error });
          }
        })();

        return jsonRes({ runId: run.id, slug: targetSpec.slug, previewPageId }, 202);
      }

      // ---------- API: PORTABLE CUSTOMIZATION BUNDLE EXPORT / INSPECT / IMPORT ----------
      if (req.method === "POST" && pathname === "/api/bundle/export") {
        try {
          const body = (await req.json().catch(() => ({}))) as {
            craftedSlugs?: string[] | "all" | "none";
            templatePaths?: string[] | "all" | "none";
            profileNames?: string[] | "all" | "none";
            configNames?: string[] | "current" | "all" | "none";
            includeVersions?: boolean;
          };
          const activeCfg = await resolveActiveConfigName();
          const { zipBytes, filename } = await exportCustomizationBundle(dataPaths, {
            craftedSlugs: body.craftedSlugs,
            templatePaths: body.templatePaths,
            profileNames: body.profileNames,
            configNames: body.configNames,
            activeConfigName: activeCfg,
            includeVersions: Boolean(body.includeVersions),
          });
          return new Response(zipBytes, {
            status: 200,
            headers: {
              "Content-Type": "application/zip",
              "Content-Disposition": `attachment; filename="${filename}"`,
              "Cache-Control": "no-store",
            },
          });
        } catch (err) {
          return jsonRes({ error: err instanceof Error ? err.message : String(err) }, 400);
        }
      }

      if (req.method === "POST" && pathname === "/api/bundle/inspect") {
        try {
          const ct = req.headers.get("content-type") || "";
          let zipBytes: Uint8Array;
          if (ct.includes("application/zip") || ct.includes("application/octet-stream")) {
            zipBytes = new Uint8Array(await req.arrayBuffer());
          } else {
            const body = (await req.json()) as { zipBase64?: string };
            if (!body?.zipBase64 || typeof body.zipBase64 !== "string") {
              return jsonRes({ error: "zipBase64 is required" }, 400);
            }
            const clean = body.zipBase64.replace(/^data:[^;]+;base64,/, "");
            zipBytes = new Uint8Array(Buffer.from(clean, "base64"));
          }
          const inspected = await inspectCustomizationBundle(dataPaths, zipBytes);
          return jsonRes({ ok: true, ...inspected });
        } catch (err) {
          return jsonRes({ error: err instanceof Error ? err.message : String(err) }, 400);
        }
      }

      if (req.method === "POST" && pathname === "/api/bundle/import") {
        if (workspaceBusy || buildBusy) return jsonRes({ error: "Workspace or build is busy" }, 409);
        workspaceBusy = true;
        try {
          const body = (await req.json()) as {
            zipBase64?: string;
            craftedSlugs?: string[] | "all" | "none";
            templatePaths?: string[] | "all" | "none";
            profileNames?: string[] | "all" | "none";
            configNames?: string[] | "all" | "none";
            conflictPolicy?: ConflictPolicy;
            configRename?: Record<string, string>;
            activateConfig?: string | null;
          };
          if (!body?.zipBase64 || typeof body.zipBase64 !== "string") {
            return jsonRes({ error: "zipBase64 is required" }, 400);
          }
          const policy: ConflictPolicy =
            body.conflictPolicy === "skip" || body.conflictPolicy === "overwrite" || body.conflictPolicy === "version"
              ? body.conflictPolicy
              : "version";
          const clean = body.zipBase64.replace(/^data:[^;]+;base64,/, "");
          const zipBytes = new Uint8Array(Buffer.from(clean, "base64"));

          const summary = await applyCustomizationBundle(dataPaths, zipBytes, {
            craftedSlugs: body.craftedSlugs,
            templatePaths: body.templatePaths,
            profileNames: body.profileNames,
            configNames: body.configNames,
            conflictPolicy: policy,
            configRename: body.configRename,
            activateConfig: body.activateConfig,
          });
          if (summary.activatedConfig) {
            await setActiveConfigName(summary.activatedConfig);
          }

          const [activeCfg, configNames, profileList, templateOverrides, tplVersions, craftedRes] = await Promise.all([
            resolveActiveConfigName(),
            listConfigNames(dataPaths),
            listAllProfiles(dataPaths),
            listPrivateTemplateOverrides(dataPaths),
            listVersionedTemplates(dataPaths),
            getCraftedContext(),
          ]);
          const config = await loadNamedConfig(dataPaths, activeCfg);
          return jsonRes({
            ok: true,
            summary,
            activeConfig: activeCfg,
            configNames,
            config,
            profileList,
            templateOverrides,
            templateVersions: tplVersions,
            crafted: craftedRes.manifest.items,
            templateCatalog: mergedTemplateCatalog(craftedRes.manifest),
            breakdown: computePageBreakdown(config, craftedRes.ctx),
          });
        } catch (err) {
          return jsonRes({ error: err instanceof Error ? err.message : String(err) }, 400);
        } finally {
          workspaceBusy = false;
        }
      }

      // ---------- API: LIVE RUN SSE EVENTS & CANCEL ----------
      const sseMatch = pathname.match(/^\/api\/runs\/([^/]+)\/events$/);
      if (req.method === "GET" && sseMatch) {
        const runId = sseMatch[1]!;
        if (!SAFE_ID_RE.test(runId)) return jsonRes({ error: "Invalid run id" }, 400);
        const run = runs.get(runId);
        if (!run) return jsonRes({ error: "Run not found" }, 404);
        if (cli.hosted) {
          const tok = url.searchParams.get("token") || "";
          if (!tok || runTokens.get(runId) !== tok) return jsonRes({ error: "Forbidden" }, 403);
        }

        const encoder = new TextEncoder();
        let unsub: (() => void) | null = null;
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const send = (ev: RunEvent) => {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
              if (ev.type === "done" || ev.type === "error") {
                try {
                  controller.close();
                } catch {
                  // ignore
                }
                if (unsub) unsub();
              }
            };
            // Replay buffered events so late subscribers see full progress
            for (const ev of run.events) {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
            }
            if (run.done) {
              try {
                controller.close();
              } catch {
                // ignore
              }
              return;
            }
            run.subscribers.add(send);
            unsub = () => run.subscribers.delete(send);
          },
          cancel() {
            if (unsub) unsub();
          },
        });

        return new Response(stream, {
          status: 200,
          headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
          },
        });
      }

      const cancelMatch = pathname.match(/^\/api\/runs\/([^/]+)\/cancel$/);
      if (req.method === "POST" && cancelMatch) {
        const runId = cancelMatch[1]!;
        if (!SAFE_ID_RE.test(runId)) return jsonRes({ error: "Invalid run id" }, 400);
        const run = runs.get(runId);
        if (!run) return jsonRes({ error: "Run not found" }, 404);
        if (cli.hosted) {
          const tok = url.searchParams.get("token") || "";
          if (!tok || runTokens.get(runId) !== tok) return jsonRes({ error: "Forbidden" }, 403);
          if (buildQueue.cancel(runId)) {
            return jsonRes({ ok: true, cancelling: true });
          }
        }
        if (run.done || run.finalizing) {
          return jsonRes({ ok: false, cancelling: false, error: "Run is already finalizing or completed" }, 409);
        }
        run.abortController.abort();
        return jsonRes({ ok: true, cancelling: true });
      }

      // ---------- API: BUILDS LIST & DELETE ----------
      if (req.method === "GET" && pathname === "/api/builds") {
        return jsonRes({ builds: await listBuilds() });
      }

      if (req.method === "DELETE" && pathname === "/api/builds") {
        if (buildBusy) return jsonRes({ error: "Cannot delete builds while a build is running" }, 409);
        const keepParam = url.searchParams.get("keep");
        const keep = keepParam === null ? 0 : Number(keepParam);
        if (!Number.isInteger(keep) || keep < 0 || keep > 100) {
          return jsonRes({ error: "Invalid keep parameter (must be integer 0..100)" }, 400);
        }
        await ensureStudioDirs();
        // List ALL valid build records sorted newest-first (no 20-item slice truncation)
        const dirs = await readdir(buildsDir, { withFileTypes: true });
        const valid: Array<{ id: string; createdAt: string }> = [];
        const orphanIds: string[] = [];
        for (const d of dirs) {
          // Only touch Studio-owned build directories (never delete CLI `cli-*` outputs)
          if (!d.isDirectory() || !STUDIO_BUILD_ID_RE.test(d.name)) continue;
          try {
            const meta = await readJsonStore<BuildRecord | null>(path.join(buildsDir, d.name, "meta.json"), null);
            if (meta?.createdAt) valid.push({ id: d.name, createdAt: meta.createdAt });
            else orphanIds.push(d.name);
          } catch {
            orphanIds.push(d.name);
          }
        }
        valid.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const toDelete = [...valid.slice(keep).map((x) => x.id), ...orphanIds];
        const baseResolved = path.resolve(buildsDir) + path.sep;
        for (const id of toDelete) {
          const target = path.resolve(buildsDir, id);
          if (target.startsWith(baseResolved)) {
            await rm(target, { recursive: true, force: true });
          }
        }
        return jsonRes({ ok: true, deletedCount: toDelete.length, keptCount: Math.min(keep, valid.length) });
      }

      const delBuildMatch = pathname.match(/^\/api\/builds\/([^/]+)$/);
      if (req.method === "DELETE" && delBuildMatch) {
        const buildId = delBuildMatch[1]!;
        if (!SAFE_ID_RE.test(buildId)) return jsonRes({ error: "Invalid build id" }, 400);
        if (buildBusy) return jsonRes({ error: "Cannot delete a build while a build is running" }, 409);
        const target = path.resolve(buildsDir, buildId);
        if (!target.startsWith(path.resolve(buildsDir) + path.sep)) {
          return jsonRes({ error: "Forbidden" }, 403);
        }
        try {
          const st = await stat(target);
          if (!st.isDirectory()) return jsonRes({ error: "Build not found" }, 404);
        } catch {
          return jsonRes({ error: "Build not found" }, 404);
        }
        await rm(target, { recursive: true, force: true });
        return jsonRes({ ok: true, deleted: buildId });
      }

      // ---------- API: SAVE CONFIG ----------
      if (req.method === "PUT" && pathname === "/api/config") {
        if (workspaceBusy || buildBusy) return jsonRes({ error: "Workspace or build is busy" }, 409);
        workspaceBusy = true;
        try {
          const body = await req.json();
          const { ctx: craftedCtx } = await getCraftedContext();
          const check = validateConfig(body, craftedCtx);
          if (!check.ok) return jsonRes({ error: "Invalid configuration", errors: check.errors }, 400);
          const targetName = url.searchParams.get("name")?.trim() || (await resolveActiveConfigName());
          if (!SAFE_NAME_RE.test(targetName)) return jsonRes({ error: "Invalid config name" }, 400);
          await saveNamedConfig(dataPaths, targetName, check.config);
          return jsonRes({
            ok: true,
            activeConfig: targetName,
            config: check.config,
            breakdown: computePageBreakdown(check.config, craftedCtx),
          });
        } finally {
          workspaceBusy = false;
        }
      }

      // ---------- API: DEVICE PROFILES (BUILT-IN + CUSTOM, M1) ----------
      if (req.method === "GET" && pathname === "/api/profiles") {
        const list = await listAllProfiles(dataPaths);
        return jsonRes({ profiles: list });
      }

      if (req.method === "POST" && pathname === "/api/profiles") {
        if (workspaceBusy || buildBusy) return jsonRes({ error: "Workspace or build is busy" }, 409);
        workspaceBusy = true;
        try {
          const body = (await req.json()) as { name?: string; device?: string; fromProfile?: string };
          const slug = String(body.name ?? "").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
          if (!isValidSlug(slug)) return jsonRes({ error: "Profile slug must match [a-z0-9-] (e.g. kindle-scribe)" }, 400);
          const all = await listAllProfiles(dataPaths);
          if (all.some((p) => p.name === slug)) return jsonRes({ error: `Profile '${slug}' already exists` }, 409);
          const base = all.find((p) => p.name === body.fromProfile)?.profile ?? all[0]?.profile;
          if (!base) return jsonRes({ error: "No base profile available to clone" }, 500);
          const cloned = structuredClone(base);
          cloned.name = slug;
          cloned.device = String(body.device ?? "").trim() || slug;
          const check = validateProfile(cloned);
          if (!check.ok) return jsonRes({ error: "Invalid profile", errors: check.errors }, 400);
          await saveUserProfile(dataPaths, slug, check.profile);
          return jsonRes({ ok: true, profile: check.profile, profileList: await listAllProfiles(dataPaths) }, 201);
        } finally {
          workspaceBusy = false;
        }
      }

      const profMatch = pathname.match(/^\/api\/profiles\/([a-z0-9-]+)$/);
      if (req.method === "PUT" && profMatch) {
        const name = profMatch[1]!;
        if (!isValidSlug(name)) return jsonRes({ error: "Invalid profile slug" }, 400);
        if (!(await isKnownProfile(name))) return jsonRes({ error: "Unknown profile" }, 404);
        if (workspaceBusy || buildBusy) return jsonRes({ error: "Workspace or build is busy" }, 409);
        workspaceBusy = true;
        try {
          const body = await req.json();
          const check = validateProfile(body);
          if (!check.ok) return jsonRes({ error: "Invalid profile", errors: check.errors }, 400);
          if (check.profile.name !== name) {
            return jsonRes({ error: "Profile name mismatch" }, 400);
          }
          await saveUserProfile(dataPaths, name, check.profile);
          return jsonRes({ ok: true, profile: check.profile, profileList: await listAllProfiles(dataPaths) });
        } finally {
          workspaceBusy = false;
        }
      }

      if (req.method === "DELETE" && profMatch) {
        const name = profMatch[1]!;
        if (workspaceBusy || buildBusy) return jsonRes({ error: "Workspace or build is busy" }, 409);
        workspaceBusy = true;
        try {
          const resDel = await deleteOrResetProfile(dataPaths, name);
          if (!resDel.ok) return jsonRes({ error: resDel.error }, resDel.status);
          return jsonRes({ ok: true, action: resDel.action, profileList: await listAllProfiles(dataPaths) });
        } finally {
          workspaceBusy = false;
        }
      }

      // ---------- API: LIVE SINGLE-PAGE PREVIEW ----------
      if (req.method === "POST" && pathname === "/api/preview") {
        if (cli.hosted) {
          const rl = previewRateLimiter.check(clientIp);
          if (!rl.allowed) {
            return new Response(JSON.stringify({ error: `Too many preview requests. Retry in ${rl.retryAfterSec}s.` }), {
              status: 429,
              headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Retry-After": String(rl.retryAfterSec),
              },
            });
          }
        }

        const body = (await req.json()) as {
          profile?: string;
          profileData?: Record<string, unknown>;
          pageType?: string;
          config?: unknown;
          orientation?: string;
        };
        const profile = body.profile ?? "rmpro";
        const pageType = body.pageType ?? "day-weekday";
        const orientationRaw = body.orientation === undefined ? "portrait" : String(body.orientation);
        if (orientationRaw !== "portrait" && orientationRaw !== "landscape") {
          return jsonRes({ error: "Invalid orientation: must be 'portrait' or 'landscape'" }, 400);
        }
        const orientation: "portrait" | "landscape" = orientationRaw;

        let extraProfiles: Record<string, string> | undefined;
        let validatedProfData: Record<string, unknown> | null = null;
        if (body.profileData && typeof body.profileData === "object") {
          if (!isValidSlug(profile)) return jsonRes({ error: "Invalid profile slug" }, 400);
          const pChk = validateProfile(body.profileData);
          if (!pChk.ok) return jsonRes({ error: "Invalid profileData", errors: pChk.errors }, 400);
          validatedProfData = pChk.profile;
          extraProfiles = { [profile]: Bun.YAML.stringify(pChk.profile, null, 2) };
        } else if (!(await isKnownProfile(profile))) {
          return jsonRes({ error: "Invalid profile" }, 400);
        }

        const { ctx: craftedCtx } = cli.hosted ? { ctx: undefined } : await getCraftedContext();
        let cfgToUse: PlannerConfig;
        let cfgOverride: PlannerConfig | undefined;
        if (body.config !== undefined) {
          const check = validateConfig(body.config, craftedCtx);
          if (!check.ok) return jsonRes({ error: "Invalid config for preview", errors: check.errors }, 400);
          cfgToUse = check.config;
          cfgOverride = check.config;
        } else if (cli.hosted) {
          cfgToUse = (await loadBuiltinHostedDefaults()).config;
          cfgOverride = cfgToUse;
        } else {
          cfgToUse = await loadConfig();
        }

        if (!isValidPageType(pageType, cfgToUse, craftedCtx)) {
          return jsonRes({ error: `Invalid pageType: ${pageType}` }, 400);
        }

        if (cli.hosted) {
          const cacheKey = computePreviewCacheKey({
            cacheVersion,
            profileName: profile,
            profileData: validatedProfData,
            pageType,
            config: cfgToUse,
            orientation,
          });
          const etag = `"${cacheKey.slice(0, 20)}"`;
          if (req.headers.get("if-none-match") === etag) {
            return new Response(null, {
              status: 304,
              headers: { ETag: etag, "Cache-Control": "private, max-age=3600", "X-Preview-Cache": "HIT-304" },
            });
          }
          const res = await previewCache.getOrRender(cacheKey, () =>
            previewSemaphore.run(() => renderSinglePagePng(profile, pageType, cfgOverride, extraProfiles, orientation)),
          );
          if (!res.ok) return jsonRes({ error: res.error }, 500);
          return new Response(res.pngBytes, {
            status: 200,
            headers: {
              "Content-Type": "image/png",
              ETag: etag,
              "Cache-Control": "private, max-age=3600",
              "X-Preview-Cache": res.cacheStatus,
            },
          });
        }

        const rendered = await renderSinglePagePng(profile, pageType, cfgOverride, extraProfiles, orientation);
        if (!rendered.ok) return jsonRes({ error: rendered.error }, 500);
        return new Response(rendered.pngBytes, {
          status: 200,
          headers: {
            "Content-Type": "image/png",
            "Cache-Control": "no-store",
          },
        });
      }

      // ---------- API: BUILD (SYNCHRONOUS) & BUILD/START (ASYNC SSE / HOSTED QUEUE) ----------
      if (req.method === "POST" && (pathname === "/api/build" || pathname === "/api/build/start")) {
        const isAsync = pathname === "/api/build/start";

        // ---- HOSTED MULTI-USER QUEUED BUILD PATH ----
        if (cli.hosted) {
          const rl = buildRateLimiter.check(clientIp);
          if (!rl.allowed) {
            return new Response(
              JSON.stringify({
                error: `Rate limit reached (max ${hc.rateLimitBuilds} builds per ${Math.round(hc.rateLimitWindowSec / 60)} min). Retry in ${rl.retryAfterSec}s.`,
              }),
              {
                status: 429,
                headers: {
                  "Content-Type": "application/json; charset=utf-8",
                  "Retry-After": String(rl.retryAfterSec),
                },
              },
            );
          }

          const body = (await req.json()) as {
            mode?: "all" | "full" | "sampler" | "templates" | "templates-all";
            profiles?: string[];
            profilesData?: Record<string, Record<string, unknown>>;
            config?: unknown;
            orientation?: string;
          };
          const mode: "all" | "full" | "sampler" | "templates" | "templates-all" =
            body.mode === "all"
              ? "all"
              : body.mode === "sampler"
                ? "sampler"
                : body.mode === "templates"
                  ? "templates"
                  : body.mode === "templates-all"
                    ? "templates-all"
                    : "full";
          const orientationSel = parseBuildOrientation(body, mode);
          if (!orientationSel.ok) return jsonRes({ error: orientationSel.error }, 400);

          const defaults = await loadBuiltinHostedDefaults();
          const builtinNames = new Set(defaults.profileList.map((p) => p.name));
          const extraProfiles: Record<string, string> = {};
          if (body.profilesData && typeof body.profilesData === "object") {
            for (const [slug, pdata] of Object.entries(body.profilesData)) {
              if (!isValidSlug(slug)) continue;
              const pChk = validateProfile(pdata);
              if (!pChk.ok) return jsonRes({ error: `Invalid profile '${slug}'`, errors: pChk.errors }, 400);
              extraProfiles[slug] = Bun.YAML.stringify(pChk.profile, null, 2);
            }
          }
          const requestedProfiles = Array.isArray(body.profiles) && body.profiles.length > 0 ? body.profiles : ["manta", "rmpro"];
          const profiles = [...new Set(requestedProfiles)].filter((p) => builtinNames.has(p) || p in extraProfiles);
          if (profiles.length === 0) return jsonRes({ error: "Select at least one valid profile" }, 400);

          let cfgToUse: PlannerConfig;
          if (body.config !== undefined) {
            const check = validateConfig(body.config);
            if (!check.ok) return jsonRes({ error: "Invalid config", errors: check.errors }, 400);
            cfgToUse = check.config;
          } else {
            cfgToUse = defaults.config;
          }

          if (!isAsync) {
            return jsonRes({ error: "Use POST /api/build/start in hosted mode so waitlist progress can stream" }, 400);
          }

          const run = createLiveRun("build");
          const capToken = crypto.randomBytes(32).toString("hex");
          runTokens.set(run.id, capToken);

          const enq = buildQueue.enqueue({
            id: run.id,
            clientKey: clientIp,
            mode,
            onQueueUpdate: (upd) => {
              if (upd.position > 0) {
                emitRunEvent(run, {
                  type: "queue",
                  pct: 0,
                  stage: `Waiting in queue: position #${upd.position} of ${upd.queueLength} (~${upd.estimatedWaitSec}s)`,
                  payload: upd,
                });
              } else {
                emitRunEvent(run, {
                  type: "queue",
                  pct: 2,
                  stage: "Starting build worker...",
                  payload: upd,
                });
              }
            },
            onCancelQueued: () => {
              emitRunEvent(run, { type: "error", error: "Removed from build queue" });
            },
            onAbortActive: () => {
              if (!run.finalizing) run.abortController.abort();
            },
            execute: async () => {
              let terminalEvent: Omit<RunEvent, "ts"> = { type: "error", error: "Build ended unexpectedly" };
              try {
                const res = await executePdfBuild(
                  mode,
                  profiles,
                  cfgToUse,
                  (pct, stage, line) => {
                    emitRunEvent(run, { type: "progress", pct, stage });
                    if (line) emitRunEvent(run, { type: "log", line });
                  },
                  run.abortController.signal,
                  () => {
                    run.finalizing = true;
                  },
                  Object.keys(extraProfiles).length > 0 ? extraProfiles : undefined,
                  capToken,
                  orientationSel.value,
                );
                terminalEvent = !res.ok
                  ? { type: "error", error: res.error, line: res.log }
                  : {
                      type: "done",
                      pct: 100,
                      stage: "Build complete",
                      payload: { build: res.build, ttlMin: hc.buildTtlMin },
                    };
              } catch (err) {
                terminalEvent = { type: "error", error: err instanceof Error ? err.message : String(err) };
              }
              emitRunEvent(run, terminalEvent);
            },
          });

          if (!enq.ok) {
            runs.delete(run.id);
            runTokens.delete(run.id);
            return jsonRes({ error: enq.error, reason: enq.reason }, enq.statusCode);
          }

          return jsonRes({ ok: true, runId: run.id, token: capToken, queue: enq.status }, 202);
        }

        if (buildBusy || workspaceBusy) {
          return jsonRes({ error: "Another build or workspace edit is already running" }, 409);
        }
        buildBusy = true;
        let handedOff = false;
        try {
          const body = (await req.json()) as {
            mode?: "all" | "full" | "sampler" | "templates" | "templates-all";
            profiles?: string[];
            config?: unknown;
            orientation?: string;
          };
          const mode: "all" | "full" | "sampler" | "templates" | "templates-all" =
            body.mode === "all"
              ? "all"
              : body.mode === "sampler"
                ? "sampler"
                : body.mode === "templates"
                  ? "templates"
                  : body.mode === "templates-all"
                    ? "templates-all"
                    : "full";
          const orientationSel = parseBuildOrientation(body, mode);
          if (!orientationSel.ok) return jsonRes({ error: orientationSel.error }, 400);

          const requestedProfiles = Array.isArray(body.profiles) && body.profiles.length > 0 ? body.profiles : ["manta", "rmpro"];
          const knownProfs = new Set((await listAllProfiles(dataPaths)).map((p) => p.name));
          const profiles = [...new Set(requestedProfiles)].filter((p) => knownProfs.has(p));
          if (profiles.length === 0) return jsonRes({ error: `Select at least one valid profile (${[...knownProfs].join(", ")})` }, 400);

          const { ctx: craftedCtx } = await getCraftedContext();
          let cfgToUse: PlannerConfig;
          if (body.config !== undefined) {
            const check = validateConfig(body.config, craftedCtx);
            if (!check.ok) return jsonRes({ error: "Invalid config", errors: check.errors }, 400);
            cfgToUse = check.config;
          } else {
            cfgToUse = await loadConfig();
          }

          if (!isAsync) {
            const res = await executePdfBuild(mode, profiles, cfgToUse, undefined, undefined, undefined, undefined, undefined, orientationSel.value);
            if (!res.ok) return jsonRes({ error: res.error, log: res.log }, res.status);
            return jsonRes({ ok: true, build: res.build });
          }

          // Async streaming build — release lock ONCE in finally, THEN emit terminal event with zero intervening await
          const run = createLiveRun("build");
          handedOff = true;
          void (async () => {
            let terminalEvent: Omit<RunEvent, "ts"> = { type: "error", error: "Build ended unexpectedly" };
            try {
              const res = await executePdfBuild(
                mode,
                profiles,
                cfgToUse,
                (pct, stage, line) => {
                  emitRunEvent(run, { type: "progress", pct, stage });
                  if (line) emitRunEvent(run, { type: "log", line });
                },
                run.abortController.signal,
                () => {
                  run.finalizing = true;
                },
                undefined,
                undefined,
                orientationSel.value,
              );
              terminalEvent = !res.ok
                ? { type: "error", error: res.error, line: res.log }
                : { type: "done", pct: 100, stage: "Build complete", payload: { build: res.build } };
            } catch (err) {
              terminalEvent = { type: "error", error: err instanceof Error ? err.message : String(err) };
            } finally {
              buildBusy = false;
            }
            emitRunEvent(run, terminalEvent);
          })();

          return jsonRes({ ok: true, runId: run.id }, 202);
        } finally {
          if (!handedOff) buildBusy = false;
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
        if (cli.hosted) {
          const tok = url.searchParams.get("token") || "";
          const meta = buildTokens.get(buildId);
          if (!meta || meta.token !== tok) return jsonRes({ error: "Forbidden" }, 403);
          if (meta.expiresAt <= Date.now()) {
            buildTokens.delete(buildId);
            return jsonRes({ error: "Build artifact expired" }, 410);
          }
        }
        const target = path.resolve(buildsDir, buildId, filename);
        const bdirResolved = path.resolve(buildsDir, buildId);
        if (!target.startsWith(bdirResolved + path.sep)) {
          return jsonRes({ error: "Forbidden" }, 403);
        }
        // On-demand "Download All as One ZIP" for any finished build job (local + hosted)
        if (filename === "bundle.zip") {
          try {
            const st = await stat(bdirResolved);
            if (!st.isDirectory()) return jsonRes({ error: "Build not found" }, 404);
          } catch {
            return jsonRes({ error: "Build not found" }, 404);
          }
          const meta = await readJsonStore<BuildRecord | null>(path.join(bdirResolved, "meta.json"), null);
          const prebuilt = meta?.artifacts?.find((a) => a.filename.endsWith("-complete-bundle.zip"));
          if (prebuilt) {
            const prebuiltPath = path.resolve(bdirResolved, prebuilt.filename);
            if (prebuiltPath.startsWith(bdirResolved + path.sep) && (await Bun.file(prebuiltPath).exists())) {
              return new Response(Bun.file(prebuiltPath), {
                status: 200,
                headers: {
                  "Content-Type": "application/zip",
                  "Cache-Control": "no-store",
                  "Content-Disposition": `attachment; filename="${prebuilt.filename}"`,
                },
              });
            }
          }
          const candidateNames: string[] = meta?.artifacts?.length
            ? meta.artifacts.map((a) => a.filename).filter((fn) => fn !== "bundle.zip" && !fn.endsWith("-complete-bundle.zip"))
            : (await readdir(bdirResolved))
                .filter((fn) => fn !== "meta.json" && fn !== "config.yaml" && fn !== "bundle.zip" && !fn.endsWith("-complete-bundle.zip"))
                .sort();
          const entries: Array<{ name: string; data: Uint8Array }> = [];
          for (const fn of candidateNames) {
            const fp = path.resolve(bdirResolved, fn);
            if (!fp.startsWith(bdirResolved + path.sep)) continue;
            try {
              const st = await stat(fp);
              if (!st.isFile()) continue;
              entries.push({ name: fn, data: new Uint8Array(await readFile(fp)) });
            } catch {
              // Skip missing optional files
            }
          }
          if (entries.length === 0) return jsonRes({ error: "No artifacts available to bundle" }, 404);
          const zipBytes = createZipArchive(entries);
          return new Response(zipBytes, {
            status: 200,
            headers: {
              "Content-Type": "application/zip",
              "Cache-Control": "no-store",
              "Content-Disposition": `attachment; filename="${buildId}-all.zip"`,
            },
          });
        }
        const file = Bun.file(target);
        if (!(await file.exists())) {
          return jsonRes({ error: "Artifact not found" }, 404);
        }
        const headers: Record<string, string> = {
          "Content-Type": mimeFor(target),
          "Cache-Control": "no-store",
        };
        if (filename.endsWith(".pdf") || filename.endsWith(".json") || filename.endsWith(".zip")) {
          headers["Content-Disposition"] = `attachment; filename="${filename}"`;
        }
        return new Response(file, { status: 200, headers });
      }

      // ---------- API: LLM PAGE REQUESTS ----------
      if (req.method === "GET" && pathname === "/api/requests") {
        const list = await readJsonStore<PageRequest[]>(requestsPath, []);
        return jsonRes({ requests: list, llmEnabled: cli.llmEnabled, inboxDir: inboxRequestsDir });
      }

      if (req.method === "POST" && pathname === "/api/requests") {
        await ensureStudioDirs();
        const body = (await req.json()) as Partial<PageRequest>;
        const kind = body.kind === "new_page" ? "new_page" : "change";
        const targetPage = String(body.targetPage ?? "day-weekday").trim();
        const title = String(body.title ?? "").trim();
        const prompt = String(body.prompt ?? "").trim();
        const rawProf = String(body.profile ?? "rmpro").trim();
        const profile = (await isKnownProfile(rawProf)) ? rawProf : "rmpro";
        const orientationRaw = body.orientation === undefined ? "portrait" : String(body.orientation);
        if (orientationRaw !== "portrait" && orientationRaw !== "landscape") {
          return jsonRes({ error: "Invalid orientation: must be 'portrait' or 'landscape'" }, 400);
        }
        if (!title || !prompt) {
          return jsonRes({ error: "title and prompt are required" }, 400);
        }
        const cfg = await loadConfig();
        const { ctx: craftedCtx } = await getCraftedContext();
        if (kind === "change" && !isValidPageType(targetPage, cfg, craftedCtx)) {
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
            orientation: orientationRaw as "portrait" | "landscape",
            status: cli.llmEnabled ? "draft" : "saved",
            savedPath: null,
            beforePreviewUrl: null,
            iterations: [],
          };
          created.savedPath = await saveRequestToInbox(created);
          list.unshift(created);
          await atomicWrite(requestsPath, JSON.stringify(list, null, 2));
          return created;
        });
        return jsonRes({ ok: true, request: item, llmEnabled: cli.llmEnabled }, 201);
      }

      // Run one iterative LLM edit + compile + before/after preview cycle (async with SSE live log & progress)
      const runMatch = pathname.match(/^\/api\/requests\/([^/]+)\/run$/);
      if (req.method === "POST" && runMatch) {
        const reqId = runMatch[1]!;
        if (!SAFE_ID_RE.test(reqId)) return jsonRes({ error: "Invalid request id" }, 400);
        // Orientation-scoped LLM changes (L7 part 2) are not runnable yet; this
        // validation runs before the LLM-enabled gate so the message is stable.
        {
          const targetPair = await withStoreLock(requestsPath, async () => {
            const list = await readJsonStore<PageRequest[]>(requestsPath, []);
            const found = list.find((r) => r.id === reqId);
            return found ? { orientation: found.orientation ?? "portrait", kind: found.kind } : null;
          });
          const target = targetPair?.orientation ?? null;
          const targetKind = targetPair?.kind ?? null;
          if (target === "landscape" && targetKind === "new_page") {
            return jsonRes(
              {
                error:
                  "Landscape new-page requests are not supported yet (orientation-scoped creation needs a design decision); refine an existing page in landscape instead.",
              },
              400,
            );
          }
        }
        if (!cli.llmEnabled) {
          return jsonRes(
            {
              error: `LLM execution is disabled. Requests are saved to ${inboxRequestsDir}. Restart with --enable-llm (or 'just studio-llm') to run LLM edits.`,
            },
            403,
          );
        }
        if (workspaceBusy || buildBusy) {
          return jsonRes({ error: "Workspace or build is already busy" }, 409);
        }
        workspaceBusy = true;
        activeLlmRequestId = reqId;
        let handedOff = false;
        try {
          const body = (await req.json().catch(() => ({}))) as { followupPrompt?: string };
          // Preflight: inspect request, capture snapshot, and check conflicts BEFORE marking status = "running"
          const existingReq = await withStoreLock(requestsPath, async () => {
            const list = await readJsonStore<PageRequest[]>(requestsPath, []);
            const found = list.find((r) => r.id === reqId);
            return found ? structuredClone(found) : null;
          });
          if (!existingReq) return jsonRes({ error: "Request not found" }, 404);

          await ensureStudioDirs();
          const { snap, iterPreHashes } = await capturePreIterationState(existingReq.id);

          const preConflicts: string[] = [];
          for (const rel of snap.touchedFiles) {
            const curH = iterPreHashes[rel] ?? null;
            const prevAfter = snap.afterHashes[rel] ?? null;
            if (curH !== prevAfter) preConflicts.push(rel);
          }
          if (preConflicts.length > 0) {
            return jsonRes(
              {
                error: `Refusing follow-up run: previously touched file(s) changed externally (${preConflicts.join(", ")})`,
                conflicts: preConflicts,
              },
              409,
            );
          }

          const iterPrompt = (body.followupPrompt ?? "").trim() || existingReq.prompt;
          const llmCfg = await loadPersistedLlmConfig();

          // Preflight passed — now mark running and hand off to async runner
          const currentReq = await withStoreLock(requestsPath, async () => {
            const list = await readJsonStore<PageRequest[]>(requestsPath, []);
            const found = list.find((r) => r.id === reqId);
            if (!found) return null;
            found.status = "running";
            found.updatedAt = new Date().toISOString();
            await atomicWrite(requestsPath, JSON.stringify(list, null, 2));
            return structuredClone(found);
          });
          if (!currentReq) return jsonRes({ error: "Request not found" }, 404);

          const run = createLiveRun("llm");
          handedOff = true;

          void (async () => {
            const iterPreBackupDir = path.join(tmpDir, `pre-${currentReq.id}-${Date.now()}`);
            let preBackedUp = false;
            let changesRecorded = false;
            let terminalEvent: Omit<RunEvent, "ts"> = { type: "error", error: "LLM run ended unexpectedly" };
            try {
              emitRunEvent(run, { type: "progress", pct: 8, stage: "Capturing pre-run snapshot..." });
              emitRunEvent(run, { type: "log", line: `Request ${currentReq.id} (${currentReq.targetPage}) using ${llmCfg.mode} runner` });
              await mkdir(iterPreBackupDir, { recursive: true });
              for (const rel of Object.keys(iterPreHashes)) {
                const dst = path.join(iterPreBackupDir, rel);
                await mkdir(path.dirname(dst), { recursive: true });
                await copyFile(path.join(repoRoot, rel), dst);
              }
              preBackedUp = true;

              const requestOrientation: "portrait" | "landscape" = currentReq.orientation === "landscape" ? "landscape" : "portrait";
              const craftedTargetRe = /^(crafted:|tpl:|tpl-bare:|week-alt:|month-alt:|workday-alt:|weekend-alt:|notes-alt:|toc-alt:)/;
              const isCraftedTarget = craftedTargetRe.test(currentReq.targetPage);
              let beforePreviewUrl = currentReq.beforePreviewUrl;
              const cfgBefore = await loadConfig();
              const { manifest: craftedManifestBefore, ctx: craftedCtxBefore } = await getCraftedContext();
              if (!beforePreviewUrl && currentReq.kind === "change" && isValidPageType(currentReq.targetPage, cfgBefore, craftedCtxBefore)) {
                emitRunEvent(run, { type: "progress", pct: 15, stage: "Rendering Before preview..." });
                const beforePng = await renderSinglePagePng(currentReq.profile, currentReq.targetPage, undefined, undefined, requestOrientation);
                if (beforePng.ok) {
                  const beforeName = `${currentReq.id}-before.png`;
                  await writeFile(path.join(previewsDir, beforeName), beforePng.pngBytes);
                  beforePreviewUrl = `/api/previews/${beforeName}`;
                }
              }

              // L7 (SETUP.md section 7): portrait pixel-identity baselines for landscape
              // requests on BUILT-IN targets. Crafted targets use module hash guards instead.
              let guardPortraitBaseline: Uint8Array | null = null;
              let guardSamplerBaseline: Uint8Array[] | null = null;
              const guardFontFlags = await typstFontFlags();
              const activeNameForGuard = cli.hosted ? "2027" : await resolveActiveConfigName();
              if (requestOrientation === "landscape" && currentReq.kind === "change" && !isCraftedTarget) {
                emitRunEvent(run, { type: "progress", pct: 17, stage: "Capturing portrait baseline for pixel-identity guard..." });
                const guardConfigArg = `config/${activeNameForGuard}.yaml`;
                const baselinePage = await renderPagePngFromDir(
                  dataPaths.isRepoDataDir ? repoRoot : repoRoot, // repo root holds the pristine built-ins in both modes
                  currentReq.profile,
                  currentReq.targetPage,
                  guardConfigArg,
                  guardFontFlags,
                  "portrait",
                );
                const baselineSampler = await renderSamplerPngsFromDir(repoRoot, currentReq.profile, guardConfigArg, guardFontFlags);
                if (!baselinePage.ok || !baselineSampler.ok) {
                  throw new Error(`Cannot establish portrait baseline for the pixel-identity guard: ${baselinePage.ok ? baselineSampler.error : baselinePage.error}`.slice(0, 400));
                }
                guardPortraitBaseline = baselinePage.pngBytes;
                guardSamplerBaseline = baselineSampler.pages;
              }

              const targetHint = resolveTargetFileHint(currentReq.targetPage, cfgBefore, craftedManifestBefore);
              const isAnnotationRequest = currentReq.id.startsWith("req-ann-") || currentReq.prompt.includes("Annotated page:");
              const scopedPrompt = [
                "You are editing the Diary 2027 Typst planner inside this workspace.",
                "Strict invariants from AGENTS.md and docs/SETUP.md:",
                requestOrientation === "portrait"
                  ? "- Page size is 460.8 x 614.4 pt (portrait 3:4). Identical page order across manta and rmpro profiles."
                  : "- THIS REQUEST IS LANDSCAPE-SCOPED (SETUP.md section 7): page size 614.4 x 460.8 pt (landscape). Landscape zones: nav 14-34 pt, body 140-410.4 pt, footer 416.4-430.4 pt.",
                requestOrientation === "landscape"
                  ? (isCraftedTarget
                      ? "- Edit ONLY the landscape module of the crafted item (crafted/items/<slug>.landscape.typ); the portrait module is read-only and must remain byte-identical."
                      : "- Edit ONLY the landscape branch of the target renderer (the `if body-w > body-h` / `f.w > f.h` blocks in pages/*.typ). Every portrait code path must remain byte-identical; a pixel-identity verification enforces this and blocks the change otherwise.")
                  : "",
                "- Fonts: Poppins and Noto Sans Mono only. Never Inter, Roboto, or Arial.",
                "- Tap targets >= 20 pt (7 mm); keep left 40-42.5 pt, top-right 15x15 mm, and bottom 30 pt clear of tap targets.",
                "- Links must always use semantic Typst labels from lib/nav.typ or lib/adaptive.typ, never page numbers.",
                "- Do NOT run git commit, git push, or modify web/ files. Only edit Typst templates (pages/, lib/, crafted/items/, profiles/, planner.typ, config/2027.yaml).",
                requestOrientation === "portrait"
                  ? "- Do NOT render PNG previews yourself (Diary Studio compiles and renders Before/After PNGs automatically after you finish). Only verify `typst compile --font-path assets/fonts --input profile=rmpro --input mode=sampler planner.typ /tmp/llm-check.pdf` once and summarize concisely."
                  : "- Do NOT render PNG previews yourself. Only verify `typst compile --font-path assets/fonts --input profile=rmpro --input config=config/" + activeNameForGuard + ".yaml --input mode=page --input page_type=" + currentReq.targetPage + " --input orientation=landscape planner.typ /tmp/llm-check.pdf` once and summarize concisely.",
                "",
                `Request kind: ${currentReq.kind}`,
                `Target page: ${currentReq.targetPage} (${targetHint})`,
                `Orientation: ${requestOrientation}`,
                `Title: ${currentReq.title}`,
                `User instruction (iteration ${currentReq.iterations.length + 1}):`,
                iterPrompt,
              ].filter((x) => x !== "").join("\n");

              const snapshotTypFiles = async (rootDir: string): Promise<Map<string, string>> => {
                const map = new Map<string, string>();
                for (const root of ["pages", "lib", "crafted/items"]) {
                  const wsDir = path.join(rootDir, root);
                  const entries = await listRelativeFiles(wsDir, root);
                  for (const rel of entries) {
                    if (rel.endsWith(".typ")) {
                      try {
                        map.set(rel, await readFile(path.join(rootDir, rel), "utf8"));
                      } catch {
                        // skip unreadable
                      }
                    }
                  }
                }
                try {
                  map.set("planner.typ", await readFile(path.join(rootDir, "planner.typ"), "utf8"));
                } catch {
                  // optional
                }
                return map;
              };

              // In separated user-home mode (~/.local/cf-diary), run ALL LLM requests (both annotated and text)
              // inside withTypstOverlay and persist changed files cleanly as versioned private templates / crafted items!
              let llmRes: { exitCode: number; output: string; aborted: boolean } = { exitCode: 0, output: "(no-op)", aborted: false };
              let diffFiles: FileDiffRecord[] = [];
              const overlayChanges: OverlayChangeRecord[] = [];

              if (!dataPaths.isRepoDataDir) {
                await withTypstOverlay(dataPaths, async (wsRoot) => {
                  emitRunEvent(run, {
                    type: "progress",
                    pct: 20,
                    stage: isAnnotationRequest
                      ? "Running Vision LLM in overlay workspace..."
                      : "Running LLM in overlay workspace...",
                  });

                  const preRunContent = await snapshotTypFiles(wsRoot);

                  llmRes = await runLlmRequest(
                    wsRoot,
                    scopedPrompt,
                    llmCfg,
                    {
                      onLog: (line) => emitRunEvent(run, { type: "log", line }),
                      onProgress: (pct, stage) => emitRunEvent(run, { type: "progress", pct, stage }),
                    },
                    run.abortController.signal,
                  );

                  // L7 portrait pixel-identity guard (BUILT-IN landscape requests): verify
                  // the candidate workspace BEFORE any persistence. Portrait target page
                  // and the whole portrait sampler must be byte-identical to the baseline.
                  if (llmRes.exitCode === 0 && !llmRes.aborted && requestOrientation === "landscape" && currentReq.kind === "change" && !isCraftedTarget) {
                    emitRunEvent(run, { type: "progress", pct: 76, stage: "Verifying portrait pixel-identity (guard)..." });
                    await mkdir(path.join(wsRoot, "config"), { recursive: true });
                    await writeFile(path.join(wsRoot, "config", "__guard.yaml"), Bun.YAML.stringify(cfgBefore, null, 2), "utf8");
                    const candPage = await renderPagePngFromDir(wsRoot, currentReq.profile, currentReq.targetPage, "config/__guard.yaml", guardFontFlags, "portrait");
                    const candSampler = await renderSamplerPngsFromDir(wsRoot, currentReq.profile, "config/__guard.yaml", guardFontFlags);
                    if (!candPage.ok || !pngBytesEqual(candPage.ok ? candPage.pngBytes : new Uint8Array(), guardPortraitBaseline!)) {
                      throw new Error("Portrait pixel-identity guard violated: the target page's PORTRAIT rendering changed during a landscape request. Only the landscape branch may change.");
                    }
                    if (!candSampler.ok || candSampler.pages.length !== guardSamplerBaseline!.length || candSampler.pages.some((pg, i) => !pngBytesEqual(pg, guardSamplerBaseline![i]!))) {
                      throw new Error("Portrait pixel-identity guard violated: a portrait sampler page changed during a landscape request. Only landscape branches may change.");
                    }
                    emitRunEvent(run, { type: "log", line: "Portrait pixel-identity guard: PASS (target page + full sampler identical)" });
                  }

                  // Diff POST-run workspace against PRE-run snapshot so every edited template OR crafted item is saved!
                  if (llmRes.exitCode === 0 && !llmRes.aborted) {
                    emitRunEvent(run, { type: "progress", pct: 78, stage: "Saving versioned changes & computing Typst diff..." });
                    const postRunContent = await snapshotTypFiles(wsRoot);
                    const savedTemplatePaths: string[] = [];

                    for (const [rel, postContent] of postRunContent.entries()) {
                      const preContent = preRunContent.get(rel);
                      if (preContent === postContent) continue;

                      const diffRec = computeUnifiedDiff(rel, preContent, postContent);
                      if (diffRec) diffFiles.push(diffRec);

                      if (rel.startsWith("crafted/items/") && rel.endsWith(".typ")) {
                        // L7: per-orientation modules. A .landscape.typ change persists as a
                        // landscape-only operation; landscape requests may never touch the
                        // portrait module (hash-checked against the pre-run snapshot).
                        const isLs = rel.endsWith(".landscape.typ");
                        const slug = isLs
                          ? rel.slice("crafted/items/".length, -".landscape.typ".length)
                          : rel.slice("crafted/items/".length, -4);
                        if (requestOrientation === "landscape" && !isLs) {
                          throw new Error(`Orientation guard violated: a landscape request modified the portrait module ${rel}`);
                        }
                        const craftedItem = craftedManifestBefore.items.find((it) => it.slug === slug);
                        if (craftedItem) {
                          const prevVer = craftedItem.activeVersion;
                          const savedCrafted = await upsertCraftedItemVersion(
                            dataPaths.craftedDir,
                            {
                              slug: craftedItem.slug,
                              kind: craftedItem.kind,
                              slot: craftedItem.slot,
                              cadence: craftedItem.cadence,
                              templateGroup: craftedItem.templateGroup,
                              title: craftedItem.title,
                              pillLabel: craftedItem.pillLabel,
                              description: craftedItem.description,
                            },
                            isLs ? { landscape: postContent } : { portrait: postContent },
                            iterPrompt,
                            currentReq.title,
                            currentReq.id,
                            {
                              orientation: isLs ? "landscape" : "portrait",
                              baseVersion: prevVer,
                              previewOrientation: requestOrientation,
                            },
                          );
                          overlayChanges.push({
                            kind: "crafted",
                            path: rel,
                            slug,
                            prevVersion: prevVer,
                            newVersion: savedCrafted.activeVersion,
                          });
                          emitRunEvent(run, {
                            type: "log",
                            line: `Saved crafted version: ${rel} (v${prevVer} -> v${savedCrafted.activeVersion})`,
                          });
                        }
                      } else if (isValidTemplateRelPath(rel)) {
                        const prevMeta = await loadVersionMetaFor(dataPaths, rel);
                        const prevVer = prevMeta ? prevMeta.activeVersion : 0;
                        await saveTemplateVersion(
                          dataPaths,
                          rel,
                          postContent,
                          currentReq.id,
                          isAnnotationRequest ? currentReq.id.replace("req-", "") : null,
                          currentReq.title,
                        );
                        savedTemplatePaths.push(rel);
                        const afterMeta = await loadVersionMetaFor(dataPaths, rel);
                        const newVer = afterMeta && afterMeta.versions.length > 0
                          ? afterMeta.versions[afterMeta.versions.length - 1]!.version
                          : prevVer + 1;
                        overlayChanges.push({
                          kind: "template",
                          path: rel,
                          prevVersion: prevVer,
                          newVersion: newVer,
                        });
                        emitRunEvent(run, { type: "log", line: `Saved versioned template: ${rel} (v${prevVer} -> v${newVer})` });
                      }
                    }

                    // Activate ONLY the newly saved versions (never touch previously rolled-back ones)
                    for (const rel of savedTemplatePaths) {
                      const meta = await loadVersionMetaFor(dataPaths, rel);
                      if (meta && meta.versions.length > 0) {
                        await switchTemplateVersion(dataPaths, rel, meta.versions[meta.versions.length - 1]!.version);
                      }
                    }

                    if (diffFiles.length === 0) {
                      emitRunEvent(run, {
                        type: "log",
                        line: "WARNING: LLM completed without modifying any .typ files.",
                      });
                    }
                  }
                });
              } else {
                const preRepoContent = await snapshotTypFiles(repoRoot);
                llmRes = await runLlmRequest(
                  repoRoot,
                  scopedPrompt,
                  llmCfg,
                  {
                    onLog: (line) => emitRunEvent(run, { type: "log", line }),
                    onProgress: (pct, stage) => emitRunEvent(run, { type: "progress", pct, stage }),
                  },
                  run.abortController.signal,
                );
                const postRepoContent = await snapshotTypFiles(repoRoot);

                // L7 portrait pixel-identity guard for BUILT-IN landscape requests in
                // repo mode: verify candidates BEFORE recording changes; a violation
                // restores every touched file from the pre-run snapshot.
                if (llmRes.exitCode === 0 && !llmRes.aborted && requestOrientation === "landscape" && currentReq.kind === "change" && !isCraftedTarget) {
                  emitRunEvent(run, { type: "progress", pct: 76, stage: "Verifying portrait pixel-identity (guard)..." });
                  const guardConfigArg = `config/${activeNameForGuard}.yaml`;
                  const candPage = await renderPagePngFromDir(repoRoot, currentReq.profile, currentReq.targetPage, guardConfigArg, guardFontFlags, "portrait");
                  const candSampler = await renderSamplerPngsFromDir(repoRoot, currentReq.profile, guardConfigArg, guardFontFlags);
                  const pageOk = candPage.ok && pngBytesEqual(candPage.pngBytes, guardPortraitBaseline!);
                  const samplerOk = candSampler.ok && candSampler.pages.length === guardSamplerBaseline!.length && candSampler.pages.every((pg, i) => pngBytesEqual(pg, guardSamplerBaseline![i]!));
                  if (!pageOk || !samplerOk) {
                    // Restore every changed .typ file from the pre-run snapshot before failing
                    let restored = 0;
                    for (const [rel, preContent] of preRepoContent.entries()) {
                      if (postRepoContent.get(rel) !== preContent) {
                        await mkdir(path.dirname(path.join(repoRoot, rel)), { recursive: true });
                        await writeFile(path.join(repoRoot, rel), preContent, "utf8");
                        restored++;
                      }
                    }
                    // New files created by the LLM (absent pre-run) are removed
                    for (const rel of postRepoContent.keys()) {
                      if (!preRepoContent.has(rel)) {
                        await rm(path.join(repoRoot, rel), { force: true }).catch(() => undefined);
                        restored++;
                      }
                    }
                    throw new Error(`Portrait pixel-identity guard violated (repo mode): ${!pageOk ? "the target page's portrait rendering changed" : "a portrait sampler page changed"} during a landscape request. Restored ${restored} file(s); nothing was kept.`);
                  }
                  emitRunEvent(run, { type: "log", line: "Portrait pixel-identity guard: PASS (target page + full sampler identical)" });
                }

                // L7: a landscape request may never modify a portrait crafted module
                if (requestOrientation === "landscape") {
                  for (const [rel, postContent] of postRepoContent.entries()) {
                    if (rel.startsWith("crafted/items/") && !rel.endsWith(".landscape.typ") && preRepoContent.get(rel) !== postContent) {
                      throw new Error(`Orientation guard violated: a landscape request modified the portrait module ${rel}`);
                    }
                  }
                }

                for (const [rel, postContent] of postRepoContent.entries()) {
                  const preContent = preRepoContent.get(rel);
                  if (preContent === postContent) continue;
                  const diffRec = computeUnifiedDiff(rel, preContent, postContent);
                  if (diffRec) diffFiles.push(diffRec);
                }
              }

              emitRunEvent(run, { type: "progress", pct: 82, stage: "Recording changed files & verifying Typst..." });
              if (dataPaths.isRepoDataDir) {
                await recordPostIterationChanges(currentReq.id, snap, iterPreHashes, iterPreBackupDir);
              }
              changesRecorded = true;

              const cancelled = llmRes.aborted || run.abortController.signal.aborted;
              let compOk = false;
              let afterPreviewUrl: string | null = null;
              let previewRendered = false;

              if (!cancelled) {
                const fontFlags = await typstFontFlags();
                const activeName = await resolveActiveConfigName();
                const verifyPdf = path.join(tmpDir, `${currentReq.id}-verify.pdf`);
                const compCheck = await withTypstOverlay(dataPaths, (workRoot) =>
                  runCmd(
                    [
                      "typst",
                      "compile",
                      ...fontFlags,
                      "--input",
                      `profile=${currentReq.profile}`,
                      "--input",
                      `config=config/${activeName}.yaml`,
                      "--input",
                      "mode=sampler",
                      "planner.typ",
                      verifyPdf,
                    ],
                    workRoot,
                    60_000,
                    run.abortController.signal,
                  ),
                );
                await rm(verifyPdf, { force: true });
                await rm(path.join(tmpDir, "llm-check.pdf"), { force: true });
                compOk = !compCheck.aborted && !run.abortController.signal.aborted && compCheck.exitCode === 0;
                emitRunEvent(run, {
                  type: "log",
                  line: compOk ? "Typst verification compile: OK" : `Typst verification failed: ${compCheck.stderr.slice(0, 400)}`,
                });

                const cfgAfter = await loadConfig().catch(() => cfgBefore);
                const { ctx: craftedCtxAfter } = await getCraftedContext();
                const targetToRender =
                  currentReq.kind === "new_page"
                    ? (() => {
                        const exact = currentReq.targetPage.startsWith("custom:")
                          ? currentReq.targetPage
                          : `custom:${currentReq.targetPage}`;
                        return isValidPageType(exact, cfgAfter, craftedCtxAfter) ? exact : null;
                      })()
                    : isValidPageType(currentReq.targetPage, cfgAfter, craftedCtxAfter)
                      ? currentReq.targetPage
                      : null;

                if (compOk && targetToRender && !run.abortController.signal.aborted) {
                  emitRunEvent(run, { type: "progress", pct: 92, stage: "Rendering After preview PNG..." });
                  const afterPng = await renderSinglePagePng(currentReq.profile, targetToRender, undefined, undefined, requestOrientation);
                  if (afterPng.ok && !run.abortController.signal.aborted) {
                    const afterName = `${currentReq.id}-iter${currentReq.iterations.length + 1}.png`;
                    await writeFile(path.join(previewsDir, afterName), afterPng.pngBytes);
                    afterPreviewUrl = `/api/previews/${afterName}`;
                    previewRendered = true;
                  }
                }
              }

              // Point of no return: freeze cancellation before persisting final iteration & status
              run.finalizing = true;
              const isCancelledFinal = cancelled || run.abortController.signal.aborted;

              const iteration: LlmIteration = {
                iter: currentReq.iterations.length + 1,
                timestamp: new Date().toISOString(),
                prompt: iterPrompt,
                exitCode: isCancelledFinal ? 130 : llmRes.exitCode,
                compileOk: compOk,
                output: (isCancelledFinal ? "Run cancelled by user." : llmRes.output).slice(0, 6000),
                diffStat: formatDiffStat(diffFiles),
                diffFiles,
                overlayChanges: overlayChanges.length > 0 ? overlayChanges : undefined,
                afterPreviewUrl: isCancelledFinal ? null : afterPreviewUrl,
              };

              const finalStatus: PageRequest["status"] = isCancelledFinal
                ? "cancelled"
                : llmRes.exitCode === 0 && compOk && previewRendered
                  ? "preview_ready"
                  : "failed";

              const updated = await withStoreLock(requestsPath, async () => {
                const list = await readJsonStore<PageRequest[]>(requestsPath, []);
                const target = list.find((r) => r.id === reqId);
                if (!target) return null;
                target.beforePreviewUrl = beforePreviewUrl;
                target.iterations.push(iteration);
                target.status = finalStatus;
                target.updatedAt = new Date().toISOString();
                await atomicWrite(requestsPath, JSON.stringify(list, null, 2));
                return target;
              });

              if (updated) await saveRequestToInbox(updated).catch(() => undefined);
              terminalEvent = {
                type: "done",
                pct: 100,
                stage: finalStatus === "preview_ready" ? "Preview ready" : `Finished (${finalStatus})`,
                payload: { request: updated },
              };
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              // Always record any partial edits made before an exceptional failure so Revert can still restore them!
              if (preBackedUp && !changesRecorded) {
                await recordPostIterationChanges(currentReq.id, snap, iterPreHashes, iterPreBackupDir).catch(() => undefined);
              }
              await withStoreLock(requestsPath, async () => {
                const list = await readJsonStore<PageRequest[]>(requestsPath, []);
                const target = list.find((r) => r.id === reqId);
                if (target) {
                  target.status = "failed";
                  target.updatedAt = new Date().toISOString();
                  target.iterations.push({
                    iter: target.iterations.length + 1,
                    timestamp: target.updatedAt,
                    prompt: iterPrompt,
                    exitCode: 1,
                    compileOk: false,
                    output: `Run error: ${msg}`,
                    diffStat: "",
                    afterPreviewUrl: null,
                  });
                  await atomicWrite(requestsPath, JSON.stringify(list, null, 2));
                }
              }).catch(() => undefined);
              terminalEvent = { type: "error", error: msg };
            } finally {
              await rm(iterPreBackupDir, { recursive: true, force: true }).catch(() => undefined);
              // Single lock release AFTER all async cleanup, BEFORE terminal SSE event
              activeLlmRequestId = null;
              workspaceBusy = false;
            }
            emitRunEvent(run, terminalEvent);
          })();

          return jsonRes({ ok: true, runId: run.id, request: currentReq }, 202);
        } finally {
          if (!handedOff) {
            activeLlmRequestId = null;
            workspaceBusy = false;
          }
        }
      }

      const deleteReqMatch = pathname.match(/^\/api\/requests\/([^/]+)$/);
      if (req.method === "DELETE" && deleteReqMatch) {
        const reqId = deleteReqMatch[1]!;
        if (!SAFE_ID_RE.test(reqId)) return jsonRes({ error: "Invalid request id" }, 400);

        const delResult = await withStoreLock(requestsPath, async () => {
          const list = await readJsonStore<PageRequest[]>(requestsPath, []);
          const idx = list.findIndex((r) => r.id === reqId);
          if (idx === -1) return { status: 404 as const, error: "Request not found" };
          const target = list[idx]!;
          if (activeLlmRequestId === reqId) {
            return { status: 409 as const, error: "Cannot delete a request while it is actively running; cancel it first" };
          }
          list.splice(idx, 1);
          await atomicWrite(requestsPath, JSON.stringify(list, null, 2));
          return { status: 200 as const, removed: target };
        });

        if (delResult.status !== 200) return jsonRes({ error: delResult.error }, delResult.status);

        // Clean up request's backup dir, preview PNGs, and inbox copies best-effort
        await rm(path.join(backupsDir, reqId), { recursive: true, force: true }).catch(() => undefined);
        try {
          const prevs = await readdir(previewsDir);
          await Promise.all(
            prevs
              .filter((f) => f.startsWith(`${reqId}-`) && f.endsWith(".png"))
              .map((f) => rm(path.join(previewsDir, f), { force: true })),
          );
        } catch {
          // ignore if previewsDir does not exist
        }
        const inboxCleanup = [
          rm(path.join(inboxRequestsDir, `${reqId}.md`), { force: true }).catch(() => undefined),
          rm(path.join(inboxRequestsDir, `${reqId}.json`), { force: true }).catch(() => undefined),
        ];
        // Also clean up original savedPath if server was restarted with a different --inbox-dir
        const origSaved = delResult.removed.savedPath;
        if (typeof origSaved === "string" && origSaved.endsWith(`${path.sep}requests${path.sep}${reqId}.md`)) {
          inboxCleanup.push(
            rm(origSaved, { force: true }).catch(() => undefined),
            rm(origSaved.replace(/\.md$/, ".json"), { force: true }).catch(() => undefined),
          );
        }
        await Promise.all(inboxCleanup);
        return jsonRes({ ok: true, deleted: reqId });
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

      const reqDiffMatch = pathname.match(/^\/api\/requests\/([^/]+)\/diff$/);
      if (req.method === "GET" && reqDiffMatch) {
        const reqId = reqDiffMatch[1]!;
        if (!SAFE_ID_RE.test(reqId)) return jsonRes({ error: "Invalid request id" }, 400);
        const list = await readJsonStore<PageRequest[]>(requestsPath, []);
        const item = list.find((r) => r.id === reqId);
        if (!item) return jsonRes({ error: "Request not found" }, 404);
        if (item.iterations.length === 0) {
          return jsonRes({
            ok: true,
            title: item.title,
            subtitle: `${item.targetPage} (${item.profile}) — no iterations yet`,
            iter: 0,
            diffStat: "(no iterations yet)",
            files: [],
            beforePreviewUrl: item.beforePreviewUrl,
            afterPreviewUrl: null,
          });
        }
        const iterParam = url.searchParams.get("iter");
        const targetIter = iterParam
          ? item.iterations.find((it) => it.iter === Number(iterParam))
          : item.iterations[item.iterations.length - 1];
        if (!targetIter) return jsonRes({ error: "Iteration not found" }, 404);
        return jsonRes({
          ok: true,
          title: item.title,
          subtitle: `${item.targetPage} (${item.profile}) · Iteration ${targetIter.iter}`,
          iter: targetIter.iter,
          diffStat: targetIter.diffStat,
          files: targetIter.diffFiles || [],
          beforePreviewUrl: item.beforePreviewUrl,
          afterPreviewUrl: targetIter.afterPreviewUrl,
        });
      }

      const revertMatch = pathname.match(/^\/api\/requests\/([^/]+)\/revert$/);
      if (req.method === "POST" && revertMatch) {
        const reqId = revertMatch[1]!;
        if (!SAFE_ID_RE.test(reqId)) return jsonRes({ error: "Invalid request id" }, 400);
        if (workspaceBusy || buildBusy) return jsonRes({ error: "Workspace is busy" }, 409);
        workspaceBusy = true;
        activeLlmRequestId = reqId;
        try {
          const targetReq = await withStoreLock(requestsPath, async () => {
            const list = await readJsonStore<PageRequest[]>(requestsPath, []);
            return list.find((r) => r.id === reqId) ?? null;
          });
          if (!targetReq) return jsonRes({ error: "Request not found" }, 404);

          let restoredFiles: string[] = [];
          const allOverlayChanges = targetReq.iterations.flatMap((it) => it.overlayChanges || []);
          if (!dataPaths.isRepoDataDir) {
            // Roll each touched template or crafted item back to its earliest pre-request version
            const earliest = new Map<string, OverlayChangeRecord>();
            for (const ch of allOverlayChanges) {
              const key = `${ch.kind}:${ch.path}`;
              if (!earliest.has(key)) earliest.set(key, ch);
            }
            for (const ch of earliest.values()) {
              if (ch.kind === "crafted" && ch.slug && ch.prevVersion >= 1) {
                const sw = await switchCraftedItemVersion(dataPaths.craftedDir, ch.slug, ch.prevVersion);
                if (sw) restoredFiles.push(`${ch.path} (v${ch.prevVersion})`);
              } else if (ch.kind === "template") {
                await switchTemplateVersion(dataPaths, ch.path, ch.prevVersion);
                restoredFiles.push(`${ch.path} (${ch.prevVersion === 0 ? "default" : `v${ch.prevVersion}`})`);
              }
            }
          } else {
            const resRev = await revertRequestSnapshot(reqId);
            if (!resRev.ok) return jsonRes({ error: resRev.error, conflicts: resRev.conflicts }, resRev.status);
            restoredFiles = resRev.restoredFiles;
          }

          const updated = await withStoreLock(requestsPath, async () => {
            const list = await readJsonStore<PageRequest[]>(requestsPath, []);
            const item = list.find((r) => r.id === reqId);
            if (!item) return null;
            item.status = "reverted";
            item.updatedAt = new Date().toISOString();
            await atomicWrite(requestsPath, JSON.stringify(list, null, 2));
            return item;
          });
          return jsonRes({ ok: true, request: updated, restoredFiles });
        } finally {
          activeLlmRequestId = null;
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

      // ---------- STATIC UI FILES & SPA ROUTES ----------
      if (req.method === "GET") {
        const normalizedPath = pathname === "/" ? "/" : pathname.replace(/\/+$/, "") || "/";
        const rel = SPA_TAB_ROUTES.has(normalizedPath) ? "index.html" : pathname.replace(/^\/+/, "");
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

  function shutdown() {
    if (reaperTimer) {
      clearInterval(reaperTimer);
      reaperTimer = null;
    }
  }

  return { handleRequest, cli, shutdown, previewCache, buildQueue };
}

if (import.meta.main) {
  const parsed = parseStudioCliArgs(Bun.argv.slice(2));
  if (!parsed.ok) {
    console.error(`Error: ${parsed.error}\n`);
    console.error(CLI_USAGE);
    process.exit(1);
  }
  if (parsed.config.help) {
    console.log(CLI_USAGE);
    process.exit(0);
  }
  const repoRoot = path.resolve(import.meta.dir, "..");
  const app = createApp(repoRoot, parsed.config);
  const server = Bun.serve({
    hostname: parsed.config.host,
    port: parsed.config.port,
    fetch: (req, srv) => app.handleRequest(req, srv),
  });
  const modeSummary = parsed.config.hosted
    ? `HOSTED MODE (buildConcurrency=${parsed.config.hostedConfig.buildConcurrency}, queueMax=${parsed.config.hostedConfig.queueMax})`
    : parsed.config.llmEnabled
      ? `LLM ENABLED (mode=${parsed.config.llm.mode}, model=${parsed.config.llm.model || "default"}, thinking=${parsed.config.llm.thinking})`
      : `LLM DISABLED (requests saved to ${path.join(parsed.config.inboxDir, "requests")})`;
  console.log(`Diary 2027 Studio running at http://${parsed.config.host}:${server.port} — ${modeSummary}`);
}
