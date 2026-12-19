// CLI switch parser and LLM runner configuration validator for Diary 2027 Studio.
// LLM execution is OFF by default; pass --enable-llm to enable bare `pi` or Direct AI Gateway HTTP.

import os from "node:os";
import path from "node:path";

export type LlmMode = "pi" | "gateway";
export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high";

export interface LlmRunnerConfig {
  mode: LlmMode;
  model: string;
  thinking: ThinkingLevel;
  gatewayUrl: string;
  apiKeyEnv: string;
  timeoutMs: number;
}

export interface HostedModeConfig {
  buildConcurrency: number;
  previewConcurrency: number;
  queueMax: number;
  rateLimitBuilds: number;
  rateLimitWindowSec: number;
  rateLimitPreviews: number;
  buildTtlMin: number;
  previewCacheMaxMb: number;
  previewCacheEntries: number;
  trustProxy: boolean;
}

export interface StudioCliConfig {
  host: string;
  port: number;
  dataDir: string;
  inboxDir: string;
  hosted: boolean;
  hostedConfig: HostedModeConfig;
  llmEnabled: boolean;
  llm: LlmRunnerConfig;
  cliLlmOverrides: Partial<LlmRunnerConfig>;
  help: boolean;
}

export const DEFAULT_GATEWAY_URL = "https://ai-gateway.us1.ddbuild.io/v1";
export const DEFAULT_DATA_DIR = path.join(os.homedir(), ".local", "cf-diary");
export const DEFAULT_INBOX_DIR = DEFAULT_DATA_DIR;
export const VALID_LLM_MODES = new Set<LlmMode>(["pi", "gateway"]);
export const VALID_THINKING = new Set<ThinkingLevel>(["off", "minimal", "low", "medium", "high"]);
const ENV_NAME_RE = /^[A-Z_][A-Z0-9_]{0,63}$/;

export function expandHome(p: string): string {
  if (p === "~") return os.homedir();
  if (p.startsWith("~/")) return path.join(os.homedir(), p.slice(2));
  return p;
}

function parseEnvInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw || !raw.trim()) return fallback;
  const n = Number(raw.trim());
  if (!Number.isInteger(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function parseEnvBool(raw: string | undefined): boolean {
  const v = (raw || "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}

export function defaultStudioCliConfig(env: Record<string, string | undefined> = process.env): StudioCliConfig {
  const envPort = env.PORT ? Number(env.PORT) : 4270;
  const port = Number.isInteger(envPort) && envPort >= 0 && envPort <= 65535 ? envPort : 4270;
  const hosted = parseEnvBool(env.CF_DIARY_HOSTED);
  const host = env.HOST?.trim() || (hosted ? "0.0.0.0" : "127.0.0.1");
  const dataRaw = env.CF_DIARY_HOME?.trim() || env.CF_DIARY_DIR?.trim() || DEFAULT_DATA_DIR;
  const dataDir = path.resolve(expandHome(dataRaw));
  const inboxRaw = env.CF_DIARY_DIR?.trim() || dataDir;
  return {
    host,
    port,
    dataDir,
    inboxDir: path.resolve(expandHome(inboxRaw)),
    hosted,
    hostedConfig: {
      buildConcurrency: parseEnvInt(env.CF_DIARY_BUILD_CONCURRENCY, 2, 1, 16),
      previewConcurrency: parseEnvInt(env.CF_DIARY_PREVIEW_CONCURRENCY, 4, 1, 32),
      queueMax: parseEnvInt(env.CF_DIARY_QUEUE_MAX, 50, 1, 500),
      rateLimitBuilds: parseEnvInt(env.CF_DIARY_RATE_LIMIT_BUILDS, 5, 1, 1000),
      rateLimitWindowSec: parseEnvInt(env.CF_DIARY_RATE_LIMIT_WINDOW_SEC, 600, 10, 86400),
      rateLimitPreviews: parseEnvInt(env.CF_DIARY_RATE_LIMIT_PREVIEWS, 60, 5, 5000),
      buildTtlMin: parseEnvInt(env.CF_DIARY_BUILD_TTL_MIN, 30, 1, 1440),
      previewCacheMaxMb: parseEnvInt(env.CF_DIARY_PREVIEW_CACHE_MAX_MB, 256, 16, 4096),
      previewCacheEntries: parseEnvInt(env.CF_DIARY_PREVIEW_CACHE_ENTRIES, 1500, 32, 20000),
      trustProxy: parseEnvBool(env.CF_DIARY_TRUST_PROXY),
    },
    llmEnabled: false,
    llm: {
      mode: "pi",
      model: env.CF_DIARY_LLM_MODEL?.trim() || "",
      thinking: "low",
      gatewayUrl: env.CF_DIARY_LLM_GATEWAY?.trim() || DEFAULT_GATEWAY_URL,
      apiKeyEnv: env.CF_DIARY_LLM_API_KEY_ENV?.trim() || "OPENAI_API_KEY",
      timeoutMs: 300_000,
    },
    cliLlmOverrides: {},
    help: false,
  };
}

export function validateLlmConfig(raw: unknown): { ok: true; config: LlmRunnerConfig } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["LLM config must be an object"] };
  }
  const c = raw as Record<string, any>;
  const mode = c.mode as LlmMode;
  if (!VALID_LLM_MODES.has(mode)) {
    errors.push("llm.mode must be 'pi' or 'gateway'");
  }
  const thinking = (c.thinking ?? "low") as ThinkingLevel;
  if (!VALID_THINKING.has(thinking)) {
    errors.push("llm.thinking must be one of: off, minimal, low, medium, high");
  }
  const model = typeof c.model === "string" ? c.model.trim() : "";
  if (model.length > 160) {
    errors.push("llm.model is too long (max 160 chars)");
  }
  if (mode === "gateway" && !model) {
    errors.push("llm.model is required when llm.mode is 'gateway'");
  }
  const gatewayUrl = typeof c.gatewayUrl === "string" ? c.gatewayUrl.trim().replace(/\/+$/, "") : "";
  if (mode === "gateway" || gatewayUrl) {
    try {
      const parsed = new URL(gatewayUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        errors.push("llm.gatewayUrl must use http:// or https://");
      }
    } catch {
      errors.push("llm.gatewayUrl must be a valid URL");
    }
  }
  const apiKeyEnv = typeof c.apiKeyEnv === "string" ? c.apiKeyEnv.trim() : "OPENAI_API_KEY";
  if (!ENV_NAME_RE.test(apiKeyEnv)) {
    errors.push("llm.apiKeyEnv must be an uppercase environment variable name (e.g. OPENAI_API_KEY)");
  }
  const timeoutMs = typeof c.timeoutMs === "number" ? c.timeoutMs : 300_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 10_000 || timeoutMs > 900_000) {
    errors.push("llm.timeoutMs must be an integer between 10000 and 900000");
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    config: {
      mode,
      model,
      thinking,
      gatewayUrl: gatewayUrl || DEFAULT_GATEWAY_URL,
      apiKeyEnv,
      timeoutMs,
    },
  };
}

