import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { cp, mkdtemp, mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import {
  computeHeaderPartition,
  computePageBreakdown,
  normalizeConfig,
  validateConfig,
  validateProfile,
  type PlannerConfig,
} from "./config-utils.ts";
import { parseStudioCliArgs, validateLlmConfig } from "./cli-config.ts";
import { annotationsToPromptText, cssToPt, validateAnnotationSession } from "./annotations.ts";
import { resolveDataHomePaths } from "./data-home.ts";
import { parsePiJsonEvent } from "./llm-runner.ts";
import { renderTypstContactSheet } from "./contact-sheet.ts";
import { renderHomebrewFormula } from "../scripts/build-release.ts";
import { SPA_TAB_ROUTES, createApp } from "./server.ts";
import { readZipArchive } from "./bundle.ts";
import { buildStudioUrl, parseStudioUrl, STUDIO_TABS } from "./public/url-state.js";
import {
  buildCraftLlmPrompt,
  buildCraftedValidationContext,
  deleteCraftedItem,
  generateCraftedRegistryTyp,
  loadCraftedManifest,
  readCraftedItemSource,
  switchCraftedItemVersion,
  upsertCraftedItemVersion,
  validateNewCraftSpec,
} from "./crafted.ts";
import { computeUnifiedDiff, formatDiffStat } from "./diff-utils.ts";
import { createZipArchive, readZipArchive } from "./bundle.ts";
import { BoundedBuildQueue, SlidingWindowRateLimiter } from "./queue.ts";
import { PreviewCache, computePreviewCacheKey } from "./preview-cache.ts";

const SRC_REPO = path.resolve(import.meta.dir, "..");

let fixtureRoot = "";
let fixtureInbox = "";
let server: ReturnType<typeof Bun.serve>;
let baseUrl = "";

async function loadFixtureConfig(): Promise<PlannerConfig> {
  const raw = await readFile(path.join(fixtureRoot, "config", "2027.yaml"), "utf8");
  return normalizeConfig(Bun.YAML.parse(raw));
}

beforeAll(async () => {
  fixtureRoot = await mkdtemp(path.join(os.tmpdir(), "diary-studio-test-"));
  fixtureInbox = path.join(fixtureRoot, "inbox");
  for (const dir of ["crafted", "lib", "pages", "config", "profiles", "web/public"]) {
    await cp(path.join(SRC_REPO, dir), path.join(fixtureRoot, dir), { recursive: true });
  }
  await cp(path.join(SRC_REPO, "planner.typ"), path.join(fixtureRoot, "planner.typ"));
  // Seed fixture config with a deterministic 563-page unified sections baseline
  // (Projects 10x3+1=31p, Areas 8x3+1=25p, Notes 20x1+1=21p -> 77 section pages + 486 calendar = 563)
  const liveRaw = await readFile(path.join(SRC_REPO, "config", "2027.yaml"), "utf8");
  const baseFixture = normalizeConfig(Bun.YAML.parse(liveRaw));
  baseFixture.week_start = "monday";
  baseFixture.options.weekday_notes_page = false;
  baseFixture.options.week_variant = "classic";
  baseFixture.options.month_variant = "classic";
  baseFixture.options.workday_variant = "classic";
  baseFixture.options.weekend_variant = "plans-diary";
  baseFixture.options.include = {
    year: true,
    year_goals: true,
    reading_log: true,
    tv_log: true,
    quarters: true,
    months: true,
    month_habits: true,
    month_fitness: true,
    month_gratitude: true,
    month_review: true,
    weeks: true,
    days: true,
  };
  baseFixture.options.enabled_templates = [];
  baseFixture.options.enabled_crafted_pages = [];
  baseFixture.sections_nav = { overflow_label: "...", others_toc_variant: "compact-24" };
  baseFixture.sections = [
    {
      slug: "projects",
      title: "Projects",
      short_label: "",
      show_in_header: true,
      toc_variant: "compact-24",
      enabled: true,
      copies: 10,
      titles: ["Project 01", "Project 02", "Project 03"],
      pages: [
        { template: "project-overview", copies: 1 },
        { template: "paper-dotted", copies: 2 },
      ],
    },
    {
      slug: "areas",
      title: "Areas",
      short_label: "",
      show_in_header: true,
      toc_variant: "compact-24",
      enabled: true,
      copies: 8,
      titles: ["Area 01", "Area 02", "Area 03"],
      pages: [
        { template: "area-overview", copies: 1 },
        { template: "paper-dotted", copies: 2 },
      ],
    },
    {
      slug: "notes",
      title: "Notes",
      short_label: "",
      show_in_header: true,
      toc_variant: "compact-24",
      enabled: true,
      copies: 20,
      titles: [],
      pages: [{ template: "paper-dotted", copies: 1 }],
    },
  ];
  await writeFile(path.join(fixtureRoot, "config", "2027.yaml"), Bun.YAML.stringify(baseFixture, null, 2), "utf8");

  // Main test server uses dataDir: fixtureRoot (repo-local isolated fixture); separate user-home M1 tests below
  const app = createApp(fixtureRoot, { llmEnabled: true, dataDir: fixtureRoot, inboxDir: fixtureInbox });
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: app.handleRequest });
  baseUrl = `http://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  server?.stop(true);
  if (fixtureRoot) await rm(fixtureRoot, { recursive: true, force: true });
});

describe("config-utils & normalization", () => {
  test("computes exact 563-page unified sections baseline and 824-page weekday-notes total", async () => {
    const cfg = await loadFixtureConfig();
    const base = computePageBreakdown(cfg);
    expect(base.sections).toBe(77);
    expect(base.others_toc).toBe(0);
    expect(base.total).toBe(563);
    expect(base.templates_section).toBe(0);
    expect(base.days_weekday).toBe(261);
    expect(base.days_weekend).toBe(104);
    expect(base.weekday_notes).toBe(0);

    const withNotes = structuredClone(cfg);
    withNotes.options.weekday_notes_page = true;
    const expanded = computePageBreakdown(withNotes);
    expect(expanded.weekday_notes).toBe(261);
    expect(expanded.total).toBe(824);

    // Enabling 3 templates adds 1 index + 3 template pages = +4
    const withTpls = structuredClone(cfg);
    withTpls.options.enabled_templates = ["eisenhower", "paper-slides-dotted", "paper-storybook-dotted"];
    expect(computePageBreakdown(withTpls).templates_section).toBe(4);
    expect(computePageBreakdown(withTpls).total).toBe(567);
  });

  test("partial YAML include defaults omitted flags to true (matching planner.typ)", async () => {
    const cfg = await loadFixtureConfig();
    const partial = structuredClone(cfg) as any;
    partial.options = { include: { days: false } };
    const norm = normalizeConfig(partial);
    expect(norm.options.include.year).toBe(true);
    expect(norm.options.include.months).toBe(true);
    expect(norm.options.include.days).toBe(false);
    // 563 - 365 = 198
    expect(computePageBreakdown(norm).total).toBe(198);
  });

  test("rejects unrenderable configs, bad capacities, and forbidden profile fonts", async () => {
    const cfg = await loadFixtureConfig();
    expect(validateConfig(cfg).ok).toBe(true);
    expect(validateConfig({ year: 2027 }).ok).toBe(false);

    const dupSec = structuredClone(cfg);
    dupSec.sections.push({ ...structuredClone(cfg.sections[0]!), title: "Dup" });
    expect(validateConfig(dupSec).ok).toBe(false);

    const badToc = structuredClone(cfg);
    badToc.sections[0]!.toc_variant = "nonexistent-toc";
    expect(validateConfig(badToc).ok).toBe(false);

    const badSecTpl = structuredClone(cfg);
    badSecTpl.sections[0]!.pages = [{ template: "not-a-template", copies: 1 }];
    expect(validateConfig(badSecTpl).ok).toBe(false);

    const tooManySecPages = structuredClone(cfg);
    tooManySecPages.sections.push({
      slug: "huge",
      title: "Huge",
      short_label: "",
      show_in_header: false,
      toc_variant: "compact-24",
      enabled: true,
      copies: 30,
      titles: [],
      pages: [{ template: "paper-dotted", copies: 15 }],
    });
    expect(validateConfig(tooManySecPages).ok).toBe(false);

    const rawProf = await readFile(path.join(fixtureRoot, "profiles", "rmpro.yaml"), "utf8");
    const prof = Bun.YAML.parse(rawProf) as any;
    expect(validateProfile(prof).ok).toBe(true);

    const noPage = structuredClone(prof);
    delete noPage.page;
    expect(validateProfile(noPage).ok).toBe(false);

    const badFont = structuredClone(prof);
    badFont.fonts.sans = "Inter";
    expect(validateProfile(badFont).ok).toBe(false);

    // Reject numeric strings and null zone values (must be finite numbers)
    const strStroke = structuredClone(prof);
    strStroke.strokes_pt.hairline = "0.5";
    expect(validateProfile(strStroke).ok).toBe(false);

    const nullZone = structuredClone(prof);
    nullZone.zones_pt.body_top = null;
    expect(validateProfile(nullZone).ok).toBe(false);

    // Landscape override block (SETUP.md section 7): absent, partial, valid, malformed
    const lsProf = structuredClone(prof) as any;
    if (lsProf.landscape) {
      expect(validateProfile(lsProf).ok).toBe(true); // full valid block (fixture rmpro carries one)
    }

    const lsAbsent = structuredClone(prof) as any;
    delete lsAbsent.landscape;
    expect(validateProfile(lsAbsent).ok).toBe(true); // absent block falls back

    const lsPartial = structuredClone(lsAbsent) as any;
    lsPartial.landscape = { margins_pt: { left: 42.5 } }; // partial nested block
    expect(validateProfile(lsPartial).ok).toBe(true);

    const lsBadKey = structuredClone(lsAbsent) as any;
    lsBadKey.landscape = { colors: { ink: "#000000" } };
    expect(validateProfile(lsBadKey).ok).toBe(false);

    const lsNotObject = structuredClone(lsAbsent) as any;
    lsNotObject.landscape = "none";
    expect(validateProfile(lsNotObject).ok).toBe(false);

    const lsStrZone = structuredClone(lsAbsent) as any;
    lsStrZone.landscape = { zones_pt: { body_bottom: "410.4" } };
    expect(validateProfile(lsStrZone).ok).toBe(false);

    const lsBadMargin = structuredClone(lsAbsent) as any;
    lsBadMargin.landscape = { margins_pt: { left: 140 } };
    expect(validateProfile(lsBadMargin).ok).toBe(false);

    // Full block with disordered zones (footer above body) must fail
    const lsDisordered = structuredClone(lsAbsent) as any;
    lsDisordered.landscape = {
      zones_pt: {
        nav_top: 14,
        nav_bottom: 34,
        header_top: 50,
        header_bottom: 130,
        body_top: 140,
        body_bottom: 100,
        footer_top: 416.4,
        footer_bottom: 430.4,
      },
    };
    expect(validateProfile(lsDisordered).ok).toBe(false);

    // Valid landscape zone set matching the translated defaults must pass
    const lsValidZones = structuredClone(lsAbsent) as any;
    lsValidZones.landscape = {
      zones_pt: {
        nav_top: 14,
        nav_bottom: 34,
        header_top: 50,
        header_bottom: 130,
        body_top: 140,
        body_bottom: 410.4,
        footer_top: 416.4,
        footer_bottom: 430.4,
      },
    };
    expect(validateProfile(lsValidZones).ok).toBe(true);

    // Dual-orientation craft prompt contract (SETUP.md section 7)
    const tplPrompt = buildCraftLlmPrompt({
      item: { slug: "focus-board", kind: "page", cadence: "template", title: "Focus Board", pillLabel: "Focus", description: "" },
      userPrompt: "design it",
      isRefine: false,
      useReferenceLayout: true,
      previewPageId: "tpl:focus-board",
      profile: "rmpro",
      configName: "2027",
    });
    expect(tplPrompt).toContain("460.8 x 614.4 pt");
    expect(tplPrompt).toContain("614.4 x 460.8 pt");
    expect(tplPrompt).toContain("crafted/items/focus-board.landscape.typ");
    expect(tplPrompt).toContain("Write BOTH module files from ONE coherent design");
    expect(tplPrompt).toContain("orientation=portrait");
    expect(tplPrompt).toContain("orientation=landscape");
    expect(tplPrompt).toContain("config=config/2027.yaml");
    expect(tplPrompt).toContain("BOTH orientations");
    expect(tplPrompt).not.toContain("(portrait 3:4). Must look crisp");

    const altPrompt = buildCraftLlmPrompt({
      item: { slug: "wide-week", kind: "alternative", slot: "week", title: "Wide Week", pillLabel: "Wide", description: "" },
      userPrompt: "design it",
      isRefine: false,
      previewPageId: "week-alt:wide-week",
      profile: "nomad",
    });
    expect(altPrompt).toContain("crafted/items/wide-week.landscape.typ");
    expect(altPrompt).toContain("orientation=portrait");
    expect(altPrompt).toContain("orientation=landscape");
    expect(altPrompt).toContain("profile=nomad");

    // L7 orientation-scoped refine contracts
    const refineLs = buildCraftLlmPrompt({
      item: { slug: "wide-week", kind: "alternative", slot: "week", title: "Wide Week", pillLabel: "Wide", description: "" },
      userPrompt: "widen it",
      isRefine: true,
      previewPageId: "week-alt:wide-week",
      profile: "rmpro",
      operation: "refine-landscape",
    });
    expect(refineLs).toContain("Edit ONLY `crafted/items/wide-week.landscape.typ`");
    expect(refineLs).toContain("do NOT modify it");
    expect(refineLs).toContain("614.4 x 460.8 pt (landscape)");

    const firstLs = buildCraftLlmPrompt({
      item: { slug: "wide-week", kind: "alternative", slot: "week", title: "Wide Week", pillLabel: "Wide", description: "" },
      userPrompt: "adapt it",
      isRefine: true,
      previewPageId: "week-alt:wide-week",
      profile: "rmpro",
      operation: "first-landscape",
    });
    expect(firstLs).toContain("seeded with a copy of the portrait source as DESIGN REFERENCE ONLY");
    expect(firstLs).toContain("is not a completed refinement");

    const refineP = buildCraftLlmPrompt({
      item: { slug: "wide-week", kind: "alternative", slot: "week", title: "Wide Week", pillLabel: "Wide", description: "" },
      userPrompt: "tighten it",
      isRefine: true,
      previewPageId: "week-alt:wide-week",
      profile: "rmpro",
      operation: "refine-portrait",
    });
    expect(refineP).toContain("Edit ONLY `crafted/items/wide-week.typ`");
    expect(refineP).toContain("Do not create a landscape module if none exists");

    const strHour = structuredClone(cfg);
    strHour.templates.day_weekday.left.find((b: any) => b.type === "schedule").start_hour = "7";
    expect(validateConfig(strHour).ok).toBe(false);

    const badWs = structuredClone(cfg) as any;
    badWs.week_start = "tuesday";
    expect(validateConfig(badWs).ok).toBe(false);

    const okCompactWk = structuredClone(cfg);
    okCompactWk.options.week_variant = "compact-schedule";
    expect(validateConfig(okCompactWk).ok).toBe(true);

    const badWd = structuredClone(cfg) as any;
    badWd.options.workday_variant = "unknown";
    expect(validateConfig(badWd).ok).toBe(false);

    const badWe = structuredClone(cfg) as any;
    badWe.options.weekend_variant = "unknown";
    expect(validateConfig(badWe).ok).toBe(false);

    const badNotesStyle = structuredClone(cfg) as any;
    badNotesStyle.options.weekday_notes_style = "hex";
    expect(validateConfig(badNotesStyle).ok).toBe(false);
    for (const st of ["dotted", "lined", "blank"] as const) {
      const okStyle = structuredClone(cfg);
      okStyle.options.weekday_notes_style = st;
      expect(validateConfig(okStyle).ok).toBe(true);
    }

    // Sunday start computes exact 563 pages matching planner.typ
    const sunCfg = structuredClone(cfg);
    sunCfg.week_start = "sunday";
    expect(validateConfig(sunCfg).ok).toBe(true);
    expect(computePageBreakdown(sunCfg).total).toBe(563);

    // Reject unknown template slug
    const badTpl = structuredClone(cfg);
    badTpl.options.enabled_templates = ["not-a-real-template"];
    expect(validateConfig(badTpl).ok).toBe(false);

    // Daily schedule supports 07:00..24:00 (Midnight) + multiple working_hours windows
    const okWh = structuredClone(cfg);
    const schedOk = okWh.templates.day_weekday.left.find((b: any) => b.type === "schedule");
    schedOk.start_hour = 7;
    schedOk.end_hour = 24;
    schedOk.working_hours = [
      { start: "08:00", end: "18:30" },
      { start: "22:30", end: "24:00" },
    ];
    expect(validateConfig(okWh).ok).toBe(true);

    const badWh = structuredClone(okWh);
    badWh.templates.day_weekday.left.find((b: any) => b.type === "schedule").working_hours = [{ start: "18:30", end: "08:00" }];
    expect(validateConfig(badWh).ok).toBe(false);

    // Live repository config/2027.yaml itself must always pass validation
    const liveCfg = Bun.YAML.parse(await readFile(path.join(SRC_REPO, "config", "2027.yaml"), "utf8"));
    expect(validateConfig(liveCfg).ok).toBe(true);
  });
});

describe("Diary Studio HTTP API (isolated fixture)", () => {
  test("serves index.html and blocks static path traversal", async () => {
    const res = await fetch(`${baseUrl}/`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Diary 2027 Studio");
    expect(html).toContain("btn-run-all-llm");

    const trav = await fetch(`${baseUrl}/..%2Fconfig%2F2027.yaml`);
    expect([400, 403, 404]).toContain(trav.status);
  });

  test("PUT /api/config persists repeated edits cleanly without clobbering", async () => {
    const cfg = await loadFixtureConfig();
    cfg.sections[0]!.titles[0] = "Rename One";
    const r1 = await fetch(`${baseUrl}/api/config`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cfg),
    });
    expect(r1.status).toBe(200);
    const saved1 = ((await r1.json()) as any).config;
    expect(saved1.sections[0].titles[0]).toBe("Rename One");

    saved1.sections[0].titles[0] = "Rename Two";
    const r2 = await fetch(`${baseUrl}/api/config`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(saved1),
    });
    expect(r2.status).toBe(200);
    const stateRes = (await (await fetch(`${baseUrl}/api/state`)).json()) as any;
    expect(stateRes.config.sections[0].titles[0]).toBe("Rename Two");

    // Restore original title for subsequent tests
    saved1.sections[0].titles[0] = "Project 01";
    await fetch(`${baseUrl}/api/config`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(saved1),
    });
  });

  test("POST /api/preview renders weekday notes, unified sections, TOC variants, and new built-in templates cleanly", async () => {
    const cfg = await loadFixtureConfig();
    cfg.options.weekday_notes_page = true;
    cfg.templates.week.blocks.find((b: any) => b.type === "habit_tracker").rows = 6;
    cfg.templates.day_weekend.top.find((b: any) => b.type === "task_list").count = 8;
    cfg.templates.month.blocks.find((b: any) => b.type === "month_goals").lines = 6;

    for (const pt of [
      "year-goals",
      "reading-log",
      "tv-log",
      "quarter-1",
      "month-habits",
      "month-fitness",
      "month-gratitude",
      "month-review",
      "tpl:eisenhower",
      "tpl:project-overview",
      "tpl:area-overview",
      "tpl-bare:paper-hexagonal",
      "tpl-bare:paper-isometric",
      "tpl-bare:paper-slides",
      "tpl-bare:paper-slides-dotted",
      "tpl-bare:paper-storybook",
      "tpl-bare:paper-storybook-dotted",
      "week-alt:compact-schedule",
      "toc-alt:compact-24",
      "toc-alt:notes-12",
      "sec-toc:projects",
      "sec-page:projects:1",
      "sec-page:areas:1",
      "sec-toc:notes",
      "day-notes",
      "day-notes-dotted",
      "day-notes-lined",
      "day-notes-blank",
      "day-workday-classic",
      "day-workday-deep-work",
      "day-workday-cornell",
      "day-workday-reflection",
      "day-weekend-plans-diary",
      "day-weekend-open-journal",
      "month-may",
      "week",
      "day-weekend",
    ]) {
      const res = await fetch(`${baseUrl}/api/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: "rmpro", pageType: pt, config: cfg }),
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/png");
      const bytes = new Uint8Array(await res.arrayBuffer());
      expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    }
  }, 60_000);

  test("POST /api/build verifies weekday-notes sampler and full-build parity + PDF streaming", async () => {
    const samplerCfg = await loadFixtureConfig();
    samplerCfg.options.weekday_notes_page = true;

    const samplerRes = await fetch(`${baseUrl}/api/build`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "sampler", profiles: ["manta", "rmpro"], config: samplerCfg }),
    });
    expect(samplerRes.status).toBe(200);
    const sData = (await samplerRes.json()) as any;
    expect(sData.build.parityOk).toBe(true);
    expect(sData.build.pageCount).toBe(24); // 14 calendar/daily + 10 unified section sample pages

    const fullCfg = await loadFixtureConfig();
    fullCfg.week_start = "sunday";
    fullCfg.options.week_variant = "compact-schedule";
    fullCfg.options.workday_variant = "cornell";
    fullCfg.options.weekend_variant = "open-journal";
    // Full 563-page Sunday-start build
    const fullRes = await fetch(`${baseUrl}/api/build`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "full", profiles: ["manta", "rmpro"], config: fullCfg }),
    });
    expect(fullRes.status).toBe(200);
    const fData = (await fullRes.json()) as any;
    expect(fData.build.parityOk).toBe(true);
    expect(fData.build.pageCount).toBe(563);

    // Verify Sunday-start manifest boundaries (week-2027-W01, week-2027-W53, day-2027-01-01, day-2027-12-31)
    const manArt = fData.build.artifacts.find((a: any) => a.filename === "manifest.json");
    const manRes = await fetch(`${baseUrl}${manArt.url}`);
    const manifest = (await manRes.json()) as Array<{ id: string; page: number }>;
    const ids = new Set(manifest.map((x) => x.id));
    expect(ids.has("week-2027-W01")).toBe(true);
    expect(ids.has("week-2027-W53")).toBe(true);
    expect(ids.has("day-2027-01-01")).toBe(true);
    expect(ids.has("day-2027-12-31")).toBe(true);
    expect(ids.has("sec-projects")).toBe(true);
    expect(ids.has("sec-areas")).toBe(true);
    expect(ids.has("sec-notes")).toBe(true);

    const pdfArt = fData.build.artifacts.find((a: any) => a.filename.endsWith("-rmpro.pdf"));
    const dl = await fetch(`${baseUrl}${pdfArt.url}`);
    expect(dl.status).toBe(200);
    expect(dl.headers.get("content-type")).toBe("application/pdf");
    expect(dl.headers.get("content-disposition")).toContain("attachment;");
    expect(new TextDecoder("latin1").decode((await dl.arrayBuffer()).slice(0, 5))).toBe("%PDF-");
  }, 90_000);

  test("computeHeaderPartition splits pinned vs unpinned/spilled sections at the 6-tab physical cap", async () => {
    const cfg = await loadFixtureConfig();
    // 3 pinned, 0 unpinned -> all 3 shown, 0 in Others
    const p3 = computeHeaderPartition(cfg.sections);
    expect(p3.shown.map((s) => s.slug)).toEqual(["projects", "areas", "notes"]);
    expect(p3.others).toEqual([]);

    // 3 pinned + 1 unpinned -> 3 shown + 1 in Others
    const withUnpinned = [
      ...cfg.sections,
      { ...structuredClone(cfg.sections[2]!), slug: "slides", title: "Slides", show_in_header: false },
    ];
    const pUn = computeHeaderPartition(withUnpinned);
    expect(pUn.shown.map((s) => s.slug)).toEqual(["projects", "areas", "notes"]);
    expect(pUn.others.map((s) => s.slug)).toEqual(["slides"]);

    // 7 pinned -> 5 shown + 2 spilled into Others (preserving >= 20 pt tap targets for 5 + <...>)
    const sevenPinned = Array.from({ length: 7 }, (_, i) => ({
      ...structuredClone(cfg.sections[2]!),
      slug: `sec-${i + 1}`,
      title: `Section ${i + 1}`,
      show_in_header: true,
    }));
    const p7 = computeHeaderPartition(sevenPinned);
    expect(p7.shown.map((s) => s.slug)).toEqual(["sec-1", "sec-2", "sec-3", "sec-4", "sec-5"]);
    expect(p7.others.map((s) => s.slug)).toEqual(["sec-6", "sec-7"]);
  });

  test("malformed feedback JSON store returns 500 rather than silently wiping", async () => {
    const fbPath = path.join(fixtureRoot, "studio", "feedback.json");
    const backup = await readFile(fbPath, "utf8").catch(() => null);
    await writeFile(fbPath, "{corrupt json", "utf8");
    const res = await fetch(`${baseUrl}/api/feedback`);
    expect(res.status).toBe(500);
    if (backup !== null) await writeFile(fbPath, backup, "utf8");
    else await rm(fbPath, { force: true });
  });

  test("symmetric lock rejects PUT /api/config while a build is in flight", async () => {
    const cfg = await loadFixtureConfig();
    const buildPromise = fetch(`${baseUrl}/api/build`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "sampler", profiles: ["manta", "rmpro"], config: cfg }),
    });
    // Slight yield so build handler acquires buildBusy synchronously
    await Bun.sleep(15);
    const putRes = await fetch(`${baseUrl}/api/config`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cfg),
    });
    const buildRes = await buildPromise;
    expect(buildRes.status).toBe(200);
    expect(putRes.status).toBe(409);
  }, 60_000);

  test("concurrent feedback writes lose zero records", async () => {
    const posts = Array.from({ length: 10 }, (_, i) =>
      fetch(`${baseUrl}/api/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: "device",
          device: "manta",
          priority: "normal",
          title: `Concurrent item ${i}`,
          details: `Detail ${i}`,
        }),
      }),
    );
    const responses = await Promise.all(posts);
    for (const r of responses) expect(r.status).toBe(201);

    const listRes = (await (await fetch(`${baseUrl}/api/feedback`)).json()) as any;
    expect(listRes.feedback.length).toBe(10);
  });

  test("revert refuses (409) when a touched file was modified after the request", async () => {
    const createRes = await fetch(`${baseUrl}/api/requests`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "change",
        targetPage: "day-weekday",
        profile: "rmpro",
        title: "Conflict test",
        prompt: "Test",
      }),
    });
    const reqId = ((await createRes.json()) as any).request.id;

    // Simulate a saved snapshot where planner.typ was touched, then externally edited
    const bakDir = path.join(fixtureRoot, "studio", "backups", reqId);
    await mkdir(path.join(bakDir, "files"), { recursive: true });
    await cp(path.join(fixtureRoot, "planner.typ"), path.join(bakDir, "files", "planner.typ"));
    const curHash = crypto.createHash("sha256").update(await readFile(path.join(fixtureRoot, "planner.typ"))).digest("hex");
    await writeFile(
      path.join(bakDir, "snapshot.json"),
      JSON.stringify({
        trackedRoots: ["pages", "lib", "profiles"],
        beforeHashes: { "planner.typ": "0000" },
        touchedFiles: ["planner.typ"],
        afterHashes: { "planner.typ": "different-hash-simulating-external-edit" },
      }),
      "utf8",
    );
    expect(curHash).not.toBe("different-hash-simulating-external-edit");

    const revRes = await fetch(`${baseUrl}/api/requests/${reqId}/revert`, { method: "POST" });
    expect(revRes.status).toBe(409);
    const body = (await revRes.json()) as any;
    expect(body.conflicts).toContain("planner.typ");

    // Follow-up LLM run must also refuse (409) before invoking pi when a touched file was modified externally
    const runRes = await fetch(`${baseUrl}/api/requests/${reqId}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ followupPrompt: "Another tweak" }),
    });
    expect(runRes.status).toBe(409);
    expect(((await runRes.json()) as any).conflicts).toContain("planner.typ");
  });

  test("CLI switch parser, LLM config validation, and pi NDJSON parser", () => {
    const def = parseStudioCliArgs([], {});
    expect(def.ok).toBe(true);
    if (def.ok) {
      expect(def.config.llmEnabled).toBe(false);
      expect(def.config.llm.mode).toBe("pi");
      expect(def.config.llm.thinking).toBe("low");
      expect(def.config.llm.gatewayUrl).toBe("https://ai-gateway.us1.ddbuild.io/v1");
      expect(def.config.inboxDir.endsWith(path.join(".local", "cf-diary"))).toBe(true);
    }

    const gw = parseStudioCliArgs([
      "--enable-llm",
      "--llm-mode",
      "gateway",
      "--llm-model",
      "openai/gpt-5.4",
      "--llm-gateway",
      "https://example.internal/v1/",
      "--llm-api-key-env",
      "DD_GW_TOKEN",
      "--inbox-dir",
      "/tmp/custom-inbox",
    ]);
    expect(gw.ok).toBe(true);
    if (gw.ok) {
      expect(gw.config.llmEnabled).toBe(true);
      expect(gw.config.llm.mode).toBe("gateway");
      expect(gw.config.llm.gatewayUrl).toBe("https://example.internal/v1");
      expect(gw.config.llm.apiKeyEnv).toBe("DD_GW_TOKEN");
      expect(gw.config.inboxDir).toBe(path.resolve("/tmp/custom-inbox"));
    }

    // --llm-mode alone must NOT bypass explicit --enable-llm opt-in
    const modeOnly = parseStudioCliArgs(["--llm-mode", "pi"]);
    expect(modeOnly.ok).toBe(true);
    if (modeOnly.ok) {
      expect(modeOnly.config.llmEnabled).toBe(false);
      expect(modeOnly.config.cliLlmOverrides.mode).toBe("pi");
    }

    expect(parseStudioCliArgs(["--enable-llm", "--llm-mode", "gateway"]).ok).toBe(false); // gateway requires --llm-model
    expect(parseStudioCliArgs(["--bogus"]).ok).toBe(false);
    expect(validateLlmConfig({ mode: "gateway", model: "x", gatewayUrl: "ftp://bad", apiKeyEnv: "OK" }).ok).toBe(false);
    expect(validateLlmConfig({ mode: "pi", model: "", gatewayUrl: "https://a.test/v1", apiKeyEnv: "bad-name" }).ok).toBe(false);

    expect(parsePiJsonEvent(JSON.stringify({ type: "turn_start" })).kind).toBe("turn_start");
    const toolEv = parsePiJsonEvent(JSON.stringify({ type: "tool_execution_start", toolName: "edit", args: { path: "pages/day.typ" } }));
    expect(toolEv.kind).toBe("tool_start");
    expect(toolEv.logLine).toContain("pages/day.typ");
    const msgEv = parsePiJsonEvent(
      JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "Done." }] } }),
    );
    expect(msgEv.assistantText).toBe("Done.");

    const errEv = parsePiJsonEvent(
      JSON.stringify({ type: "message_end", message: { role: "assistant", content: [], stopReason: "error", errorMessage: "Auth failed" } }),
    );
    expect(errEv.kind).toBe("assistant_error");
    expect(errEv.errorMessage).toBe("Auth failed");
    const typeErr = parsePiJsonEvent(JSON.stringify({ type: "error", errorMessage: "Transport boom" }));
    expect(typeErr.kind).toBe("assistant_error");
    expect(typeErr.errorMessage).toBe("Transport boom");
  });

  test("offline mode (default llmEnabled=false) saves requests to inbox dir and returns 403 on run/config", async () => {
    const offInbox = path.join(fixtureRoot, "offline-inbox");
    const offApp = createApp(fixtureRoot, { llmEnabled: false, dataDir: fixtureRoot, inboxDir: offInbox });
    const offSrv = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: offApp.handleRequest });
    const offUrl = `http://127.0.0.1:${offSrv.port}`;
    try {
      const st = (await (await fetch(`${offUrl}/api/state`)).json()) as any;
      expect(st.studio.llmEnabled).toBe(false);

      const cr = await fetch(`${offUrl}/api/requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "change",
          targetPage: "day-notes",
          profile: "rmpro",
          title: "Offline saved request",
          prompt: "Add a date pill on the right",
        }),
      });
      expect(cr.status).toBe(201);
      const data = (await cr.json()) as any;
      expect(data.request.status).toBe("saved");
      expect(data.request.savedPath).toContain(path.join("offline-inbox", "requests"));
      const md = await readFile(data.request.savedPath, "utf8");
      expect(md).toContain("Offline saved request");
      expect(md).toContain("Add a date pill on the right");

      const runAttempt = await fetch(`${offUrl}/api/requests/${data.request.id}/run`, { method: "POST" });
      expect(runAttempt.status).toBe(403);

      const cfgAttempt = await fetch(`${offUrl}/api/llm-config`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "pi", model: "", thinking: "low", gatewayUrl: "https://a.test/v1", apiKeyEnv: "OPENAI_API_KEY", timeoutMs: 60000 }),
      });
      expect(cfgAttempt.status).toBe(403);

      // DELETE /api/requests/:id removes request and cleans up inbox .md and .json files
      const delOk = await fetch(`${offUrl}/api/requests/${data.request.id}`, { method: "DELETE" });
      expect(delOk.status).toBe(200);
      expect(await Bun.file(data.request.savedPath).exists()).toBe(false);
      expect(await Bun.file(data.request.savedPath.replace(/\.md$/, ".json")).exists()).toBe(false);
      const delAgain = await fetch(`${offUrl}/api/requests/${data.request.id}`, { method: "DELETE" });
      expect(delAgain.status).toBe(404);

      // Stale "running" request persisted from a crashed prior session MUST still be deletable
      const staleReqPath = path.join(fixtureRoot, "studio", "requests.json");
      const curReqs = JSON.parse(await readFile(staleReqPath, "utf8"));
      curReqs.unshift({
        id: "req-stale-crashed-1",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        kind: "change",
        targetPage: "day-notes",
        title: "Stale crashed run",
        prompt: "Test",
        profile: "rmpro",
        status: "running",
        savedPath: null,
        beforePreviewUrl: null,
        iterations: [],
      });
      await writeFile(staleReqPath, JSON.stringify(curReqs, null, 2), "utf8");
      const delStale = await fetch(`${offUrl}/api/requests/req-stale-crashed-1`, { method: "DELETE" });
      expect(delStale.status).toBe(200);
    } finally {
      offSrv.stop(true);
    }
  });

  test("POST /api/build/start streams live SSE progress events and completes cleanly", async () => {
    const startRes = await fetch(`${baseUrl}/api/build/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "sampler", profiles: ["rmpro"], config: await loadFixtureConfig() }),
    });
    expect(startRes.status).toBe(202);
    const { runId } = (await startRes.json()) as any;

    const sseRes = await fetch(`${baseUrl}/api/runs/${runId}/events`);
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get("content-type")).toContain("text/event-stream");
    const rawSse = await sseRes.text();
    const events = rawSse
      .split("\n\n")
      .filter((chunk) => chunk.startsWith("data: "))
      .map((chunk) => JSON.parse(chunk.slice(6)));
    expect(events.some((e) => e.type === "progress")).toBe(true);
    expect(events.some((e) => e.type === "log")).toBe(true);
    const doneEv = events.find((e) => e.type === "done");
    expect(doneEv).toBeTruthy();
    expect(doneEv.payload.build.pageCount).toBe(23); // 13 calendar/daily + 10 unified section sample pages

    // Standalone headerless templates export: 400 when 0 enabled, 200 with exact count when enabled
    const emptyTplRes = await fetch(`${baseUrl}/api/build`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "templates", profiles: ["rmpro"], config: await loadFixtureConfig() }),
    });
    expect(emptyTplRes.status).toBe(400);

    const tplCfg = await loadFixtureConfig();
    tplCfg.options.enabled_templates = ["eisenhower", "paper-hexagonal", "paper-isometric", "paper-slides"];
    const tplBuildRes = await fetch(`${baseUrl}/api/build`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "templates", profiles: ["manta", "rmpro"], config: tplCfg }),
    });
    expect(tplBuildRes.status).toBe(200);
    const tplData = (await tplBuildRes.json()) as any;
    expect(tplData.build.pageCount).toBe(4);
    expect(tplData.build.parityOk).toBe(true);
    expect(tplData.build.linkCounts.rmpro).toBe(0); // headerless export has zero nav links!

    // Verify ZIP of individual headerless PDFs is produced and downloadable with valid PK ZIP header
    const zipArt = tplData.build.artifacts.find((a: any) => a.filename.endsWith("-rmpro-individual.zip"));
    expect(zipArt).toBeTruthy();
    const zipDl = await fetch(`${baseUrl}${zipArt.url}`);
    expect(zipDl.status).toBe(200);
    expect(zipDl.headers.get("content-type")).toBe("application/zip");
    expect(zipDl.headers.get("content-disposition")).toContain("attachment;");
    const zBytes = new Uint8Array(await zipDl.arrayBuffer());
    expect([zBytes[0], zBytes[1], zBytes[2], zBytes[3]]).toEqual([0x50, 0x4b, 0x03, 0x04]);

    // Verify mode="templates-all" exports ALL 18 templates (combined PDF + 18-PDF ZIP) even when enabled_templates is []
    const allTplRes = await fetch(`${baseUrl}/api/build`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "templates-all", profiles: ["rmpro"], config: await loadFixtureConfig() }),
    });
    expect(allTplRes.status).toBe(200);
    const allTplData = (await allTplRes.json()) as any;
    expect(allTplData.build.pageCount).toBe(22);
    expect(allTplData.build.linkCounts.rmpro).toBe(0);
    expect(allTplData.build.artifacts.some((a: any) => a.filename.includes("-all-rmpro-individual.zip"))).toBe(true);

    // Build deletion: single build, delete older (keep=1), and delete all
    const beforeList = ((await (await fetch(`${baseUrl}/api/builds`)).json()) as any).builds;
    expect(beforeList.length).toBeGreaterThanOrEqual(2);

    const delOlder = await fetch(`${baseUrl}/api/builds?keep=1`, { method: "DELETE" });
    expect(delOlder.status).toBe(200);
    const delOlderData = (await delOlder.json()) as any;
    expect(delOlderData.keptCount).toBe(1);
    expect(delOlderData.deletedCount).toBeGreaterThanOrEqual(1);

    const afterOlder = ((await (await fetch(`${baseUrl}/api/builds`)).json()) as any).builds;
    expect(afterOlder.length).toBe(1);

    const delOne = await fetch(`${baseUrl}/api/builds/${afterOlder[0].id}`, { method: "DELETE" });
    expect(delOne.status).toBe(200);
    const delMissing = await fetch(`${baseUrl}/api/builds/${afterOlder[0].id}`, { method: "DELETE" });
    expect(delMissing.status).toBe(404);

    // Re-create one and test DELETE /api/builds (delete all)
    const b2 = await fetch(`${baseUrl}/api/build`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "sampler", profiles: ["rmpro"], config: await loadFixtureConfig() }),
    });
    expect(b2.status).toBe(200);
    const delAll = await fetch(`${baseUrl}/api/builds`, { method: "DELETE" });
    expect(delAll.status).toBe(200);
    expect(((await (await fetch(`${baseUrl}/api/builds`)).json()) as any).builds.length).toBe(0);
  }, 60_000);

  test("Direct AI Gateway HTTP runner executes tool-calling loop, streams SSE, renders preview, and reverts cleanly", async () => {
    let gwTurn = 0;
    const mockGw = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        if (new URL(req.url).pathname === "/v1/chat/completions") {
          gwTurn += 1;
          if (gwTurn === 1) {
            return Response.json({
              choices: [
                {
                  message: {
                    role: "assistant",
                    content: null,
                    tool_calls: [
                      {
                        id: "tc_1",
                        type: "function",
                        function: {
                          name: "edit_file",
                          arguments: JSON.stringify({
                            path: "pages/notes.typ",
                            old_text: 'kicker: "Notes",',
                            new_text: 'kicker: "Studio Notes",',
                          }),
                        },
                      },
                      {
                        id: "tc_2",
                        type: "function",
                        function: { name: "compile_typst", arguments: "{}" },
                      },
                    ],
                  },
                },
              ],
            });
          }
          return Response.json({
            choices: [{ message: { role: "assistant", content: "Updated default kicker in pages/notes.typ." } }],
          });
        }
        return new Response("Not found", { status: 404 });
      },
    });

    const gwApp = createApp(fixtureRoot, {
      llmEnabled: true,
      dataDir: fixtureRoot,
      inboxDir: path.join(fixtureRoot, "gw-inbox"),
      llm: {
        mode: "gateway",
        model: "mock/gpt-test",
        thinking: "low",
        gatewayUrl: `http://127.0.0.1:${mockGw.port}/v1`,
        apiKeyEnv: "OPENAI_API_KEY",
        timeoutMs: 60_000,
      },
    });
    const gwSrv = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: gwApp.handleRequest });
    const gwBase = `http://127.0.0.1:${gwSrv.port}`;
    const origNotes = await readFile(path.join(fixtureRoot, "pages", "notes.typ"), "utf8");

    try {
      const cr = await fetch(`${gwBase}/api/requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "change",
          targetPage: "sec-page:notes:1",
          profile: "rmpro",
          title: "Gateway edit test",
          prompt: "Change default kicker in pages/notes.typ",
        }),
      });
      const reqId = ((await cr.json()) as any).request.id;

      const runRes = await fetch(`${gwBase}/api/requests/${reqId}/run`, { method: "POST" });
      expect(runRes.status).toBe(202);
      const { runId } = (await runRes.json()) as any;

      const sseText = await (await fetch(`${gwBase}/api/runs/${runId}/events`)).text();
      const events = sseText
        .split("\n\n")
        .filter((c) => c.startsWith("data: "))
        .map((c) => JSON.parse(c.slice(6)));
      const doneEv = events.find((e) => e.type === "done");
      expect(doneEv).toBeTruthy();
      expect(doneEv.payload.request.status).toBe("preview_ready");
      expect(doneEv.payload.request.iterations[0].afterPreviewUrl).toContain("/api/previews/");
      expect(await readFile(path.join(fixtureRoot, "pages", "notes.typ"), "utf8")).toContain('kicker: "Studio Notes"');

      // Revert restores exact original file
      const rev = await fetch(`${gwBase}/api/requests/${reqId}/revert`, { method: "POST" });
      expect(rev.status).toBe(200);
      expect(await readFile(path.join(fixtureRoot, "pages", "notes.typ"), "utf8")).toBe(origNotes);

      // Test saved LLM config persistence across restart + explicit CLI override precedence
      const saveCfg = await fetch(`${gwBase}/api/llm-config`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "pi",
          model: "ai-gw-openai/openai/gpt-5.4",
          thinking: "medium",
          gatewayUrl: "https://ai-gateway.us1.ddbuild.io/v1",
          apiKeyEnv: "OPENAI_API_KEY",
          timeoutMs: 180_000,
        }),
      });
      expect(saveCfg.status).toBe(200);
      const restartedApp = createApp(fixtureRoot, { llmEnabled: true, dataDir: fixtureRoot, inboxDir: path.join(fixtureRoot, "gw-inbox"), cliLlmOverrides: {} });
      const restartedSrv = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: restartedApp.handleRequest });
      try {
        const cfgState = (await (await fetch(`http://127.0.0.1:${restartedSrv.port}/api/llm-config`)).json()) as any;
        expect(cfgState.llmConfig.model).toBe("ai-gw-openai/openai/gpt-5.4");
        expect(cfgState.llmConfig.thinking).toBe("medium");
      } finally {
        restartedSrv.stop(true);
      }
    } finally {
      gwSrv.stop(true);
      mockGw.stop(true);
    }
  }, 60_000);

  test("cancelling an in-flight LLM run marks request cancelled and releases workspace lock", async () => {
    const slowGw = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch() {
        await Bun.sleep(10_000);
        return Response.json({ choices: [{ message: { role: "assistant", content: "too late" } }] });
      },
    });
    const app = createApp(fixtureRoot, {
      llmEnabled: true,
      dataDir: fixtureRoot,
      inboxDir: path.join(fixtureRoot, "cancel-inbox"),
      llm: {
        mode: "gateway",
        model: "mock/slow",
        thinking: "low",
        gatewayUrl: `http://127.0.0.1:${slowGw.port}/v1`,
        apiKeyEnv: "OPENAI_API_KEY",
        timeoutMs: 60_000,
      },
      cliLlmOverrides: { mode: "gateway", model: "mock/slow", gatewayUrl: `http://127.0.0.1:${slowGw.port}/v1` },
    });
    const srv = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: app.handleRequest });
    const url = `http://127.0.0.1:${srv.port}`;
    try {
      const cr = await fetch(`${url}/api/requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "change", targetPage: "sec-page:notes:1", profile: "rmpro", title: "Cancel test", prompt: "Wait" }),
      });
      const reqId = ((await cr.json()) as any).request.id;
      const runRes = await fetch(`${url}/api/requests/${reqId}/run`, { method: "POST" });
      expect(runRes.status).toBe(202);
      const { runId } = (await runRes.json()) as any;

      const ssePromise = fetch(`${url}/api/runs/${runId}/events`).then((r) => r.text());
      await Bun.sleep(120);
      // Attempting to delete an actively running request must return 409
      const delActive = await fetch(`${url}/api/requests/${reqId}`, { method: "DELETE" });
      expect(delActive.status).toBe(409);

      const cancelRes = await fetch(`${url}/api/runs/${runId}/cancel`, { method: "POST" });
      expect(cancelRes.status).toBe(200);

      const sseText = await ssePromise;
      const events = sseText
        .split("\n\n")
        .filter((c) => c.startsWith("data: "))
        .map((c) => JSON.parse(c.slice(6)));
      const doneEv = events.find((e) => e.type === "done");
      expect(doneEv.payload.request.status).toBe("cancelled");

      // Workspace lock must be immediately released so a subsequent PUT /api/config succeeds
      const putOk = await fetch(`${url}/api/config`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(await loadFixtureConfig()),
      });
      expect(putOk.status).toBe(200);
    } finally {
      srv.stop(true);
      slowGw.stop(true);
    }
  }, 30_000);

  test("failed gateway run after an edit still records touched files so Revert restores them", async () => {
    let turn = 0;
    const failGw = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        turn += 1;
        if (turn === 1) {
          return Response.json({
            choices: [{
              message: {
                role: "assistant",
                content: null,
                tool_calls: [{
                  id: "tc_edit",
                  type: "function",
                  function: {
                    name: "edit_file",
                    arguments: JSON.stringify({ path: "pages/notes.typ", old_text: 'kicker: "Notes",', new_text: 'kicker: "Broken Run",' }),
                  },
                }],
              },
            }],
          });
        }
        return new Response("Upstream 502 error", { status: 502 });
      },
    });
    const app = createApp(fixtureRoot, {
      llmEnabled: true,
      dataDir: fixtureRoot,
      inboxDir: path.join(fixtureRoot, "fail-inbox"),
      llm: {
        mode: "gateway",
        model: "mock/fail",
        thinking: "low",
        gatewayUrl: `http://127.0.0.1:${failGw.port}/v1`,
        apiKeyEnv: "OPENAI_API_KEY",
        timeoutMs: 60_000,
      },
      cliLlmOverrides: { mode: "gateway", model: "mock/fail", gatewayUrl: `http://127.0.0.1:${failGw.port}/v1` },
    });
    const srv = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: app.handleRequest });
    const url = `http://127.0.0.1:${srv.port}`;
    const origNotes = await readFile(path.join(fixtureRoot, "pages", "notes.typ"), "utf8");
    try {
      const cr = await fetch(`${url}/api/requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "change", targetPage: "sec-page:notes:1", profile: "rmpro", title: "Fail rollback", prompt: "Edit then fail" }),
      });
      const reqId = ((await cr.json()) as any).request.id;
      const { runId } = (await (await fetch(`${url}/api/requests/${reqId}/run`, { method: "POST" })).json()) as any;
      const sseText = await (await fetch(`${url}/api/runs/${runId}/events`)).text();
      const events = sseText.split("\n\n").filter((c) => c.startsWith("data: ")).map((c) => JSON.parse(c.slice(6)));
      expect(events.find((e) => e.type === "done").payload.request.status).toBe("failed");
      expect(await readFile(path.join(fixtureRoot, "pages", "notes.typ"), "utf8")).toContain('kicker: "Broken Run"');

      // Revert MUST cleanly restore pages/notes.typ!
      const rev = await fetch(`${url}/api/requests/${reqId}/revert`, { method: "POST" });
      expect(rev.status).toBe(200);
      expect(await readFile(path.join(fixtureRoot, "pages", "notes.typ"), "utf8")).toBe(origNotes);

      // Deleting the failed/reverted request cleans up backups AND before-preview PNGs too
      const beforePngPath = path.join(fixtureRoot, "studio", "previews", `${reqId}-before.png`);
      expect(await Bun.file(beforePngPath).exists()).toBe(true);
      const del = await fetch(`${url}/api/requests/${reqId}`, { method: "DELETE" });
      expect(del.status).toBe(200);
      expect(await Bun.file(path.join(fixtureRoot, "studio", "backups", reqId, "snapshot.json")).exists()).toBe(false);
      expect(await Bun.file(beforePngPath).exists()).toBe(false);
    } finally {
      srv.stop(true);
      failGw.stop(true);
    }
  }, 30_000);

  test("M3 annotation session: cssToPt mapping, validateAnnotationSession, and annotationsToPromptText", () => {
    // Coordinate mapping round-trip
    const p = cssToPt(230.4, 307.2, 460.8, 614.4);
    expect(p.x).toBeCloseTo(230.4, 5);
    expect(p.y).toBeCloseTo(307.2, 5);

    const session = {
      version: 1,
      pageType: "day-weekday",
      profile: "rmpro",
      pageW_pt: 460.8,
      pageH_pt: 614.4,
      annotations: [
        { id: "box-1", tool: "box", rect_pt: { x: 42, y: 140, w: 100, h: 28 }, color: "#d0021b", comment: "Keep blank line" },
        { id: "arrow-2", tool: "arrow", from_pt: { x: 100, y: 200 }, to_pt: { x: 300, y: 400 }, color: "#1259d6", comment: "Move right column here" },
        { id: "pen-3", tool: "freehand", points_pt: [{ x: 10, y: 10 }, { x: 50, y: 30 }], color: "#0f8a3d", comment: "" },
        { id: "pin-4", tool: "pin", at_pt: { x: 200, y: 300 }, color: "#d0021b", comment: "Add 2 habit rows here" },
      ],
    };
    const chk = validateAnnotationSession(session);
    expect(chk.ok).toBe(true);

    const bad = structuredClone(session);
    bad.annotations.push({ id: "pin-4", tool: "pin", at_pt: { x: -5, y: 300 }, color: "#d0021b", comment: "" });
    const badChk = validateAnnotationSession(bad);
    expect(badChk.ok).toBe(false);

    const txt = annotationsToPromptText(session);
    expect(txt).toContain("[BOX] rect: x=42.0 y=140.0 w=100.0 h=28.0");
    expect(txt).toContain("[ARROW] from (100.0, 200.0) to (300.0, 400.0)");
    expect(txt).toContain("[PIN] at (200.0, 300.0)");
    expect(txt).toContain("Add 2 habit rows here");
  });

  test("L7 orientation-scoped annotation sessions (SETUP.md section 7)", () => {
    // Landscape session with landscape dimensions validates and reports its own coordinate space
    const ls = {
      version: 1,
      pageType: "day-weekday",
      profile: "rmpro",
      orientation: "landscape",
      pageW_pt: 614.4,
      pageH_pt: 460.8,
      annotations: [
        { id: "box-1", tool: "box", rect_pt: { x: 60, y: 150, w: 480, h: 200 }, color: "#d0021b", comment: "wider landscape rail" },
      ],
    };
    const lsChk = validateAnnotationSession(ls);
    expect(lsChk.ok).toBe(true);
    if (lsChk.ok) expect(lsChk.session.orientation).toBe("landscape");
    const lsTxt = annotationsToPromptText(ls as any);
    expect(lsTxt).toContain("orientation: landscape");
    expect(lsTxt).toContain("614.4 x 460.8 pt");
    expect(lsTxt).toContain("THIS orientation's page space");

    // Landscape y beyond the shorter page height is rejected
    const lsBad = structuredClone(ls);
    lsBad.annotations.push({ id: "pin-9", tool: "pin", at_pt: { x: 300, y: 500 }, color: "#d0021b", comment: "" });
    expect(validateAnnotationSession(lsBad).ok).toBe(false);

    // Portrait dims on a landscape session are rejected
    const mismatch = structuredClone(ls);
    mismatch.pageW_pt = 460.8;
    mismatch.pageH_pt = 614.4;
    expect(validateAnnotationSession(mismatch).ok).toBe(false);

    // Invalid orientation value is rejected
    const badOrientation = structuredClone(ls);
    (badOrientation as any).orientation = "diagonal";
    expect(validateAnnotationSession(badOrientation).ok).toBe(false);

    // Legacy sessions without orientation still normalize to portrait
    const legacy = structuredClone(ls);
    delete (legacy as any).orientation;
    legacy.pageW_pt = 460.8;
    legacy.pageH_pt = 614.4;
    legacy.annotations = [
      { id: "box-1", tool: "box", rect_pt: { x: 42, y: 150, w: 180, h: 200 }, color: "#d0021b", comment: "portrait-sized box" },
    ];
    const legacyChk = validateAnnotationSession(legacy);
    expect(legacyChk.ok).toBe(true);
    if (legacyChk.ok) expect(legacyChk.session.orientation).toBe("portrait");

    // cssToPt with explicit landscape dims maps into landscape page space
    const lp = cssToPt(307.2, 230.4, 614.4, 460.8, 614.4, 460.8);
    expect(lp.x).toBeCloseTo(307.2, 5);
    expect(lp.y).toBeCloseTo(230.4, 5);
  });

  test("L7 requests record orientation; landscape change passes the run gate, landscape new-page is rejected", async () => {
    const badOrientation = await fetch(`${baseUrl}/api/requests`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "change", targetPage: "day-weekday", title: "X", prompt: "test prompt", profile: "rmpro", orientation: "diagonal" }),
    });
    expect(badOrientation.status).toBe(400);

    const created = await fetch(`${baseUrl}/api/requests`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "change", targetPage: "day-weekday", title: "Landscape tweak", prompt: "widen the notes rail", profile: "rmpro", orientation: "landscape" }),
    });
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as any;
    expect(createdBody.request.orientation).toBe("landscape");

    // L7 part 3: landscape NEW-PAGE requests are rejected at the orientation gate
    // (before the LLM/busy checks); landscape CHANGE requests pass the gate (202).
    const newPageLs = await fetch(`${baseUrl}/api/requests`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "new_page", targetPage: "landscape-ideas", title: "LS page", prompt: "create landscape page", profile: "rmpro", orientation: "landscape" }),
    });
    expect(newPageLs.status).toBe(201);
    const npBody = (await newPageLs.json()) as any;
    const npRun = await fetch(`${baseUrl}/api/requests/${npBody.request.id}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(npRun.status).toBe(400);
    const npRunBody = (await npRun.json()) as any;
    expect(String(npRunBody.error)).toContain("Landscape new-page requests are not supported");

    // Landscape change request passes the orientation gate and starts running;
    // cancel it immediately so the fixture workspace is freed.
    const runRes = await fetch(`${baseUrl}/api/requests/${createdBody.request.id}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(runRes.status).toBe(202);
    const runStart = (await runRes.json()) as any;
    await fetch(`${baseUrl}/api/runs/${runStart.runId}/cancel`, { method: "POST" }).catch(() => undefined);
    // The cancelled run must free the workspace (poll the run list briefly)
    for (let i = 0; i < 20; i++) {
      await Bun.sleep(200);
      const busy = await fetch(`${baseUrl}/api/requests`);
      void busy;
      const runs = await fetch(`${baseUrl}/api/runs`);
      void runs;
      try {
        const probe = await fetch(`${baseUrl}/api/requests/${createdBody.request.id}/run`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
        if (probe.status !== 409) {
          await fetch(`${baseUrl}/api/runs/${(await probe.json()).runId}/cancel`, { method: "POST" }).catch(() => undefined);
          break;
        }
      } catch {
        break;
      }
    }
  });

  test("POST /api/annotations saves session, composite PNG, inbox copy, and a ready-to-run request", async () => {
    const session = {
      version: 1,
      pageType: "sec-toc:notes",
      profile: "nomad",
      pageW_pt: 460.8,
      pageH_pt: 614.4,
      annotations: [
        { id: "box-1", tool: "box", rect_pt: { x: 40, y: 50, w: 120, h: 40 }, color: "#d0021b", comment: "Highlight index table" },
      ],
    };
    // 1x1 transparent PNG data URL (magic bytes valid)
    const png1px = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

    const res = await fetch(`${baseUrl}/api/annotations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session, annotatedPngBase64: png1px }),
    });
    expect(res.status).toBe(201);
    const data = (await res.json()) as any;
    expect(data.ok).toBe(true);
    expect(data.request.status).toBe("draft");
    expect(data.request.prompt).toContain("[BOX] rect: x=40.0 y=50.0 w=120.0 h=40.0");

    const annDir = data.annotationsDir;
    expect(await Bun.file(path.join(annDir, "annotations.json")).exists()).toBe(true);
    const pngBytes = new Uint8Array(await readFile(path.join(annDir, "annotated.png")));
    expect([pngBytes[0], pngBytes[1], pngBytes[2], pngBytes[3]]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(await Bun.file(data.request.savedPath).exists()).toBe(true);

    // Invalid session rejected (out-of-bounds rect)
    const badRes = await fetch(`${baseUrl}/api/annotations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session: { ...session, annotations: [{ ...session.annotations[0], rect_pt: { x: 400, y: 590, w: 100, h: 40 } }] } }),
    });
    expect(badRes.status).toBe(400);

    // Non-PNG base64 rejected
    const badPng = await fetch(`${baseUrl}/api/annotations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session, annotatedPngBase64: "data:image/png;base64,AAAA" }),
    });
    expect(badPng.status).toBe(400);

    // Unknown profile / invalid pageType rejected without persisting
    const badProf = await fetch(`${baseUrl}/api/annotations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session: { ...session, profile: "nonexistent" } }),
    });
    expect(badProf.status).toBe(400);
    const badPage = await fetch(`${baseUrl}/api/annotations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session: { ...session, pageType: "not-a-page" } }),
    });
    expect(badPage.status).toBe(400);

    // Failed PNG must not leave an orphaned annotation dir ("QUJDRA==" decodes to ABCD — not a PNG signature)
    const beforeCount = (await readdir(path.join(fixtureRoot, "studio", "annotations"))).length;
    await fetch(`${baseUrl}/api/annotations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session, annotatedPngBase64: "data:image/png;base64,QUJDRA==" }),
    });
    const afterCount = (await readdir(path.join(fixtureRoot, "studio", "annotations"))).length;
    expect(afterCount).toBe(beforeCount);
  });

  test("Phase 6 freeze_check.py passes on identical/appended manifests and fails on removed, inserted, or reordered pages", async () => {
    const fDir = path.join(fixtureRoot, "freeze-test");
    await mkdir(fDir, { recursive: true });
    const base = [
      { id: "year-2027", page: 1 },
      { id: "projects", page: 2 },
      { id: "month-2027-01", page: 3 },
    ];
    const frozenPath = path.join(fDir, "frozen.json");
    await writeFile(frozenPath, JSON.stringify(base), "utf8");

    const runCheck = async (name: string, cur: Array<{ id: string; page: number }>) => {
      const p = path.join(fDir, name);
      await writeFile(p, JSON.stringify(cur), "utf8");
      const r = Bun.spawnSync(["python3", path.join(SRC_REPO, "scripts", "freeze_check.py"), frozenPath, p]);
      return r.exitCode;
    };

    expect(await runCheck("same.json", base)).toBe(0);
    expect(await runCheck("appended.json", [...base, { id: "extra-end", page: 4 }])).toBe(0);
    expect(await runCheck("removed.json", base.slice(0, 2))).toBe(1);
    expect(await runCheck("reordered.json", [base[0]!, { id: "month-2027-01", page: 2 }, { id: "projects", page: 3 }])).toBe(1);
    expect(
      await runCheck("inserted.json", [
        { id: "year-2027", page: 1 },
        { id: "inserted", page: 2 },
        { id: "projects", page: 3 },
        { id: "month-2027-01", page: 4 },
      ]),
    ).toBe(1);
  });

  test("M1 separated user data home: seeds configs, named config CRUD, Nomad + custom profiles, template shadowing & reset, and cf-diary doctor", async () => {
    const userHome = await mkdtemp(path.join(os.tmpdir(), "cf-diary-home-"));
    const m1App = createApp(fixtureRoot, { llmEnabled: false, dataDir: userHome, inboxDir: userHome });
    const m1Srv = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: m1App.handleRequest });
    const u = `http://127.0.0.1:${m1Srv.port}`;
    try {
      // Initial GET /api/state seeds configs/2027.yaml and lists manta, rmpro, nomad
      const st = (await (await fetch(`${u}/api/state`)).json()) as any;
      expect(st.studio.dataDir).toBe(userHome);
      expect(st.studio.isRepoDataDir).toBe(false);
      expect(st.configNames).toContain("2027");
      const pNames = st.profileList.map((p: any) => p.name);
      expect(pNames).toContain("manta");
      expect(pNames).toContain("rmpro");
      expect(pNames).toContain("nomad");

      // Named config creation, switching, and deletion
      const mkCfg = await fetch(`${u}/api/configs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "work-2027", fromConfig: "2027" }),
      });
      expect(mkCfg.status).toBe(201);
      expect(((await mkCfg.json()) as any).activeConfig).toBe("work-2027");
      expect(await Bun.file(path.join(userHome, "configs", "work-2027.yaml")).exists()).toBe(true);

      const delCfg = await fetch(`${u}/api/configs/work-2027`, { method: "DELETE" });
      expect(delCfg.status).toBe(200);

      // Create custom device profile cloned from nomad, render preview with it, then delete it
      const mkProf = await fetch(`${u}/api/profiles`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "kindle-scribe", device: "Kindle Scribe", fromProfile: "nomad" }),
      });
      expect(mkProf.status).toBe(201);
      expect(await Bun.file(path.join(userHome, "profiles", "kindle-scribe.yaml")).exists()).toBe(true);

      const prevCustom = await fetch(`${u}/api/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: "kindle-scribe", pageType: "day-weekday" }),
      });
      expect(prevCustom.status).toBe(200);
      expect(prevCustom.headers.get("content-type")).toBe("image/png");

      const delProf = await fetch(`${u}/api/profiles/kindle-scribe`, { method: "DELETE" });
      expect(delProf.status).toBe(200);

      // Private template override actually changes rendered output vs built-in, then resets cleanly.
      const baseIdxRes = await fetch(`${u}/api/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: "nomad", pageType: "sec-toc:notes" }),
      });
      expect(baseIdxRes.status).toBe(200);
      expect(baseIdxRes.headers.get("content-type")).toBe("image/png");
      const baseIdxPng = new Uint8Array(await baseIdxRes.arrayBuffer());
      expect([baseIdxPng[0], baseIdxPng[1], baseIdxPng[2], baseIdxPng[3]]).toEqual([0x89, 0x50, 0x4e, 0x47]);

      const ovPath = path.join(userHome, "templates", "pages", "sections.typ");
      await mkdir(path.dirname(ovPath), { recursive: true });
      const origSec = await readFile(path.join(fixtureRoot, "pages", "sections.typ"), "utf8");
      const marker = "OVERRIDE MARKER XXL";
      const marked = origSec.replace('kicker: "Section · Table of Contents"', `kicker: "${marker}"`);
      if (marked === origSec) {
        throw new Error("Test setup failed: could not inject override marker into sections.typ copy");
      }
      await writeFile(ovPath, marked, "utf8");

      const ovList = (await (await fetch(`${u}/api/templates-overrides`)).json()) as any;
      expect(ovList.overrides).toContain("pages/sections.typ");

      const ovIdxRes = await fetch(`${u}/api/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: "nomad", pageType: "sec-toc:notes" }),
      });
      expect(ovIdxRes.status).toBe(200);
      expect(ovIdxRes.headers.get("content-type")).toBe("image/png");
      const ovIdxPng = new Uint8Array(await ovIdxRes.arrayBuffer());
      expect([ovIdxPng[0], ovIdxPng[1], ovIdxPng[2], ovIdxPng[3]]).toEqual([0x89, 0x50, 0x4e, 0x47]);
      expect(Buffer.compare(Buffer.from(baseIdxPng), Buffer.from(ovIdxPng))).not.toBe(0);

      const resetOv = await fetch(`${u}/api/templates-overrides?path=pages/sections.typ`, { method: "DELETE" });
      expect(resetOv.status).toBe(200);
      expect(((await resetOv.json()) as any).overrides).toEqual([]);

      // Built-in profile override + reset back to built-in default (verify restored color value!)
      const origMid = st.profiles.manta.colors.mid;
      const mantaProf = structuredClone(st.profiles.manta);
      mantaProf.colors.mid = "#555555";
      expect((await fetch(`${u}/api/profiles/manta`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(mantaProf) })).status).toBe(200);
      const resetProfRes = await fetch(`${u}/api/profiles/manta`, { method: "DELETE" });
      expect(resetProfRes.status).toBe(200);
      const resetBody = (await resetProfRes.json()) as any;
      expect(resetBody.action).toBe("reset");
      expect(resetBody.profileList.find((p: any) => p.name === "manta").profile.colors.mid).toBe(origMid);

      // CLI build dir `cli-*` must NOT be deleted by Studio DELETE /api/builds
      const cliDir = path.join(userHome, "builds", "cli-12345");
      await mkdir(cliDir, { recursive: true });
      await writeFile(path.join(cliDir, "dummy.pdf"), "%PDF-1.4", "utf8");
      expect((await fetch(`${u}/api/builds`, { method: "DELETE" })).status).toBe(200);
      expect(await Bun.file(path.join(cliDir, "dummy.pdf")).exists()).toBe(true);

      // cf-diary CLI validation: doctor succeeds (even when optional `pi` is absent from PATH),
      // unknown flag & empty profile rejected
      const doc = Bun.spawnSync(["bun", "run", path.join(SRC_REPO, "web", "cli.ts"), "doctor", "--data-dir", userHome], {
        cwd: SRC_REPO,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(doc.exitCode).toBe(0);
      expect(doc.stdout.toString()).toContain("nomad(builtin)");

      // Simulate CI / clean user machine without optional `pi` on PATH
      const typstBin = Bun.which("typst");
      const pdftoppmBin = Bun.which("pdftoppm");
      expect(typstBin).toBeTruthy();
      expect(pdftoppmBin).toBeTruthy();
      const minimalBinDir = await mkdtemp(path.join(os.tmpdir(), "cf-diary-minpath-"));
      try {
        await symlink(typstBin!, path.join(minimalBinDir, "typst"));
        await symlink(pdftoppmBin!, path.join(minimalBinDir, "pdftoppm"));
        const docNoPi = Bun.spawnSync([process.execPath, "run", path.join(SRC_REPO, "web", "cli.ts"), "doctor", "--data-dir", userHome], {
          cwd: SRC_REPO,
          env: { ...process.env, PATH: minimalBinDir },
          stdout: "pipe",
          stderr: "pipe",
        });
        expect(docNoPi.exitCode).toBe(0);
        expect(docNoPi.stdout.toString()).toContain("[INFO] pi: not found on PATH");
      } finally {
        await rm(minimalBinDir, { recursive: true, force: true });
      }

      const badDoc = Bun.spawnSync(["bun", "run", path.join(SRC_REPO, "web", "cli.ts"), "doctor", "--bogus"], { cwd: SRC_REPO });
      expect(badDoc.exitCode).not.toBe(0);
      const badProf = Bun.spawnSync(["bun", "run", path.join(SRC_REPO, "web", "cli.ts"), "build", "--data-dir", userHome, "--profile", ","], { cwd: SRC_REPO });
      expect(badProf.exitCode).not.toBe(0);
    } finally {
      m1Srv.stop(true);
      await rm(userHome, { recursive: true, force: true });
    }
  }, 60_000);

  test("M4 template versioning: save, switch, compare, and rollback versioned private templates", async () => {
    const userHome = await mkdtemp(path.join(os.tmpdir(), "m4-home-"));
    const m4App = createApp(fixtureRoot, { llmEnabled: false, dataDir: userHome, inboxDir: userHome });
    const m4Srv = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: m4App.handleRequest });
    const u4 = `http://127.0.0.1:${m4Srv.port}`;
    try {
      // Initially no versioned templates
      const emptyList = (await (await fetch(`${u4}/api/template-versions`)).json()) as any;
      expect(emptyList.templates).toEqual([]);

      // Create a mock LLM edit by using saveTemplateVersion directly (through the gateway flow)
      // We'll test via the versioning API surface directly
      const origNotes = await readFile(path.join(fixtureRoot, "pages", "notes.typ"), "utf8");
      const modV1 = origNotes.replace('section-label(prof, "Index")', 'section-label(prof, "V1 INDEX")');
      const modV2 = modV1.replace('section-label(prof, "V1 INDEX")', 'section-label(prof, "V2 CHANGED")');

      // Save two versions via the LLM annotation flow (simulate by directly importing the module)
      const { saveTemplateVersion, switchTemplateVersion, listVersionedTemplates, readTemplateVersionContent } = await import("../web/template-versions.ts");
      const dataPaths = resolveDataHomePaths(fixtureRoot, userHome);

      await saveTemplateVersion(dataPaths, "pages/notes.typ", modV1, "req-test-1", "ann-test-1", "First version edit");
      await saveTemplateVersion(dataPaths, "pages/notes.typ", modV2, "req-test-2", "ann-test-2", "Second version edit");

      // Switch to v2 and verify
      const switchedMeta = await switchTemplateVersion(dataPaths, "pages/notes.typ", 2);
      expect(switchedMeta.activeVersion).toBe(2);
      expect(switchedMeta.versions).toHaveLength(2);
      expect(switchedMeta.versions[0].summary).toBe("First version edit");
      expect(switchedMeta.versions[1].summary).toBe("Second version edit");

      // Verify content reading
      const v2Content = await readTemplateVersionContent(dataPaths, "pages/notes.typ", 2);
      expect(v2Content).toContain("V2 CHANGED");
      const v0Content = await readTemplateVersionContent(dataPaths, "pages/notes.typ", 0);
      expect(v0Content).toBe(origNotes);

      // Roll back to default (0)
      const rolledBack = await switchTemplateVersion(dataPaths, "pages/notes.typ", 0);
      expect(rolledBack.activeVersion).toBe(0);

      // List via API
      const verList = (await (await fetch(`${u4}/api/template-versions`)).json()) as any;
      expect(verList.templates).toHaveLength(1);
      expect(verList.templates[0].templatePath).toBe("pages/notes.typ");
      expect(verList.templates[0].activeVersion).toBe(0);

      // Switch via API to v1
      const apiSwitch = await fetch(`${u4}/api/template-versions/switch`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templatePath: "pages/notes.typ", version: 1 }),
      });
      expect(apiSwitch.status).toBe(200);
      expect(((await apiSwitch.json()) as any).meta.activeVersion).toBe(1);

      // Read content via API
      const apiRead = await fetch(`${u4}/api/template-versions/content`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templatePath: "pages/notes.typ", version: 1 }),
      });
      expect(apiRead.status).toBe(200);
      expect(((await apiRead.json()) as any).content).toContain("V1 INDEX");

      // Invalid version switch rejected
      const badSwitch = await fetch(`${u4}/api/template-versions/switch`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templatePath: "pages/notes.typ", version: 99 }),
      });
      expect(badSwitch.status).toBe(400);
    } finally {
      m4Srv.stop(true);
      await rm(userHome, { recursive: true, force: true });
    }
  }, 30_000);

  test("M2 native Typst contact sheet (zero ImageMagick) and Homebrew formula renderer", async () => {
    // Render 2 real preview PNGs, then stitch with pure Typst contact sheet
    const p1Res = await fetch(`${baseUrl}/api/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile: "rmpro", pageType: "day-weekday" }),
    });
    const p2Res = await fetch(`${baseUrl}/api/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile: "manta", pageType: "week" }),
    });
    const csDir = path.join(fixtureRoot, "cs-test");
    await mkdir(csDir, { recursive: true });
    const f1 = path.join(csDir, "p1.png");
    const f2 = path.join(csDir, "p2.png");
    const outCs = path.join(csDir, "contact-sheet.png");
    await writeFile(f1, new Uint8Array(await p1Res.arrayBuffer()));
    await writeFile(f2, new Uint8Array(await p2Res.arrayBuffer()));

    const cs = await renderTypstContactSheet(SRC_REPO, [f1, f2], outCs, 2);
    expect(cs.ok).toBe(true);
    const bytes = new Uint8Array(await readFile(outCs));
    expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([0x89, 0x50, 0x4e, 0x47]);

    const rb = renderHomebrewFormula({
      version: "v0.1.0",
      repo: "codingfragments/diary",
      darwinArm64Sha: "a".repeat(64),
      linuxX64Sha: "b".repeat(64),
    });
    expect(rb).toContain('depends_on "typst"');
    expect(rb).toContain('depends_on "poppler"');
    expect(rb).toContain("cf-diary-v0.1.0-macos-arm64.tar.gz");
    expect(rb).toContain("cf-diary-v0.1.0-linux-x64.tar.gz");
    expect(rb).toContain("CF_DIARY_APP_ROOT: pkgshare");
  }, 45_000);

  test("serves index.html for clean SPA tab routes and rejects unknown routes / missing assets", async () => {
    for (const route of ["/pages", "/content", "/profiles", "/studio", "/feedback", "/pages/", "/studio?req=r1&modal=lightbox"]) {
      const res = await fetch(`${baseUrl}${route}`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/html");
      const html = await res.text();
      expect(html).toContain("Diary 2027 Studio");
      expect(html).toContain('type="module" src="/app.js"');
    }

    expect(SPA_TAB_ROUTES.size).toBe(STUDIO_TABS.length + 1);

    const jsRes = await fetch(`${baseUrl}/url-state.js`);
    expect(jsRes.status).toBe(200);
    expect(jsRes.headers.get("content-type")).toContain("javascript");

    const unknownTab = await fetch(`${baseUrl}/does-not-exist`);
    expect(unknownTab.status).toBe(404);

    const missingAsset = await fetch(`${baseUrl}/missing-bundle.js`);
    expect(missingAsset.status).toBe(404);

    const unknownApi = await fetch(`${baseUrl}/api/nonexistent`);
    expect(unknownApi.status).toBe(404);
  });
});

