// Parity fixtures for the landscape stack (docs/PLAN.md phase 7 L6, SETUP.md
// section 7 logical pagination invariance). Builds sparse fixture configs,
// evaluates the <planner-page> manifest in BOTH orientations and asserts
// ordered identity, uniqueness, contiguous numbering, expected page counts
// and fixture-specific structure. Template-count and crafted-cadence
// boundaries need a crafted registry, so they run through withTypstOverlay
// with a craftedManifestOverride + seedCraftedFiles in an isolated temp home.
//
// Run: bun run scripts/parity-fixtures.ts   (or: just parity-fixtures)

import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { resolveDataHomePaths, withTypstOverlay } from "../web/data-home.ts";
import { computeHeaderPartition } from "../web/config-utils.ts";

const REPO = path.resolve(import.meta.dir, "..");
const FONTS = path.join(REPO, "assets", "fonts");

type Man = Array<{ id: string; page: number }>;

const BASE = Bun.YAML.parse(await Bun.file(path.join(REPO, "config", "2027.yaml")).text());

function sparseConfig(overridesIn: Record<string, unknown>): string {
  const ov = overridesIn as any;
  const cfg = structuredClone(BASE);
  cfg.week_start = ov?.week_start ?? "monday";
  // Sparse base: ONLY the year page, no sections, no templates, no crafted pages.
  // Fixture include flags MERGE over the all-false base (planner defaults
  // omitted include flags to true, so replacing the object would re-enable extras).
  const include = {
    year: true, year_goals: false, reading_log: false, tv_log: false,
    quarters: false, months: false, month_habits: false, month_fitness: false,
    month_gratitude: false, month_review: false, weeks: false, days: false,
    ...(ov?.options?.include ?? {}),
  };
  cfg.options = {
    weekday_notes_page: false,
    weekday_notes_style: "dotted",
    week_variant: "classic",
    month_variant: "classic",
    workday_variant: "classic",
    weekend_variant: "plans-diary",
    holiday_regions: [],
    enabled_templates: [],
    enabled_crafted_pages: [],
    ...(ov?.options ?? {}),
    include,
  };
  cfg.sections = ov?.sections ?? [];
  if (ov?.templates) cfg.templates = ov.templates;
  return Bun.YAML.stringify(cfg, null, 2);
}

function section(slug: string, copies = 1, pinned = true) {
  return {
    slug, title: slug.toUpperCase(), short_label: slug.slice(0, 3).toUpperCase(),
    show_in_header: pinned, toc_variant: "compact-24", enabled: true, copies,
    titles: [], pages: [{ template: "paper-dotted", copies: 1 }],
  };
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
}

function checkManifest(m: Man, expectedCount: number, name: string): void {
  assert(m.length === expectedCount, `${name}: expected ${expectedCount} pages, got ${m.length}`);
  assert(new Set(m.map((x) => x.id)).size === m.length, `${name}: duplicate ids`);
  assert(m.every((x, i) => x.page === i + 1), `${name}: page numbering is not 1..N`);
}

