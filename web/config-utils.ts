// Pure validation, normalization, and page-count math mirroring planner.typ.

export interface ProjectItem {
  slug: string;
  title: string;
  area?: string | null;
}

export interface AreaItem {
  slug: string;
  title: string;
}

export interface CustomPageItem {
  slug: string;
  title: string;
  style: string;
  enabled?: boolean;
}

export interface NoteSectionPageItem {
  template: string;
  copies: number;
}

export interface NoteSectionItem {
  slug: string;
  title: string;
  copies: number;
  enabled?: boolean;
  pages: NoteSectionPageItem[];
}

export interface HolidayItem {
  date: string;
  name: string;
  short?: string;
  region: string;
}

export interface FixedDateItem {
  date: string;
  name: string;
  short?: string;
}

export type WorkdayVariant = "classic" | "deep-work" | "cornell" | "reflection";
export type WeekendVariant = "plans-diary" | "open-journal" | "same-as-workday";
export type DailyNotesStyle = "dotted" | "lined" | "blank";

export interface PlannerConfig {
  year: number;
  week_start: "monday" | "sunday";
  include_2026_w53: boolean;
  options: {
    weekday_notes_page: boolean;
    weekday_notes_style: string;
    weekend_lighter: boolean;
    week_variant: string;
    month_variant: string;
    workday_variant: string;
    weekend_variant: string;
    holiday_regions: string[];
    include: {
      year: boolean;
      year_goals: boolean;
      reading_log: boolean;
      tv_log: boolean;
      quarters: boolean;
      projects: boolean;
      areas: boolean;
      months: boolean;
      month_habits: boolean;
      month_fitness: boolean;
      month_gratitude: boolean;
      month_review: boolean;
      weeks: boolean;
      days: boolean;
      notes_pool: boolean;
    };
    enabled_templates: string[];
    enabled_crafted_pages: string[];
    custom_pages: CustomPageItem[];
    note_sections: NoteSectionItem[];
  };
  holidays: HolidayItem[];
  fixed_dates: FixedDateItem[];
  projects: {
    notes_per_item: number;
    spares: number;
    items: ProjectItem[];
  };
  areas: {
    notes_per_item: number;
    spares: number;
    items: AreaItem[];
  };
  notes_pool: {
    index: boolean;
    dotted: number;
    lined: number;
    blank: number;
  };
  templates: Record<string, any>;
}

export interface PageBreakdown {
  year: number;
  year_goals: number;
  reading_log: number;
  tv_log: number;
  quarters: number;
  projects: number;
  areas: number;
  months: number;
  month_habits: number;
  month_fitness: number;
  month_gratitude: number;
  month_review: number;
  weeks: number;
  days_weekday: number;
  days_weekend: number;
  weekday_notes: number;
  notes_pool: number;
  note_sections: number;
  custom_pages: number;
  crafted_pages: number;
  hub: number;
  templates_section: number;
  total: number;
}

export interface CraftedConfigContext {
  alternatives?: Partial<Record<"week" | "month" | "notes" | "workday" | "weekend", string[]>>;
  templates?: string[];
  pages?: Array<{ slug: string; cadence: string }>;
}

export function templatesIndexPageCount(enabledCount: number): number {
  if (enabledCount <= 0) return 0;
  return enabledCount <= 30 ? 1 : Math.ceil(enabledCount / 24);
}

export function notesTocPageCount(poolLen: number, sectionCopiesLen: number): number {
  if (sectionCopiesLen <= 0) {
    return poolLen > 0 ? 1 : 0;
  }
  return Math.max(1, Math.ceil((poolLen + sectionCopiesLen) / 26));
}

export const TEMPLATE_CATALOG = [
  { slug: "meeting-notes", title: "Meeting Notes", group: "Structured" },
  { slug: "one-on-one", title: "1:1 / Stakeholder Notes", group: "Structured" },
  { slug: "future-log", title: "Future Log (6 Months)", group: "Structured" },
  { slug: "brain-dump", title: "Brain Dump & Inbox", group: "Structured" },
  { slug: "eisenhower", title: "Eisenhower Priority Matrix", group: "Structured" },
  { slug: "finance", title: "Finance & Budget Tracker", group: "Structured" },
  { slug: "mood-sleep", title: "Mood & Sleep Tracker", group: "Structured" },
  { slug: "travel", title: "Travel & Trip Planner", group: "Structured" },
  { slug: "kanban", title: "Kanban / Sprint Board", group: "Structured" },
  { slug: "decision-journal", title: "Decision Journal", group: "Structured" },
  { slug: "home-maintenance", title: "Home Maintenance & Cleaning", group: "Structured" },
  { slug: "paper-dotted", title: "Dotted (5 mm)", group: "Paper" },
  { slug: "paper-lined", title: "Lined", group: "Paper" },
  { slug: "paper-blank", title: "Blank (Nude)", group: "Paper" },
  { slug: "paper-hexagonal", title: "Hexagonal", group: "Paper" },
  { slug: "paper-storybook", title: "Storybook", group: "Paper" },
  { slug: "paper-slides", title: "Slides / Storyboard", group: "Paper" },
  { slug: "paper-isometric", title: "Isometric", group: "Paper" },
] as const;

