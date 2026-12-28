// User-crafted pages & layout alternatives registry (stored in <dataDir>/crafted/).
// Enables the embedded LLM (--enable-llm mode) to design new layout alternatives for
// week/month/notes/workday/weekend and new pages across templates, diary, and recurring
// calendar categories (yearly, quarterly, monthly, weekly) without modifying built-in files.

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { ALLOWED_TEMPLATE_SLUGS, isValidSlug } from "./config-utils.ts";
import { atomicWriteFile } from "./data-home.ts";

export type CraftedKind = "alternative" | "page";
export type CraftedAltSlot = "week" | "month" | "notes" | "workday" | "weekend" | "toc";
export type CraftedPageCadence = "template" | "diary" | "yearly" | "quarterly" | "monthly" | "weekly";
export type CraftedTemplateGroup = "Structured" | "Paper";

export const VALID_CRAFTED_SLOTS = new Set<CraftedAltSlot>(["week", "month", "notes", "workday", "weekend", "toc"]);
export const VALID_CRAFTED_CADENCES = new Set<CraftedPageCadence>([
  "template",
  "diary",
  "yearly",
  "quarterly",
  "monthly",
  "weekly",
]);
export const VALID_TEMPLATE_GROUPS = new Set<CraftedTemplateGroup>(["Structured", "Paper"]);

const RESERVED_VARIANT_IDS: Record<CraftedAltSlot, Set<string>> = {
  week: new Set(["classic", "compact-schedule"]),
  month: new Set(["classic"]),
  notes: new Set(["dotted", "lined", "blank"]),
  workday: new Set(["classic", "deep-work", "cornell", "reflection"]),
  weekend: new Set(["plans-diary", "open-journal", "same-as-workday"]),
  toc: new Set(["compact-24", "notes-12"]),
};

export interface CraftedVersionEntry {
  version: number;
  createdAt: string;
  summary: string;
  prompt: string;
  requestId?: string | null;
}

export interface CraftedItem {
  slug: string;
  kind: CraftedKind;
  slot?: CraftedAltSlot;
  cadence?: CraftedPageCadence;
  templateGroup?: CraftedTemplateGroup;
  title: string;
  pillLabel: string;
  description: string;
  activeVersion: number;
  versions: CraftedVersionEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface CraftedManifest {
  schemaVersion: 1;
  items: CraftedItem[];
}

export interface CraftedValidationContext {
  alternatives: Record<CraftedAltSlot, string[]>;
  templates: string[];
  pages: Array<{ slug: string; cadence: CraftedPageCadence }>;
}

function manifestPath(craftedDir: string): string {
  return path.join(craftedDir, "manifest.json");
}

export function craftedItemFilePath(craftedDir: string, slug: string): string {
  return path.join(craftedDir, "items", `${slug}.typ`);
}

export function craftedVersionFilePath(craftedDir: string, slug: string, version: number): string {
  return path.join(craftedDir, "versions", slug, `v${version}.typ`);
}

export function craftedItemRelPath(slug: string): string {
  return `crafted/items/${slug}.typ`;
}

export function sanitizePillLabel(raw: string, fallbackTitle: string): string {
  const base = (raw || fallbackTitle || "Custom")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (base.slice(0, 12) || "Custom").trim();
}

export function validateNewCraftSpec(input: {
  slug: string;
  kind: string;
  slot?: string;
  cadence?: string;
  templateGroup?: string;
  title: string;
  pillLabel?: string;
  description?: string;
  prompt: string;
}, existing?: CraftedManifest): { ok: true; normalized: {
  slug: string;
  kind: CraftedKind;
  slot?: CraftedAltSlot;
  cadence?: CraftedPageCadence;
  templateGroup?: CraftedTemplateGroup;
  title: string;
  pillLabel: string;
  description: string;
  prompt: string;
} } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const slug = String(input.slug || "").trim().toLowerCase();
  const kind = input.kind === "alternative" || input.kind === "page" ? input.kind : null;
  const title = String(input.title || "").trim();
  const prompt = String(input.prompt || "").trim();
  const description = String(input.description || "").trim().slice(0, 160);