function craftedTemplateItem(slug: string) {
  return {
    slug, kind: "page", cadence: "template", templateGroup: "Structured",
    title: slug, pillLabel: slug.slice(-6), description: "fixture template",
    activeVersion: 1, versions: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
}

function craftedCadenceItem(slug: string, cadence: string) {
  return {
    slug, kind: "page", cadence,
    title: slug, pillLabel: slug, description: "fixture page",
    activeVersion: 1, versions: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
}

const TPL_RENDER = `#let render(prof, f) = {}\n`;
const CTX_RENDER = `#let render(prof, cfg, ctx) = {}\n`;

async function evalManifest(workRoot: string, profile: string, orientation: string): Promise<Man> {
  const proc = Bun.spawnSync(
    [
      "typst", "eval", "--font-path", FONTS,
      "query(<planner-page>).map(it => (id: it.value.id, page: it.location().page()))",
      "--in", "planner.typ",
      "--input", `profile=${profile}`,
      "--input", "config=config/__fixture.yaml",
      "--input", "mode=full",
      "--input", `orientation=${orientation}`,
    ],
    { cwd: workRoot, stdout: "pipe", stderr: "pipe" },
  );
  if (proc.exitCode !== 0) {
    throw new Error(`typst eval failed (${profile}/${orientation}): ${new TextDecoder().decode(proc.stderr).slice(0, 600)}`);
  }
  return JSON.parse(new TextDecoder().decode(proc.stdout)) as Man;
}

interface Fixture {
  name: string;
  configYaml: string;
  expected: number;
  craftedManifest?: any;
  seeds?: Record<string, string>;
  crossProfile?: boolean; // also eval manta portrait and compare
  headerCheck?: (part: ReturnType<typeof computeHeaderPartition>) => void;
  structure?: (labels: string[], name: string) => void;
}

const BUILTIN_TPLS = [
  "project-overview", "area-overview", "meeting-notes", "one-on-one", "future-log", "brain-dump",
  "eisenhower", "finance", "mood-sleep", "travel", "kanban", "decision-journal",
  "home-maintenance", "paper-dotted", "paper-lined", "paper-blank", "paper-hexagonal",
  "paper-storybook", "paper-storybook-dotted", "paper-slides", "paper-slides-dotted", "paper-isometric",
];
const CRAFTED_TPLS = Array.from({ length: 9 }, (_, i) => `fixture-tpl-${String(i + 1).padStart(2, "0")}`);

const FIXTURES: Fixture[] = [
  {
    name: "six pinned sections (header max, no overflow)",
    configYaml: sparseConfig({ sections: ["s1", "s2", "s3", "s4", "s5", "s6"].map((s) => section(s)) }),
    expected: 13,
    headerCheck: (p) => { assert(p.shown.length === 6 && p.others.length === 0, "six pinned: expected 6 tabs, no others"); },
  },
  {
    name: "seven pinned sections (5 + Others)",
    configYaml: sparseConfig({ sections: ["s1", "s2", "s3", "s4", "s5", "s6", "s7"].map((s) => section(s)) }),
    expected: 16,
    crossProfile: true,
    headerCheck: (p) => {
      assert(p.shown.length === 5 && p.others.length === 2, "seven pinned: expected 5 shown + 2 others");
      assert(p.shown.map((s: any) => s.slug).join(",") === "s1,s2,s3,s4,s5", "seven pinned: shown order");
    },
    structure: (labels, name) => {
      assert(labels.includes("sections-others"), `${name}: sections-others label missing`);
      assert(labels.filter((l) => l.startsWith("sec-s")).length === 14, `${name}: expected 7 TOCs + 7 items`);
    },
  },
  {
    name: "three pinned + one unpinned",
    configYaml: sparseConfig({ sections: [section("s1"), section("s2"), section("s3"), section("s4", 1, false)] }),
    expected: 10,
    headerCheck: (p) => { assert(p.shown.length === 3 && p.others.length === 1, "unpinned: expected 3 shown + 1 other"); },
    structure: (labels, name) => {
      assert(labels.includes("sections-others"), `${name}: unpinned section must still emit + Others TOC`);
      assert(labels.includes("sec-s4") && labels.includes("sec-s4-01-p01"), `${name}: unpinned section pages missing`);
    },
  },
  {
    name: "section with 24 entries (single compact TOC)",
    configYaml: sparseConfig({ sections: [section("items", 24)] }),
    expected: 26,
    structure: (labels, name) => {
      assert(!labels.includes("sec-items-toc-2"), `${name}: no second TOC expected`);
      assert(labels.includes("sec-items-01-p01") && labels.includes("sec-items-24-p01"), `${name}: item page labels missing`);
    },
  },
  {
    name: "section with 25 entries (TOC spills to second page)",
    configYaml: sparseConfig({ sections: [section("items", 25)] }),
    expected: 28,
    crossProfile: true,
    structure: (labels, name) => {
      const toc1 = labels.indexOf("sec-items");
      const toc2 = labels.indexOf("sec-items-toc-2");
      assert(toc2 > 0, `${name}: sec-items-toc-2 missing`);
      assert(toc2 > toc1 && labels.indexOf("sec-items-01-p01") > toc2, `${name}: both TOCs must precede every item page`);
    },
  },
  {
    name: "30 templates (single index page)",
    configYaml: sparseConfig({ options: { enabled_templates: [...BUILTIN_TPLS, ...CRAFTED_TPLS.slice(0, 8)] } }),
    expected: 32,
    craftedManifest: { schemaVersion: 1, items: CRAFTED_TPLS.slice(0, 8).map(craftedTemplateItem) },
    seeds: Object.fromEntries(CRAFTED_TPLS.slice(0, 8).map((s) => [s, TPL_RENDER])),
    structure: (labels, name) => {
      assert(!labels.includes("templates-2"), `${name}: no second index expected`);
      assert(labels.filter((l) => l.startsWith("template-")).length === 30, `${name}: expected 30 template pages`);
    },
  },
  {
    name: "31 templates (index spills to second page)",
    configYaml: sparseConfig({ options: { enabled_templates: [...BUILTIN_TPLS, ...CRAFTED_TPLS] } }),
    expected: 34,
    craftedManifest: { schemaVersion: 1, items: CRAFTED_TPLS.map(craftedTemplateItem) },
    seeds: Object.fromEntries(CRAFTED_TPLS.map((s) => [s, TPL_RENDER])),
    structure: (labels, name) => {
      const i1 = labels.indexOf("templates");
      const i2 = labels.indexOf("templates-2");
      assert(i2 > 0, `${name}: templates-2 missing`);
      assert(i2 > i1 && labels.indexOf("template-project-overview") > i2, `${name}: both indexes must precede template pages`);
      assert(labels.filter((l) => l.startsWith("template-")).length === 31, `${name}: expected 31 template pages`);
    },
  },
  {
    name: "weekday notes, Monday start (680 pages)",
    configYaml: sparseConfig({
      options: {
        weekday_notes_page: true,
        include: { year: true, weeks: true, days: true },
      },
    }),
    expected: 680,
    structure: (labels, name) => {
      assert(labels[0] === "year-2027", `${name}: first page must be year`);
      assert(labels[1] === "week-2026-W53" && labels.includes("week-2027-W52"), `${name}: 2026-W53 + W52 expected`);
      const dayIdx = labels.map((l, i) => [l, i] as const).filter(([l]) => /^day-2027-\d\d-\d\d$/.test(l));
      const dayDates = dayIdx.map(([l]) => l.slice("day-".length));
      assert(dayDates.length === 365, `${name}: expected 365 day pages`);
      const isWeekday = (iso: string) => { const dw = new Date(iso + "T12:00:00Z").getUTCDay(); return dw >= 1 && dw <= 5; }; // Mon=1..Fri=5, Sun=0
      let notes = 0;
      for (let i = 0; i < labels.length - 1; i++) {
        if (/^day-2027-\d\d-\d\d$/.test(labels[i]!) && isWeekday(labels[i]!.slice("day-".length))) {
          assert(labels[i + 1] === `notes-day-${labels[i]!.slice("day-".length)}`, `${name}: ${labels[i]} must be followed by its notes page`);
          notes++;
        }
      }
      assert(notes === 261, `${name}: expected 261 weekday notes pages, got ${notes}`);
    },
  },
  {
    name: "Sunday week start (419 pages, no 2026-W53)",
    configYaml: sparseConfig({
      week_start: "sunday",
      options: { include: { year: true, weeks: true, days: true } },
    }),
    expected: 419,
    structure: (labels, name) => {
      assert(labels[1] === "week-2027-W01", `${name}: first week must be 2027-W01`);
      assert(labels.includes("week-2027-W53"), `${name}: last week must be 2027-W53`);
      assert(!labels.includes("week-2026-W53"), `${name}: no 2026-W53 under Sunday start`);
    },
  },
  {
    name: "crafted cadence coverage (hub + yearly/diary/quarterly/monthly/weekly)",
    configYaml: sparseConfig({
      options: {
        include: { year: true, quarters: true, months: true, weeks: true },
        enabled_crafted_pages: ["fixture-annual", "fixture-diary", "fixture-quarterly", "fixture-monthly", "fixture-weekly"],
      },
    }),
    expected: 142,
    craftedManifest: {
      schemaVersion: 1,
      items: [
        craftedCadenceItem("fixture-annual", "yearly"),
        craftedCadenceItem("fixture-diary", "diary"),
        craftedCadenceItem("fixture-quarterly", "quarterly"),
        craftedCadenceItem("fixture-monthly", "monthly"),
        craftedCadenceItem("fixture-weekly", "weekly"),
      ],
    },
    seeds: {
      "fixture-annual": CTX_RENDER, "fixture-diary": CTX_RENDER,
      "fixture-quarterly": CTX_RENDER, "fixture-monthly": CTX_RENDER, "fixture-weekly": CTX_RENDER,
    },
    structure: (labels, name) => {
      const idx = (l: string) => labels.indexOf(l);
      assert(idx("year-2027") === 0, `${name}: year first`);
      assert(idx("hub") === 1, `${name}: hub immediately after year`);
      assert(idx("crafted-fixture-annual") === 2, `${name}: crafted yearly precedes Q1`);
      for (const q of [1, 2, 3, 4]) {
        assert(idx(`crafted-fixture-quarterly-2027-Q${q}`) === idx(`quarter-2027-Q${q}`) + 1, `${name}: quarterly crafted page must follow quarter Q${q}`);
      }
      for (let m = 1; m <= 12; m++) {
        const mm = String(m).padStart(2, "0");
        assert(idx(`crafted-fixture-monthly-2027-${mm}`) === idx(`month-2027-${mm}`) + 1, `${name}: monthly crafted page must follow month ${mm}`);
      }
      const weekLabels = labels.filter((l) => /^week-(2026-W53|2027-W\d\d)$/.test(l));
      assert(weekLabels.length === 53, `${name}: expected 53 week pages`);
      for (const w of weekLabels) {
        assert(idx(`crafted-fixture-weekly-${w.slice("week-".length)}`) === idx(w) + 1, `${name}: weekly crafted page must follow ${w}`);
      }
      assert(labels[labels.length - 1] === "crafted-fixture-diary", `${name}: diary crafted page last`);
    },
  },
];

let failed = 0;
const tmpHome = await mkdtemp(path.join(os.tmpdir(), "diary-parity-"));
try {
  const paths = resolveDataHomePaths(REPO, tmpHome);
  for (const fx of FIXTURES) {
    try {
      await withTypstOverlay(
        paths,
        async (workRoot) => {
          const portrait = await evalManifest(workRoot, "rmpro", "portrait");
          const landscape = await evalManifest(workRoot, "rmpro", "landscape");
          checkManifest(portrait, fx.expected, fx.name);
          checkManifest(landscape, fx.expected, fx.name);
          assert(
            JSON.stringify(portrait) === JSON.stringify(landscape),
            `${fx.name}: landscape manifest is not ordered-identical to portrait`,
          );
          if (fx.crossProfile) {
            const manta = await evalManifest(workRoot, "manta", "portrait");
            assert(JSON.stringify(manta) === JSON.stringify(portrait), `${fx.name}: manta portrait differs from rmpro`);
          }
          if (fx.structure) fx.structure(portrait.map((x) => x.id), fx.name);
          if (fx.headerCheck) {
            const cfg = Bun.YAML.parse(fx.configYaml);
            fx.headerCheck(computeHeaderPartition(cfg.sections));
          }
        },
        { relPath: "config/__fixture.yaml", content: fx.configYaml },
        fx.craftedManifest
          ? { craftedManifestOverride: fx.craftedManifest, seedCraftedFiles: fx.seeds }
          : undefined,
      );
      console.log(`[PASS] ${fx.name} (${fx.expected} pages, portrait == landscape)`);
    } catch (err) {
      failed++;
      console.log(`[FAIL] ${fx.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
} finally {
  await rm(tmpHome, { recursive: true, force: true }).catch(() => undefined);
}
console.log(failed === 0 ? `All ${FIXTURES.length} parity fixtures PASSED` : `${failed}/${FIXTURES.length} parity fixtures FAILED`);
process.exit(failed === 0 ? 0 : 1);