export const ALLOWED_TEMPLATE_SLUGS = new Set<string>(TEMPLATE_CATALOG.map((t) => t.slug));

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_STYLES = new Set(["dotted", "lined", "blank"]);
const VALID_WEEK_STARTS = new Set(["monday", "sunday"]);
const VALID_WORKDAY_VARIANTS = new Set(["classic", "deep-work", "cornell", "reflection"]);
const VALID_WEEKEND_VARIANTS = new Set(["plans-diary", "open-journal", "same-as-workday"]);
const HHMM_RE = /^(?:([01]\d|2[0-3]):([0-5]\d)|24:00)$/;

function parseHhmmMinutes(s: unknown): number | null {
  if (typeof s !== "string") return null;
  const m = HHMM_RE.exec(s.trim());
  if (!m) return null;
  if (s.trim() === "24:00") return 24 * 60;
  return Number(m[1]) * 60 + Number(m[2]);
}

const FORBIDDEN_FONTS = new Set(["inter", "roboto", "arial"]);

export function isValidSlug(s: unknown): s is string {
  return typeof s === "string" && SLUG_RE.test(s);
}

export function slugify(input: string): string {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return cleaned || "item";
}

// Normalize a parsed YAML config using exact Typst-compatible defaults (omitted include flags default to true).
export function normalizeConfig(raw: unknown): PlannerConfig {
  const src = raw && typeof raw === "object" ? (raw as Record<string, any>) : {};
  const opts = src.options && typeof src.options === "object" ? src.options : {};
  const inc = opts.include && typeof opts.include === "object" ? opts.include : {};
  const projs = src.projects && typeof src.projects === "object" ? src.projects : {};
  const areas = src.areas && typeof src.areas === "object" ? src.areas : {};
  const np = src.notes_pool && typeof src.notes_pool === "object" ? src.notes_pool : {};

  const weekendLighter = opts.weekend_lighter ?? true;
  const weekendVariant = opts.weekend_variant ?? (weekendLighter ? "plans-diary" : "same-as-workday");

  return {
    ...src,
    year: src.year ?? 2027,
    week_start: src.week_start ?? "monday",
    include_2026_w53: src.include_2026_w53 ?? true,
    options: {
      weekday_notes_page: opts.weekday_notes_page ?? false,
      weekday_notes_style: opts.weekday_notes_style ?? "dotted",
      weekend_lighter: weekendVariant !== "same-as-workday",
      week_variant: opts.week_variant ?? "classic",
      month_variant: opts.month_variant ?? "classic",
      workday_variant: opts.workday_variant ?? "classic",
      weekend_variant: weekendVariant,
      holiday_regions: Array.isArray(opts.holiday_regions) ? [...opts.holiday_regions] : ["DE-NRW", "US"],
      include: {
        year: inc.year ?? true,
        year_goals: inc.year_goals ?? true,
        reading_log: inc.reading_log ?? true,
        tv_log: inc.tv_log ?? true,
        quarters: inc.quarters ?? true,
        projects: inc.projects ?? true,
        areas: inc.areas ?? true,
        months: inc.months ?? true,
        month_habits: inc.month_habits ?? true,
        month_fitness: inc.month_fitness ?? true,
        month_gratitude: inc.month_gratitude ?? true,
        month_review: inc.month_review ?? true,
        weeks: inc.weeks ?? true,
        days: inc.days ?? true,
        notes_pool: inc.notes_pool ?? true,
      },
      enabled_templates: Array.isArray(opts.enabled_templates)
        ? opts.enabled_templates.filter((s: unknown): s is string => typeof s === "string")
        : [],
      enabled_crafted_pages: Array.isArray(opts.enabled_crafted_pages)
        ? opts.enabled_crafted_pages.filter((s: unknown): s is string => typeof s === "string")
        : [],
      custom_pages: Array.isArray(opts.custom_pages)
        ? opts.custom_pages.map((c: any) => ({
            slug: c?.slug,
            title: c?.title,
            style: c?.style ?? "dotted",
            enabled: c?.enabled ?? true,
          }))
        : [],
      note_sections: Array.isArray(opts.note_sections)
        ? opts.note_sections.map((s: any) => ({
            slug: s?.slug,
            title: s?.title,
            copies: s?.copies ?? 1,
            enabled: s?.enabled ?? true,
            pages: Array.isArray(s?.pages)
              ? s.pages.map((p: any) => ({
                  template: p?.template ?? "dotted",
                  copies: p?.copies ?? 1,
                }))
              : [],
          }))
        : [],
    },
    holidays: Array.isArray(src.holidays) ? src.holidays : [],
    fixed_dates: Array.isArray(src.fixed_dates) ? src.fixed_dates : [],
    projects: {
      notes_per_item: projs.notes_per_item ?? 0,
      spares: projs.spares ?? 0,
      items: Array.isArray(projs.items)
        ? projs.items.map((p: any) => ({
            ...p,
            title: typeof p?.title === "string" ? p.title : "",
          }))
        : [],
    },
    areas: {
      notes_per_item: areas.notes_per_item ?? 0,
      spares: areas.spares ?? 0,
      items: Array.isArray(areas.items) ? areas.items : [],
    },
    notes_pool: {
      index: np.index ?? true,
      dotted: np.dotted ?? 0,
      lined: np.lined ?? 0,
      blank: np.blank ?? 0,
    },
    templates: src.templates && typeof src.templates === "object" ? src.templates : {},
  } as PlannerConfig;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function countWeekdaysAndWeekends(year: number, weekStart: "monday" | "sunday"): { weekdays: number; weekends: number; weeks: number } {
  const totalDays = isLeapYear(year) ? 366 : 365;
  let weekdays = 0;
  let weekends = 0;
  for (let i = 0; i < totalDays; i++) {
    const d = new Date(Date.UTC(year, 0, 1 + i));
    const wd = d.getUTCDay();
    if (wd === 0 || wd === 6) weekends++;
    else weekdays++;
  }
  const jan1 = new Date(Date.UTC(year, 0, 1));
  const jan1Offset = weekStart === "sunday" ? jan1.getUTCDay() : (jan1.getUTCDay() + 6) % 7;
  const firstStart = Date.UTC(year, 0, 1 - jan1Offset);
  const dec31 = Date.UTC(year, 11, 31);
  let weeks = 0;
  for (let cur = firstStart; cur <= dec31; cur += 7 * 86400 * 1000) {
    weeks++;
  }
  return { weekdays, weekends, weeks };
}

export function computePageBreakdown(rawCfg: PlannerConfig, craftedCtx?: CraftedConfigContext): PageBreakdown {
  const cfg = normalizeConfig(rawCfg);
  const inc = cfg.options.include;
  const ws = cfg.week_start === "sunday" ? "sunday" : "monday";
  const { weekdays, weekends, weeks } = countWeekdaysAndWeekends(cfg.year, ws);

  const yearPages = inc.year ? 1 : 0;
  const yearGoalsPages = inc.year_goals ? 1 : 0;
  const readingLogPages = inc.reading_log ? 1 : 0;
  const tvLogPages = inc.tv_log ? 1 : 0;
  const quarterPages = inc.quarters ? 4 : 0;

  const projItems = cfg.projects.items.length;
  const projSpares = Math.max(0, cfg.projects.spares);
  const projNotes = Math.max(0, cfg.projects.notes_per_item);
  const projTotalSlots = projItems + projSpares;
  const projectPages = inc.projects && projTotalSlots > 0 ? 1 + projTotalSlots * (1 + projNotes) : 0;

  const areaItems = cfg.areas.items.length;
  const areaSpares = Math.max(0, cfg.areas.spares);
  const areaNotes = Math.max(0, cfg.areas.notes_per_item);
  const areaTotalSlots = areaItems + areaSpares;
  const areaPages = inc.areas && areaTotalSlots > 0 ? 1 + areaTotalSlots * (1 + areaNotes) : 0;

  const monthPages = inc.months ? 12 : 0;
  const monthHabitsPages = inc.month_habits ? 12 : 0;
  const monthFitnessPages = inc.month_fitness ? 12 : 0;
  const monthGratitudePages = inc.month_gratitude ? 12 : 0;
  const monthReviewPages = inc.month_review ? 12 : 0;
  const weekPages = inc.weeks ? weeks : 0;
  const daysWeekday = inc.days ? weekdays : 0;
  const daysWeekend = inc.days ? weekends : 0;
  const weekdayNotes = inc.days && cfg.options.weekday_notes_page ? weekdays : 0;

  const poolCount =
    Math.max(0, cfg.notes_pool.dotted) +
    Math.max(0, cfg.notes_pool.lined) +
    Math.max(0, cfg.notes_pool.blank);
  const effPoolCount = inc.notes_pool ? poolCount : 0;

  let sectionCopiesCount = 0;
  let noteSectionPages = 0;
  for (const sec of cfg.options.note_sections || []) {
    if (sec.enabled === false) continue;
    const copies = Math.max(0, sec.copies || 0);
    const pagesPerCopy = (sec.pages || []).reduce((acc, p) => acc + Math.max(0, p.copies || 0), 0);
    if (copies > 0 && pagesPerCopy > 0) {
      sectionCopiesCount += copies;
      noteSectionPages += copies * pagesPerCopy;
    }
  }
  const notesIndexPages = cfg.notes_pool.index !== false ? notesTocPageCount(effPoolCount, sectionCopiesCount) : 0;
  const notesPoolPages = notesIndexPages + effPoolCount;

  const customPages = cfg.options.custom_pages.filter((c) => c.enabled !== false).length;
  const enabledTplCount = cfg.options.enabled_templates.length;
  const templatesSectionPages = enabledTplCount > 0 ? templatesIndexPageCount(enabledTplCount) + enabledTplCount : 0;

  let craftedPagesCount = 0;
  const enabledCraftedSlugs = new Set(cfg.options.enabled_crafted_pages || []);
  for (const cp of craftedCtx?.pages || []) {
    if (!enabledCraftedSlugs.has(cp.slug)) continue;
    if (cp.cadence === "yearly" || cp.cadence === "diary") craftedPagesCount += 1;
    else if (cp.cadence === "quarterly" && inc.quarters) craftedPagesCount += 4;
    else if (cp.cadence === "monthly") craftedPagesCount += 12;
    else if (cp.cadence === "weekly") craftedPagesCount += weeks;
  }
  const hubPages = craftedPagesCount > 0 ? 1 : 0;

  const total =
    yearPages +
    hubPages +
    yearGoalsPages +
    readingLogPages +
    tvLogPages +
    quarterPages +
    projectPages +
    areaPages +
    monthPages +
    monthHabitsPages +
    monthFitnessPages +
    monthGratitudePages +
    monthReviewPages +
    weekPages +
    daysWeekday +
    daysWeekend +
    weekdayNotes +
    notesPoolPages +
    noteSectionPages +
    customPages +
    craftedPagesCount +
    templatesSectionPages;

  return {
    year: yearPages,
    year_goals: yearGoalsPages,
    reading_log: readingLogPages,
    tv_log: tvLogPages,
    quarters: quarterPages,
    projects: projectPages,
    areas: areaPages,
    months: monthPages,
    month_habits: monthHabitsPages,
    month_fitness: monthFitnessPages,
    month_gratitude: monthGratitudePages,
    month_review: monthReviewPages,
    weeks: weekPages,
    days_weekday: daysWeekday,
    days_weekend: daysWeekend,
    weekday_notes: weekdayNotes,
    notes_pool: notesPoolPages,
    note_sections: noteSectionPages,
    custom_pages: customPages,
    crafted_pages: craftedPagesCount,
    hub: hubPages,
    templates_section: templatesSectionPages,
    total,
  };
}

export function validateConfig(
  raw: unknown,
  craftedCtx?: CraftedConfigContext,
): { ok: true; config: PlannerConfig } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["Config must be an object"] };
  }
  const c = normalizeConfig(raw);

  const validWeekVariants = new Set(["classic", ...(craftedCtx?.alternatives?.week || [])]);
  const validMonthVariants = new Set(["classic", ...(craftedCtx?.alternatives?.month || [])]);
  const validWorkdayVariants = new Set([...VALID_WORKDAY_VARIANTS, ...(craftedCtx?.alternatives?.workday || [])]);
  const validWeekendVariants = new Set([...VALID_WEEKEND_VARIANTS, ...(craftedCtx?.alternatives?.weekend || [])]);
  const validNotesStyles = new Set([...VALID_STYLES, ...(craftedCtx?.alternatives?.notes || [])]);
  const validTemplateSlugs = new Set([...ALLOWED_TEMPLATE_SLUGS, ...(craftedCtx?.templates || [])]);
  const validCraftedPages = new Set((craftedCtx?.pages || []).map((p) => p.slug));

  if (!Number.isInteger(c.year) || c.year < 2020 || c.year > 2100) {
    errors.push("year must be an integer between 2020 and 2100");
  }
  if (!VALID_WEEK_STARTS.has(c.week_start)) {
    errors.push("week_start must be 'monday' or 'sunday'");
  }
  if (!validWeekVariants.has(c.options.week_variant)) {
    errors.push(`options.week_variant '${c.options.week_variant}' is not a known week layout`);
  }
  if (!validMonthVariants.has(c.options.month_variant)) {
    errors.push(`options.month_variant '${c.options.month_variant}' is not a known month layout`);
  }
  if (!validWorkdayVariants.has(c.options.workday_variant)) {
    errors.push("options.workday_variant must be classic, deep-work, cornell, reflection, or a crafted workday alternative");
  }
  if (!validWeekendVariants.has(c.options.weekend_variant)) {
    errors.push("options.weekend_variant must be plans-diary, open-journal, same-as-workday, or a crafted weekend alternative");
  }
  if (!validNotesStyles.has(c.options.weekday_notes_style)) {
    errors.push("options.weekday_notes_style must be dotted, lined, blank, or a crafted notes style");
  }

  // Validate required templates structure so saved configs always render cleanly in Typst
  const tmpl = c.templates;
  if (!tmpl || typeof tmpl !== "object") {
    errors.push("templates section is required");
  } else {
    if (!tmpl.day_weekday || !Array.isArray(tmpl.day_weekday.left) || !Array.isArray(tmpl.day_weekday.right)) {
      errors.push("templates.day_weekday must define left and right block arrays");
    } else {
      const sched = tmpl.day_weekday.left.find((b: any) => b?.type === "schedule");
      if (sched) {
        if (
          !Number.isInteger(sched.start_hour) ||
          !Number.isInteger(sched.end_hour) ||
          sched.start_hour < 0 ||
          sched.end_hour > 24 ||
          sched.start_hour >= sched.end_hour
        ) {
          errors.push("templates.day_weekday schedule start_hour/end_hour must be integers satisfying 0 <= start_hour < end_hour <= 24");
        }
        if (sched.working_hours !== undefined) {
          if (!Array.isArray(sched.working_hours)) {
            errors.push("templates.day_weekday schedule working_hours must be an array");
          } else {
            for (const [wi, wh] of sched.working_hours.entries()) {
              const sm = parseHhmmMinutes(wh?.start);
              const em = parseHhmmMinutes(wh?.end);
              if (sm === null || em === null || sm >= em) {
                errors.push(`templates.day_weekday working_hours[${wi}] must have valid HH:MM start < end (up to 24:00)`);
              }
            }
          }
        }
      }
      const top = tmpl.day_weekday.right.find((b: any) => b?.type === "top_priorities");
      if (top && (!Number.isInteger(top.count) || top.count < 1 || top.count > 5)) {
        errors.push("templates.day_weekday top_priorities.count must be 1..5");
      }
      const tasks = tmpl.day_weekday.right.find((b: any) => b?.type === "task_list");
      if (tasks && (!Number.isInteger(tasks.count) || tasks.count < 1 || tasks.count > 10)) {
        errors.push("templates.day_weekday task_list.count must be 1..10");
      }
    }
    if (!tmpl.day_weekend || !Array.isArray(tmpl.day_weekend.top) || !Array.isArray(tmpl.day_weekend.bottom)) {
      errors.push("templates.day_weekend must define top and bottom block arrays");
    } else {
      const wt = tmpl.day_weekend.top.find((b: any) => b?.type === "task_list");
      if (wt && (!Number.isInteger(wt.count) || wt.count < 1 || wt.count > 8)) {
        errors.push("templates.day_weekend task_list.count must be 1..8");
      }
    }
    if (!tmpl.week || !Array.isArray(tmpl.week.blocks)) {
      errors.push("templates.week.blocks must be an array");
    } else {
      const hb = tmpl.week.blocks.find((b: any) => b?.type === "habit_tracker");
      if (hb && (!Number.isInteger(hb.rows) || hb.rows < 1 || hb.rows > 6)) {
        errors.push("templates.week habit_tracker.rows must be 1..6");
      }
    }
    if (!tmpl.month || !Array.isArray(tmpl.month.blocks)) {
      errors.push("templates.month.blocks must be an array");
    } else {
      const mg = tmpl.month.blocks.find((b: any) => b?.type === "month_goals");
      if (mg && (!Number.isInteger(mg.lines) || mg.lines < 1 || mg.lines > 6)) {
        errors.push("templates.month month_goals.lines must be 1..6");
      }
    }
    if (!tmpl.project || !Array.isArray(tmpl.project.blocks)) {
      errors.push("templates.project.blocks must be an array");
    } else {
      for (const [i, blk] of tmpl.project.blocks.entries()) {
        if (!blk || typeof blk !== "object" || typeof blk.type !== "string" || !blk.type.trim() || typeof blk.label !== "string" || !blk.label.trim()) {
          errors.push(`templates.project.blocks[${i}] must define non-empty string type and label`);
        }
      }
    }
    if (!tmpl.area || !Array.isArray(tmpl.area.blocks)) {
      errors.push("templates.area.blocks must be an array");
    } else {
      for (const [i, blk] of tmpl.area.blocks.entries()) {
        if (!blk || typeof blk !== "object" || typeof blk.type !== "string" || !blk.type.trim() || typeof blk.label !== "string" || !blk.label.trim()) {
          errors.push(`templates.area.blocks[${i}] must define non-empty string type and label`);
        }
      }
    }
    for (const [name, arr] of [
      ["day_weekday.left", tmpl.day_weekday?.left],
      ["day_weekday.right", tmpl.day_weekday?.right],
      ["day_weekend.top", tmpl.day_weekend?.top],
      ["day_weekend.bottom", tmpl.day_weekend?.bottom],
      ["week.blocks", tmpl.week?.blocks],
      ["month.blocks", tmpl.month?.blocks],
    ] as const) {
      if (Array.isArray(arr)) {
        for (const [i, blk] of arr.entries()) {
          if (!blk || typeof blk !== "object" || typeof blk.type !== "string" || !blk.type.trim()) {
            errors.push(`templates.${name}[${i}] must be an object with non-empty string type`);
          }
        }
      }
    }
  }

  // Validate areas
  const areaSlugs = new Set<string>();
  for (const [i, a] of c.areas.items.entries()) {
    if (!isValidSlug(a.slug)) errors.push(`areas.items[${i}].slug '${a.slug}' must match [a-z0-9-]`);
    if (a.slug?.startsWith("spare-")) errors.push(`areas.items[${i}].slug cannot start with reserved prefix 'spare-'`);
    if (areaSlugs.has(a.slug)) errors.push(`Duplicate area slug: '${a.slug}'`);
    areaSlugs.add(a.slug);
    if (!a.title || typeof a.title !== "string" || !a.title.trim()) {
      errors.push(`areas.items[${i}].title must be non-empty`);
    }
  }
  if (!Number.isInteger(c.areas.spares) || c.areas.spares < 0 || c.areas.spares > 16) {
    errors.push("areas.spares must be an integer 0..16");
  }
  if (!Number.isInteger(c.areas.notes_per_item) || c.areas.notes_per_item < 0 || c.areas.notes_per_item > 4) {
    errors.push("areas.notes_per_item must be an integer 0..4");
  }
  if (c.areas.items.length + c.areas.spares > 20) {
    errors.push("Total areas (active + spares) must be <= 20 to preserve 7 mm index tap targets");
  }

  // Validate projects (empty titles are allowed so slots can be hand-titled on the tablet)
  const projSlugs = new Set<string>();
  for (const [i, p] of c.projects.items.entries()) {
    if (!isValidSlug(p.slug)) errors.push(`projects.items[${i}].slug '${p.slug}' must match [a-z0-9-]`);
    if (p.slug?.startsWith("spare-")) errors.push(`projects.items[${i}].slug cannot start with reserved prefix 'spare-'`);
    if (projSlugs.has(p.slug)) errors.push(`Duplicate project slug: '${p.slug}'`);
    projSlugs.add(p.slug);
    if (typeof p.title !== "string" || p.title.length > 120) {
      errors.push(`projects.items[${i}].title must be a string (max 120 chars)`);
    }
    if (p.area && !areaSlugs.has(p.area)) {
      errors.push(`projects.items[${i}].area '${p.area}' does not match any active area slug`);
    }
  }
  if (!Number.isInteger(c.projects.spares) || c.projects.spares < 0 || c.projects.spares > 20) {
    errors.push("projects.spares must be an integer 0..20");
  }
  if (!Number.isInteger(c.projects.notes_per_item) || c.projects.notes_per_item < 0 || c.projects.notes_per_item > 4) {
    errors.push("projects.notes_per_item must be an integer 0..4");
  }
  if (c.projects.items.length + c.projects.spares > 20) {
    errors.push("Total projects (active + spares) must be <= 20 to preserve 7 mm index tap targets");
  }

  // Validate notes pool
  for (const [k, v] of [
    ["notes_pool.dotted", c.notes_pool.dotted],
    ["notes_pool.lined", c.notes_pool.lined],
    ["notes_pool.blank", c.notes_pool.blank],
  ] as const) {
    if (!Number.isInteger(v) || v < 0 || v > 54) errors.push(`${k} must be an integer 0..54`);
  }
  if (c.notes_pool.dotted + c.notes_pool.lined + c.notes_pool.blank > 54) {
    errors.push("Total notes_pool pages (dotted + lined + blank) must be <= 54 to preserve 7 mm index tap targets");
  }

  // Validate enabled_templates (built-in + crafted templates)
  const seenTpls = new Set<string>();
  for (const [i, slug] of c.options.enabled_templates.entries()) {
    if (!validTemplateSlugs.has(slug)) {
      errors.push(`options.enabled_templates[${i}] '${slug}' is not a known template slug`);
    }
    if (seenTpls.has(slug)) {
      errors.push(`Duplicate template slug in options.enabled_templates: '${slug}'`);
    }
    seenTpls.add(slug);
  }

  // Validate enabled_crafted_pages
  const seenCrafted = new Set<string>();
  for (const [i, slug] of c.options.enabled_crafted_pages.entries()) {
    if (!validCraftedPages.has(slug)) {
      errors.push(`options.enabled_crafted_pages[${i}] '${slug}' is not a known crafted page slug`);
    }
    if (seenCrafted.has(slug)) {
      errors.push(`Duplicate crafted page slug in options.enabled_crafted_pages: '${slug}'`);
    }
    seenCrafted.add(slug);
  }

  // Validate custom pages (accepts simple notes styles OR any built-in/crafted template slug)
  const validNoteOrTemplate = new Set([...validNotesStyles, ...validTemplateSlugs]);
  const customSlugs = new Set<string>();
  for (const [i, cp] of c.options.custom_pages.entries()) {
    if (!isValidSlug(cp.slug)) errors.push(`options.custom_pages[${i}].slug '${cp.slug}' must match [a-z0-9-]`);
    if (customSlugs.has(cp.slug)) errors.push(`Duplicate custom page slug: '${cp.slug}'`);
    customSlugs.add(cp.slug);
    if (!cp.title || typeof cp.title !== "string" || !cp.title.trim()) {
      errors.push(`options.custom_pages[${i}].title must be non-empty`);
    }
    if (!validNoteOrTemplate.has(cp.style)) {
      errors.push(`options.custom_pages[${i}].style '${cp.style}' must be a valid note pattern or template slug`);
    }
  }

  // Validate composable note_sections
  const secSlugs = new Set<string>();
  let totalSecPages = 0;
  for (const [i, sec] of c.options.note_sections.entries()) {
    if (!isValidSlug(sec.slug)) errors.push(`options.note_sections[${i}].slug '${sec.slug}' must match [a-z0-9-]`);
    if (secSlugs.has(sec.slug)) errors.push(`Duplicate note section slug: '${sec.slug}'`);
    secSlugs.add(sec.slug);
    if (!sec.title || typeof sec.title !== "string" || !sec.title.trim()) {
      errors.push(`options.note_sections[${i}].title must be non-empty`);
    }
    if (!Number.isInteger(sec.copies) || sec.copies < 1 || sec.copies > 30) {
      errors.push(`options.note_sections[${i}].copies must be an integer 1..30`);
    }
    if (!Array.isArray(sec.pages) || sec.pages.length === 0) {
      errors.push(`options.note_sections[${i}].pages must include at least one template or note pattern`);
    } else {
      let pagesPerCopy = 0;
      for (const [j, p] of sec.pages.entries()) {
        if (!validNoteOrTemplate.has(p.template)) {
          errors.push(`options.note_sections[${i}].pages[${j}].template '${p.template}' is not a valid note pattern or template slug`);
        }
        if (!Number.isInteger(p.copies) || p.copies < 1 || p.copies > 20) {
          errors.push(`options.note_sections[${i}].pages[${j}].copies must be an integer 1..20`);
        } else {
          pagesPerCopy += p.copies;
        }
      }
      if (sec.enabled !== false && Number.isInteger(sec.copies)) {
        totalSecPages += sec.copies * pagesPerCopy;
      }
    }
  }
  if (totalSecPages > 300) {
    errors.push(`Total enabled note_sections pages (${totalSecPages}) exceeds 300-page safety cap`);
  }

  // Validate fixed dates
  for (const [i, fd] of c.fixed_dates.entries()) {
    if (!ISO_DATE_RE.test(fd.date)) errors.push(`fixed_dates[${i}].date must be YYYY-MM-DD`);
    if (!fd.name || !fd.name.trim()) errors.push(`fixed_dates[${i}].name must be non-empty`);
  }

  if (errors.length === 0) {
    const bd = computePageBreakdown(c);
    if (bd.total === 0) {
      errors.push("At least one page section must be enabled (total pages cannot be 0)");
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, config: c };
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

export function validateProfile(prof: unknown): { ok: true; profile: Record<string, unknown> } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!prof || typeof prof !== "object" || Array.isArray(prof)) {
    return { ok: false, errors: ["Profile must be an object"] };
  }
  const p = prof as Record<string, any>;
  if (!isValidSlug(p.name)) {
    errors.push("profile.name must be a valid slug matching [a-z0-9-] (e.g. manta, rmpro, nomad, scribe)");
  }
  if (!p.device || typeof p.device !== "string") {
    errors.push("profile.device must be a non-empty string");
  }
  if (!p.page || !isFiniteNum(p.page.width_pt) || !isFiniteNum(p.page.height_pt) || p.page.width_pt <= 0 || p.page.height_pt <= 0) {
    errors.push("profile.page.width_pt and height_pt must be positive numbers");
  }
  if (!p.nav_inset_pt || !isFiniteNum(p.nav_inset_pt.left) || !isFiniteNum(p.nav_inset_pt.right)) {
    errors.push("profile.nav_inset_pt.left and right are required numbers");
  }
  if (!p.zones_pt || typeof p.zones_pt !== "object") {
    errors.push("profile.zones_pt is required");
  } else {
    for (const k of ["nav_top", "nav_bottom", "header_top", "header_bottom", "body_top", "body_bottom", "footer_top", "footer_bottom"]) {
      if (!isFiniteNum(p.zones_pt[k])) errors.push(`profile.zones_pt.${k} must be a finite number`);
    }
  }
  if (!p.grid || typeof p.grid !== "object") {
    errors.push("profile.grid is required");
  } else {
    for (const k of ["dot_spacing_mm", "min_tap_mm", "tap_gap_mm", "hour_height_mm"]) {
      if (!isFiniteNum(p.grid[k]) || p.grid[k] <= 0) errors.push(`profile.grid.${k} must be a positive number`);
    }
  }
  if (!p.fonts || typeof p.fonts.sans !== "string" || typeof p.fonts.mono !== "string" || !p.fonts.sans.trim() || !p.fonts.mono.trim()) {
    errors.push("profile.fonts.sans and mono are required strings");
  } else {
    if (FORBIDDEN_FONTS.has(p.fonts.sans.toLowerCase().trim()) || FORBIDDEN_FONTS.has(p.fonts.mono.toLowerCase().trim())) {
      errors.push("Fonts must not be Inter, Roboto, or Arial (per AGENTS.md)");
    }
  }
  if (!p.colors || typeof p.colors !== "object") {
    errors.push("profile.colors is required");
  } else {
    for (const key of ["base", "ink", "mid", "line", "faint", "accent", "dot"]) {
      if (!HEX_COLOR_RE.test(String(p.colors[key] ?? ""))) {
        errors.push(`profile.colors.${key} must be a 6-digit hex color like #1e66f5`);
      }
    }
  }
  if (!p.strokes_pt || typeof p.strokes_pt !== "object") {
    errors.push("profile.strokes_pt is required");
  } else {
    for (const key of ["hairline", "rule", "heavy", "dot_radius"]) {
      const v = p.strokes_pt[key];
      if (!isFiniteNum(v) || v <= 0 || v > 5) {
        errors.push(`profile.strokes_pt.${key} must be a number in (0, 5]`);
      }
    }
  }
  if (!p.margins_pt || typeof p.margins_pt !== "object") {
    errors.push("profile.margins_pt is required");
  } else {
    for (const key of ["top", "bottom", "left", "right"]) {
      const v = p.margins_pt[key];
      if (!isFiniteNum(v) || v < 0 || v > 100) {
        errors.push(`profile.margins_pt.${key} must be a number in [0, 100]`);
      }
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, profile: p };
}