  if (!isValidSlug(slug)) {
    errors.push("slug must match ^[a-z0-9][a-z0-9-]{0,47}$");
  }
  if (!kind) {
    errors.push("kind must be 'alternative' or 'page'");
  }
  if (!title || title.length > 64) {
    errors.push("title is required (1..64 characters)");
  }
  if (!prompt || prompt.length < 4) {
    errors.push("design prompt is required");
  }

  let slot: CraftedAltSlot | undefined;
  let cadence: CraftedPageCadence | undefined;
  let templateGroup: CraftedTemplateGroup | undefined;

  if (kind === "alternative") {
    const rawSlot = String(input.slot || "").trim() as CraftedAltSlot;
    if (!VALID_CRAFTED_SLOTS.has(rawSlot)) {
      errors.push("slot must be one of: week, month, notes, workday, weekend, toc");
    } else {
      slot = rawSlot;
      if (RESERVED_VARIANT_IDS[rawSlot].has(slug)) {
        errors.push(`slug '${slug}' conflicts with a built-in ${rawSlot} layout`);
      }
    }
  } else if (kind === "page") {
    const rawCad = String(input.cadence || "").trim() as CraftedPageCadence;
    if (!VALID_CRAFTED_CADENCES.has(rawCad)) {
      errors.push("cadence must be one of: template, diary, yearly, quarterly, monthly, weekly");
    } else {
      cadence = rawCad;
      if (rawCad === "template") {
        if (ALLOWED_TEMPLATE_SLUGS.has(slug)) {
          errors.push(`slug '${slug}' conflicts with a built-in template`);
        }
        const rawGrp = String(input.templateGroup || "Structured").trim() as CraftedTemplateGroup;
        templateGroup = VALID_TEMPLATE_GROUPS.has(rawGrp) ? rawGrp : "Structured";
      }
    }
  }

  if (existing && existing.items.some((it) => it.slug === slug)) {
    errors.push(`a crafted item with slug '${slug}' already exists (use Refine to iterate on it)`);
  }

  if (errors.length > 0 || !kind) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    normalized: {
      slug,
      kind,
      slot,
      cadence,
      templateGroup,
      title,
      pillLabel: sanitizePillLabel(input.pillLabel || "", title),
      description,
      prompt,
    },
  };
}

export async function loadCraftedManifest(craftedDir: string): Promise<CraftedManifest> {
  try {
    const raw = await readFile(manifestPath(craftedDir), "utf8");
    const parsed = JSON.parse(raw) as Partial<CraftedManifest>;
    if (!parsed || !Array.isArray(parsed.items)) {
      return { schemaVersion: 1, items: [] };
    }
    return { schemaVersion: 1, items: parsed.items as CraftedItem[] };
  } catch (err: any) {
    if (err?.code === "ENOENT") return { schemaVersion: 1, items: [] };
    throw err;
  }
}

export async function saveCraftedManifest(craftedDir: string, manifest: CraftedManifest): Promise<void> {
  await mkdir(craftedDir, { recursive: true });
  await atomicWriteFile(manifestPath(craftedDir), JSON.stringify(manifest, null, 2) + "\n");
}

export function buildCraftedValidationContext(manifest: CraftedManifest): CraftedValidationContext {
  const alternatives: Record<CraftedAltSlot, string[]> = {
    week: [],
    month: [],
    notes: [],
    workday: [],
    weekend: [],
    toc: [],
  };
  const templates: string[] = [];
  const pages: Array<{ slug: string; cadence: CraftedPageCadence }> = [];

  for (const it of manifest.items) {
    if (it.kind === "alternative" && it.slot && VALID_CRAFTED_SLOTS.has(it.slot)) {
      alternatives[it.slot].push(it.slug);
    } else if (it.kind === "page" && it.cadence) {
      if (it.cadence === "template") {
        templates.push(it.slug);
      } else {
        pages.push({ slug: it.slug, cadence: it.cadence });
      }
    }
  }
  return { alternatives, templates, pages };
}

