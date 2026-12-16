#!/usr/bin/env bun
// Unified cf-diary CLI entry point (M1):
//   cf-diary studio [options]   Start Diary Studio web app (uses ~/.local/cf-diary by default)
//   cf-diary build  [options]   Headless PDF build via ephemeral Typst overlay
//   cf-diary init   [options]   Initialize ~/.local/cf-diary/ with starter config
//   cf-diary doctor [options]   Verify typst, pdftoppm, fonts, pi, and data home health

import { existsSync } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { CLI_USAGE, defaultStudioCliConfig, expandHome, parseStudioCliArgs } from "./cli-config.ts";
import {
  ensureDataHomeInitialized,
  listAllProfiles,
  listConfigNames,
  listPrivateTemplateOverrides,
  loadNamedConfig,
  resolveDataHomePaths,
  withTypstOverlay,
} from "./data-home.ts";
import { createApp } from "./server.ts";

const MAIN_USAGE = `cf-diary — Hyperlinked e-paper diary generator & Studio

Usage:
  cf-diary <command> [options]

Commands:
  studio   Start the local Diary Studio web app (default: ~/.local/cf-diary)
  build    Build PDFs headlessly (--config 2027 --profile manta,rmpro --mode full|sampler|templates|templates-all --out out)
  init     Initialize user data home (~/.local/cf-diary) with starter 2027 config
  doctor   Verify Typst, pdftoppm, Poppins/Noto Sans Mono fonts, pi CLI, and data home
  help     Show this help

Run 'cf-diary studio --help' for all Studio & LLM runner switches.
`;

function resolveAppRoot(): string {
  if (process.env.CF_DIARY_APP_ROOT?.trim()) {
    return path.resolve(expandHome(process.env.CF_DIARY_APP_ROOT.trim()));
  }
  // When running as a compiled binary (<prefix>/bin/cf-diary), auto-detect <prefix>/share/cf-diary
  if (process.execPath && !process.execPath.includes("bun")) {
    const execDir = path.dirname(path.resolve(process.execPath));
    const siblingShare = path.resolve(execDir, "..", "share", "cf-diary");
    if (existsSync(path.join(siblingShare, "planner.typ"))) {
      return siblingShare;
    }
  }
  return path.resolve(import.meta.dir, "..");
}