export function parseStudioCliArgs(
  argv: string[],
  env: Record<string, string | undefined> = process.env,
): { ok: true; config: StudioCliConfig } | { ok: false; error: string } {
  const cfg = defaultStudioCliConfig(env);

  const nextVal = (i: number, flag: string): string => {
    if (i + 1 >= argv.length) throw new Error(`Missing value for ${flag}`);
    return argv[i + 1]!;
  };

  let inboxExplicit = false;
  let hostExplicit = Boolean(env.HOST?.trim());
  try {
    for (let i = 0; i < argv.length; i++) {
      const arg = argv[i]!;
      if (arg === "-h" || arg === "--help") {
        cfg.help = true;
      } else if (arg === "--hosted") {
        cfg.hosted = true;
        if (!hostExplicit) cfg.host = "0.0.0.0";
      } else if (arg === "--host") {
        cfg.host = nextVal(i++, arg).trim();
        hostExplicit = true;
      } else if (arg === "--enable-llm") {
        cfg.llmEnabled = true;
      } else if (arg === "--disable-llm") {
        cfg.llmEnabled = false;
      } else if (arg === "--port") {
        const p = Number(nextVal(i++, arg));
        if (!Number.isInteger(p) || p < 0 || p > 65535) throw new Error(`Invalid --port: ${p}`);
        cfg.port = p;
      } else if (arg === "--build-concurrency") {
        const n = Number(nextVal(i++, arg));
        if (!Number.isInteger(n) || n < 1 || n > 16) throw new Error(`Invalid --build-concurrency: ${n} (1..16)`);
        cfg.hostedConfig.buildConcurrency = n;
      } else if (arg === "--preview-concurrency") {
        const n = Number(nextVal(i++, arg));
        if (!Number.isInteger(n) || n < 1 || n > 32) throw new Error(`Invalid --preview-concurrency: ${n} (1..32)`);
        cfg.hostedConfig.previewConcurrency = n;
      } else if (arg === "--queue-max") {
        const n = Number(nextVal(i++, arg));
        if (!Number.isInteger(n) || n < 1 || n > 500) throw new Error(`Invalid --queue-max: ${n} (1..500)`);
        cfg.hostedConfig.queueMax = n;
      } else if (arg === "--data-dir") {
        cfg.dataDir = path.resolve(expandHome(nextVal(i++, arg)));
        if (!inboxExplicit) cfg.inboxDir = cfg.dataDir;
      } else if (arg === "--inbox-dir") {
        cfg.inboxDir = path.resolve(expandHome(nextVal(i++, arg)));
        inboxExplicit = true;
      } else if (arg === "--llm-mode") {
        const m = nextVal(i++, arg) as LlmMode;
        if (!VALID_LLM_MODES.has(m)) throw new Error(`Invalid --llm-mode '${m}' (expected 'pi' or 'gateway')`);
        cfg.llm.mode = m;
        cfg.cliLlmOverrides.mode = m;
      } else if (arg === "--llm-model") {
        const v = nextVal(i++, arg).trim();
        cfg.llm.model = v;
        cfg.cliLlmOverrides.model = v;
      } else if (arg === "--llm-thinking") {
        const t = nextVal(i++, arg) as ThinkingLevel;
        if (!VALID_THINKING.has(t)) throw new Error(`Invalid --llm-thinking '${t}' (expected off|minimal|low|medium|high)`);
        cfg.llm.thinking = t;
        cfg.cliLlmOverrides.thinking = t;
      } else if (arg === "--llm-gateway") {
        const g = nextVal(i++, arg).trim().replace(/\/+$/, "");
        cfg.llm.gatewayUrl = g;
        cfg.cliLlmOverrides.gatewayUrl = g;
      } else if (arg === "--llm-api-key-env") {
        const k = nextVal(i++, arg).trim();
        cfg.llm.apiKeyEnv = k;
        cfg.cliLlmOverrides.apiKeyEnv = k;
      } else if (arg === "--llm-timeout-ms") {
        const ms = Number(nextVal(i++, arg));
        if (!Number.isInteger(ms) || ms < 10_000 || ms > 900_000) {
          throw new Error(`Invalid --llm-timeout-ms '${ms}' (expected 10000..900000)`);
        }
        cfg.llm.timeoutMs = ms;
        cfg.cliLlmOverrides.timeoutMs = ms;
      } else {
        throw new Error(`Unknown CLI flag: ${arg}`);
      }
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  if (cfg.hosted && cfg.llmEnabled) {
    return { ok: false, error: "--enable-llm cannot be used together with --hosted (LLM features are disabled in hosted mode)" };
  }

  if (cfg.llmEnabled) {
    const check = validateLlmConfig(cfg.llm);
    if (!check.ok) return { ok: false, error: check.errors.join("; ") };
    cfg.llm = check.config;
  }

  return { ok: true, config: cfg };
}

export const CLI_USAGE = `Diary 2027 Studio Server

Usage:
  bun run web/server.ts [options]

Options:
  --host <addr>              Bind address (default: 127.0.0.1, or 0.0.0.0 with --hosted / HOST env)
  --port <port>              HTTP port (default: 4270 or PORT env)
  --hosted                   Multi-user stateless hosted mode (browser-only configs/history, build queue, rate limits, preview cache; LLM disabled)
  --build-concurrency <N>    Max parallel PDF builds in hosted mode (default: 2 or CF_DIARY_BUILD_CONCURRENCY)
  --preview-concurrency <N>  Max parallel preview renders in hosted mode (default: 4 or CF_DIARY_PREVIEW_CONCURRENCY)
  --queue-max <N>            Max waiting builds in hosted waitlist (default: 50 or CF_DIARY_QUEUE_MAX)
  --data-dir <dir>           User data home (default: ~/.local/cf-diary or CF_DIARY_HOME; pass '.' for repo dev)
  --inbox-dir <dir>          Offline request inbox dir (default: <data-dir>)
  --enable-llm               Enable LLM Page Studio execution (OFF by default; forbidden with --hosted)
  --disable-llm              Explicitly disable LLM execution (save requests to inbox only)
  --llm-mode <pi|gateway>    Runner backend (default: pi; requires --enable-llm to run)
  --llm-model <model>        Model ID (e.g. ai-gw-anthropic-1m/anthropic/claude-sonnet-5-5 or openai/gpt-5.4)
  --llm-thinking <level>     Thinking level for pi: off|minimal|low|medium|high (default: low)
  --llm-gateway <url>        OpenAI-compatible base URL (default: ${DEFAULT_GATEWAY_URL})
  --llm-api-key-env <VAR>    Env var holding API key for gateway mode (default: OPENAI_API_KEY)
  --llm-timeout-ms <ms>      LLM run timeout in ms, 10000..900000 (default: 300000)
  -h, --help                 Show this help
`;