export function craftedPreviewPageId(item: Pick<CraftedItem, "slug" | "kind" | "slot" | "cadence">): string {
  if (item.kind === "alternative") {
    if (item.slot === "week") return `week-alt:${item.slug}`;
    if (item.slot === "month") return `month-alt:${item.slug}`;
    if (item.slot === "workday") return `workday-alt:${item.slug}`;
    if (item.slot === "weekend") return `weekend-alt:${item.slug}`;
    if (item.slot === "toc") return `toc-alt:${item.slug}`;
    return `notes-alt:${item.slug}`;
  }
  if (item.cadence === "template") return `tpl:${item.slug}`;
  return `crafted:${item.slug}`;
}

export function referenceFileForCraft(kind: CraftedKind, slot?: CraftedAltSlot, cadence?: CraftedPageCadence): string {
  if (kind === "alternative") {
    if (slot === "week") return "pages/week.typ";
    if (slot === "month") return "pages/month.typ";
    if (slot === "toc") return "pages/sections.typ";
    if (slot === "notes") return "pages/sections.typ";
    return "pages/day.typ";
  }
  if (cadence === "template") return "pages/templates.typ";
  if (cadence === "diary") return "pages/sections.typ";
  return "pages/extras.typ";
}

function escapeTypstString(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, " ");
}

function safeTypstIdent(slug: string): string {
  return `c_${slug.replace(/[^a-z0-9]/gi, "_")}`;
}

