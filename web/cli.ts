#!/usr/bin/env bun
// Unified cf-diary CLI entry point (M1):
//   cf-diary studio [options]   Start Diary Studio web app (uses ~/.local/cf-diary by default)
//   cf-diary build  [options]   Headless PDF build via ephemeral Typst overlay
//   cf-diary init   [options]   Initialize ~/.local/cf-diary/ with starter config
//   cf-diary doctor [options]   Verify typst, pdftoppm, fonts, pi, and data home health

import { existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  applyCustomizationBundle,
  createZipArchive,
  exportCustomizationBundle,
  inspectCustomizationBundle,
  type ConflictPolicy,
} from "./bundle.ts";
import { TEMPLATE_CATALOG, nativeTemplatePpi } from "./config-utils.ts";
import { loadCraftedManifest } from "./crafted.ts";
import { CLI_USAGE, defaultStudioCliConfig, expandHome, parseStudioCliArgs } from "./cli-config.ts";
import {
  atomicWriteFile,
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
  build    Build PDFs headlessly (--config 2027 --profile manta,rmpro --mode all|full|sampler|templates|templates-all --orientation both|portrait|landscape --out out)
  export   Export customized crafted pages, template overrides, profiles & optional configs to a portable .zip bundle
  import   Import a customization .zip bundle (--dry-run, --conflict version|skip|overwrite, --config ..., --rename-config old=new)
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
  const fOrient = extractFlag(rest, "--orientation"); rest = fOrient.rest;
  const fOut = extractFlag(rest, "--out"); rest = fOut.rest;
  if (rest.length > 0) throw new Error(`Unknown build flags: ${rest.join(" ")}`);

  const dataDir = fData.value ? path.resolve(expandHome(fData.value)) : def.dataDir;
  const paths = resolveDataHomePaths(appRoot, dataDir);
  await ensureDataHomeInitialized(paths);

  const cfgName = fCfg.value || (await listConfigNames(paths))[0] || "2027";
  const cfg = await loadNamedConfig(paths, cfgName);
  const mode = fMode.value || "full";
  if (!["all", "full", "sampler", "templates", "templates-all"].includes(mode)) {
    throw new Error(`Invalid --mode '${mode}' (expected all|full|sampler|templates|templates-all)`);
  }
  const orientationSel = fOrient.value === null ? "both" : fOrient.value;
  if (!["both", "portrait", "landscape"].includes(orientationSel)) {
    throw new Error(`Invalid --orientation '${orientationSel}' (expected both|portrait|landscape)`);
  }
  const tplProducing = mode === "templates" || mode === "templates-all" || mode === "all";
  if (!tplProducing && orientationSel !== "portrait") {
    throw new Error(`--orientation ${orientationSel} is not supported for mode '${mode}' yet (landscape full diary ships in phase L5)`);
  }

  const allProfs = await listAllProfiles(paths);
  const profNames = fProf.value !== null ? [...new Set(fProf.value.split(",").map((s) => s.trim()).filter(Boolean))] : ["manta", "rmpro"];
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
    const kitEntries: Array<{ name: string; data: Uint8Array }> = [];
    const craftedManifest = await loadCraftedManifest(paths.craftedDir);
    const allTplSlugs = [
      ...TEMPLATE_CATALOG.map((t) => t.slug),
      ...craftedManifest.items.filter((it) => it.kind === "page" && it.cadence === "template").map((it) => it.slug),
    ];
    const isTplExport = mode === "templates" || mode === "templates-all";
    const includeTemplatesExport = isTplExport || mode === "all";
    const tplSlugs = mode === "templates" ? cfg.options.enabled_templates : allTplSlugs;
    const tplScope = mode === "templates" ? "enabled" : "all";
    if (mode === "templates" && tplSlugs.length === 0) {
      throw new Error("Config has no enabled_templates; select at least one or use --mode templates-all / all");
    }

    const tplOrientations: Array<"portrait" | "landscape"> = includeTemplatesExport
      ? orientationSel === "both"
        ? ["portrait", "landscape"]
        : [orientationSel]
      : [];

    for (const prof of profNames) {
      if (!isTplExport) {
        // Primary diary / sampler document (portrait; the landscape full diary ships in L5)
        const primaryMode = mode === "all" ? "full" : mode;
        const pdfName = `diary-${cfg.year}-${primaryMode}-${prof}.pdf`;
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
          `mode=${primaryMode}`,
          "planner.typ",
          outPdf,
        ];
        const r = Bun.spawnSync(argv, { cwd: workRoot, stdout: "inherit", stderr: "inherit" });
        if (r.exitCode !== 0) {
          throw new Error(`typst compile failed for profile '${prof}' (exit ${r.exitCode})`);
        }
        console.log(`Built ${outPdf}`);
        if (mode === "all") kitEntries.push({ name: pdfName, data: new Uint8Array(await readFile(outPdf)) });
      }

      if (includeTemplatesExport) {
        // Template exports: one pass per selected orientation (SETUP.md section 7)
        const scopeName = mode === "templates" ? "enabled" : "all";
        const tplTypstMode = mode === "templates" ? "templates" : "templates-all";

        for (const tplOrientation of tplOrientations) {
          const sfx = tplOrientation === "landscape" ? "-landscape" : "";

          // 1. Combined headerless templates PDF
          const tplPdfName = `templates-${cfg.year}-${scopeName}-${prof}-no-header${sfx}.pdf`;
          const tplOutPdf = path.join(outDir, tplPdfName);
          const tr = Bun.spawnSync(
            [
              "typst",
              "compile",
              ...fontFlags,
              "--input",
              `profile=${prof}`,
              "--input",
              `config=config/${cfgName}.yaml`,
              "--input",
              `mode=${tplTypstMode}`,
              "--input",
              `orientation=${tplOrientation}`,
              "planner.typ",
              tplOutPdf,
            ],
            { cwd: workRoot, stdout: "inherit", stderr: "inherit" },
          );
          if (tr.exitCode !== 0) throw new Error(`templates compile failed for '${prof}' (${tplOrientation})`);
          console.log(`Built ${tplOutPdf}`);
          if (mode === "all") kitEntries.push({ name: tplPdfName, data: new Uint8Array(await readFile(tplOutPdf)) });

          // 2. Individual single-page headerless PDFs ZIP
          const indivEntries: Array<{ name: string; data: Uint8Array }> = [];
          for (const slug of tplSlugs) {
            const singleOut = path.join(outDir, `.tmp-${slug}-${prof}${sfx}.pdf`);
            const sr = Bun.spawnSync(
              [
                "typst",
                "compile",
                ...fontFlags,
                "--input",
                `profile=${prof}`,
                "--input",
                `config=config/${cfgName}.yaml`,
                "--input",
                "mode=page",
                "--input",
                `page_type=tpl-bare:${slug}`,
                "--input",
                `orientation=${tplOrientation}`,
                "planner.typ",
                singleOut,
              ],
              { cwd: workRoot, stdout: "inherit", stderr: "inherit" },
            );
            if (sr.exitCode !== 0) throw new Error(`template '${slug}' compile failed for '${prof}' (${tplOrientation})`);
            indivEntries.push({ name: `${slug}-${prof}${sfx}.pdf`, data: new Uint8Array(await readFile(singleOut)) });
            await Bun.file(singleOut).delete().catch(() => undefined);
          }
          const zipName = `templates-${cfg.year}-${scopeName}-${prof}-individual${sfx}.zip`;
          const zipPath = path.join(outDir, zipName);
          const zipBytes = createZipArchive(indivEntries);
          await writeFile(zipPath, zipBytes);
          console.log(`Built ${zipPath}`);
          if (mode === "all") kitEntries.push({ name: zipName, data: zipBytes });

          // 3. Individual native-resolution headerless PNGs ZIP
          const pngDir = path.join(outDir, `.tmp-png-${prof}${sfx}`);
          await mkdir(pngDir, { recursive: true });
          try {
            const ppi = nativeTemplatePpi(prof);
            const pr = Bun.spawnSync(
              [
                "typst",
                "compile",
                ...fontFlags,
                "--format",
                "png",
                "--ppi",
                String(ppi),
                "--input",
                `profile=${prof}`,
                "--input",
                `config=config/${cfgName}.yaml`,
                "--input",
                `mode=${tplTypstMode}`,
                "--input",
                `orientation=${tplOrientation}`,
                "planner.typ",
                path.join(pngDir, "page-{0p}.png"),
              ],
              { cwd: workRoot, stdout: "inherit", stderr: "inherit" },
            );
            if (pr.exitCode !== 0) throw new Error(`template PNG render failed for '${prof}' (${tplOrientation})`);
            const { readdir, rm } = await import("node:fs/promises");
            const renderedPngs = (await readdir(pngDir))
              .filter((f) => f.endsWith(".png"))
              .sort((a, b) => Number.parseInt(a.replace(/\D+/g, ""), 10) - Number.parseInt(b.replace(/\D+/g, ""), 10));
            if (renderedPngs.length !== tplSlugs.length) {
              throw new Error(`template PNG count mismatch for '${prof}${sfx}': expected ${tplSlugs.length}, got ${renderedPngs.length}`);
            }
            const pngEntries: Array<{ name: string; data: Uint8Array }> = [];
            for (let ti = 0; ti < tplSlugs.length; ti++) {
              pngEntries.push({
                name: `${tplSlugs[ti]}-${prof}${sfx}.png`,
                data: new Uint8Array(await readFile(path.join(pngDir, renderedPngs[ti]!))),
              });
            }
            const pngZipName = `templates-${cfg.year}-${scopeName}-${prof}-individual-png${sfx}.zip`;
            const pngZipPath = path.join(outDir, pngZipName);
            const pngZipBytes = createZipArchive(pngEntries);
            await writeFile(pngZipPath, pngZipBytes);
            console.log(`Built ${pngZipPath}`);
            if (mode === "all") kitEntries.push({ name: pngZipName, data: pngZipBytes });
            await rm(pngDir, { recursive: true, force: true }).catch(() => undefined);
          } catch (err) {
            const { rm } = await import("node:fs/promises");
            await rm(pngDir, { recursive: true, force: true }).catch(() => undefined);
            throw err;
          }
        }
      }
    }

    if (mode === "all" && kitEntries.length > 0) {
      const kitName = `diary-${cfg.year}-complete-bundle.zip`;
      const kitPath = path.join(outDir, kitName);
      await writeFile(kitPath, createZipArchive(kitEntries));
      console.log(`Built ${kitPath}`);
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
    hostname: parsed.config.host,
    port: parsed.config.port,
    fetch: (req, srv) => app.handleRequest(req, srv),
  });
  const modeSummary = parsed.config.hosted
    ? `HOSTED MODE (buildConcurrency=${parsed.config.hostedConfig.buildConcurrency}, previewConcurrency=${parsed.config.hostedConfig.previewConcurrency}, queueMax=${parsed.config.hostedConfig.queueMax}, ttl=${parsed.config.hostedConfig.buildTtlMin}m)`
    : parsed.config.llmEnabled
      ? `LLM ENABLED (mode=${parsed.config.llm.mode}, model=${parsed.config.llm.model || "default"}, thinking=${parsed.config.llm.thinking})`
      : `LLM DISABLED (inbox: ${path.join(parsed.config.inboxDir, "requests")})`;
  console.log(`cf-diary Studio running at http://${parsed.config.host}:${server.port} — dataDir=${parsed.config.dataDir} — ${modeSummary}`);
}