export const PAGE_CATALOG = [
  { id: "year", label: "Year Index", group: "Calendar", file: "pages/year.typ" },
  { id: "year-goals", label: "Annual Goals & Compass", group: "Calendar", file: "pages/extras.typ" },
  { id: "reading-log", label: "Reading Log (Books)", group: "Calendar", file: "pages/extras.typ" },
  { id: "tv-log", label: "TV & Film Log", group: "Calendar", file: "pages/extras.typ" },
  { id: "quarter-1", label: "Quarterly Planner (Q1)", group: "Calendar", file: "pages/extras.typ" },
  { id: "month-jan", label: "Month (January)", group: "Calendar", file: "pages/month.typ" },
  { id: "month-may", label: "Month (May · 5 holidays)", group: "Calendar", file: "pages/month.typ" },
  { id: "month-habits", label: "Monthly Habit Grid", group: "Calendar", file: "pages/extras.typ" },
  { id: "month-fitness", label: "Monthly Fitness Log", group: "Calendar", file: "pages/extras.typ" },
  { id: "month-gratitude", label: "Monthly Gratitude (Line-a-Day)", group: "Calendar", file: "pages/extras.typ" },
  { id: "month-review", label: "Monthly Review", group: "Calendar", file: "pages/extras.typ" },
  { id: "week", label: "Week (W02)", group: "Calendar", file: "pages/week.typ" },
  { id: "day-weekday", label: "Workday (Active Variant)", group: "Daily Workday", file: "pages/day.typ" },
  { id: "day-workday-classic", label: "Workday · Classic", group: "Daily Workday", file: "pages/day.typ" },
  { id: "day-workday-deep-work", label: "Workday · Deep Work", group: "Daily Workday", file: "pages/day.typ" },
  { id: "day-workday-cornell", label: "Workday · Cornell", group: "Daily Workday", file: "pages/day.typ" },
  { id: "day-workday-reflection", label: "Workday · Reflection", group: "Daily Workday", file: "pages/day.typ" },
  { id: "day-notes", label: "Weekday Notes (Active Style)", group: "Daily Workday", file: "pages/day.typ" },
  { id: "day-notes-dotted", label: "Weekday Notes · Dotted", group: "Daily Workday", file: "pages/day.typ" },
  { id: "day-notes-lined", label: "Weekday Notes · Lined", group: "Daily Workday", file: "pages/day.typ" },
  { id: "day-notes-blank", label: "Weekday Notes · Nude (Blank)", group: "Daily Workday", file: "pages/day.typ" },
  { id: "day-weekend", label: "Weekend (Active Variant)", group: "Daily Weekend", file: "pages/day.typ" },
  { id: "day-weekend-plans-diary", label: "Weekend · Plans & Diary", group: "Daily Weekend", file: "pages/day.typ" },
  { id: "day-weekend-open-journal", label: "Weekend · Open Journal", group: "Daily Weekend", file: "pages/day.typ" },
  { id: "projects-index", label: "Projects Index", group: "Projects & Areas", file: "pages/projects.typ" },
  { id: "project", label: "Project Overview", group: "Projects & Areas", file: "pages/projects.typ" },
  { id: "project-note", label: "Project Notes", group: "Projects & Areas", file: "pages/notes.typ" },
  { id: "areas-index", label: "Areas Index", group: "Projects & Areas", file: "pages/areas.typ" },
  { id: "area", label: "Area Overview", group: "Projects & Areas", file: "pages/areas.typ" },
  { id: "area-note", label: "Area Notes", group: "Projects & Areas", file: "pages/notes.typ" },
  { id: "notes-index", label: "Notes Pool Index", group: "Notes", file: "pages/notes.typ" },
  { id: "notes-dotted", label: "Notes (Dotted)", group: "Notes", file: "pages/notes.typ" },
  { id: "notes-lined", label: "Notes (Lined)", group: "Notes", file: "pages/notes.typ" },
  { id: "notes-blank", label: "Notes (Blank)", group: "Notes", file: "pages/notes.typ" },
  { id: "templates-index", label: "Templates Index", group: "Templates", file: "pages/templates.typ" },
] as const;

export const ALLOWED_PAGE_IDS = new Set<string>(PAGE_CATALOG.map((p) => p.id));