// Deterministically generate crafted/registry.typ for the ephemeral Typst overlay sandbox.
export function generateCraftedRegistryTyp(manifest: CraftedManifest): string {
  const items = manifest.items || [];
  if (items.length === 0) {
    return `// Auto-generated empty crafted registry.
#let CRAFTED_ALTERNATIVES = (week: (), month: (), notes: (), workday: (), weekend: (), toc: ())
#let CRAFTED_TEMPLATES = ()
#let CRAFTED_PAGES = ()
#let crafted-alt-meta(slot, id) = none
#let crafted-page-meta(slug) = none
#let crafted-pages-enabled(cfg, category: none, cadence: none) = ()
#let render-crafted-alternative(slot, id, prof, cfg, ctx) = none
#let render-crafted-template(slug, prof, f) = none
#let render-crafted-page(slug, prof, cfg, ctx) = none
`;
  }

  const imports: string[] = [];
  const altsBySlot: Record<CraftedAltSlot, CraftedItem[]> = {
    week: [],
    month: [],
    notes: [],
    workday: [],
    weekend: [],
    toc: [],
  };
  const templates: CraftedItem[] = [];
  const pages: CraftedItem[] = [];

  for (const it of items) {
    if (!isValidSlug(it.slug)) continue;
    const mod = safeTypstIdent(it.slug);
    imports.push(`#import "items/${it.slug}.typ" as ${mod}`);
    if (it.kind === "alternative" && it.slot && VALID_CRAFTED_SLOTS.has(it.slot)) {
      altsBySlot[it.slot].push(it);
    } else if (it.kind === "page" && it.cadence === "template") {
      templates.push(it);
    } else if (it.kind === "page" && it.cadence) {
      pages.push(it);
    }
  }

  const fmtTuple = (arr: string[]) => (arr.length === 0 ? "()" : `(${arr.join(", ")},)`);

  const altDictEntries = (["week", "month", "notes", "workday", "weekend", "toc"] as CraftedAltSlot[]).map((slot) => {
    const entries = altsBySlot[slot].map(
      (it) =>
        `(id: "${escapeTypstString(it.slug)}", title: "${escapeTypstString(it.title)}", description: "${escapeTypstString(it.description)}")`,
    );
    return `  ${slot}: ${fmtTuple(entries)},`;
  });

  const tplEntries = templates.map(
    (it) =>
      `(slug: "${escapeTypstString(it.slug)}", title: "${escapeTypstString(it.title)}", group: "${escapeTypstString(it.templateGroup || "Structured")}", crafted: true)`,
  );

  const pageEntries = pages.map((it) => {
    const cat = it.cadence === "diary" ? "diary" : "calendar";
    return `(slug: "${escapeTypstString(it.slug)}", title: "${escapeTypstString(it.title)}", pill_label: "${escapeTypstString(it.pillLabel)}", description: "${escapeTypstString(it.description)}", category: "${cat}", cadence: "${escapeTypstString(it.cadence || "diary")}")`;
  });

  const altBranches: string[] = [];
  for (const slot of ["week", "month", "notes", "workday", "weekend", "toc"] as CraftedAltSlot[]) {
    for (const it of altsBySlot[slot]) {
      const mod = safeTypstIdent(it.slug);
      altBranches.push(`  if slot == "${slot}" and id == "${escapeTypstString(it.slug)}" { return ${mod}.render(prof, cfg, ctx) }`);
    }
  }

  const tplBranches = templates.map((it) => {
    const mod = safeTypstIdent(it.slug);
    return `  if slug == "${escapeTypstString(it.slug)}" { return ${mod}.render(prof, f) }`;
  });

  const pageBranches = pages.map((it) => {
    const mod = safeTypstIdent(it.slug);
    return `  if slug == "${escapeTypstString(it.slug)}" { return ${mod}.render(prof, cfg, ctx) }`;
  });

  return `// Auto-generated by Diary Studio overlay from ~/.local/cf-diary/crafted/manifest.json.
${imports.join("\n")}

#let CRAFTED_ALTERNATIVES = (
${altDictEntries.join("\n")}
)

#let CRAFTED_TEMPLATES = ${fmtTuple(tplEntries)}

#let CRAFTED_PAGES = ${fmtTuple(pageEntries)}

#let crafted-alt-meta(slot, id) = {
  for item in CRAFTED_ALTERNATIVES.at(slot, default: ()) {
    if item.id == id { return item }
  }
  none
}

#let crafted-page-meta(slug) = {
  for item in CRAFTED_PAGES {
    if item.slug == slug { return item }
  }
  none
}

#let crafted-pages-enabled(cfg, category: none, cadence: none) = {
  let opts = cfg.at("options", default: (:))
  let enabled = opts.at("enabled_crafted_pages", default: ())
  CRAFTED_PAGES.filter(it =>
    (it.slug in enabled) and
    (category == none or it.category == category) and
    (cadence == none or it.cadence == cadence)
  )
}

#let render-crafted-alternative(slot, id, prof, cfg, ctx) = {
${altBranches.join("\n")}
  none
}

#let render-crafted-template(slug, prof, f) = {
${tplBranches.join("\n")}
  none
}

#let render-crafted-page(slug, prof, cfg, ctx) = {
${pageBranches.join("\n")}
  none
}
`;
}