function parseCliListSel(raw: string | null, defaultVal: "all" | "none"): string[] | "all" | "none" {
  if (raw === null) return defaultVal;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "none") return "none";
  if (trimmed === "all") return "all";
  return trimmed.split(",").map((s) => s.trim()).filter(Boolean);
}

async function cmdExport(appRoot: string, args: string[]) {
  const def = defaultStudioCliConfig();
  let rest = args;
  const includeVersions = rest.includes("--include-versions");
  rest = rest.filter((a) => a !== "--include-versions");
  const fData = extractFlag(rest, "--data-dir"); rest = fData.rest;
  const fOut = extractFlag(rest, "--out"); rest = fOut.rest;
  const fCrafted = extractFlag(rest, "--crafted"); rest = fCrafted.rest;
  const fTpls = extractFlag(rest, "--templates"); rest = fTpls.rest;
  const fProfs = extractFlag(rest, "--profiles"); rest = fProfs.rest;
  const fCfg = extractFlag(rest, "--config"); rest = fCfg.rest;
  if (rest.length > 0) throw new Error(`Unknown export flags: ${rest.join(" ")}`);

  const dataDir = fData.value ? path.resolve(expandHome(fData.value)) : def.dataDir;
  const paths = resolveDataHomePaths(appRoot, dataDir);
  await ensureDataHomeInitialized(paths);

  let configSel: string[] | "current" | "all" | "none" = "none";
  if (fCfg.value !== null) {
    const v = fCfg.value.trim();
    if (v === "current" || v === "all" || v === "none") configSel = v;
    else configSel = v.split(",").map((s) => s.trim()).filter(Boolean);
  }

  const { zipBytes, filename, manifest } = await exportCustomizationBundle(paths, {
    craftedSlugs: parseCliListSel(fCrafted.value, "all"),
    templatePaths: parseCliListSel(fTpls.value, "all"),
    profileNames: parseCliListSel(fProfs.value, "all"),
    configNames: configSel,
    includeVersions,
  });

  const outPath = path.resolve(fOut.value ? expandHome(fOut.value) : filename);
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, zipBytes);
  console.log(`Exported ${outPath} (${zipBytes.length} bytes)`);
  console.log(
    `  Crafted: ${manifest.crafted.length} · Templates: ${manifest.templates.length} · Profiles: ${manifest.profiles.length} · Configs: ${manifest.configs.length}`,
  );
}

