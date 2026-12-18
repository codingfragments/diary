// Dual LLM Page Studio runner:
// 1. Bare headless `pi` (--no-extensions --no-mcp --no-skills --no-session --mode json) using AI Gateway auth
// 2. Direct OpenAI-compatible AI Gateway HTTP tool-calling runner (defaulting to https://ai-gateway.us1.ddbuild.io/v1)
// Both runners stream live progress & log events and support AbortSignal cancellation.

import { readdir, readFile, writeFile } from "node:fs/promises";
import crypto from "node:crypto";
import path from "node:path";
import type { LlmRunnerConfig } from "./cli-config.ts";

export interface RunnerCallbacks {
  onLog: (line: string) => void;
  onProgress: (pct: number, stage: string) => void;
}

export interface RunnerResult {
  exitCode: number;
  output: string;
  aborted: boolean;
}

// Matches snapshot/rollback scope in web/server.ts plus isolated crafted/items/ modules
const ALLOWED_EDIT_PREFIXES = ["pages/", "lib/", "profiles/", "crafted/items/"];
const ALLOWED_SINGLE_FILES = new Set(["planner.typ", "config/2027.yaml"]);

function resolveSafeRepoFile(repoRoot: string, relPath: string): { ok: true; full: string; rel: string } | { ok: false; error: string } {
  const norm = relPath.replace(/^\/+/, "").replace(/\\/g, "/");
  if (!norm || norm.includes("..")) return { ok: false, error: `Invalid path: ${relPath}` };
  const allowed = ALLOWED_SINGLE_FILES.has(norm) || ALLOWED_EDIT_PREFIXES.some((p) => norm.startsWith(p));
  if (!allowed) {
    return { ok: false, error: `Path '${norm}' is outside allowed editable roots (pages/, lib/, profiles/, crafted/items/, config/2027.yaml, planner.typ)` };
  }
  const full = path.resolve(repoRoot, norm);
  if (!full.startsWith(path.resolve(repoRoot) + path.sep)) {
    return { ok: false, error: `Path escapes repository root: ${relPath}` };
  }
  return { ok: true, full, rel: norm };
}

// Parse one NDJSON line emitted by `pi --mode json` into a concise human log message + turn/text/error updates.
export function parsePiJsonEvent(line: string): {
  kind: "turn_start" | "tool_start" | "tool_end" | "assistant_text" | "assistant_error" | "other";
  logLine?: string;
  assistantText?: string;
  errorMessage?: string;
} {
  let ev: any;
  try {
    ev = JSON.parse(line);
  } catch {
    return { kind: "other" };
  }
  const t = ev?.type;
  if (t === "error") {
    const errMsg = String(ev.errorMessage || ev.error || ev.message || "Unknown pi error").trim() || "Unknown pi error";
    return { kind: "assistant_error", errorMessage: errMsg, logLine: `ERROR: ${errMsg}` };
  }
  if (t === "turn_start") {
    return { kind: "turn_start" };
  }
  if (t === "tool_execution_start") {
    const tool = String(ev.toolName ?? "tool");
    const args = ev.args ?? {};
    const detail = args.path || args.command || args.pattern || "";
    const shortDetail = String(detail).replace(/\s+/g, " ").slice(0, 90);
    return {
      kind: "tool_start",
      logLine: shortDetail ? `Tool ${tool}: ${shortDetail}` : `Tool ${tool}`,
    };
  }
  if (t === "tool_execution_end") {
    const tool = String(ev.toolName ?? "tool");
    return {
      kind: "tool_end",
      logLine: ev.isError ? `Tool ${tool} returned error` : `Tool ${tool} ok`,
    };
  }
  if (t === "message_end" && ev.message?.role === "assistant") {
    if (ev.message.stopReason === "error" || ev.message.errorMessage) {
      const errMsg = String(ev.message.errorMessage || "Assistant turn failed with stopReason=error");
      return { kind: "assistant_error", errorMessage: errMsg, logLine: `ERROR: ${errMsg}` };
    }
    const parts = Array.isArray(ev.message.content) ? ev.message.content : [];
    const txt = parts
      .filter((p: any) => p?.type === "text" && typeof p.text === "string")
      .map((p: any) => p.text.trim())
      .filter(Boolean)
      .join("\n");
    if (txt) return { kind: "assistant_text", assistantText: txt };
  }
  return { kind: "other" };
}