function extractFlag(argv: string[], flag: string): { value: string | null; rest: string[] } {
  const rest: string[] = [];
  let value: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === flag) {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${flag}`);
      value = argv[++i]!;
    } else {
      rest.push(argv[i]!);
    }
  }
  return { value, rest };
}

async function cmdInit(appRoot: string, args: string[]) {
  const def = defaultStudioCliConfig();
  const { value: dataArg, rest } = extractFlag(args, "--data-dir");
  if (rest.length > 0) throw new Error(`Unknown init flags: ${rest.join(" ")}`);
  const dataDir = dataArg ? path.resolve(expandHome(dataArg)) : def.dataDir;
  const paths = resolveDataHomePaths(appRoot, dataDir);
  const res = await ensureDataHomeInitialized(paths);
  const configs = await listConfigNames(paths);
  const profiles = await listAllProfiles(paths);
  console.log(`Data home ready: ${paths.dataDir}`);
  console.log(`  Seeded starter config: ${res.seededConfig ? "yes (configs/2027.yaml)" : "already present"}`);
  console.log(`  Configs (${configs.length}): ${configs.join(", ") || "(none)"}`);
  console.log(`  Profiles (${profiles.length}): ${profiles.map((p) => `${p.name} [${p.source}]`).join(", ")}`);
}

async function cmdDoctor(appRoot: string, args: string[]) {
  const def = defaultStudioCliConfig();
  const { value: dataArg, rest } = extractFlag(args, "--data-dir");
  if (rest.length > 0) throw new Error(`Unknown doctor flags: ${rest.join(" ")}`);
  const dataDir = dataArg ? path.resolve(expandHome(dataArg)) : def.dataDir;
  const paths = resolveDataHomePaths(appRoot, dataDir);
  let ok = true;

  const checkBin = (name: string, versionArg = "--version", optional = false) => {
    try {
      const r = Bun.spawnSync([name, versionArg], { stdout: "pipe", stderr: "pipe" });
      if (r.exitCode === 0) {
        const first = (r.stdout.toString() || r.stderr.toString()).trim().split("\n")[0] || "OK";
        console.log(`[OK]   ${name}: ${first}`);
        return true;
      }
    } catch {
      // Bun.spawnSync throws ENOENT when the executable is not on PATH
    }
    if (optional) {
      console.log(`[INFO] ${name}: not found on PATH (optional; needed only with --enable-llm)`);
    } else {
      console.log(`[FAIL] ${name}: not found on PATH`);
    }
    return false;
  };

  if (!checkBin("typst")) ok = false;
  if (!checkBin("pdftoppm", "-v")) ok = false;
  checkBin("pi", "--version", true); // optional unless --enable-llm

  // Check fonts via typst fonts (including bundled assets/fonts if present)
  const fontArgs = ["typst", "fonts"];
  const bundledFonts = path.join(appRoot, "assets", "fonts");
  try {
    await stat(bundledFonts);
    fontArgs.push("--font-path", bundledFonts);
  } catch {
    // system fonts only
  }
  const fProc = Bun.spawnSync(fontArgs, { stdout: "pipe", stderr: "pipe" });
  const fontList = fProc.stdout.toString().split("\n").map((s) => s.trim());
  for (const reqFont of ["Poppins", "Noto Sans Mono"]) {
    if (fontList.includes(reqFont)) {
      console.log(`[OK]   Font '${reqFont}' resolved by Typst`);
    } else {
      console.log(`[FAIL] Font '${reqFont}' missing`);
      ok = false;
    }
  }

  await ensureDataHomeInitialized(paths);
  const configs = await listConfigNames(paths);
  const profiles = await listAllProfiles(paths);
  const overrides = await listPrivateTemplateOverrides(paths);
  console.log(`[OK]   App root:  ${paths.appRoot}`);
  console.log(`[OK]   Data home: ${paths.dataDir} (${paths.isRepoDataDir ? "repo-local" : "user-home"})`);
  console.log(`[OK]   Configs:   ${configs.join(", ")}`);
  console.log(`[OK]   Profiles:  ${profiles.map((p) => `${p.name}(${p.source})`).join(", ")}`);
  console.log(`[OK]   Template overrides: ${overrides.length === 0 ? "none" : overrides.join(", ")}`);
  process.exit(ok ? 0 : 1);
}

async function cmdBuild(appRoot: string, args: string[]) {
  const def = defaultStudioCliConfig();
  let rest = args;
  const fData = extractFlag(rest, "--data-dir"); rest = fData.rest;
  const fCfg = extractFlag(rest, "--config"); rest = fCfg.rest;
  const fProf = extractFlag(rest, "--profile"); rest = fProf.rest;
  const fMode = extractFlag(rest, "--mode"); rest = fMode.rest;
  const fOut = extractFlag(rest, "--out"); rest = fOut.rest;
  if (rest.length > 0) throw new Error(`Unknown build flags: ${rest.join(" ")}`);

  const dataDir = fData.value ? path.resolve(expandHome(fData.value)) : def.dataDir;
  const paths = resolveDataHomePaths(appRoot, dataDir);
  await ensureDataHomeInitialized(paths);

  const cfgName = fCfg.value || (await listConfigNames(paths))[0] || "2027";
  const cfg = await loadNamedConfig(paths, cfgName);
  const mode = fMode.value || "full";
  if (!["full", "sampler", "templates", "templates-all"].includes(mode)) {
    throw new Error(`Invalid --mode '${mode}' (expected full|sampler|templates|templates-all)`);
  }
  const allProfs = await listAllProfiles(paths);
  const profNames = fProf.value !== null ? fProf.value.split(",").map((s) => s.trim()).filter(Boolean) : ["manta", "rmpro"];
  if (profNames.length === 0) throw new Error("--profile must specify at least one profile name");
  const knownSet = new Set(allProfs.map((p) => p.name));
  for (const pn of profNames) {
    if (!knownSet.has(pn)) throw new Error(`Unknown profile '${pn}'. Available: ${[...knownSet].join(", ")}`);
  }

  const outDir = path.resolve(fOut.value ? expandHome(fOut.value) : path.join(paths.buildsDir, `cli-${Date.now()}`));
  await mkdir(outDir, { recursive: true });

  const bundledFonts = path.join(appRoot, "assets", "fonts");
  let fontFlags: string[] = [];
  try {
    await stat(bundledFonts);
    fontFlags = ["--font-path", bundledFonts];
  } catch {
    // system fonts
  }

  await withTypstOverlay(paths, async (workRoot) => {
    for (const prof of profNames) {
      const pdfName = `diary-${cfg.year}-${cfgName}-${mode}-${prof}.pdf`;
      const outPdf = path.join(outDir, pdfName);
      const argv = [
        "typst",
        "compile",
        ...fontFlags,
        "--input",
        `profile=${prof}`,
        "--input",
        `config=config/${cfgName}.yaml`,
        "--input",
        `mode=${mode}`,
        "planner.typ",
        outPdf,
      ];
      const r = Bun.spawnSync(argv, { cwd: workRoot, stdout: "inherit", stderr: "inherit" });
      if (r.exitCode !== 0) {
        throw new Error(`typst compile failed for profile '${prof}' (exit ${r.exitCode})`);
      }
      console.log(`Built ${outPdf}`);
    }
  });
}

async function cmdStudio(appRoot: string, args: string[]) {
  const parsed = parseStudioCliArgs(args);
  if (!parsed.ok) {
    console.error(`Error: ${parsed.error}\n`);
    console.error(CLI_USAGE);
    process.exit(1);
  }
  if (parsed.config.help) {
    console.log(CLI_USAGE);
    process.exit(0);
  }
  const app = createApp(appRoot, parsed.config);
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: parsed.config.port,
    fetch: app.handleRequest,
  });
  const modeSummary = parsed.config.llmEnabled
    ? `LLM ENABLED (mode=${parsed.config.llm.mode}, model=${parsed.config.llm.model || "default"}, thinking=${parsed.config.llm.thinking})`
    : `LLM DISABLED (inbox: ${path.join(parsed.config.inboxDir, "requests")})`;
  console.log(`cf-diary Studio running at http://127.0.0.1:${server.port} — dataDir=${parsed.config.dataDir} — ${modeSummary}`);
}

export async function runCli(argv: string[]) {
  const appRoot = resolveAppRoot();
  const cmd = argv[0];
  if (!cmd || cmd === "-h" || cmd === "--help" || cmd === "help") {
    console.log(MAIN_USAGE);
    return;
  }
  if (cmd === "studio") return cmdStudio(appRoot, argv.slice(1));
  if (cmd === "build") return cmdBuild(appRoot, argv.slice(1));
  if (cmd === "init") return cmdInit(appRoot, argv.slice(1));
  if (cmd === "doctor") return cmdDoctor(appRoot, argv.slice(1));
  if (cmd.startsWith("--")) return cmdStudio(appRoot, argv);
  console.error(`Unknown command '${cmd}'.\n\n${MAIN_USAGE}`);
  process.exit(1);
}

if (import.meta.main) {
  runCli(Bun.argv.slice(2)).catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
