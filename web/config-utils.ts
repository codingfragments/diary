// Shared configuration schema, validation, and Typst-compatible page-count math
// for Diary 2027 Studio (unified flexible sections[] architecture).

export interface SectionPageItem {
  template: string;
  copies: number;
}

export interface SectionItem {
  slug: string;
  title: string;
  short_label: string;
  show_in_header: boolean;
  toc_variant: string;
  enabled: boolean;
  copies: number;
  titles: string[];
  pages: SectionPageItem[];
}

export interface SectionsNavConfig {
  overflow_label: string;
  others_toc_variant: string;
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
      months: boolean;
      month_habits: boolean;
      month_fitness: boolean;
      month_gratitude: boolean;
      month_review: boolean;
      weeks: boolean;
      days: boolean;
    };
    enabled_templates: string[];
    enabled_crafted_pages: string[];
  };
  holidays: HolidayItem[];
  fixed_dates: FixedDateItem[];
  sections_nav: SectionsNavConfig;
  sections: SectionItem[];
  templates: Record<string, any>;
}

export interface PageBreakdown {
  year: number;
  year_goals: number;
  reading_log: number;
  tv_log: number;
  quarters: number;
  months: number;
  month_habits: number;
  month_fitness: number;
  month_gratitude: number;
  month_review: number;
  weeks: number;
  days_weekday: number;
  days_weekend: number;
  weekday_notes: number;
  others_toc: number;
  sections: number;
  crafted_pages: number;
  hub: number;
  templates_section: number;
  total: number;
}

export interface CraftedConfigContext {
  alternatives?: Partial<Record<"week" | "month" | "notes" | "workday" | "weekend" | "toc", string[]>>;
  templates?: string[];
  pages?: Array<{ slug: string; cadence: string }>;
}

export function templatesIndexPageCount(enabledCount: number): number {
  if (enabledCount <= 0) return 0;
  return enabledCount <= 30 ? 1 : Math.ceil(enabledCount / 24);
}

export function sectionTocPageCount(itemCount: number, variant = "compact-24"): number {
  const cap = variant === "notes-12" || variant === "brainstorm-shortlist" ? 12 : 24;
  return Math.max(1, Math.ceil(Math.max(1, itemCount) / cap));
}

export function computeHeaderPartition(sections: SectionItem[]) {
  const enabled = (sections || []).filter(
    (s) => s.enabled !== false && (s.copies || 0) > 0 && Array.isArray(s.pages) && s.pages.length > 0,
  );
  const pinned = enabled.filter((s) => s.show_in_header !== false);
  const unpinned = enabled.filter((s) => s.show_in_header === false);
  const hasOverflow = unpinned.length > 0 || pinned.length > 6;
  const maxPinned = hasOverflow ? 5 : 6;
  const shown = pinned.slice(0, maxPinned);
  const others = [...pinned.slice(maxPinned), ...unpinned];
  return { enabled, shown, others };
}

export const TEMPLATE_CATALOG = [
  { slug: "project-overview", title: "Project Overview", group: "Structured" },
  { slug: "area-overview", title: "Area Overview", group: "Structured" },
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
  { slug: "paper-storybook-dotted", title: "Storybook (Dotted)", group: "Paper" },
  { slug: "paper-slides", title: "Slides / Storyboard", group: "Paper" },
  { slug: "paper-slides-dotted", title: "Slides (Dotted)", group: "Paper" },
  { slug: "paper-isometric", title: "Isometric", group: "Paper" },
] as const;

export const ALLOWED_TEMPLATE_SLUGS = new Set<string>(TEMPLATE_CATALOG.map((t) => t.slug));

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_STYLES = new Set(["dotted", "lined", "blank"]);
const VALID_WEEK_STARTS = new Set(["monday", "sunday"]);
const VALID_WEEK_VARIANTS = new Set(["classic", "compact-schedule"]);
const VALID_MONTH_VARIANTS = new Set(["classic", "simple-vertical-month"]);
const VALID_WORKDAY_VARIANTS = new Set(["classic", "deep-work", "cornell", "reflection"]);
const VALID_WEEKEND_VARIANTS = new Set(["plans-diary", "open-journal", "same-as-workday"]);
const VALID_TOC_VARIANTS = new Set(["compact-24", "notes-12", "brainstorm-shortlist"]);
const HHMM_RE = /^(?:([01]\d|2[0-3]):([0-5]\d)|24:00)$/;