describe("Deep URL state codec (url-state.js)", () => {
  test("parses all 5 tab paths, trailing slashes, and falls back safely on unknown paths", () => {
    expect(parseStudioUrl("/").tab).toBe("pages");
    expect(parseStudioUrl("/pages").tab).toBe("pages");
    expect(parseStudioUrl("/pages/").tab).toBe("pages");
    expect(parseStudioUrl("/content").tab).toBe("content");
    expect(parseStudioUrl("/profiles").tab).toBe("profiles");
    expect(parseStudioUrl("/studio").tab).toBe("studio");
    expect(parseStudioUrl("/feedback").tab).toBe("feedback");
    expect(parseStudioUrl("/unknown-section").tab).toBe("pages");
  });

  test("omits defaults for clean canonical URLs and includes non-default state", () => {
    expect(
      buildStudioUrl({
        tab: "pages",
        config: "2027",
        page: "day-weekday",
        profile: "rmpro",
        bare: false,
        modal: null,
      }),
    ).toBe("/pages");

    // Multi-config always includes config param even for 2027
    expect(
      buildStudioUrl(
        { tab: "pages", config: "2027", page: "week", profile: "manta", bare: false, modal: null },
        { multiConfig: true },
      ),
    ).toBe("/pages?config=2027&page=week&profile=manta");

    // Non-default config included even when multiConfig is false
    expect(
      buildStudioUrl({ tab: "content", config: "work-2027", modal: null }),
    ).toBe("/content?config=work-2027");
  });

  test("round-trips preview bare templates, profiles focus, studio form/focus, and feedback status", () => {
    const bareUrl = buildStudioUrl({
      tab: "pages",
      config: "2027",
      page: "tpl-bare:meeting-notes",
      profile: "nomad",
      bare: true,
      modal: null,
    });
    expect(bareUrl).toBe("/pages?page=tpl-bare%3Ameeting-notes&profile=nomad&bare=1");
    const parsedBare = parseStudioUrl("/pages", bareUrl.split("?")[1]);
    expect(parsedBare.page).toBe("tpl-bare:meeting-notes");
    expect(parsedBare.profile).toBe("nomad");
    expect(parsedBare.bare).toBe(true);

    const profUrl = buildStudioUrl({ tab: "profiles", focusProfile: "manta", modal: null });
    expect(profUrl).toBe("/profiles?focus=manta");
    expect(parseStudioUrl("/profiles", profUrl.split("?")[1]).focusProfile).toBe("manta");

    const studioUrl = buildStudioUrl(
      {
        tab: "studio",
        reqKind: "change",
        reqTarget: "month-jan",
        reqProfile: "manta",
        req: "req-42",
        modal: null,
      },
      { defaultReqTarget: "year" },
    );
    expect(studioUrl).toBe("/studio?reqTarget=month-jan&reqProfile=manta&req=req-42");
    const parsedStudio = parseStudioUrl("/studio", studioUrl.split("?")[1]);
    expect(parsedStudio.reqKind).toBe("change");
    expect(parsedStudio.reqTarget).toBe("month-jan");
    expect(parsedStudio.reqProfile).toBe("manta");
    expect(parsedStudio.req).toBe("req-42");

    const fbUrl = buildStudioUrl({ tab: "feedback", fbStatus: "open", modal: null });
    expect(fbUrl).toBe("/feedback?status=open");
    expect(parseStudioUrl("/feedback", fbUrl.split("?")[1]).fbStatus).toBe("open");
  });

  test("round-trips all 3 modals and their internal controls cleanly", () => {
    // 1. Build modal
    const buildUrl = buildStudioUrl({
      tab: "content",
      modal: "build",
      buildMode: "sampler",
      buildProfiles: ["manta", "nomad"],
    });
    expect(buildUrl).toBe("/content?modal=build&buildMode=sampler&buildProfiles=manta%2Cnomad");
    const parsedBuild = parseStudioUrl("/content", buildUrl.split("?")[1]);
    expect(parsedBuild.modal).toBe("build");
    expect(parsedBuild.buildMode).toBe("sampler");
    expect(parsedBuild.buildProfiles).toEqual(["manta", "nomad"]);

    // Empty build profile selection round-trips via "none"
    const emptyBpUrl = buildStudioUrl({ tab: "pages", modal: "build", buildMode: "full", buildProfiles: [] });
    expect(emptyBpUrl).toBe("/pages?modal=build&buildProfiles=none");
    expect(parseStudioUrl("/pages", emptyBpUrl.split("?")[1]).buildProfiles).toEqual([]);

    // 2. Annotator modal
    const annUrl = buildStudioUrl({
      tab: "pages",
      page: "week",
      profile: "manta",
      modal: "annotator",
      annTool: "arrow",
      annColor: "#1259d6",
      annGrid: true,
      annZoom: 1.75,
    });
    expect(annUrl).toBe("/pages?page=week&profile=manta&modal=annotator&tool=arrow&color=blue&grid=1&zoom=1.75");
    const parsedAnn = parseStudioUrl("/pages", annUrl.split("?")[1]);
    expect(parsedAnn.modal).toBe("annotator");
    expect(parsedAnn.annTool).toBe("arrow");
    expect(parsedAnn.annColor).toBe("#1259d6");
    expect(parsedAnn.annGrid).toBe(true);
    expect(parsedAnn.annZoom).toBe(1.75);

    // 3a. Lightbox modal (live preview, 1:1 native zoom)
    const lbLiveUrl = buildStudioUrl({
      tab: "pages",
      page: "year",
      profile: "rmpro",
      modal: "lightbox",
      lightboxReq: null,
      lightboxZoomMode: "native",
      lightboxZoom: 2.1,
    });
    expect(lbLiveUrl).toBe("/pages?page=year&modal=lightbox&zoom=1%3A1");
    const parsedLbLive = parseStudioUrl("/pages", lbLiveUrl.split("?")[1]);
    expect(parsedLbLive.modal).toBe("lightbox");
    expect(parsedLbLive.req).toBeNull();
    expect(parsedLbLive.lightboxZoomMode).toBe("native");

    // 3b. Lightbox modal (Studio request Before/After compare + custom zoom)
    const lbReqUrl = buildStudioUrl({
      tab: "studio",
      modal: "lightbox",
      lightboxReq: "req-99",
      lightboxView: "after",
      lightboxZoomMode: "custom",
      lightboxZoom: 2.35,
    });
    expect(lbReqUrl).toBe("/studio?req=req-99&modal=lightbox&view=after&zoom=2.35");
    const parsedLbReq = parseStudioUrl("/studio", lbReqUrl.split("?")[1]);
    expect(parsedLbReq.tab).toBe("studio");
    expect(parsedLbReq.modal).toBe("lightbox");
    expect(parsedLbReq.req).toBe("req-99");
    expect(parsedLbReq.lightboxView).toBe("after");
    expect(parsedLbReq.lightboxZoomMode).toBe("custom");
    expect(parsedLbReq.lightboxZoom).toBe(2.35);
  });

  test("sanitizes invalid or malicious query parameters gracefully", () => {
    const bad = parseStudioUrl(
      "/studio",
      "?config=../../etc/passwd&page=<script>&modal=evil&tool=laser&color=purple&zoom=999&status=bogus&view=sideways&reqKind=hack",
    );
    expect(bad.tab).toBe("studio");
    expect(bad.config).toBeNull();
    expect(bad.page).toBeNull();
    expect(bad.modal).toBeNull();
    expect(bad.annTool).toBe("box");
    expect(bad.annColor).toBe("#d0021b");
    expect(bad.annZoom).toBe(1);
    expect(bad.fbStatus).toBe("all");
    expect(bad.lightboxView).toBeNull();
    expect(bad.reqKind).toBe("change");

    // Out-of-range zoom is clamped for annotator & lightbox
    expect(parseStudioUrl("/pages", "?modal=annotator&zoom=99").annZoom).toBe(4);
    expect(parseStudioUrl("/pages", "?modal=annotator&zoom=0.05").annZoom).toBe(0.5);
    expect(parseStudioUrl("/pages", "?modal=lightbox&zoom=99").lightboxZoom).toBe(5);
    expect(parseStudioUrl("/pages", "?modal=lightbox&zoom=0.01").lightboxZoom).toBe(0.5);

    // 4. Craft modal deep URLs (alternative, page, and refine)
    const craftAltUrl = buildStudioUrl({
      tab: "pages",
      modal: "craft",
      craftKind: "alternative",
      craftSlot: "month",
    });
    expect(craftAltUrl).toBe("/pages?modal=craft&craftKind=alternative&craftSlot=month");
    const parsedCraftAlt = parseStudioUrl("/pages", craftAltUrl.split("?")[1]);
    expect(parsedCraftAlt.modal).toBe("craft");
    expect(parsedCraftAlt.craftKind).toBe("alternative");
    expect(parsedCraftAlt.craftSlot).toBe("month");

    const craftPageUrl = buildStudioUrl({
      tab: "studio",
      modal: "craft",
      craftKind: "page",
      craftCadence: "weekly",
    });
    expect(craftPageUrl).toBe("/studio?modal=craft&craftKind=page&craftCadence=weekly");
    const parsedCraftPage = parseStudioUrl("/studio", craftPageUrl.split("?")[1]);
    expect(parsedCraftPage.craftKind).toBe("page");
    expect(parsedCraftPage.craftCadence).toBe("weekly");

    const refineUrl = buildStudioUrl({
      tab: "studio",
      modal: "craft",
      craftSlug: "timeblock-week",
    });
    expect(refineUrl).toBe("/studio?modal=craft&craftSlug=timeblock-week");
    expect(parseStudioUrl("/studio", refineUrl.split("?")[1]).craftSlug).toBe("timeblock-week");

    // 5. Change (.typ diff) modal deep URLs
    const diffReqUrl = buildStudioUrl({
      tab: "studio",
      modal: "diff",
      diffReq: "req-7",
      diffIter: 2,
    });
    expect(diffReqUrl).toBe("/studio?req=req-7&modal=diff&iter=2");
    const parsedDiffReq = parseStudioUrl("/studio", diffReqUrl.split("?")[1]);
    expect(parsedDiffReq.modal).toBe("diff");
    expect(parsedDiffReq.req).toBe("req-7");
    expect(parsedDiffReq.diffIter).toBe(2);

    const diffCraftUrl = buildStudioUrl({
      tab: "studio",
      modal: "diff",
      diffCrafted: "compactschedule",
      diffVer: 2,
    });
    expect(diffCraftUrl).toBe("/studio?modal=diff&crafted=compactschedule&ver=2");
    const parsedDiffCraft = parseStudioUrl("/studio", diffCraftUrl.split("?")[1]);
    expect(parsedDiffCraft.modal).toBe("diff");
    expect(parsedDiffCraft.diffCrafted).toBe("compactschedule");
    expect(parsedDiffCraft.diffVer).toBe(2);

    // 6. Export/Import bundle modal deep URLs
    expect(buildStudioUrl({ tab: "pages", modal: "bundle", bundleTab: "export" })).toBe("/pages?modal=bundle");
    const impUrl = buildStudioUrl({ tab: "profiles", modal: "bundle", bundleTab: "import" });
    expect(impUrl).toBe("/profiles?modal=bundle&bundleTab=import");
    const parsedImp = parseStudioUrl("/profiles", impUrl.split("?")[1]);
    expect(parsedImp.modal).toBe("bundle");
    expect(parsedImp.bundleTab).toBe("import");

    // 7. Request LLM Change on This Page popup deep URL + Device UI preview overlay
    const reqPopupUrl = buildStudioUrl({ tab: "pages", page: "tpl:kanban", profile: "manta", deviceUi: true, modal: "request" });
    expect(reqPopupUrl).toBe("/pages?page=tpl%3Akanban&profile=manta&deviceUi=1&modal=request");
    const parsedReqPopup = parseStudioUrl("/pages", reqPopupUrl.split("?")[1]);
    expect(parsedReqPopup.modal).toBe("request");
    expect(parsedReqPopup.page).toBe("tpl:kanban");
    expect(parsedReqPopup.profile).toBe("manta");
    expect(parsedReqPopup.deviceUi).toBe(true);
  });
});