async function cmdImport(appRoot: string, args: string[]) {
  const def = defaultStudioCliConfig();
  let rest = [...args];
  const dryRun = rest.includes("--dry-run");
  rest = rest.filter((a) => a !== "--dry-run");
  const noActivate = rest.includes("--no-activate");
  rest = rest.filter((a) => a !== "--no-activate");

  // Collect repeatable --rename-config old=new pairs
  const configRename: Record<string, string> = {};
  {
    const nextRest: string[] = [];
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === "--rename-config") {
        if (i + 1 >= rest.length) throw new Error("Missing value for --rename-config (expected old=new)");
        const pair = rest[++i]!;
        const eq = pair.indexOf("=");
        if (eq <= 0 || eq === pair.length - 1) throw new Error(`Invalid --rename-config '${pair}' (expected old=new)`);
        configRename[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim();
      } else {
        nextRest.push(rest[i]!);
      }
    }
    rest = nextRest;
  }

  const fData = extractFlag(rest, "--data-dir"); rest = fData.rest;
  const fConflict = extractFlag(rest, "--conflict"); rest = fConflict.rest;
  const fCrafted = extractFlag(rest, "--crafted"); rest = fCrafted.rest;
  const fTpls = extractFlag(rest, "--templates"); rest = fTpls.rest;
  const fProfs = extractFlag(rest, "--profiles"); rest = fProfs.rest;
  const fCfg = extractFlag(rest, "--config"); rest = fCfg.rest;
  const fActivate = extractFlag(rest, "--activate"); rest = fActivate.rest;

  if (rest.length !== 1 || rest[0]!.startsWith("--")) {
    throw new Error("Usage: cf-diary import <bundle.zip> [--dry-run] [--conflict version|skip|overwrite] [--config all|none|names] [--rename-config old=new]");
  }
  const zipPath = path.resolve(expandHome(rest[0]!));
  const zipBytes = new Uint8Array(await readFile(zipPath));
  const dataDir = fData.value ? path.resolve(expandHome(fData.value)) : def.dataDir;
  const paths = resolveDataHomePaths(appRoot, dataDir);

  if (dryRun) {
    const info = await inspectCustomizationBundle(paths, zipBytes);
    console.log(`Bundle preview (${zipPath}):`);
    console.log(`  Crafted (${info.items.crafted.length}): ${info.items.crafted.map((c) => `${c.slug}${c.conflict ? " [CONFLICT]" : ""}`).join(", ") || "(none)"}`);
    console.log(`  Templates (${info.items.templates.length}): ${info.items.templates.map((t) => `${t.relPath}${t.conflict ? " [CONFLICT]" : ""}`).join(", ") || "(none)"}`);
    console.log(`  Profiles (${info.items.profiles.length}): ${info.items.profiles.map((p) => `${p.name}${p.conflict ? " [CONFLICT]" : ""}`).join(", ") || "(none)"}`);
    console.log(`  Configs (${info.items.configs.length}): ${info.items.configs.map((c) => `${c.name}${c.conflict ? ` [CONFLICT -> ${c.suggestedName}]` : ""}`).join(", ") || "(none)"}`);
    if (info.warnings.length > 0) console.log(`  Warnings: ${info.warnings.join("; ")}`);
    return;
  }

  const rawPolicy = (fConflict.value || "version").trim();
  if (!["version", "skip", "overwrite"].includes(rawPolicy)) {
    throw new Error(`Invalid --conflict '${rawPolicy}' (expected version|skip|overwrite)`);
  }
  const summary = await applyCustomizationBundle(paths, zipBytes, {
    craftedSlugs: parseCliListSel(fCrafted.value, "all"),
    templatePaths: parseCliListSel(fTpls.value, "all"),
    profileNames: parseCliListSel(fProfs.value, "all"),
    configNames: parseCliListSel(fCfg.value, "all"),
    conflictPolicy: rawPolicy as ConflictPolicy,
    configRename,
    activateConfig: noActivate ? null : (fActivate.value ?? undefined),
  });
  if (summary.activatedConfig) {
    await atomicWriteFile(paths.studioStatePath, JSON.stringify({ activeConfig: summary.activatedConfig }, null, 2));
  }
  console.log(`Imported from ${zipPath}:`);
  console.log(`  Imported (${summary.imported.length}): ${summary.imported.join(", ") || "(none)"}`);
  if (summary.versioned.length > 0) console.log(`  Versioned (${summary.versioned.length}): ${summary.versioned.join(", ")}`);
  if (summary.skipped.length > 0) console.log(`  Skipped (${summary.skipped.length}): ${summary.skipped.join(", ")}`);
  if (summary.renamedConfigs.length > 0) {
    console.log(`  Renamed configs: ${summary.renamedConfigs.map((r) => `${r.from} -> ${r.to}`).join(", ")}`);
  }
  if (summary.activatedConfig) {
    console.log(`  Active config: ${summary.activatedConfig}.yaml`);
  }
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
  if (cmd === "export") return cmdExport(appRoot, argv.slice(1));
  if (cmd === "import") return cmdImport(appRoot, argv.slice(1));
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