// ---------- RUNNER 1: BARE HEADLESS PI (AI GATEWAY VIA PI AUTH) ----------
export async function runPiHeadless(
  repoRoot: string,
  prompt: string,
  cfg: LlmRunnerConfig,
  cb: RunnerCallbacks,
  signal: AbortSignal,
): Promise<RunnerResult> {
  const argv = [
    "pi",
    "--no-extensions",
    "--no-mcp",
    "--no-skills",
    "--no-session",
    "--mode",
    "json",
    "--tools",
    "read,edit,write,grep,find,ls,bash",
    "--thinking",
    cfg.thinking,
  ];
  if (cfg.model) {
    argv.push("--model", cfg.model);
  }
  argv.push("-p", prompt);

  cb.onLog(`Spawning bare pi (${cfg.model || "default model"}, thinking=${cfg.thinking})`);
  cb.onProgress(22, "Starting bare pi headless runner...");

  const proc = Bun.spawn(argv, {
    cwd: repoRoot,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      // Required by Datadog AI Gateway provider headers in ~/.pi/agent/models.json when running outside an interactive pi session
      PI_CLIENT_SESSION_ID: process.env.PI_CLIENT_SESSION_ID || `diary-studio-${crypto.randomUUID()}`,
    },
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
    cb.onLog("Cancellation requested — stopping pi process...");
    killProc();
  };
  if (signal.aborted) {
    onAbort();
  } else {
    signal.addEventListener("abort", onAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    cb.onLog(`Timeout reached (${Math.round(cfg.timeoutMs / 1000)}s) — aborting pi process.`);
    killProc();
  }, cfg.timeoutMs);

  let turnCount = 0;
  let lastAssistantText = "";
  let lastAssistantError = "";
  const rawLog: string[] = [];

  const readStdout = (async () => {
    const reader = proc.stdout.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx = buf.indexOf("\n");
      while (idx !== -1) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (line) {
          const parsed = parsePiJsonEvent(line);
          if (parsed.kind === "turn_start") {
            turnCount += 1;
            const pct = Math.min(76, 22 + turnCount * 8);
            cb.onProgress(pct, `LLM turn ${turnCount} running...`);
            cb.onLog(`--- Turn ${turnCount} ---`);
          } else if (parsed.kind === "assistant_error" && parsed.errorMessage) {
            lastAssistantError = parsed.errorMessage;
            rawLog.push(parsed.logLine ?? parsed.errorMessage);
            cb.onLog(parsed.logLine ?? `ERROR: ${parsed.errorMessage}`);
          } else if (parsed.logLine) {
            rawLog.push(parsed.logLine);
            cb.onLog(parsed.logLine);
          } else if (parsed.assistantText) {
            lastAssistantText = parsed.assistantText;
          }
        }
        idx = buf.indexOf("\n");
      }
    }
  })();

  const stderrPromise = new Response(proc.stderr).text();
  const [exitCode, stderr] = await Promise.all([proc.exited, stderrPromise, readStdout]).then(([c, s]) => [c, s] as const);

  clearTimeout(timer);
  signal.removeEventListener("abort", onAbort);

  if (stderr.trim()) {
    cb.onLog(`stderr: ${stderr.trim().slice(0, 800)}`);
  }

  // pi --mode json exits 0 even when an assistant turn ends with stopReason="error"; surface that as failure!
  const finalCode = aborted ? 130 : timedOut ? 124 : lastAssistantError && exitCode === 0 ? 1 : exitCode;
  const output =
    lastAssistantError ||
    lastAssistantText ||
    (aborted
      ? "Run cancelled by user."
      : timedOut
        ? `Timed out after ${Math.round(cfg.timeoutMs / 1000)}s.`
        : stderr.trim() || rawLog.join("\n") || "(no output)");

  return { exitCode: finalCode, output, aborted };
}