function parseHhmmMinutes(s: unknown): number | null {
  if (typeof s !== "string") return null;
  const m = HHMM_RE.exec(s.trim());
  if (!m) return null;
  if (s.trim() === "24:00") return 24 * 60;
  return Number(m[1]) * 60 + Number(m[2]);
}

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
  const snav = src.sections_nav && typeof src.sections_nav === "object" ? src.sections_nav : {};

  const weekendLighter = opts.weekend_lighter ?? true;
  const weekendVariant = opts.weekend_variant ?? (weekendLighter ? "plans-diary" : "same-as-workday");

  const sections: SectionItem[] = Array.isArray(src.sections)
    ? src.sections.map((s: any) => ({
        slug: s?.slug,
        title: typeof s?.title === "string" ? s.title : "",
        short_label: typeof s?.short_label === "string" ? s.short_label : "",
        show_in_header: s?.show_in_header ?? true,
        toc_variant: typeof s?.toc_variant === "string" ? s.toc_variant : "compact-24",
        enabled: s?.enabled ?? true,
        copies: s?.copies ?? 1,
        titles: Array.isArray(s?.titles) ? s.titles.map((t: unknown) => (typeof t === "string" ? t : String(t ?? ""))) : [],
        pages: Array.isArray(s?.pages)
          ? s.pages.map((p: any) => ({
              template: p?.template ?? "paper-dotted",
              copies: p?.copies ?? 1,
            }))
          : [],
      }))
    : [];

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
        months: inc.months ?? true,
        month_habits: inc.month_habits ?? true,
        month_fitness: inc.month_fitness ?? true,
        month_gratitude: inc.month_gratitude ?? true,
        month_review: inc.month_review ?? true,
        weeks: inc.weeks ?? true,
        days: inc.days ?? true,
      },
      enabled_templates: Array.isArray(opts.enabled_templates)
        ? opts.enabled_templates.filter((s: unknown): s is string => typeof s === "string")
        : [],
      enabled_crafted_pages: Array.isArray(opts.enabled_crafted_pages)
        ? opts.enabled_crafted_pages.filter((s: unknown): s is string => typeof s === "string")
        : [],
    },
    holidays: Array.isArray(src.holidays) ? src.holidays : [],
    fixed_dates: Array.isArray(src.fixed_dates) ? src.fixed_dates : [],
    sections_nav: {
      overflow_label: typeof snav.overflow_label === "string" && snav.overflow_label.trim() ? snav.overflow_label.trim() : "...",
      others_toc_variant: typeof snav.others_toc_variant === "string" ? snav.others_toc_variant : "compact-24",
    },
    sections,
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

  const monthPages = inc.months ? 12 : 0;
  const monthHabitsPages = inc.month_habits ? 12 : 0;
  const monthFitnessPages = inc.month_fitness ? 12 : 0;
  const monthGratitudePages = inc.month_gratitude ? 12 : 0;
  const monthReviewPages = inc.month_review ? 12 : 0;
  const weekPages = inc.weeks ? weeks : 0;
  const daysWeekday = inc.days ? weekdays : 0;
  const daysWeekend = inc.days ? weekends : 0;
  const weekdayNotes = inc.days && cfg.options.weekday_notes_page ? weekdays : 0;

  const { enabled: enabledSecs, others } = computeHeaderPartition(cfg.sections);
  const othersTocPages = others.length > 0 ? sectionTocPageCount(others.length, cfg.sections_nav.others_toc_variant) : 0;
  let sectionsPages = 0;
  for (const sec of enabledSecs) {
    const copies = Math.max(1, sec.copies || 1);
    const perCopy = (sec.pages || []).reduce((acc, p) => acc + Math.max(1, p.copies || 1), 0);
    const tocPages = sectionTocPageCount(copies, sec.toc_variant);
    sectionsPages += tocPages + copies * perCopy;
  }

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
    monthPages +
    monthHabitsPages +
    monthFitnessPages +
    monthGratitudePages +
    monthReviewPages +
    weekPages +
    daysWeekday +
    daysWeekend +
    weekdayNotes +
    othersTocPages +
    sectionsPages +
    craftedPagesCount +
    templatesSectionPages;

  return {
    year: yearPages,
    year_goals: yearGoalsPages,
    reading_log: readingLogPages,
    tv_log: tvLogPages,
    quarters: quarterPages,
    months: monthPages,
    month_habits: monthHabitsPages,
    month_fitness: monthFitnessPages,
    month_gratitude: monthGratitudePages,
    month_review: monthReviewPages,
    weeks: weekPages,
    days_weekday: daysWeekday,
    days_weekend: daysWeekend,
    weekday_notes: weekdayNotes,
    others_toc: othersTocPages,
    sections: sectionsPages,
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

  const validWeekVariants = new Set([...VALID_WEEK_VARIANTS, ...(craftedCtx?.alternatives?.week || [])]);
  const validMonthVariants = new Set([...VALID_MONTH_VARIANTS, ...(craftedCtx?.alternatives?.month || [])]);
  const validWorkdayVariants = new Set([...VALID_WORKDAY_VARIANTS, ...(craftedCtx?.alternatives?.workday || [])]);
  const validWeekendVariants = new Set([...VALID_WEEKEND_VARIANTS, ...(craftedCtx?.alternatives?.weekend || [])]);
  const validNotesStyles = new Set([...VALID_STYLES, ...(craftedCtx?.alternatives?.notes || [])]);
  const validTocVariants = new Set([...VALID_TOC_VARIANTS, ...(craftedCtx?.alternatives?.toc || [])]);
  const validTemplateSlugs = new Set([...ALLOWED_TEMPLATE_SLUGS, ...(craftedCtx?.templates || [])]);
  const validCraftedPages = new Set((craftedCtx?.pages || []).map((p) => p.slug));
  const validNoteOrTemplate = new Set([...validNotesStyles, ...validTemplateSlugs]);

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

  // Validate required templates structure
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
  }

  // Validate sections_nav
  if (typeof c.sections_nav.overflow_label !== "string" || c.sections_nav.overflow_label.length > 6) {
    errors.push("sections_nav.overflow_label must be a string up to 6 characters");
  }
  if (!validTocVariants.has(c.sections_nav.others_toc_variant)) {
    errors.push(`sections_nav.others_toc_variant '${c.sections_nav.others_toc_variant}' is not a valid TOC layout`);
  }

  // Validate unified sections[]
  const secSlugs = new Set<string>();
  let totalSecPages = 0;
  for (const [i, sec] of c.sections.entries()) {
    if (!isValidSlug(sec.slug)) errors.push(`sections[${i}].slug '${sec.slug}' must match [a-z0-9-]`);
    if (secSlugs.has(sec.slug)) errors.push(`Duplicate section slug: '${sec.slug}'`);
    secSlugs.add(sec.slug);
    if (!sec.title || typeof sec.title !== "string" || !sec.title.trim() || sec.title.length > 64) {
      errors.push(`sections[${i}].title must be non-empty (max 64 chars)`);
    }
    if (typeof sec.short_label !== "string" || sec.short_label.length > 12) {
      errors.push(`sections[${i}].short_label must be a string (max 12 chars)`);
    }
    if (!validTocVariants.has(sec.toc_variant)) {
      errors.push(`sections[${i}].toc_variant '${sec.toc_variant}' is not a valid TOC layout`);
    }
    if (!Number.isInteger(sec.copies) || sec.copies < 1 || sec.copies > 30) {
      errors.push(`sections[${i}].copies must be an integer 1..30`);
    }
    if (!Array.isArray(sec.pages) || sec.pages.length === 0) {
      errors.push(`sections[${i}].pages must include at least one template or note pattern`);
    } else {
      let pagesPerCopy = 0;
      for (const [j, p] of sec.pages.entries()) {
        if (!validNoteOrTemplate.has(p.template)) {
          errors.push(`sections[${i}].pages[${j}].template '${p.template}' is not a valid note pattern or template slug`);
        }
        if (!Number.isInteger(p.copies) || p.copies < 1 || p.copies > 20) {
          errors.push(`sections[${i}].pages[${j}].copies must be an integer 1..20`);
        } else {
          pagesPerCopy += p.copies;
        }
      }
      if (sec.enabled !== false && Number.isInteger(sec.copies)) {
        totalSecPages += sec.copies * pagesPerCopy;
      }
    }
  }
  if (totalSecPages > 400) {
    errors.push(`Total enabled section pages (${totalSecPages}) exceeds 400-page safety cap`);
  }

  // Validate enabled_templates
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

  // Validate fixed dates
  for (const [i, fd] of c.fixed_dates.entries()) {
    if (!ISO_DATE_RE.test(fd.date)) errors.push(`fixed_dates[${i}].date must be YYYY-MM-DD`);
    if (!fd.name || typeof fd.name !== "string" || !fd.name.trim()) {
      errors.push(`fixed_dates[${i}].name must be non-empty`);
    }
  }

  const bd = computePageBreakdown(c, craftedCtx);
  if (bd.total === 0) {
    errors.push("At least one page section must be enabled (total pages cannot be 0)");
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, config: c };
}