export async function upsertCraftedItemVersion(
  craftedDir: string,
  meta: {
    slug: string;
    kind: CraftedKind;
    slot?: CraftedAltSlot;
    cadence?: CraftedPageCadence;
    templateGroup?: CraftedTemplateGroup;
    title: string;
    pillLabel: string;
    description: string;
  },
  typstSource: string,
  prompt: string,
  summary: string,
  requestId: string | null = null,
): Promise<CraftedItem> {
  const manifest = await loadCraftedManifest(craftedDir);
  const now = new Date().toISOString();
  let item = manifest.items.find((it) => it.slug === meta.slug);

  let nextVersion = 1;
  if (item) {
    const maxV = item.versions.reduce((acc, v) => Math.max(acc, v.version), 0);
    nextVersion = maxV + 1;
    item.title = meta.title;
    item.pillLabel = meta.pillLabel;
    item.description = meta.description;
    item.activeVersion = nextVersion;
    item.updatedAt = now;
    item.versions.push({
      version: nextVersion,
      createdAt: now,
      summary: summary.slice(0, 200),
      prompt,
      requestId,
    });
  } else {
    item = {
      slug: meta.slug,
      kind: meta.kind,
      slot: meta.slot,
      cadence: meta.cadence,
      templateGroup: meta.templateGroup,
      title: meta.title,
      pillLabel: meta.pillLabel,
      description: meta.description,
      activeVersion: 1,
      versions: [
        {
          version: 1,
          createdAt: now,
          summary: summary.slice(0, 200),
          prompt,
          requestId,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    manifest.items.push(item);
  }

  await mkdir(path.join(craftedDir, "items"), { recursive: true });
  await mkdir(path.join(craftedDir, "versions", meta.slug), { recursive: true });
  await atomicWriteFile(craftedVersionFilePath(craftedDir, meta.slug, nextVersion), typstSource);
  await atomicWriteFile(craftedItemFilePath(craftedDir, meta.slug), typstSource);
  await saveCraftedManifest(craftedDir, manifest);
  return item;
}

export async function switchCraftedItemVersion(
  craftedDir: string,
  slug: string,
  version: number,
): Promise<CraftedItem | null> {
  const manifest = await loadCraftedManifest(craftedDir);
  const item = manifest.items.find((it) => it.slug === slug);
  if (!item) return null;
  if (!item.versions.some((v) => v.version === version)) return null;

  const content = await readFile(craftedVersionFilePath(craftedDir, slug, version), "utf8");
  await atomicWriteFile(craftedItemFilePath(craftedDir, slug), content);
  item.activeVersion = version;
  item.updatedAt = new Date().toISOString();
  await saveCraftedManifest(craftedDir, manifest);
  return item;
}

export async function readCraftedItemSource(
  craftedDir: string,
  slug: string,
  version?: number,
): Promise<string | null> {
  try {
    if (typeof version === "number" && Number.isInteger(version) && version >= 1) {
      return await readFile(craftedVersionFilePath(craftedDir, slug, version), "utf8");
    }
    return await readFile(craftedItemFilePath(craftedDir, slug), "utf8");
  } catch (err: any) {
    if (err?.code === "ENOENT") return null;
    throw err;
  }
}

export async function deleteCraftedItem(craftedDir: string, slug: string): Promise<CraftedItem | null> {
  const manifest = await loadCraftedManifest(craftedDir);
  const idx = manifest.items.findIndex((it) => it.slug === slug);
  if (idx < 0) return null;
  const [removed] = manifest.items.splice(idx, 1);
  await saveCraftedManifest(craftedDir, manifest);
  await rm(craftedItemFilePath(craftedDir, slug), { force: true }).catch(() => undefined);
  await rm(path.join(craftedDir, "versions", slug), { recursive: true, force: true }).catch(() => undefined);
  return removed ?? null;
}

// Build a focused, self-contained Typst authoring prompt for the embedded LLM.
// The LLM ONLY edits `crafted/items/<slug>.typ` and never needs to touch planner.typ or built-in pages.
// Dual-orientation contract (SETUP.md section 7): the prompt states both page sizes
// for both crafted signatures and requires one adaptive render function.
export function buildCraftLlmPrompt(opts: {
  item: {
    slug: string;
    kind: CraftedKind;
    slot?: CraftedAltSlot;
    cadence?: CraftedPageCadence;
    templateGroup?: CraftedTemplateGroup;
    title: string;
    pillLabel: string;
    description: string;
  };
  userPrompt: string;
  isRefine: boolean;
  useReferenceLayout?: boolean;
  previewPageId: string;
  profile: string;
  configName?: string;
}): string {
  const { item, userPrompt, isRefine, useReferenceLayout, previewPageId, profile } = opts;
  const configName = opts.configName || "2027";
  const targetFile = craftedItemRelPath(item.slug);
  const refFile = referenceFileForCraft(item.kind, item.slot, item.cadence);
  const isTemplate = item.kind === "page" && item.cadence === "template";

  const dualOrientationInvariants = [
    "- One render function must produce an intentional layout in BOTH portrait and landscape. Do not create separate orientation-specific files or change the function signature.",
    "- Standard page sizes are 460.8 x 614.4 pt (portrait, 3:4) and 614.4 x 460.8 pt (landscape, 4:3). These are reference sizes, not layout constants. Always use the supplied page and frame dimensions.",
    "- Branch on the supplied frame dimensions. Adapt columns, rows, spacing, label widths and detail to the available width and height. Do not rotate or uniformly scale a portrait layout.",
    "- Never hardcode portrait-only coordinates, page heights, body heights, bottom edges or fixed row counts that can overflow a shorter frame.",
    "- Keep all ink strictly inside the supplied body bounds in both orientations. Keep tap targets at least 20 pt (7 mm), avoid overlapping labels, and respect the host navigation and footer areas.",
    "- Preserve the same logical page content and semantic link targets in both orientations. Render exactly one page of content.",
  ];

  const ctxFields =
    item.slot === "week"
      ? ", week (has .iso_year, .iso_week, .days array of 7 datetimes), owner_month, week_start, weekday_shorts, prev_week_lbl, next_week_lbl, holidays"
      : item.slot === "month"
        ? ", month, month_name, week_start, rows (2D array of datetimes), holidays, month_holidays"
        : item.slot === "workday" || item.slot === "weekend"
          ? ", date, month, day, weekday, holidays"
          : item.slot === "toc"
            ? ", title, kicker, items (array of (badge, title, meta, dest, accent)), all_items, page_num, total_pages"
            : item.cadence === "quarterly"
              ? ", slug, title, subtitle, quarter (1..4)"
              : item.cadence === "monthly"
                ? ", slug, title, subtitle, month (1..12), month_name"
                : item.cadence === "weekly"
                  ? ", slug, title, subtitle, week, owner_month"
                  : ", slug, title, subtitle (year only where the host provides it)";

  const contractLines = isTemplate
    ? [
        `Export EXACTLY one Typst function in \`${targetFile}\`:`,
        `  #let render(prof, f) = { ... }`,
        "- f is a frame dictionary containing pw, ph, ml, mr, w, top, bot and h. These dimensions are Typst lengths.",
        "- f.pw x f.ph is the full page size: normally 460.8 x 614.4 pt in portrait or 614.4 x 460.8 pt in landscape. f.w x f.h is the actual available drawing frame.",
        "- Use let wide = f.w > f.h to select the landscape arrangement. Derive column widths from f.w and row counts, spacing and detail from f.h. Check the last element against f.bot.",
        "- The same function must work in all three host frames: standalone headerless export, diary Templates section, and a section item below its header. The drawing frame changes even when the full page size is unchanged.",
        "- Render strictly inside x in [f.ml .. f.ml + f.w] and y in [f.top .. f.bot].",
        "- The host ALREADY renders page-anchor and header nav (when headerless: false) or pure canvas (when headerless: true). Do NOT call page-anchor, top-nav, or page-footer.",
        "- Import helpers from \`../../lib/components.typ\` (p-pt, p-mm, p-col, sans, mono, hrule, vrule, section-label, lined-block, task-list-block, priorities-block, dot-grid-box, dot-notes-block, habit-tracker-block).",
      ]
    : [
        `Export EXACTLY one Typst function in \`${targetFile}\`:`,
        `  #let render(prof, cfg, ctx) = { ... }`,
        "- ctx supplies pw, ph, ml, mr, body_top, body_bot, body_w, body_h and available, plus the context fields for this page or alternative. Geometry values are Typst lengths.",
        "- ctx.pw x ctx.ph is the full page size: normally 460.8 x 614.4 pt in portrait or 614.4 x 460.8 pt in landscape.",
        "- Use let wide = ctx.pw > ctx.ph to select the landscape arrangement. Derive the actual layout from ctx.body_w and ctx.body_h. Body bounds vary by page type and host.",
        "- Use ctx.body_top as the starting y coordinate and ctx.body_bot as the final limit. Adapt rows, columns and spacing so the last element fits, including labels and strokes.",
        "- Render strictly inside x in [ctx.ml .. ctx.ml + ctx.body_w] and y in [ctx.body_top .. ctx.body_bot].",
        "- The host ALREADY renders page-anchor, top-nav, page header, reciprocal nav pills, and page-footer. Do NOT call page-anchor, top-nav, or page-footer.",
        `- ctx also provides the context fields for this item:${ctxFields}.`,
        "- Import helpers from \`../../lib/components.typ\`, \`../../lib/calendar.typ\`, and \`../../lib/nav.typ\` (note two \`../..\` because file lives in \`crafted/items/\`).",
        "- Any internal link MUST use \`safe-link(dest, ctx.available, ...)\` with semantic labels from \`../../lib/nav.typ\` and tap targets at least 20 pt tall.",
      ];

  const verifyProfiles = [...new Set(["manta", "rmpro", profile])];
  const verifyCommands = verifyProfiles
    .flatMap((p) => [
      `  typst compile --font-path assets/fonts --input profile=${p} --input config=config/${configName}.yaml --input mode=page --input page_type=${previewPageId} --input orientation=portrait planner.typ /tmp/craft-check.pdf`,
      `  typst compile --font-path assets/fonts --input profile=${p} --input config=config/${configName}.yaml --input mode=page --input page_type=${previewPageId} --input orientation=landscape planner.typ /tmp/craft-check.pdf`,
    ])
    .join("\n");

  const lines = [
    "You are the embedded Diary 2027 Typst page designer.",
    `Task: ${isRefine ? "Refine" : "Craft"} a ${
      item.kind === "alternative"
        ? `layout alternative for '${item.slot}'`
        : item.cadence === "template"
          ? `new '${item.templateGroup || "Structured"}' template page`
          : `new '${item.cadence}' diary page`
    }.`,
    `Title: ${item.title} (slug: ${item.slug}, nav pill: ${item.pillLabel})`,
    item.description ? `Description: ${item.description}` : "",
    "",
    "Strict design & safety invariants:",
    "- ONLY create or edit `" + targetFile + "`. Do NOT modify `planner.typ`, `pages/*.typ`, `lib/*.typ`, `config/*.yaml`, or `crafted/registry.typ`.",
    ...dualOrientationInvariants,
    "- Must look crisp and clean on BOTH Supernote Manta (grayscale) and reMarkable Paper Pro (subtle color accent via p-col(prof, \"accent\")) in BOTH orientations.",
    "- Fonts: Poppins (via sans(...)) and Noto Sans Mono (via mono(...)) ONLY. Never hardcode Inter, Roboto, or Arial.",
    "- Colors: ALWAYS use p-col(prof, \"ink\" | \"mid\" | \"line\" | \"faint\" | \"accent\" | \"dot\" | \"base\"); never hardcode raw RGB colors except ultra-subtle shading if needed.",
    "- Use Typst `place(top + left, dx: ..., dy: ...)` layout style matching the existing planner pages so content never overflows onto a second page in EITHER orientation.",
    "",
    "Module contract:",
    ...contractLines,
    "",
    useReferenceLayout
      ? `Reference idiom: inspect \`${refFile}\` and \`lib/components.typ\` first to match the planner's visual language, typography hierarchy, and spacing (note how built-in renderers branch on the frame for landscape).`
      : `Tip: inspect \`lib/components.typ\` (and optionally \`${refFile}\`) for reusable block helpers and visual style; note how built-in renderers branch on the frame for landscape.`,
    "",
    `After writing \`${targetFile}\`, if shell commands are available, verify the exact preview page in BOTH orientations with:`,
    verifyCommands,
    "If your compile tool only supports sampler mode, do not claim that it verified the preview page or both orientations. Diary Studio independently runs the mandatory verification matrix (profiles x orientations) and blocks saving on any failure.",
    "Do NOT render PNGs yourself (Diary Studio compiles and renders previews automatically). Summarize the design and explain how it adapts between portrait and landscape.",
    "",
    `User design brief (${isRefine ? "refinement" : "initial craft"}):`,
    userPrompt,
  ].filter((x) => x !== undefined);

  return lines.join("\n");
}