// ---------- RUNNER 2: DIRECT OPENAI-COMPATIBLE AI GATEWAY HTTP LOOP ----------

const GATEWAY_TOOLS = [
  {
    type: "function",
    function: {
      name: "list_files",
      description: "List editable Typst/YAML files in pages/, lib/, config/, profiles/.",
      parameters: { type: "object", properties: { dir: { type: "string", description: "Relative directory such as pages or lib" } }, required: ["dir"] },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Read a file inside pages/, lib/, config/, profiles/, or planner.typ.",
      parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
    },
  },
  {
    type: "function",
    function: {
      name: "edit_file",
      description: "Replace an exact unique substring in an editable file.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          old_text: { type: "string" },
          new_text: { type: "string" },
        },
        required: ["path", "old_text", "new_text"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description: "Write full contents to an editable file in pages/, lib/, profiles/, crafted/items/, config/2027.yaml, or planner.typ.",
      parameters: {
        type: "object",
        properties: { path: { type: "string" }, content: { type: "string" } },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "compile_typst",
      description: "Verify Typst sampler compilation for rmpro profile.",
      parameters: { type: "object", properties: {} },
    },
  },
];

async function executeGatewayTool(
  repoRoot: string,
  name: string,
  args: Record<string, any>,
  cb: RunnerCallbacks,
  deadline: number,
  signal: AbortSignal,
): Promise<{ output: string; aborted?: boolean; timedOut?: boolean }> {
  try {
    if (signal.aborted) return { output: "Cancelled.", aborted: true };
    if (Date.now() >= deadline) return { output: "Timed out.", timedOut: true };

    if (name === "list_files") {
      const dir = String(args.dir ?? "").replace(/^\/+/, "").replace(/\/+$/, "");
      if (!["pages", "lib", "profiles", "crafted/items"].includes(dir)) {
        return { output: `Error: dir must be one of pages, lib, profiles, crafted/items (config/2027.yaml and planner.typ can be read directly)` };
      }
      cb.onLog(`Tool list_files: ${dir}`);
      const entries = await readdir(path.join(repoRoot, dir));
      return { output: entries.sort().join("\n") };
    }
    if (name === "read_file") {
      const safe = resolveSafeRepoFile(repoRoot, String(args.path ?? ""));
      if (!safe.ok) return { output: `Error: ${safe.error}` };
      cb.onLog(`Tool read_file: ${safe.rel}`);
      const content = await readFile(safe.full, "utf8");
      return { output: content.length > 24_000 ? `${content.slice(0, 24_000)}\n...(truncated)` : content };
    }
    if (name === "edit_file") {
      const safe = resolveSafeRepoFile(repoRoot, String(args.path ?? ""));
      if (!safe.ok) return { output: `Error: ${safe.error}` };
      const oldText = String(args.old_text ?? "");
      const newText = String(args.new_text ?? "");
      cb.onLog(`Tool edit_file: ${safe.rel}`);
      if (!oldText) return { output: "Error: old_text must be non-empty" };
      const src = await readFile(safe.full, "utf8");
      if (signal.aborted) return { output: "Cancelled.", aborted: true };
      if (Date.now() >= deadline) return { output: "Timed out.", timedOut: true };
      const first = src.indexOf(oldText);
      if (first === -1) return { output: `Error: old_text not found in ${safe.rel}` };
      if (src.indexOf(oldText, first + 1) !== -1) return { output: `Error: old_text appears multiple times in ${safe.rel}` };
      const updated = src.slice(0, first) + newText + src.slice(first + oldText.length);
      await writeFile(safe.full, updated, "utf8");
      return { output: `Edited ${safe.rel} cleanly.` };
    }
    if (name === "write_file") {
      const safe = resolveSafeRepoFile(repoRoot, String(args.path ?? ""));
      if (!safe.ok) return { output: `Error: ${safe.error}` };
      cb.onLog(`Tool write_file: ${safe.rel}`);
      if (signal.aborted) return { output: "Cancelled.", aborted: true };
      if (Date.now() >= deadline) return { output: "Timed out.", timedOut: true };
      await writeFile(safe.full, String(args.content ?? ""), "utf8");
      return { output: `Wrote ${safe.rel} cleanly.` };
    }
    if (name === "compile_typst") {
      const msLeft = deadline - Date.now();
      if (msLeft <= 0) return { output: "Timed out.", timedOut: true };
      cb.onLog("Tool compile_typst: sampler check");
      const proc = Bun.spawn(
        ["typst", "compile", "--input", "profile=rmpro", "--input", "mode=sampler", "planner.typ", path.join(repoRoot, "studio", "tmp", "gw-check.pdf")],
        { cwd: repoRoot, stdout: "pipe", stderr: "pipe" },
      );
      let aborted = false;
      let timedOut = false;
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
      signal.addEventListener("abort", onAbort, { once: true });
      const timer = setTimeout(() => {
        timedOut = true;
        killProc();
      }, msLeft);

      const [err, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      if (aborted) return { output: "Cancelled.", aborted: true };
      if (timedOut) return { output: "Typst compile timed out.", timedOut: true };
      return { output: code === 0 ? "Typst compile OK (0 errors)." : `Typst compile failed (exit ${code}):\n${err}` };
    }
    return { output: `Error: unknown tool '${name}'` };
  } catch (err: any) {
    return { output: `Tool error (${name}): ${err?.message ?? err}` };
  }
}

export async function runDirectGateway(
  repoRoot: string,
  prompt: string,
  cfg: LlmRunnerConfig,
  cb: RunnerCallbacks,
  signal: AbortSignal,
): Promise<RunnerResult> {
  const apiKey = process.env[cfg.apiKeyEnv] || "";
  const endpoint = `${cfg.gatewayUrl.replace(/\/+$/, "")}/chat/completions`;
  cb.onLog(`Direct Gateway HTTP -> ${endpoint} (model=${cfg.model}, keyEnv=${cfg.apiKeyEnv}${apiKey ? " [set]" : " [empty]"})`);
  cb.onProgress(22, "Connecting to AI Gateway...");

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;

  const messages: Array<Record<string, any>> = [
    {
      role: "system",
      content:
        "You are an expert Typst template engineer editing the Diary 2027 planner repository. Use the provided file and compile tools to inspect, edit, and verify compilation, then reply with a short summary.",
    },
    { role: "user", content: prompt },
  ];

  const maxTurns = 10;
  const deadline = Date.now() + cfg.timeoutMs;

  for (let turn = 1; turn <= maxTurns; turn++) {
    if (signal.aborted) {
      return { exitCode: 130, output: "Run cancelled by user.", aborted: true };
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      return { exitCode: 124, output: `Timed out after ${Math.round(cfg.timeoutMs / 1000)}s.`, aborted: false };
    }

    const pct = Math.min(76, 22 + turn * 6);
    cb.onProgress(pct, `Gateway turn ${turn}/${maxTurns}...`);
    cb.onLog(`--- Gateway Turn ${turn} ---`);

    const turnController = new AbortController();
    const timer = setTimeout(() => turnController.abort(), remaining);
    const onParentAbort = () => turnController.abort();
    signal.addEventListener("abort", onParentAbort, { once: true });

    let data: any;
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers,
        signal: turnController.signal,
        body: JSON.stringify({
          model: cfg.model,
          messages,
          tools: GATEWAY_TOOLS,
          tool_choice: "auto",
        }),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        return {
          exitCode: 1,
          output: `Gateway HTTP ${res.status}: ${errBody.slice(0, 1200)}`,
          aborted: false,
        };
      }
      data = await res.json();
    } catch (err: any) {
      if (signal.aborted) return { exitCode: 130, output: "Run cancelled by user.", aborted: true };
      if (err?.name === "AbortError") {
        return { exitCode: 124, output: `Timed out after ${Math.round(cfg.timeoutMs / 1000)}s.`, aborted: false };
      }
      return { exitCode: 1, output: `Gateway request error: ${err?.message ?? err}`, aborted: false };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", onParentAbort);
    }

    const msg = data?.choices?.[0]?.message;
    if (!msg) {
      return { exitCode: 1, output: "Gateway response missing choices[0].message", aborted: false };
    }
    messages.push(msg);

    const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    if (toolCalls.length === 0) {
      const text = typeof msg.content === "string" ? msg.content.trim() : "(completed)";
      cb.onLog("Gateway returned final response.");
      return { exitCode: 0, output: text, aborted: false };
    }

    for (const tc of toolCalls) {
      if (signal.aborted) return { exitCode: 130, output: "Run cancelled by user.", aborted: true };
      const toolRem = deadline - Date.now();
      if (toolRem <= 0) {
        return { exitCode: 124, output: `Timed out after ${Math.round(cfg.timeoutMs / 1000)}s.`, aborted: false };
      }
      const fnName = tc?.function?.name ?? "";
      let parsedArgs: Record<string, any> = {};
      try {
        parsedArgs = typeof tc?.function?.arguments === "string" ? JSON.parse(tc.function.arguments || "{}") : tc?.function?.arguments ?? {};
      } catch {
        parsedArgs = {};
      }
      const toolRes = await executeGatewayTool(repoRoot, fnName, parsedArgs, cb, deadline, signal);
      if (toolRes.aborted) return { exitCode: 130, output: "Run cancelled by user.", aborted: true };
      if (toolRes.timedOut) {
        return { exitCode: 124, output: `Timed out after ${Math.round(cfg.timeoutMs / 1000)}s.`, aborted: false };
      }
      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: toolRes.output,
      });
    }
  }

  return { exitCode: 1, output: `Reached max tool-calling turns (${maxTurns}) without final summary.`, aborted: false };
}