export function validateProfile(raw: unknown): { ok: true; profile: Record<string, any> } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["Profile must be an object"] };
  }
  const p = raw as Record<string, any>;
  if (!p.page || typeof p.page !== "object" || typeof p.page.width_pt !== "number" || typeof p.page.height_pt !== "number") {
    errors.push("Profile page.width_pt and page.height_pt must be finite numbers");
  }
  if (!p.zones_pt || typeof p.zones_pt !== "object") {
    errors.push("Profile zones_pt object is required");
  } else {
    for (const [k, v] of Object.entries(p.zones_pt)) {
      if (typeof v !== "number" || !Number.isFinite(v)) {
        errors.push(`zones_pt.${k} must be a finite number`);
      }
    }
  }
  if (!p.fonts || p.fonts.sans !== "Poppins" || p.fonts.mono !== "Noto Sans Mono") {
    errors.push("Fonts must remain Poppins and Noto Sans Mono (per AGENTS.md)");
  }
  if (!p.colors || typeof p.colors !== "object") {
    errors.push("Profile colors object is required");
  } else {
    for (const k of ["base", "ink", "mid", "line", "faint", "accent", "dot"]) {
      if (!HEX_COLOR_RE.test(p.colors[k])) {
        errors.push(`colors.${k} must be a 6-digit hex color like #111111`);
      }
    }
  }
  if (!p.margins_pt || typeof p.margins_pt !== "object") {
    errors.push("Profile margins_pt object is required");
  } else {
    for (const k of ["top", "bottom", "left", "right"]) {
      const v = p.margins_pt[k];
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 80) {
        errors.push(`margins_pt.${k} must be a number 0..80`);
      }
    }
  }
  if (!p.strokes_pt || typeof p.strokes_pt !== "object") {
    errors.push("Profile strokes_pt object is required");
  } else {
    for (const k of ["hairline", "rule", "heavy", "dot_radius"]) {
      const v = p.strokes_pt[k];
      if (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > 5) {
        errors.push(`strokes_pt.${k} must be a positive number <= 5`);
      }
    }
  }
  // Landscape override block (SETUP.md section 7): optional, nested deep-merge over
  // swapped dims + translated bottom zones. Validates absent, partial and full blocks.
  const LS_KEYS = ["margins_pt", "nav_inset_pt", "zones_pt"] as const;
  if (p.landscape !== undefined) {
    if (typeof p.landscape !== "object" || Array.isArray(p.landscape)) {
      errors.push("Profile landscape must be an object");
    } else {
      for (const k of Object.keys(p.landscape)) {
        if (!(LS_KEYS as readonly string[]).includes(k)) {
          errors.push(`landscape.${k} is not a supported landscape override key (use ${LS_KEYS.join(", ")})`);
        }
      }
      for (const key of LS_KEYS) {
        const blk = p.landscape[key];
        if (blk === undefined) continue;
        if (typeof blk !== "object" || Array.isArray(blk)) {
          errors.push(`landscape.${key} must be an object`);
          continue;
        }
        for (const [k, v] of Object.entries(blk)) {
          if (typeof v !== "number" || !Number.isFinite(v)) {
            errors.push(`landscape.${key}.${k} must be a finite number`);
          }
        }
        if (key === "margins_pt") {
          for (const [k, v] of Object.entries(blk)) {
            if (typeof v === "number" && (v < 0 || v > 80)) {
              errors.push(`landscape.margins_pt.${k} must be a number 0..80`);
            }
          }
        }
      }
      // Semantic zone validation against the resolved landscape zones:
      // bottom zones translated by the page height change (portrait width - height).
      const zonesBlk = p.landscape.zones_pt;
      if (
        typeof p.landscape.zones_pt === "object" &&
        !Array.isArray(p.landscape.zones_pt) &&
        typeof p.page?.width_pt === "number" &&
        typeof p.page?.height_pt === "number" &&
        p.zones_pt &&
        typeof p.zones_pt === "object"
      ) {
        const dh = p.page.width_pt - p.page.height_pt;
        const base = p.zones_pt as Record<string, number>;
        const translated: Record<string, number> = {
          ...base,
          body_bottom: base.body_bottom + dh,
          footer_top: base.footer_top + dh,
          footer_bottom: base.footer_bottom + dh,
        };
        const z = { ...translated, ...(p.landscape.zones_pt as Record<string, number>) };
        const order: Array<[string, string, boolean]> = [
          ["nav_top", "nav_bottom", true],
          ["nav_bottom", "header_top", false],
          ["header_top", "header_bottom", true],
          ["header_bottom", "body_top", false],
          ["body_top", "body_bottom", true],
          ["body_bottom", "footer_top", true],
          ["footer_top", "footer_bottom", true],
        ];
        for (const [a, b, strict] of order) {
          const bad = strict ? !(z[a] < z[b]) : !(z[a] <= z[b]);
          if (bad) errors.push(`landscape zones must satisfy ${a} ${strict ? "<" : "<="} ${b}`);
        }
        if (!(z.nav_bottom - z.nav_top >= 20)) errors.push("landscape nav zone must be at least 20 pt tall");
        if (!(p.page.width_pt - z.footer_bottom >= 20)) {
          errors.push("landscape footer must keep at least 20 pt bottom clearance");
        }
        if (!(z.body_bottom - z.body_top > 100)) errors.push("landscape body zone must stay usable (more than 100 pt)");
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
  { id: "sections-others", label: "Others (<...>) Sections TOC", group: "Sections", file: "pages/sections.typ" },
  { id: "templates-index", label: "Templates Index", group: "Templates", file: "pages/templates.typ" },
] as const;

export const ALLOWED_PAGE_IDS = new Set<string>(PAGE_CATALOG.map((p) => p.id));

/**
 * Native device PPI for crisp 1:1 standalone PNG template export (e.g. Supernote MyStyle / reMarkable).
 * All built-in profiles share the 460.8 x 614.4 pt (6.4 x 8.533 in) 3:4 canvas:
 *   - manta : 300 PPI     -> 1920 x 2560 px (exact Supernote Manta MyStyle)
 *   - nomad : 219.375 PPI -> 1404 x 1872 px (exact Supernote Nomad MyStyle)
 *   - rmpro : 253.125 PPI -> 1620 x 2160 px (exact reMarkable Paper Pro)
 */
export function nativeTemplatePpi(profileName: string): number {
  if (profileName === "nomad") return 219.375;
  if (profileName === "rmpro") return 253.125;
  return 300;
}