describe("Crafted pages, layout alternatives & adaptive navigation (LLM mode)", () => {
  test("validates specs, persists versions/rollback/delete, generates Typst registry, and computes page counts", async () => {
    const tmpCraft = await mkdtemp(path.join(os.tmpdir(), "diary-crafted-unit-"));
    try {
      // Built-in collisions rejected
      expect(
        validateNewCraftSpec({
          slug: "classic",
          kind: "alternative",
          slot: "week",
          title: "Classic",
          prompt: "test prompt",
        }).ok,
      ).toBe(false);
      expect(
        validateNewCraftSpec({
          slug: "meeting-notes",
          kind: "page",
          cadence: "template",
          title: "Meeting Notes",
          prompt: "test prompt",
        }).ok,
      ).toBe(false);
      expect(
        validateNewCraftSpec({
          slug: "dotted",
          kind: "alternative",
          slot: "notes",
          title: "Dotted",
          prompt: "test prompt",
        }).ok,
      ).toBe(false);

      // Valid week alt + monthly page + template
      const altCheck = validateNewCraftSpec({
        slug: "timeblock-week",
        kind: "alternative",
        slot: "week",
        title: "Timeblock Week",
        prompt: "Hourly columns for Mon-Fri",
      });
      expect(altCheck.ok).toBe(true);

      const v1 = await upsertCraftedItemVersion(
        tmpCraft,
        {
          slug: "timeblock-week",
          kind: "alternative",
          slot: "week",
          title: "Timeblock Week",
          pillLabel: "TB Week",
          description: "Hourly Mon-Fri grid",
        },
        "// v1\n#let render(prof, cfg, ctx) = {}\n",
        "initial",
        "v1 summary",
      );
      expect(v1.activeVersion).toBe(1);

      const v2 = await upsertCraftedItemVersion(
        tmpCraft,
        {
          slug: "timeblock-week",
          kind: "alternative",
          slot: "week",
          title: "Timeblock Week",
          pillLabel: "TB Week",
          description: "Hourly Mon-Fri grid",
        },
        "// v2\n#let render(prof, cfg, ctx) = {}\n",
        "refine",
        "v2 summary",
      );
      expect(v2.activeVersion).toBe(2);
      expect(await readCraftedItemSource(tmpCraft, "timeblock-week")).toContain("// v2");

      const rolled = await switchCraftedItemVersion(tmpCraft, "timeblock-week", 1);
      expect(rolled?.activeVersion).toBe(1);
      expect(await readCraftedItemSource(tmpCraft, "timeblock-week")).toContain("// v1");

      // L7 version lineage: whole-item versions with per-orientation source references.
      // v1 = portrait-only seed (legacy single-string source) -> no landscape module.
      // v2 = landscape refine on the grandfathered item -> seeds the landscape module,
      //      inherits the portrait source reference. v3 = portrait refine -> new portrait
      //      snapshot, landscape reference inherited. Switching restores BOTH modules.
      await upsertCraftedItemVersion(
        tmpCraft,
        { slug: "lineage-item", kind: "page", cadence: "template", templateGroup: "Structured", title: "Lineage", pillLabel: "Lin", description: "d" },
        "// portrait v1\n#let render(prof, f) = {}\n",
        "seed",
        "v1",
      );
      const linV2 = await upsertCraftedItemVersion(
        tmpCraft,
        { slug: "lineage-item", kind: "page", cadence: "template", templateGroup: "Structured", title: "Lineage", pillLabel: "Lin", description: "d" },
        { landscape: "// landscape v2\n#let render(prof, f) = {}\n" },
        "landscape refine",
        "v2",
        null,
        { orientation: "landscape", baseVersion: 1 },
      );
      expect(linV2.versions.at(-1)!.orientation).toBe("landscape");
      expect(linV2.versions.at(-1)!.sources).toEqual({ portrait: 1, landscape: 2 });
      const linV3 = await upsertCraftedItemVersion(
        tmpCraft,
        { slug: "lineage-item", kind: "page", cadence: "template", templateGroup: "Structured", title: "Lineage", pillLabel: "Lin", description: "d" },
        { portrait: "// portrait v3\n#let render(prof, f) = {}\n" },
        "portrait refine",
        "v3",
        null,
        { orientation: "portrait", baseVersion: 2 },
      );
      expect(linV3.versions.at(-1)!.sources).toEqual({ portrait: 3, landscape: 2 });
      // Untouched modules keep their content; switching to v2 restores portrait v1 + landscape v2
      expect(await readCraftedItemSource(tmpCraft, "lineage-item", undefined, "portrait")).toContain("portrait v3");
      expect(await readCraftedItemSource(tmpCraft, "lineage-item", undefined, "landscape")).toContain("landscape v2");
      const switched = await switchCraftedItemVersion(tmpCraft, "lineage-item", 2);
      expect(switched?.activeVersion).toBe(2);
      expect(await readCraftedItemSource(tmpCraft, "lineage-item", undefined, "portrait")).toContain("portrait v1");
      expect(await readCraftedItemSource(tmpCraft, "lineage-item", undefined, "landscape")).toContain("landscape v2");
      // Switching to the grandfathered v1 REMOVES the landscape module again
      await switchCraftedItemVersion(tmpCraft, "lineage-item", 1);
      expect(await readCraftedItemSource(tmpCraft, "lineage-item", undefined, "landscape")).toBeNull();
      expect(await readCraftedItemSource(tmpCraft, "lineage-item", undefined, "portrait")).toContain("portrait v1");
      // Versioned reads: landscape falls back to the portrait snapshot on legacy versions
      expect(await readCraftedItemSource(tmpCraft, "lineage-item", 1, "landscape")).toContain("portrait v1");

      await upsertCraftedItemVersion(
        tmpCraft,
        {
          slug: "budget-pulse",
          kind: "page",
          cadence: "monthly",
          title: "Budget Pulse",
          pillLabel: "Budget",
          description: "Monthly cashflow",
        },
        "#let render(prof, cfg, ctx) = {}\n",
        "monthly budget",
        "v1",
      );
      await upsertCraftedItemVersion(
        tmpCraft,
        {
          slug: "sprint-retro",
          kind: "page",
          cadence: "template",
          templateGroup: "Structured",
          title: "Sprint Retro",
          pillLabel: "Retro",
          description: "Keep/Drop/Try",
        },
        "#let render(prof, f) = {}\n",
        "retro template",
        "v1",
      );

      const manifest = await loadCraftedManifest(tmpCraft);
      const regTyp = generateCraftedRegistryTyp(manifest);
      expect(regTyp).toContain('#import "items/timeblock-week.typ" as c_timeblock_week');
      expect(regTyp).toContain('#import "items/budget-pulse.typ" as c_budget_pulse');
      expect(regTyp).toContain('#import "items/sprint-retro.typ" as c_sprint_retro');

      // L7 registry dispatch (SETUP.md section 7): landscape modules dispatch by full
      // page dimensions; absent landscape modules keep the unconditional portrait branch.
      const regLs = generateCraftedRegistryTyp(manifest, new Set(["timeblock-week", "sprint-retro"]));
      expect(regLs).toContain('#import "items/timeblock-week.landscape.typ" as ls_c_timeblock_week');
      expect(regLs).toContain('#import "items/sprint-retro.landscape.typ" as ls_c_sprint_retro');
      expect(regLs).toContain('if ctx.pw > ctx.ph { return ls_c_timeblock_week.render(prof, cfg, ctx) }; return c_timeblock_week.render(prof, cfg, ctx)');
      expect(regLs).toContain('if f.pw > f.ph { return ls_c_sprint_retro.render(prof, f) }; return c_sprint_retro.render(prof, f)');
      // budget-pulse has no landscape module: legacy unconditional dispatch, no ls_ import
      expect(regLs).not.toContain("ls_c_budget_pulse");
      expect(regLs).toContain('return c_budget_pulse.render(prof, cfg, ctx)');
      // Alias collision guard: a real slug ending in -landscape must never collide with a generated ls_ alias
      const regLegacy = generateCraftedRegistryTyp(manifest);
      expect(regLegacy).toContain('return c_timeblock_week.render(prof, cfg, ctx)');
      expect(regLegacy).not.toContain("ls_");

      // Validate config + breakdown with crafted context
      const liveCfg = normalizeConfig(Bun.YAML.parse(await readFile(path.join(SRC_REPO, "config", "2027.yaml"), "utf8")));
      liveCfg.options.enabled_templates = [];
      liveCfg.options.enabled_crafted_pages = [];
      const ctx = buildCraftedValidationContext(manifest);
      const baseTotal = computePageBreakdown(liveCfg, ctx).total;
      liveCfg.options.week_variant = "timeblock-week";
      liveCfg.options.enabled_crafted_pages = ["budget-pulse"];
      liveCfg.options.enabled_templates = ["sprint-retro"];
      const valid = validateConfig(liveCfg, ctx);
      expect(valid.ok).toBe(true);
      const bd = computePageBreakdown(liveCfg, ctx);
      expect(bd.crafted_pages).toBe(12);
      expect(bd.hub).toBe(1);
      expect(bd.templates_section).toBe(2);
      expect(bd.total).toBe(baseTotal + 12 + 1 + 2);

      // Delete cleanly
      const removed = await deleteCraftedItem(tmpCraft, "timeblock-week");
      expect(removed?.slug).toBe("timeblock-week");
      expect((await loadCraftedManifest(tmpCraft)).items.some((x) => x.slug === "timeblock-week")).toBe(false);
    } finally {
      await rm(tmpCraft, { recursive: true, force: true });
    }
  });

  test("strictly gates crafting endpoints to LLM mode (403 when --enable-llm is off)", async () => {
    const tmpOff = await mkdtemp(path.join(os.tmpdir(), "diary-craft-off-"));
    const offApp = createApp(SRC_REPO, { dataDir: tmpOff, llmEnabled: false });
    try {
      const res = await offApp.handleRequest(
        new Request("http://127.0.0.1/api/crafted/craft", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "alternative",
            slot: "week",
            slug: "blocked-week",
            title: "Blocked Week",
            prompt: "Should be rejected when LLM is off",
          }),
        }),
      );
      expect(res.status).toBe(403);
      const data = (await res.json()) as any;
      expect(data.error).toContain("--enable-llm");
    } finally {
      await rm(tmpOff, { recursive: true, force: true });
    }
  });

  test("embedded LLM crafts Week alternative + Monthly companion, refines, verifies adaptive nav & safe zones, and prunes on delete", async () => {
    const userHome = await mkdtemp(path.join(os.tmpdir(), "diary-craft-e2e-"));
    let mockToolQueue: Array<{ path: string; content: string }> = [];
    let gwCalls = 0;

    // Mock Direct AI Gateway server returning tool_calls to write the exact crafted Typst file
    const mockGw = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(req) {
        if (new URL(req.url).pathname === "/v1/chat/completions") {
          const body = (await req.json()) as any;
          gwCalls += 1;
          const hasToolMsg = Array.isArray(body.messages) && body.messages.some((m: any) => m.role === "tool");
          if (mockToolQueue.length > 0) {
            const payload = mockToolQueue.shift()!;
            return new Response(
              JSON.stringify({
                choices: [
                  {
                    finish_reason: "tool_calls",
                    message: {
                      role: "assistant",
                      content: null,
                      tool_calls: [
                        {
                          id: `call_${gwCalls}`,
                          type: "function",
                          function: {
                            name: "write_file",
                            arguments: JSON.stringify(payload),
                          },
                        },
                      ],
                    },
                  },
                ],
              }),
              { headers: { "Content-Type": "application/json" } },
            );
          }
          void hasToolMsg;
          return new Response(
            JSON.stringify({
              choices: [
                {
                  finish_reason: "stop",
                  message: { role: "assistant", content: "Crafted clean Typst layout matching planner aesthetics." },
                },
              ],
            }),
            { headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response("not found", { status: 404 });
      },
    });

    process.env.TEST_CRAFT_GW_KEY = "test-craft-key";
    const app = createApp(SRC_REPO, {
      dataDir: userHome,
      llmEnabled: true,
      llm: {
        mode: "gateway",
        model: "openai/gpt-5.4",
        thinking: "low",
        gatewayUrl: `http://127.0.0.1:${mockGw.port}/v1`,
        apiKeyEnv: "TEST_CRAFT_GW_KEY",
        timeoutMs: 60_000,
      },
    });
    const srv = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: app.handleRequest });
    const u = `http://127.0.0.1:${srv.port}`;

    const readSseDone = async (runId: string): Promise<any> => {
      const res = await fetch(`${u}/api/runs/${runId}/events`);
      expect(res.status).toBe(200);
      const text = await res.text();
      const events = text
        .split("\n\n")
        .filter((b) => b.startsWith("data:"))
        .map((b) => JSON.parse(b.replace(/^data:\s*/, "")));
      const terminal = events.find((e) => e.type === "done" || e.type === "error");
      expect(terminal?.type).toBe("done");
      return terminal.payload;
    };

    try {
      // 1. Craft a Week Layout Alternative via embedded LLM (L7: BOTH orientation modules)
      const tbWeekBody = (label: string) =>
        [
          '#import "../../lib/components.typ": p-pt, p-col, sans, mono, hrule, section-label, lined-block, dot-notes-block',
          `// ${label} module`,
          "#let render(prof, cfg, ctx) = {",
          `  lined-block(prof, ctx.ml, ctx.body_top, ctx.body_w, label-text: "Weekly Timeblocks (v1)", lines: 5, spacing: 20pt)`,
          '  dot-notes-block(prof, ctx.ml, ctx.body_top + 135pt, ctx.body_w, ctx.body_h - 140pt, label-text: "Weekly Focus Grid")',
          "}",
          "",
        ].join("\n");
      mockToolQueue = [
        { path: "crafted/items/timeblock-week.typ", content: tbWeekBody("portrait") },
        { path: "crafted/items/timeblock-week.landscape.typ", content: tbWeekBody("landscape") },
      ];
      const craftWkRes = await fetch(`${u}/api/crafted/craft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "alternative",
          slot: "week",
          slug: "timeblock-week",
          title: "Timeblock Week",
          description: "Weekly focus timeblocks",
          prompt: "Design a weekly timeblock layout with focus grid",
          profile: "rmpro",
        }),
      });
      expect(craftWkRes.status).toBe(202);
      const craftWkStart = (await craftWkRes.json()) as any;
      const craftWkDone = await readSseDone(craftWkStart.runId);
      expect(craftWkDone.item.slug).toBe("timeblock-week");
      expect(craftWkDone.item.activeVersion).toBe(1);
      expect(craftWkDone.config.options.week_variant).toBe("timeblock-week");
      expect(craftWkDone.afterPreviewUrl).toContain("/api/previews/crafted-timeblock-week-v1.png");

      // 2. Refine Week alternative (v1 -> v2, portrait module only) and verify Before/After previews + version rollback
      mockToolQueue = [
        {
          path: "crafted/items/timeblock-week.typ",
          content: [
            '#import "../../lib/components.typ": p-pt, p-col, sans, mono, hrule, section-label, lined-block, dot-notes-block',
            "#let render(prof, cfg, ctx) = {",
            '  lined-block(prof, ctx.ml, ctx.body_top, ctx.body_w, label-text: "Weekly Timeblocks (v2)", lines: 6, spacing: 19pt)',
            '  dot-notes-block(prof, ctx.ml, ctx.body_top + 150pt, ctx.body_w, ctx.body_h - 155pt, label-text: "Deep Work Notes")',
            "}",
            "",
          ].join("\n"),
        },
      ];
      const refRes = await fetch(`${u}/api/crafted/timeblock-week/refine`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "Add a 6th timeblock line", profile: "rmpro" }),
      });
      expect(refRes.status).toBe(202);
      const refDone = await readSseDone(((await refRes.json()) as any).runId);
      expect(refDone.item.activeVersion).toBe(2);
      expect(refDone.beforePreviewUrl).toContain("-before.png");
      expect(refDone.afterPreviewUrl).toContain("-v2.png");

      // Rollback v2 -> v1 via API
      const swRes = await fetch(`${u}/api/crafted/timeblock-week/version`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: 1 }),
      });
      expect(swRes.status).toBe(200);
      expect(((await swRes.json()) as any).item.activeVersion).toBe(1);

      // 3. Craft a Monthly Companion Page (L7: BOTH orientation modules)
      //    + seed extra Yearly/Diary/Weekly/Template pages to stress adaptive nav & hub!
      const budgetBody = (label: string) =>
        [
          '#import "../../lib/components.typ": lined-block, dot-notes-block',
          `// ${label} module`,
          "#let render(prof, cfg, ctx) = {",
          '  lined-block(prof, ctx.ml, ctx.body_top, ctx.body_w, label-text: "Monthly Budget Check-In", lines: 6, spacing: 20pt)',
          '  dot-notes-block(prof, ctx.ml, ctx.body_top + 155pt, ctx.body_w, ctx.body_h - 160pt, label-text: "Notes & Adjustments")',
          "}",
          "",
        ].join("\n");
      mockToolQueue = [
        { path: "crafted/items/budget-pulse.typ", content: budgetBody("portrait") },
        { path: "crafted/items/budget-pulse.landscape.typ", content: budgetBody("landscape") },
      ];
      const craftMoRes = await fetch(`${u}/api/crafted/craft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "page",
          cadence: "monthly",
          slug: "budget-pulse",
          title: "Budget Pulse",
          pillLabel: "Budget",
          description: "Monthly cashflow tracker",
          prompt: "Monthly budget lines and notes",
          profile: "rmpro",
        }),
      });
      expect(craftMoRes.status).toBe(202);
      const craftMoDone = await readSseDone(((await craftMoRes.json()) as any).runId);
      expect(craftMoDone.config.options.enabled_crafted_pages).toContain("budget-pulse");

      // Seed 4 additional crafted pages (2 yearly + 1 diary + 1 weekly) + 1 crafted template to trigger Year/Month pill overflow -> +N Hub!
      const craftedDir = path.join(userHome, "crafted");
      const simpleBody = '#import "../../lib/components.typ": dot-notes-block\n#let render(prof, cfg, ctx) = { dot-notes-block(prof, ctx.ml, ctx.body_top, ctx.body_w, ctx.body_h, label-text: ctx.title) }\n';
      for (const extra of [
        { slug: "annual-okrs", cadence: "yearly" as const, title: "Annual OKRs", pillLabel: "OKRs" },
        { slug: "health-compass", cadence: "yearly" as const, title: "Health Compass", pillLabel: "Health" },
        { slug: "meeting-hub", cadence: "diary" as const, title: "Meeting Hub", pillLabel: "Meetings" },
        { slug: "weekly-review", cadence: "weekly" as const, title: "Weekly Review", pillLabel: "WkRev" },
      ]) {
        await upsertCraftedItemVersion(
          craftedDir,
          { slug: extra.slug, kind: "page", cadence: extra.cadence, title: extra.title, pillLabel: extra.pillLabel, description: extra.title },
          simpleBody,
          "seed",
          "v1",
        );
      }
      await upsertCraftedItemVersion(
        craftedDir,
        { slug: "retro-board", kind: "page", cadence: "template", templateGroup: "Structured", title: "Retro Board", pillLabel: "Retro", description: "Sprint retro" },
        '#import "../../lib/components.typ": dot-notes-block\n#let render(prof, f) = { dot-notes-block(prof, f.ml, f.top, f.w, f.h, label-text: "Retro Board") }\n',
        "seed",
        "v1",
      );

      // Enable all of them in config and compile a dual-profile Sampler PDF (checks manta == rmpro parity!)
      const stRes = await fetch(`${u}/api/state`);
      const stData = (await stRes.json()) as any;
      stData.config.options.enabled_crafted_pages = ["budget-pulse", "annual-okrs", "health-compass", "meeting-hub", "weekly-review"];
      stData.config.options.enabled_templates = ["meeting-notes", "retro-board"];
      const putCfg = await fetch(`${u}/api/config`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(stData.config),
      });
      expect(putCfg.status).toBe(200);

      // Render Hub, Year (overflowing to +N Hub), Month (overflowing with Budget), Week (with WkRev strip), Section TOC, and Crafted Template!
      for (const pageType of ["hub", "year", "month-jan", "week", "sec-toc:notes", "crafted:budget-pulse", "crafted:weekly-review", "tpl:retro-board", "tpl-bare:retro-board"]) {
        const pRes = await fetch(`${u}/api/preview`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ profile: "rmpro", pageType }),
        });
        expect(pRes.status).toBe(200);
        const bytes = new Uint8Array(await pRes.arrayBuffer());
        expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([0x89, 0x50, 0x4e, 0x47]);
      }

      // Landscape preview (SETUP.md section 7): invalid orientation rejected, landscape renders 614.4 x 460.8 pt
      const invalidOrientation = await fetch(`${u}/api/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: "rmpro", pageType: "tpl:kanban", orientation: "both" }),
      });
      expect(invalidOrientation.status).toBe(400);

      const lRes = await fetch(`${u}/api/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: "rmpro", pageType: "tpl:kanban", orientation: "landscape" }),
      });
      expect(lRes.status).toBe(200);
      const lBytes = new Uint8Array(await lRes.arrayBuffer());
      expect([lBytes[0], lBytes[1], lBytes[2], lBytes[3]]).toEqual([0x89, 0x50, 0x4e, 0x47]);
      const ldv = new DataView(lBytes.buffer, lBytes.byteOffset, lBytes.byteLength);
      expect(ldv.getUint32(16, false)).toBe(1195); // 614.4 pt at 140 dpi
      expect(ldv.getUint32(20, false)).toBe(896); // 460.8 pt at 140 dpi

      // Build dual-profile sampler and run scripts/verify_pdf.py safe-zone & tap-target audit!
      const bRes = await fetch(`${u}/api/build`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "sampler", profiles: ["manta", "rmpro"] }),
      });
      expect(bRes.status).toBe(200);
      const bData = (await bRes.json()) as any;
      expect(bData.build.parityOk).toBe(true);

      // Run verify_pdf.py on the built sampler PDFs to prove EVERY adaptive pill & Hub link passes >= 7 mm tap-target + safe-zone geometry!
      const bDir = path.join(userHome, "builds", bData.build.id);
      const verifyDir = path.join(userHome, "verify-sampler");
      await mkdir(verifyDir, { recursive: true });
      const mantaPdf = bData.build.artifacts.find((a: any) => a.kind === "pdf" && a.filename.includes("manta"));
      const rmproPdf = bData.build.artifacts.find((a: any) => a.kind === "pdf" && a.filename.includes("rmpro"));
      expect(mantaPdf).toBeTruthy();
      expect(rmproPdf).toBeTruthy();
      await cp(path.join(bDir, mantaPdf.filename), path.join(verifyDir, "planner-2027-manta.pdf"));
      await cp(path.join(bDir, rmproPdf.filename), path.join(verifyDir, "planner-2027-rmpro.pdf"));
      await cp(path.join(bDir, "manifest.json"), path.join(verifyDir, "manifest-manta.json"));
      await cp(path.join(bDir, "manifest.json"), path.join(verifyDir, "manifest-rmpro.json"));
      const vProc = Bun.spawnSync(["python3", path.join(SRC_REPO, "scripts", "verify_pdf.py"), verifyDir], {
        stdout: "pipe",
        stderr: "pipe",
      });
      if (vProc.exitCode !== 0) {
        throw new Error(`verify_pdf.py failed:\n${new TextDecoder().decode(vProc.stdout)}\n${new TextDecoder().decode(vProc.stderr)}`);
      }
      expect(vProc.exitCode).toBe(0);

      // 4. Delete timeblock-week -> automatically prunes options.week_variant back to "classic"
      const delRes = await fetch(`${u}/api/crafted/timeblock-week`, { method: "DELETE" });
      expect(delRes.status).toBe(200);
      const delData = (await delRes.json()) as any;
      expect(delData.config.options.week_variant).toBe("classic");
      expect(delData.items.some((x: any) => x.slug === "timeblock-week")).toBe(false);
    } finally {
      srv.stop(true);
      mockGw.stop(true);
      delete process.env.TEST_CRAFT_GW_KEY;
      await rm(userHome, { recursive: true, force: true });
    }
  }, 60_000);

  test("upgrade compatibility: stale pre-v0.1.3 private overrides of lib/components.typ and lib/nav.typ still compile cleanly", async () => {
    const userHome = await mkdtemp(path.join(os.tmpdir(), "diary-upgrade-compat-"));
    try {
      // Simulate a user upgrading from v0.1.0/v0.1.1 with stale overrides missing adaptive-pill-bar & lbl-hub/lbl-crafted-*
      const libOvDir = path.join(userHome, "templates", "lib");
      await mkdir(libOvDir, { recursive: true });
      const origComp = await readFile(path.join(SRC_REPO, "lib", "components.typ"), "utf8");
      const staleComp = origComp.replace(/\/\/ Estimate rendered width[\s\S]*?(?=\/\/ Habit tracker)/, "");
      expect(staleComp).not.toContain("adaptive-pill-bar");
      await writeFile(path.join(libOvDir, "components.typ"), staleComp, "utf8");

      const origNav = await readFile(path.join(SRC_REPO, "lib", "nav.typ"), "utf8");
      const staleNav = origNav
        .split("\n")
        .filter((l) => !/lbl-hub|lbl-crafted-|lbl-templates-index-page/.test(l))
        .join("\n");
      expect(staleNav).not.toContain("lbl-hub");
      await writeFile(path.join(libOvDir, "nav.typ"), staleNav, "utf8");

      const app = createApp(SRC_REPO, { dataDir: userHome, llmEnabled: false });
      for (const pageType of ["day-weekday", "year", "month-jan", "week", "sec-toc:notes", "templates-index", "hub"]) {
        const res = await app.handleRequest(
          new Request("http://127.0.0.1/api/preview", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ profile: "rmpro", pageType }),
          }),
        );
        if (res.status !== 200) {
          throw new Error(`Stale override failed for ${pageType}: ${res.status} ${await res.text()}`);
        }
        const bytes = new Uint8Array(await res.arrayBuffer());
        expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([0x89, 0x50, 0x4e, 0x47]);
      }
    } finally {
      await rm(userHome, { recursive: true, force: true });
    }
  }, 30_000);

  test("diff-utils computes accurate unified .typ diffs and stats", () => {
    expect(computeUnifiedDiff("pages/week.typ", "a\nb\n", "a\nb\n")).toBeNull();
    const d = computeUnifiedDiff("pages/week.typ", "line1\nold\nline3\n", "line1\nnewA\nnewB\nline3\n");
    expect(d).not.toBeNull();
    expect(d!.added).toBe(2);
    expect(d!.removed).toBe(1);
    expect(d!.unifiedDiff).toContain("--- a/pages/week.typ");
    expect(d!.unifiedDiff).toContain("+++ b/pages/week.typ");
    expect(d!.unifiedDiff).toContain("-old");
    expect(d!.unifiedDiff).toContain("+newA");
    expect(d!.unifiedDiff).toContain("+newB");
    expect(formatDiffStat([d!])).toContain("pages/week.typ (+2 -1)");
  });

  test("separated user-home mode runs plain-text LLM requests, persists crafted-file annotation edits, serves Change .typ diffs, and reverts cleanly", async () => {
    const userHome = await mkdtemp(path.join(os.tmpdir(), "diary-sep-llm-diff-"));
    let mockWrite = { path: "", content: "" };
    let lastUserPrompt = "";
    let gwCall = 0;

    const mockGw = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(req) {
        if (new URL(req.url).pathname === "/v1/chat/completions") {
          const body = (await req.json()) as any;
          gwCall += 1;
          const userMsg = (body.messages || []).find((m: any) => m.role === "user");
          if (userMsg?.content) lastUserPrompt = String(userMsg.content);
          const hasTool = (body.messages || []).some((m: any) => m.role === "tool");
          if (!hasTool) {
            return new Response(
              JSON.stringify({
                choices: [
                  {
                    finish_reason: "tool_calls",
                    message: {
                      role: "assistant",
                      content: null,
                      tool_calls: [
                        {
                          id: `tc_${gwCall}`,
                          type: "function",
                          function: { name: "write_file", arguments: JSON.stringify(mockWrite) },
                        },
                      ],
                    },
                  },
                ],
              }),
              { headers: { "Content-Type": "application/json" } },
            );
          }
          return new Response(
            JSON.stringify({
              choices: [
                { finish_reason: "stop", message: { role: "assistant", content: "Applied Typst update." } },
              ],
            }),
            { headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response("not found", { status: 404 });
      },
    });

    process.env.TEST_SEP_DIFF_KEY = "test-sep-key";
    const app = createApp(SRC_REPO, {
      dataDir: userHome,
      llmEnabled: true,
      llm: {
        mode: "gateway",
        model: "openai/gpt-5.4",
        thinking: "low",
        gatewayUrl: `http://127.0.0.1:${mockGw.port}/v1`,
        apiKeyEnv: "TEST_SEP_DIFF_KEY",
        timeoutMs: 60_000,
      },
    });
    const srv = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: app.handleRequest });
    const u = `http://127.0.0.1:${srv.port}`;

    const waitSse = async (runId: string) => {
      const res = await fetch(`${u}/api/runs/${runId}/events`);
      expect(res.status).toBe(200);
      const text = await res.text();
      const events = text
        .split("\n\n")
        .filter((b) => b.startsWith("data:"))
        .map((b) => JSON.parse(b.replace(/^data:\s*/, "")));
      const term = events.find((e) => e.type === "done" || e.type === "error");
      expect(term?.type).toBe("done");
      return term.payload;
    };

    try {
      // 1. Plain-text (NON-annotation) LLM request in separated user-home mode (no --data-dir .)
      const origWeekTyp = await readFile(path.join(SRC_REPO, "pages", "week.typ"), "utf8");
      mockWrite = {
        path: "pages/week.typ",
        content: `// plain-text-llm-marker\n${origWeekTyp}`,
      };
      const createRes = await fetch(`${u}/api/requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "change",
          targetPage: "week",
          profile: "rmpro",
          title: "Add comment marker to week",
          prompt: "Add a clean comment marker at the top of pages/week.typ",
        }),
      });
      expect(createRes.status).toBe(201);
      const reqId = ((await createRes.json()) as any).request.id;

      const runRes = await fetch(`${u}/api/requests/${reqId}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ followupPrompt: "" }),
      });
      expect(runRes.status).toBe(202);
      const donePayload = await waitSse(((await runRes.json()) as any).runId);
      expect(donePayload.request.status).toBe("preview_ready");

      // Change (.typ diff) endpoint returns real unified diff
      const diffRes = await fetch(`${u}/api/requests/${reqId}/diff`);
      expect(diffRes.status).toBe(200);
      const diffData = (await diffRes.json()) as any;
      expect(diffData.files.length).toBe(1);
      expect(diffData.files[0].path).toBe("pages/week.typ");
      expect(diffData.files[0].unifiedDiff).toContain("+// plain-text-llm-marker");

      // Revert cleanly rolls back private template version to Default (v0)
      const revRes = await fetch(`${u}/api/requests/${reqId}/revert`, { method: "POST" });
      expect(revRes.status).toBe(200);
      const revData = (await revRes.json()) as any;
      expect(revData.restoredFiles).toEqual(["pages/week.typ (default)"]);

      // 2. Annotation LLM request targeting active crafted Week alternative ('compactschedule')
      const craftedDir = path.join(userHome, "crafted");
      const v1Body = [
        '#import "../../lib/components.typ": lined-block, dot-notes-block',
        "#let render(prof, cfg, ctx) = {",
        '  lined-block(prof, ctx.ml, ctx.body_top, ctx.body_w, label-text: "Sat / Sun Split v1", lines: 3, spacing: 20pt)',
        '  dot-notes-block(prof, ctx.ml, ctx.body_top + 100pt, ctx.body_w, ctx.body_h - 105pt, label-text: "Next Week")',
        "}",
        "",
      ].join("\n");
      const v2Body = v1Body.replace("Sat / Sun Split v1", "Sat & Sun Combined Header v2");
      await upsertCraftedItemVersion(
        craftedDir,
        { slug: "compactschedule", kind: "alternative", slot: "week", title: "compactSchedule", pillLabel: "Compact", description: "Compact week" },
        v1Body,
        "initial",
        "v1",
      );

      // Activate compactschedule as active week_variant
      const st = (await (await fetch(`${u}/api/state`)).json()) as any;
      st.config.options.week_variant = "compactschedule";
      expect((await fetch(`${u}/api/config`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(st.config) })).status).toBe(200);

      // Save a graphical annotation on pageType="week" (which renders compactschedule!)
      const annSave = await fetch(`${u}/api/annotations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session: {
            version: 1,
            pageType: "week",
            profile: "rmpro",
            pageW_pt: 460.8,
            pageH_pt: 614.4,
            annotations: [
              { id: "box-1", tool: "box", rect_pt: { x: 230, y: 390, w: 200, h: 90 }, color: "#d0021b", comment: "Combine Sat/Sun in header only" },
            ],
          },
        }),
      });
      expect(annSave.status).toBe(201);
      const annReqId = ((await annSave.json()) as any).request.id;

      mockWrite = { path: "crafted/items/compactschedule.typ", content: v2Body };
      const annRun = await fetch(`${u}/api/requests/${annReqId}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ followupPrompt: "" }),
      });
      expect(annRun.status).toBe(202);
      const annDone = await waitSse(((await annRun.json()) as any).runId);
      expect(annDone.request.status).toBe("preview_ready");
      // Prompt explicitly guided the LLM to crafted/items/compactschedule.typ!
      expect(lastUserPrompt).toContain("crafted/items/compactschedule.typ");

      // Crafted item bumped cleanly to v2 and persisted across overlay cleanup!
      const craftedList = ((await (await fetch(`${u}/api/crafted`)).json()) as any).items;
      const cs = craftedList.find((x: any) => x.slug === "compactschedule");
      expect(cs.activeVersion).toBe(2);

      // Both /api/requests/:id/diff and /api/crafted/:slug/diff return exact unified .typ diff!
      const annDiff = (await (await fetch(`${u}/api/requests/${annReqId}/diff`)).json()) as any;
      expect(annDiff.files[0].path).toBe("crafted/items/compactschedule.typ");
      expect(annDiff.files[0].unifiedDiff).toContain("-  lined-block(prof, ctx.ml, ctx.body_top, ctx.body_w, label-text: \"Sat / Sun Split v1\"");
      expect(annDiff.files[0].unifiedDiff).toContain("+  lined-block(prof, ctx.ml, ctx.body_top, ctx.body_w, label-text: \"Sat & Sun Combined Header v2\"");

      const craftDiff = (await (await fetch(`${u}/api/crafted/compactschedule/diff?version=2`)).json()) as any;
      expect(craftDiff.files[0].unifiedDiff).toContain("+  lined-block(prof, ctx.ml, ctx.body_top, ctx.body_w, label-text: \"Sat & Sun Combined Header v2\"");

      // Revert cleanly rolls compactschedule back from v2 -> v1!
      const annRev = await fetch(`${u}/api/requests/${annReqId}/revert`, { method: "POST" });
      expect(annRev.status).toBe(200);
      expect(((await annRev.json()) as any).restoredFiles).toEqual(["crafted/items/compactschedule.typ (v1)"]);
      const csAfter = ((await (await fetch(`${u}/api/crafted`)).json()) as any).items.find((x: any) => x.slug === "compactschedule");
      expect(csAfter.activeVersion).toBe(1);
    } finally {
      srv.stop(true);
      mockGw.stop(true);
      delete process.env.TEST_SEP_DIFF_KEY;
      await rm(userHome, { recursive: true, force: true });
    }
  }, 60_000);

  test("unified flexible sections[], reactive header (<...>), compact-24/notes-12/crafted TOC variants, parity, and verify_pdf safe-zone audit", async () => {
    const userHome = await mkdtemp(path.join(os.tmpdir(), "diary-unified-sec-"));
    const app = createApp(SRC_REPO, { dataDir: userHome, llmEnabled: false });
    try {
      // Seed a crafted TOC layout alternative ("slot: toc")
      await upsertCraftedItemVersion(
        path.join(userHome, "crafted"),
        { slug: "minimal-toc", kind: "alternative", slot: "toc", title: "Minimal TOC", pillLabel: "MinTOC", description: "Crafted TOC layout" },
        '#import "../../lib/components.typ": dot-notes-block\n#let render(prof, cfg, ctx) = { dot-notes-block(prof, ctx.ml, ctx.body_top, ctx.body_w, ctx.body_h, label-text: ctx.title) }\n',
        "craft minimal toc",
        "v1",
      );

      const st = (await (await app.handleRequest(new Request("http://127.0.0.1/api/state"))).json()) as any;
      const cfg = structuredClone(st.config);

      // 6 sections total: 5 marked show_in_header=true (4 fit + 1 spills!) + 1 unpinned -> 2 in Others (<...>)!
      // Includes notes-12 pagination (15 copies -> 2 TOC pages!), compact-24, and crafted minimal-toc!
      cfg.sections_nav = { overflow_label: "...", others_toc_variant: "notes-12" };
      cfg.sections = [
        { slug: "projects", title: "Projects", short_label: "", show_in_header: true, toc_variant: "compact-24", enabled: true, copies: 4, titles: ["Alpha", "Beta"], pages: [{ template: "project-overview", copies: 1 }, { template: "paper-dotted", copies: 1 }] },
        { slug: "areas", title: "Areas", short_label: "", show_in_header: true, toc_variant: "notes-12", enabled: true, copies: 15, titles: ["Work", "Health"], pages: [{ template: "area-overview", copies: 1 }] },
        { slug: "notes", title: "Notes", short_label: "", show_in_header: true, toc_variant: "compact-24", enabled: true, copies: 6, titles: [], pages: [{ template: "paper-dotted", copies: 1 }] },
        { slug: "sprint", title: "Sprint", short_label: "", show_in_header: true, toc_variant: "minimal-toc", enabled: true, copies: 2, titles: [], pages: [{ template: "kanban", copies: 1 }, { template: "paper-dotted", copies: 1 }] },
        { slug: "spilled", title: "Spilled", short_label: "", show_in_header: true, toc_variant: "compact-24", enabled: true, copies: 2, titles: [], pages: [{ template: "paper-lined", copies: 1 }] },
        { slug: "slidedeck", title: "Slide Deck", short_label: "", show_in_header: false, toc_variant: "notes-12", enabled: true, copies: 3, titles: ["Keynote"], pages: [{ template: "paper-lined", copies: 1 }, { template: "paper-storybook-dotted", copies: 2 }, { template: "paper-slides-dotted", copies: 1 }] },
      ];

      const putRes = await app.handleRequest(
        new Request("http://127.0.0.1/api/config", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cfg),
        }),
      );
      expect(putRes.status).toBe(200);
      const putData = (await putRes.json()) as any;
      expect(putData.breakdown.others_toc).toBe(1);
      // projects: 1+8=9, areas: 2+15=17 (15 copies on notes-12 = 2 TOC pages!), notes: 1+6=7, sprint: 1+4=5, spilled: 1+2=3, slidedeck: 1+12=13 -> 54
      expect(putData.breakdown.sections).toBe(54);

      for (const pageType of [
        "sections-others",
        "sec-toc:projects",
        "sec-toc:areas:1",
        "sec-toc:areas:2",
        "sec-toc:sprint",
        "sec-page:slidedeck:2",
        "sec-page:slidedeck:4",
        "toc-alt:minimal-toc",
      ]) {
        const pRes = await app.handleRequest(
          new Request("http://127.0.0.1/api/preview", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ profile: "rmpro", pageType }),
          }),
        );
        if (pRes.status !== 200) throw new Error(`Preview failed for ${pageType}: ${await pRes.text()}`);
        const bytes = new Uint8Array(await pRes.arrayBuffer());
        expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([0x89, 0x50, 0x4e, 0x47]);
      }

      // Build dual-profile sampler and run verify_pdf.py to audit EVERY reactive header tab & TOC badge!
      const bRes = await app.handleRequest(
        new Request("http://127.0.0.1/api/build", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "sampler", profiles: ["manta", "rmpro"] }),
        }),
      );
      expect(bRes.status).toBe(200);
      const bData = (await bRes.json()) as any;
      expect(bData.build.parityOk).toBe(true);

      const bDir = path.join(userHome, "builds", bData.build.id);
      const verifyDir = path.join(userHome, "verify-unified");
      await mkdir(verifyDir, { recursive: true });
      const mPdf = bData.build.artifacts.find((a: any) => a.kind === "pdf" && a.filename.includes("manta"));
      const rPdf = bData.build.artifacts.find((a: any) => a.kind === "pdf" && a.filename.includes("rmpro"));
      await cp(path.join(bDir, mPdf.filename), path.join(verifyDir, "planner-2027-manta.pdf"));
      await cp(path.join(bDir, rPdf.filename), path.join(verifyDir, "planner-2027-rmpro.pdf"));
      await cp(path.join(bDir, "manifest.json"), path.join(verifyDir, "manifest-manta.json"));
      await cp(path.join(bDir, "manifest.json"), path.join(verifyDir, "manifest-rmpro.json"));
      const vProc = Bun.spawnSync(["python3", path.join(SRC_REPO, "scripts", "verify_pdf.py"), verifyDir], {
        stdout: "pipe",
        stderr: "pipe",
      });
      if (vProc.exitCode !== 0) {
        throw new Error(`verify_pdf.py failed:\n${new TextDecoder().decode(vProc.stdout)}\n${new TextDecoder().decode(vProc.stderr)}`);
      }
      expect(vProc.exitCode).toBe(0);
    } finally {
      await rm(userHome, { recursive: true, force: true });
    }
  }, 60_000);

  test("portable ZIP customization export & import: selective export with/without config, conflict policies, cross-home Typst preview, and CLI", async () => {
    // 1. Pure ZIP round-trip & zip-slip guard
    const rawZip = createZipArchive([
      { name: "a.txt", data: "hello diary" },
      { name: "nested/b.typ", data: "// typst content\n".repeat(40) },
    ]);
    const unpacked = readZipArchive(rawZip);
    expect(new TextDecoder().decode(unpacked.get("a.txt")!)).toBe("hello diary");
    expect(new TextDecoder().decode(unpacked.get("nested/b.typ")!)).toContain("// typst content");
    expect(() => createZipArchive([{ name: "../escape.txt", data: "bad" }])).toThrow();

    const homeA = await mkdtemp(path.join(os.tmpdir(), "diary-exp-src-"));
    const homeB = await mkdtemp(path.join(os.tmpdir(), "diary-exp-dst-"));
    const appA = createApp(SRC_REPO, { dataDir: homeA, llmEnabled: false });
    const appB = createApp(SRC_REPO, { dataDir: homeB, llmEnabled: false });

    try {
      // Seed Home A with 2 crafted items, 1 template override, 1 custom profile, and active config referencing them
      const craftedDirA = path.join(homeA, "crafted");
      const wkSrc = '#import "../../lib/components.typ": dot-notes-block\n#let render(prof, cfg, ctx) = { dot-notes-block(prof, ctx.ml, ctx.body_top, ctx.body_w, ctx.body_h, label-text: "Exported Week") }\n';
      const tplSrc = '#import "../../lib/components.typ": dot-notes-block\n#let render(prof, f) = { dot-notes-block(prof, f.ml, f.top, f.w, f.h, label-text: "Exported Retro") }\n';
      await upsertCraftedItemVersion(
        craftedDirA,
        { slug: "compact-wk", kind: "alternative", slot: "week", title: "Compact Week", pillLabel: "CompWk", description: "Compact exported week" },
        wkSrc,
        "p",
        "v1",
      );
      // L7 (SETUP.md section 7): seed a per-orientation item (portrait + landscape modules)
      const dualSrc = (label: string) => `#let render(prof, cfg, ctx) = { /* ${label} */ }\n`;
      await upsertCraftedItemVersion(
        craftedDirA,
        { slug: "dual-item", kind: "page", cadence: "diary", title: "Dual Item", pillLabel: "Dual", description: "Both orientations" },
        { portrait: dualSrc("portrait"), landscape: dualSrc("landscape") },
        "p",
        "v1",
        null,
        { orientation: "both", baseVersion: null },
      );
      await upsertCraftedItemVersion(
        craftedDirA,
        { slug: "retro-tpl", kind: "page", cadence: "template", templateGroup: "Structured", title: "Retro Board", pillLabel: "Retro", description: "Retro template" },
        tplSrc,
        "p",
        "v1",
      );

      // Private template override in Home A
      const { saveTemplateVersion, switchTemplateVersion } = await import("./template-versions.ts");
      const pathsA = resolveDataHomePaths(SRC_REPO, homeA);
      const origMonth = await readFile(path.join(SRC_REPO, "pages", "month.typ"), "utf8");
      await saveTemplateVersion(pathsA, "pages/month.typ", `// exported-override\n${origMonth}`, "req-exp", null, "Custom month tweak");
      await switchTemplateVersion(pathsA, "pages/month.typ", 1);

      // Custom profile in Home A
      const profRes = await appA.handleRequest(
        new Request("http://127.0.0.1/api/profiles", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "boox-air", device: "Boox Note Air", fromProfile: "manta" }),
        }),
      );
      expect(profRes.status).toBe(201);

      // Update Home A active config to use compact-wk + retro-tpl
      const stA = (await (await appA.handleRequest(new Request("http://127.0.0.1/api/state"))).json()) as any;
      stA.config.options.week_variant = "compact-wk";
      stA.config.options.enabled_templates = ["retro-tpl"];
      expect((await appA.handleRequest(new Request("http://127.0.0.1/api/config", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(stA.config) }))).status).toBe(200);

      // 2. Export WITHOUT config, selecting only 1 crafted item
      const expNoCfgRes = await appA.handleRequest(
        new Request("http://127.0.0.1/api/bundle/export", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            craftedSlugs: ["compact-wk"],
            templatePaths: [],
            profileNames: [],
            configNames: "none",
          }),
        }),
      );
      expect(expNoCfgRes.status).toBe(200);
      const noCfgBytes = new Uint8Array(await expNoCfgRes.arrayBuffer());
      const noCfgFiles = readZipArchive(noCfgBytes);
      expect(noCfgFiles.has("crafted/items/compact-wk.typ")).toBe(true);
      expect(noCfgFiles.has("crafted/items/retro-tpl.typ")).toBe(false);
      expect(noCfgFiles.has("configs/2027.yaml")).toBe(false);

      // 3. Export ALL customizations WITH current config + version history
      const expFullRes = await appA.handleRequest(
        new Request("http://127.0.0.1/api/bundle/export", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            craftedSlugs: "all",
            templatePaths: "all",
            profileNames: "all",
            configNames: "current",
            includeVersions: true,
          }),
        }),
      );
      expect(expFullRes.status).toBe(200);
      const fullBytes = new Uint8Array(await expFullRes.arrayBuffer());
      const fullB64 = Buffer.from(fullBytes).toString("base64");

      // 4. Inspect bundle against fresh Home B
      const inspRes = await appB.handleRequest(
        new Request("http://127.0.0.1/api/bundle/inspect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ zipBase64: fullB64 }),
        }),
      );
      expect(inspRes.status).toBe(200);
      const insp = (await inspRes.json()) as any;
      expect(insp.items.crafted).toHaveLength(3); // compact-wk + dual-item (L7 per-orientation) + retro-tpl
      expect(insp.items.crafted[0].conflict).toBe(false);
      expect(insp.items.templates).toHaveLength(1);
      expect(insp.items.profiles).toHaveLength(1);
      expect(insp.items.configs).toHaveLength(1);
      expect(insp.items.configs[0].conflict).toBe(true);
      expect(insp.items.configs[0].suggestedName).toBe("2027-imported");

      // 5. Import into Home B with conflictPolicy="version" (omitting activateConfig -> auto-activates imported config!)
      const impRes = await appB.handleRequest(
        new Request("http://127.0.0.1/api/bundle/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            zipBase64: fullB64,
            craftedSlugs: "all",
            templatePaths: "all",
            profileNames: "all",
            configNames: ["2027"],
            conflictPolicy: "version",
            configRename: { "2027": "2027-imported" },
          }),
        }),
      );
      expect(impRes.status).toBe(200);
      const impData = (await impRes.json()) as any;
      expect(impData.summary.activatedConfig).toBe("2027-imported");
      expect(impData.activeConfig).toBe("2027-imported");
      expect(impData.configNames).toContain("2027");
      expect(impData.configNames).toContain("2027-imported");
      expect(impData.config.options.week_variant).toBe("compact-wk");

      // L7 (SETUP.md section 7): the per-orientation item round-trips with BOTH modules
      const dualP = await readCraftedItemSource(path.join(homeB, "crafted"), "dual-item", undefined, "portrait");
      const dualL = await readCraftedItemSource(path.join(homeB, "crafted"), "dual-item", undefined, "landscape");
      expect(dualP).toContain("portrait");
      expect(dualL).toContain("landscape");
      const dualManifest = await loadCraftedManifest(path.join(homeB, "crafted"));
      const dualItem = dualManifest.items.find((i: any) => i.slug === "dual-item");
      expect(dualItem?.versions[0]?.orientation).toBe("both");
      expect(dualItem?.versions[0]?.sources).toEqual({ portrait: 1, landscape: 1 });

      // Render real Typst previews on Home B using the imported crafted items + imported custom profile!
      for (const pageType of ["week", "tpl:retro-tpl"]) {
        const pRes = await appB.handleRequest(
          new Request("http://127.0.0.1/api/preview", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ profile: "boox-air", pageType }),
          }),
        );
        expect(pRes.status).toBe(200);
        const png = new Uint8Array(await pRes.arrayBuffer());
        expect([png[0], png[1], png[2], png[3]]).toEqual([0x89, 0x50, 0x4e, 0x47]);
      }

      // 6. Re-import with conflictPolicy="skip" -> skips everything cleanly and does NOT re-activate skipped config
      const skipRes = await appB.handleRequest(
        new Request("http://127.0.0.1/api/bundle/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ zipBase64: fullB64, conflictPolicy: "skip" }),
        }),
      );
      expect(skipRes.status).toBe(200);
      const skipData = (await skipRes.json()) as any;
      expect(skipData.summary.skipped.length).toBeGreaterThanOrEqual(4);
      expect(skipData.summary.activatedConfig).toBeNull();

      // 7. Re-import with conflictPolicy="version" -> bumps crafted & template to v2 without losing v1!
      const verRes = await appB.handleRequest(
        new Request("http://127.0.0.1/api/bundle/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ zipBase64: fullB64, configNames: "none", conflictPolicy: "version" }),
        }),
      );
      expect(verRes.status).toBe(200);
      const verData = (await verRes.json()) as any;
      expect(verData.summary.versioned.some((s: string) => s.includes("compact-wk (v2)"))).toBe(true);
      expect(verData.summary.versioned.some((s: string) => s.includes("pages/month.typ (v2)"))).toBe(true);

      // 8. CLI export + import --dry-run round-trip
      const cliZip = path.join(homeA, "cli-out.zip");
      const cliExp = Bun.spawnSync(["bun", "run", path.join(SRC_REPO, "web", "cli.ts"), "export", "--data-dir", homeA, "--config", "current", "--out", cliZip], {
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(cliExp.exitCode).toBe(0);
      const cliDry = Bun.spawnSync(["bun", "run", path.join(SRC_REPO, "web", "cli.ts"), "import", cliZip, "--data-dir", homeB, "--dry-run"], {
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(cliDry.exitCode).toBe(0);
      expect(new TextDecoder().decode(cliDry.stdout)).toContain("compact-wk [CONFLICT]");
    } finally {
      await rm(homeA, { recursive: true, force: true });
      await rm(homeB, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("Hosted multi-user Docker mode (queue, waitlist, rate limit, preview cache, lockdown)", () => {
  test("CLI rejects --hosted + --enable-llm and parses hosted env/flags", () => {
    const conflict = parseStudioCliArgs(["--hosted", "--enable-llm"]);
    expect(conflict.ok).toBe(false);

    const parsed = parseStudioCliArgs(["--hosted", "--build-concurrency", "3", "--preview-concurrency", "6", "--queue-max", "25"]);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.config.hosted).toBe(true);
      expect(parsed.config.host).toBe("0.0.0.0");
      expect(parsed.config.llmEnabled).toBe(false);
      expect(parsed.config.hostedConfig.buildConcurrency).toBe(3);
      expect(parsed.config.hostedConfig.previewConcurrency).toBe(6);
      expect(parsed.config.hostedConfig.queueMax).toBe(25);
    }
  });

  test("BoundedBuildQueue tracks FIFO waitlist positions, live updates on cancel, per-client cap & queue-full 503", async () => {
    const q = new BoundedBuildQueue({ maxConcurrency: 1, maxQueueLength: 2, maxActivePerClient: 1 });
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((r) => { releaseFirst = r; });
    const posUpdates3: number[] = [];
    let cancelled2 = false;

    const e1 = q.enqueue({
      id: "j1",
      clientKey: "1.1.1.1",
      mode: "sampler",
      onQueueUpdate: () => {},
      execute: () => firstGate,
      onCancelQueued: () => {},
      onAbortActive: () => {},
    });
    expect(e1.ok && e1.status.position === 0).toBe(true);

    // Same IP rejected while active
    const dup = q.enqueue({
      id: "j1b",
      clientKey: "1.1.1.1",
      mode: "sampler",
      onQueueUpdate: () => {},
      execute: async () => {},
      onCancelQueued: () => {},
      onAbortActive: () => {},
    });
    expect(!dup.ok && dup.statusCode === 429).toBe(true);

    const e2 = q.enqueue({
      id: "j2",
      clientKey: "2.2.2.2",
      mode: "sampler",
      onQueueUpdate: () => {},
      execute: async () => {},
      onCancelQueued: () => { cancelled2 = true; },
      onAbortActive: () => {},
    });
    expect(e2.ok && e2.status.position === 1).toBe(true);

    let done3!: () => void;
    const p3Done = new Promise<void>((r) => { done3 = r; });
    const e3 = q.enqueue({
      id: "j3",
      clientKey: "3.3.3.3",
      mode: "sampler",
      onQueueUpdate: (u) => posUpdates3.push(u.position),
      execute: async () => { done3(); },
      onCancelQueued: () => {},
      onAbortActive: () => {},
    });
    expect(e3.ok && e3.status.position === 2).toBe(true);

    // Queue full (maxQueueLength = 2) -> 503
    const e4 = q.enqueue({
      id: "j4",
      clientKey: "4.4.4.4",
      mode: "sampler",
      onQueueUpdate: () => {},
      execute: async () => {},
      onCancelQueued: () => {},
      onAbortActive: () => {},
    });
    expect(!e4.ok && e4.statusCode === 503).toBe(true);

    // Cancel queued j2 -> j3 immediately shifts to position 1
    expect(q.cancel("j2")).toBe(true);
    expect(cancelled2).toBe(true);
    expect(posUpdates3).toContain(1);

    // Finish j1 -> j3 runs (position 0)
    releaseFirst();
    await p3Done;
    expect(posUpdates3[posUpdates3.length - 1]).toBe(0);

    // Rate limiter
    const rl = new SlidingWindowRateLimiter(2, 60_000);
    expect(rl.check("9.9.9.9").allowed).toBe(true);
    expect(rl.check("9.9.9.9").allowed).toBe(true);
    const blocked = rl.check("9.9.9.9");
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);
  });

  test("PreviewCache normalizes relevant config slices and coalesces concurrent identical renders (singleflight)", async () => {
    const cfg1 = normalizeConfig(Bun.YAML.parse(await readFile(path.join(SRC_REPO, "config", "2027.yaml"), "utf8")));
    const cfg2 = structuredClone(cfg1);
    cfg2.fixed_dates.push({ date: "2027-07-04", name: "Personal Birthday" });

    // Headerless template key ignores personal fixed dates -> shared across users!
    const k1 = computePreviewCacheKey({ cacheVersion: "v1", profileName: "rmpro", pageType: "tpl-bare:kanban", config: cfg1 });
    const k2 = computePreviewCacheKey({ cacheVersion: "v1", profileName: "rmpro", pageType: "tpl-bare:kanban", config: cfg2 });
    expect(k1).toBe(k2);

    // Orientation participates in preview cache keys (SETUP.md section 7):
    // omitted orientation equals explicit portrait; landscape differs
    const pDefault = computePreviewCacheKey({ cacheVersion: "v1", profileName: "rmpro", pageType: "tpl-bare:kanban", config: cfg1 });
    const pExplicit = computePreviewCacheKey({ cacheVersion: "v1", profileName: "rmpro", pageType: "tpl-bare:kanban", config: cfg1, orientation: "portrait" });
    const pLandscape = computePreviewCacheKey({ cacheVersion: "v1", profileName: "rmpro", pageType: "tpl-bare:kanban", config: cfg1, orientation: "landscape" });
    expect(pDefault).toBe(pExplicit);
    expect(pLandscape).not.toBe(pDefault);

    // Singleflight: 5 simultaneous requests invoke renderFn only ONCE
    const cache = new PreviewCache({ maxEntries: 64, maxBytes: 16 * 1024 * 1024, diskDir: null });
    let renderCalls = 0;
    const pngSample = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        cache.getOrRender(k1, async () => {
          renderCalls += 1;
          await Bun.sleep(25);
          return { ok: true, pngBytes: pngSample };
        }),
      ),
    );
    expect(renderCalls).toBe(1);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(cache.getStats().coalesced).toBe(4);
    expect(cache.getStats().misses).toBe(1);

    // Next call is instant HIT-MEM
    const hit = await cache.getOrRender(k1, async () => {
      renderCalls += 1;
      return { ok: true, pngBytes: pngSample };
    });
    expect(hit.ok && hit.cacheStatus === "HIT-MEM").toBe(true);
    expect(renderCalls).toBe(1);
  });

  test("Hosted HTTP server locks down LLM/mutation routes, caches previews, rate-limits, queues multi-user builds & enforces download tokens", async () => {
    const tmpHosted = await mkdtemp(path.join(os.tmpdir(), "diary-hosted-http-"));
    const hostedApp = createApp(SRC_REPO, {
      dataDir: tmpHosted,
      hosted: true,
      hostedConfig: {
        buildConcurrency: 1,
        previewConcurrency: 2,
        queueMax: 10,
        rateLimitBuilds: 5,
        rateLimitWindowSec: 600,
        rateLimitPreviews: 4,
        buildTtlMin: 30,
        previewCacheMaxMb: 64,
        previewCacheEntries: 200,
        trustProxy: true,
      },
    });
    const srv = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req, s) => hostedApp.handleRequest(req, s) });
    const u = `http://127.0.0.1:${srv.port}`;

    try {
      // 1. /healthz reports hosted mode + stats
      const hz = await fetch(`${u}/healthz`);
      expect(hz.status).toBe(200);
      const hzData = (await hz.json()) as any;
      expect(hzData.ok).toBe(true);
      expect(hzData.hosted).toBe(true);

      // 2. All LLM, annotation, crafted, server-config, feedback, bundle & global-builds routes are blocked (403)
      for (const [method, p] of [
        ["POST", "/api/requests"],
        ["POST", "/api/annotations"],
        ["POST", "/api/crafted/craft"],
        ["PUT", "/api/config"],
        ["GET", "/api/builds"],
        ["POST", "/api/feedback"],
        ["POST", "/api/bundle/export"],
      ] as const) {
        const r = await fetch(`${u}${p}`, { method, headers: { "Content-Type": "application/json" }, body: method === "GET" ? undefined : "{}" });
        expect(r.status).toBe(403);
      }

      // 3. Preview caching (MISS -> HIT-MEM -> 304 ETag -> 429 rate limit)
      const p1 = await fetch(`${u}/api/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.1.0.1" },
        body: JSON.stringify({ profile: "rmpro", pageType: "tpl-bare:kanban" }),
      });
      expect(p1.status).toBe(200);
      expect(p1.headers.get("x-preview-cache")).toBe("MISS");
      const etag = p1.headers.get("etag")!;
      expect(etag).toBeTruthy();

      const p2 = await fetch(`${u}/api/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.1.0.1" },
        body: JSON.stringify({ profile: "rmpro", pageType: "tpl-bare:kanban" }),
      });
      expect(p2.status).toBe(200);
      expect(p2.headers.get("x-preview-cache")).toBe("HIT-MEM");

      const p3 = await fetch(`${u}/api/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.1.0.1", "If-None-Match": etag },
        body: JSON.stringify({ profile: "rmpro", pageType: "tpl-bare:kanban" }),
      });
      expect(p3.status).toBe(304);

      // 4th allowed, 5th hits rateLimitPreviews=4 -> 429 with Retry-After
      expect((await fetch(`${u}/api/preview`, { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.1.0.1" }, body: JSON.stringify({ profile: "rmpro", pageType: "tpl-bare:kanban" }) })).status).toBe(200);
      const p5 = await fetch(`${u}/api/preview`, { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.1.0.1" }, body: JSON.stringify({ profile: "rmpro", pageType: "tpl-bare:kanban" }) });
      expect(p5.status).toBe(429);
      expect(Number(p5.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);

      // 4. Two concurrent users queue builds (concurrency=1): User A starts (pos 0), User B waits (pos 1) -> both finish & tokens are isolated!
      const bA = await fetch(`${u}/api/build/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.2.0.1" },
        body: JSON.stringify({ mode: "sampler", profiles: ["rmpro"] }),
      });
      expect(bA.status).toBe(202);
      const dataA = (await bA.json()) as any;
      expect(dataA.queue.position).toBe(0);
      expect(dataA.token).toBeTruthy();

      const bB = await fetch(`${u}/api/build/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forwarded-For": "10.2.0.2" },
        body: JSON.stringify({ mode: "sampler", profiles: ["manta"] }),
      });
      expect(bB.status).toBe(202);
      const dataB = (await bB.json()) as any;
      expect(dataB.queue.position).toBe(1);

      // SSE without token is rejected (403)
      expect((await fetch(`${u}/api/runs/${dataA.runId}/events`)).status).toBe(403);

      const readDone = async (runId: string, token: string) => {
        const res = await fetch(`${u}/api/runs/${runId}/events?token=${encodeURIComponent(token)}`);
        expect(res.status).toBe(200);
        const text = await res.text();
        const evs = text.split("\n\n").filter((b) => b.startsWith("data:")).map((b) => JSON.parse(b.replace(/^data:\s*/, "")));
        const done = evs.find((e) => e.type === "done");
        expect(done).toBeTruthy();
        return { evs, build: done.payload.build };
      };

      const [resA, resB] = await Promise.all([readDone(dataA.runId, dataA.token), readDone(dataB.runId, dataB.token)]);
      expect(resB.evs.some((e) => e.type === "queue")).toBe(true);

      const pdfArtA = resA.build.artifacts.find((a: any) => a.kind === "pdf");
      expect(pdfArtA.url).toContain("?token=");

      // User A can download with their token
      const dlOk = await fetch(`${u}${pdfArtA.url}`);
      expect(dlOk.status).toBe(200);
      expect(new TextDecoder("latin1").decode((await dlOk.arrayBuffer()).slice(0, 5))).toBe("%PDF-");

      // Missing token or User B's token cannot download User A's PDF (403!)
      const bareUrl = pdfArtA.url.split("?")[0];
      expect((await fetch(`${u}${bareUrl}`)).status).toBe(403);
      expect((await fetch(`${u}${bareUrl}?token=${encodeURIComponent(dataB.token)}`)).status).toBe(403);
    } finally {
      hostedApp.shutdown();
      srv.stop(true);
      await rm(tmpHosted, { recursive: true, force: true });
    }
  }, 60_000);

  test("Complete Kit build mode (`all`) compiles full diary + combined headerless templates + individual template ZIP + Complete Bundle ZIP", async () => {
    // Deep URL round-trip for buildMode=all
    const parsed = parseStudioUrl("/studio", "?modal=build&buildMode=all", "");
    expect(parsed.modal).toBe("build");
    expect(parsed.buildMode).toBe("all");
    expect(buildStudioUrl(parsed)).toBe("/studio?modal=build&buildMode=all");

    const cfgRes = await fetch(`${baseUrl}/api/state`);
    const cfgBody = (await cfgRes.json()) as any;
    const expectedPages = cfgBody.breakdown.total;

    const res = await fetch(`${baseUrl}/api/build`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "all", profiles: ["manta"] }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.ok).toBe(true);
    const b = body.build;
    expect(b.mode).toBe("all");
    expect(b.parityOk).toBe(true);
    expect(b.pageCount).toBe(expectedPages);

    const names = b.artifacts.map((a: any) => a.filename);
    // First artifact is the one-click Complete Kit Bundle ZIP
    expect(names[0]).toBe("diary-2027-complete-bundle.zip");
    expect(names).toContain("diary-2027-full-manta.pdf");
    expect(names).toContain("templates-2027-all-manta-no-header.pdf");
    expect(names).toContain("templates-2027-all-manta-individual.zip");
    expect(names).toContain("templates-2027-all-manta-individual-png.zip");
    expect(names).toContain("manifest.json");
    // Landscape template variants ship in the kit by default (SETUP.md section 7)
    expect(names).toContain("templates-2027-all-manta-no-header-landscape.pdf");
    expect(names).toContain("templates-2027-all-manta-individual-landscape.zip");
    expect(names).toContain("templates-2027-all-manta-individual-png-landscape.zip");

    // Download Complete Kit Bundle ZIP and verify every nested artifact is present and valid
    const kitRes = await fetch(`${baseUrl}${b.artifacts[0].url}`);
    expect(kitRes.status).toBe(200);
    const kitFiles = readZipArchive(new Uint8Array(await kitRes.arrayBuffer()));
    expect(kitFiles.has("diary-2027-full-manta.pdf")).toBe(true);
    expect(kitFiles.has("templates-2027-all-manta-no-header.pdf")).toBe(true);
    expect(kitFiles.has("templates-2027-all-manta-individual.zip")).toBe(true);
    expect(kitFiles.has("templates-2027-all-manta-individual-png.zip")).toBe(true);
    expect(kitFiles.has("templates-2027-all-manta-individual-png-landscape.zip")).toBe(true);
    expect(kitFiles.has("manifest.json")).toBe(true);

    // Verify nested individual templates PDF ZIP contains all 22 built-in headerless PDFs
    const indivFiles = readZipArchive(kitFiles.get("templates-2027-all-manta-individual.zip")!);
    expect(indivFiles.size).toBe(22);
    for (const [fn, bytes] of indivFiles) {
      expect(fn.endsWith("-manta.pdf")).toBe(true);
      expect(new TextDecoder("latin1").decode(bytes.slice(0, 5))).toBe("%PDF-");
    }

    // Verify nested individual templates PNG ZIP contains all 22 native 1920x2560 PNGs for Manta
    const indivPngs = readZipArchive(kitFiles.get("templates-2027-all-manta-individual-png.zip")!);
    expect(indivPngs.size).toBe(22);
    for (const [fn, bytes] of indivPngs) {
      expect(fn.endsWith("-manta.png")).toBe(true);
      // PNG magic + IHDR width/height at offsets 16..24 (big-endian uint32)
      expect(bytes[0]).toBe(0x89);
      expect(bytes[1]).toBe(0x50); // P
      expect(bytes[2]).toBe(0x4e); // N
      expect(bytes[3]).toBe(0x47); // G
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      expect(dv.getUint32(16, false)).toBe(1920);
      expect(dv.getUint32(20, false)).toBe(2560);
    }

    // Landscape PNG ZIP: 22 members with -manta-landscape.png names at 2560x1920
    const indivPngsLs = readZipArchive(kitFiles.get("templates-2027-all-manta-individual-png-landscape.zip")!);
    expect(indivPngsLs.size).toBe(22);
    for (const [fn, bytes] of indivPngsLs) {
      expect(fn.endsWith("-manta-landscape.png")).toBe(true);
      expect(bytes[0]).toBe(0x89);
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      expect(dv.getUint32(16, false)).toBe(2560);
      expect(dv.getUint32(20, false)).toBe(1920);
    }

    // Build orientation validation (SETUP.md section 7): full mode rejects landscape/both
    const badOrient = await fetch(`${baseUrl}/api/build`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "full", profiles: ["rmpro"], orientation: "landscape" }),
    });
    expect(badOrient.status).toBe(400);
    const badOrientValue = await fetch(`${baseUrl}/api/build`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "templates-all", profiles: ["rmpro"], orientation: "diagonal" }),
    });
    expect(badOrientValue.status).toBe(400);

    // Standalone `templates-all` mode ALSO outputs the individual PNGs ZIP (1620x2160 native for rmpro)
    const tplRes = await fetch(`${baseUrl}/api/build`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "templates-all", profiles: ["rmpro"] }),
    });
    expect(tplRes.status).toBe(200);
    const tplBody = (await tplRes.json()) as any;
    const pngArt = tplBody.build.artifacts.find((a: any) => a.filename === "templates-2027-all-rmpro-individual-png.zip");
    expect(pngArt).toBeTruthy();
    const rmproPngZip = readZipArchive(new Uint8Array(await (await fetch(`${baseUrl}${pngArt.url}`)).arrayBuffer()));
    expect(rmproPngZip.size).toBe(22);
    const firstRmproPng = rmproPngZip.values().next().value!;
    const rmDv = new DataView(firstRmproPng.buffer, firstRmproPng.byteOffset, firstRmproPng.byteLength);
    expect(rmDv.getUint32(16, false)).toBe(1620);
    expect(rmDv.getUint32(20, false)).toBe(2160);

    // Default both also produced the landscape PNG ZIP (2160x1620 native for rmpro)
    const pngArtLs = tplBody.build.artifacts.find((a: any) => a.filename === "templates-2027-all-rmpro-individual-png-landscape.zip");
    expect(pngArtLs).toBeTruthy();
    const rmproPngZipLs = readZipArchive(new Uint8Array(await (await fetch(`${baseUrl}${pngArtLs.url}`)).arrayBuffer()));
    expect(rmproPngZipLs.size).toBe(22);
    const firstRmproPngLs = rmproPngZipLs.keys().next().value!;
    expect(firstRmproPngLs.endsWith("-rmpro-landscape.png")).toBe(true);
    const rmLsBytes = rmproPngZipLs.values().next().value!;
    const rmLsDv = new DataView(rmLsBytes.buffer, rmLsBytes.byteOffset, rmLsBytes.byteLength);
    expect(rmLsDv.getUint32(16, false)).toBe(2160);
    expect(rmLsDv.getUint32(20, false)).toBe(1620);

    // Explicit portrait-only selection omits landscape artifacts entirely
    const tplResPortrait = await fetch(`${baseUrl}/api/build`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "templates-all", profiles: ["rmpro"], orientation: "portrait" }),
    });
    expect(tplResPortrait.status).toBe(200);
    const tplPortraitBody = (await tplResPortrait.json()) as any;
    const portraitNames = tplPortraitBody.build.artifacts.map((a: any) => a.filename);
    expect(portraitNames).toContain("templates-2027-all-rmpro-individual-png.zip");
    expect(portraitNames.some((n: string) => n.includes("landscape"))).toBe(false);
    expect(tplPortraitBody.build.linkCounts["rmpro-landscape"]).toBeUndefined();
    expect(tplPortraitBody.build.linkCounts["rmpro"]).toBe(0);

    // Every finished build job also supports on-demand GET /api/builds/:id/bundle.zip ("Download All as one ZIP")
    const tplAllZipRes = await fetch(`${baseUrl}/api/builds/${tplBody.build.id}/bundle.zip`);
    expect(tplAllZipRes.status).toBe(200);
    expect(tplAllZipRes.headers.get("content-type")).toBe("application/zip");
    const tplAllFiles = readZipArchive(new Uint8Array(await tplAllZipRes.arrayBuffer()));
    expect(tplAllFiles.has("templates-2027-all-rmpro-no-header.pdf")).toBe(true);
    expect(tplAllFiles.has("templates-2027-all-rmpro-individual.zip")).toBe(true);
    expect(tplAllFiles.has("templates-2027-all-rmpro-individual-png.zip")).toBe(true);
    expect(tplAllFiles.has("manifest.json")).toBe(true);
  }, 150_000);

  test("Hosted mode supports Complete Kit (`all`) build end-to-end with capability-token protected PNG & Bundle ZIPs", async () => {
    const tmpHosted = await mkdtemp(path.join(os.tmpdir(), "cf-diary-hosted-all-"));
    const hostedApp = createApp(SRC_REPO, {
      host: "127.0.0.1",
      port: 0,
      hosted: true,
      hostedConfig: {
        buildConcurrency: 1,
        previewConcurrency: 2,
        queueMax: 5,
        rateLimitBuilds: 5,
        rateLimitWindowSec: 600,
        rateLimitPreviewsPerMin: 60,
        buildTtlMin: 30,
        previewCacheMaxMb: 32,
        previewCacheMaxEntries: 100,
        trustProxy: false,
      },
      dataDir: tmpHosted,
    });
    const srv = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req, s) => hostedApp.handleRequest(req, s) });
    const u = `http://127.0.0.1:${srv.port}`;
    try {
      const startRes = await fetch(`${u}/api/build/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "all", profiles: ["manta"] }),
      });
      expect(startRes.status).toBe(202);
      const { runId, token } = (await startRes.json()) as any;
      expect(token).toBeTruthy();

      const sseRes = await fetch(`${u}/api/runs/${runId}/events?token=${encodeURIComponent(token)}`);
      expect(sseRes.status).toBe(200);
      const evs = (await sseRes.text())
        .split("\n\n")
        .filter((b) => b.startsWith("data:"))
        .map((b) => JSON.parse(b.replace(/^data:\s*/, "")));
      const done = evs.find((e) => e.type === "done");
      expect(done).toBeTruthy();
      const build = done.payload.build;
      expect(build.mode).toBe("all");
      const kitArt = build.artifacts.find((a: any) => a.filename === "diary-2027-complete-bundle.zip");
      const pngArt = build.artifacts.find((a: any) => a.filename === "templates-2027-all-manta-individual-png.zip");
      expect(kitArt?.url).toContain("?token=");
      expect(pngArt?.url).toContain("?token=");

      // Authorized download works, unauthenticated fails with 403
      expect((await fetch(`${u}${pngArt.url.split("?")[0]}`)).status).toBe(403);
      const dlPng = await fetch(`${u}${pngArt.url}`);
      expect(dlPng.status).toBe(200);
      const pngMap = readZipArchive(new Uint8Array(await dlPng.arrayBuffer()));
      expect(pngMap.size).toBe(22);

      const dlKit = await fetch(`${u}${kitArt.url}`);
      expect(dlKit.status).toBe(200);
      const kitMap = readZipArchive(new Uint8Array(await dlKit.arrayBuffer()));
      expect(kitMap.has("templates-2027-all-manta-individual-png.zip")).toBe(true);
      expect(kitMap.has("diary-2027-full-manta.pdf")).toBe(true);

      // Hosted /api/builds/:id/bundle.zip works with capability token and rejects missing token (403)
      expect((await fetch(`${u}/api/builds/${build.id}/bundle.zip`)).status).toBe(403);
      const dlBundleEndpoint = await fetch(`${u}/api/builds/${build.id}/bundle.zip?token=${encodeURIComponent(token)}`);
      expect(dlBundleEndpoint.status).toBe(200);
      const endpointMap = readZipArchive(new Uint8Array(await dlBundleEndpoint.arrayBuffer()));
      expect(endpointMap.has("diary-2027-full-manta.pdf")).toBe(true);
      expect(endpointMap.has("templates-2027-all-manta-individual-png.zip")).toBe(true);
    } finally {
      hostedApp.shutdown();
      srv.stop(true);
      await rm(tmpHosted, { recursive: true, force: true });
    }
  }, 150_000);

  test("Built-in Simple Vertical Month and Brainstorm (Shortlist) TOC variants validate and render cleanly without crafted overrides", async () => {
    const tmpBuiltins = await mkdtemp(path.join(os.tmpdir(), "cf-diary-builtins-"));
    const app = createApp(SRC_REPO, { host: "127.0.0.1", port: 0, llmEnabled: false, dataDir: tmpBuiltins });
    const srv = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req, s) => app.handleRequest(req, s) });
    const u = `http://127.0.0.1:${srv.port}`;
    try {
      const stRes = await fetch(`${u}/api/state`);
      const st = (await stRes.json()) as any;
      const cfg = structuredClone(st.config);
      cfg.options.month_variant = "simple-vertical-month";
      cfg.sections_nav.others_toc_variant = "brainstorm-shortlist";
      cfg.sections[0].toc_variant = "brainstorm-shortlist";
      cfg.sections[0].copies = 13; // > 12 capacity => 2 TOC pages
      const chk = validateConfig(cfg);
      expect(chk.ok).toBe(true);
      const bd = computePageBreakdown(chk.config);
      const sec0Pages = chk.config.sections[0]!.pages.reduce((a, p) => a + p.copies, 0);
      const cfg12 = structuredClone(chk.config);
      cfg12.sections[0]!.copies = 12;
      const bd12 = computePageBreakdown(cfg12);
      expect(bd.sections - bd12.sections).toBe(1 + sec0Pages); // +1 TOC page + 1 copy's pages

      for (const pt of ["month-alt:simple-vertical-month", "toc-alt:brainstorm-shortlist"]) {
        const r = await fetch(`${u}/api/preview`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pageType: pt, profile: "rmpro", config: chk.config }),
        });
        expect(r.status).toBe(200);
        expect(r.headers.get("content-type")).toContain("image/png");
        const bytes = new Uint8Array(await r.arrayBuffer());
        expect(bytes[0]).toBe(0x89);
        expect(bytes[1]).toBe(0x50);
      }
    } finally {
      app.shutdown();
      srv.stop(true);
      await rm(tmpBuiltins, { recursive: true, force: true });
    }
  }, 60_000);
});