export async function runLlmRequest(
  repoRoot: string,
  prompt: string,
  cfg: LlmRunnerConfig,
  cb: RunnerCallbacks,
  signal: AbortSignal,
): Promise<RunnerResult> {
  if (cfg.mode === "gateway") {
    return runDirectGateway(repoRoot, prompt, cfg, cb, signal);
  }
  return runPiHeadless(repoRoot, prompt, cfg, cb, signal);
}

// Discover available models from `pi --no-extensions --no-mcp --list-models` (prioritizing ai-gw-* models).
export async function listAvailablePiModels(): Promise<string[]> {
  try {
    const proc = Bun.spawn(["pi", "--no-extensions", "--no-mcp", "--no-skills", "--no-session", "--list-models"], {
      stdout: "pipe",
      stderr: "pipe",
    });
    const out = await new Response(proc.stdout).text();
    const code = await proc.exited;
    if (code !== 0) return [];
    const models: string[] = [];
    for (const line of out.split("\n")) {
      const m = line.trim().match(/^([a-z0-9-]+)\s+(\S+)\s+/i);
      if (!m || m[1] === "provider") continue;
      models.push(`${m[1]}/${m[2]}`);
    }
    // Sort ai-gw-* models first
    models.sort((a, b) => {
      const ag = a.startsWith("ai-gw-") ? 0 : 1;
      const bg = b.startsWith("ai-gw-") ? 0 : 1;
      return ag - bg || a.localeCompare(b);
    });
    return models;
  } catch {
    return [];
  }
}
