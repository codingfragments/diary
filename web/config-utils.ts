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
  style: "dotted" | "lined" | "blank";
  enabled?: boolean;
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

export interface PlannerConfig {
  year: number;
  week_start: string;
  include_2026_w53: boolean;
  options: {
    weekday_notes_page: boolean;
    weekend_lighter: boolean;
    holiday_regions: string[];
    include: {
      year: boolean;
      projects: boolean;
      areas: boolean;
      months: boolean;
      weeks: boolean;
      days: boolean;
      notes_pool: boolean;
    };
    custom_pages: CustomPageItem[];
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
  templates: Record<string, unknown>;
}

export interface PageBreakdown {
  year: number;
  projects: number;
  areas: number;
  months: number;
  weeks: number;
  days_weekday: number;
  days_weekend: number;
  weekday_notes: number;
  notes_pool: number;
  custom_pages: number;
  total: number;
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_STYLES = new Set(["dotted", "lined", "blank"]);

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

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function countWeekdaysAndWeekends(year: number): { weekdays: number; weekends: number; weeks: number } {
  const totalDays = isLeapYear(year) ? 366 : 365;
  let weekdays = 0;
  let weekends = 0;
  for (let i = 0; i < totalDays; i++) {
    const d = new Date(Date.UTC(year, 0, 1 + i));
    const wd = d.getUTCDay(); // 0=Sun..6=Sat
    if (wd === 0 || wd === 6) weekends++;
    else weekdays++;
  }
  // Exact mirror of calendar.typ year-weeks(year): count Mondays from first_mon <= dec31
  const jan1 = new Date(Date.UTC(year, 0, 1));
  const jan1IsoWd = (jan1.getUTCDay() + 6) % 7; // 0=Mon..6=Sun
  const firstMon = Date.UTC(year, 0, 1 - jan1IsoWd);
  const dec31 = Date.UTC(year, 11, 31);
  let weeks = 0;
  for (let cur = firstMon; cur <= dec31; cur += 7 * 86400 * 1000) {
    weeks++;
  }
  return { weekdays, weekends, weeks };
}

export function computePageBreakdown(cfg: PlannerConfig): PageBreakdown {
  const inc = cfg.options?.include ?? {
    year: true,
    projects: true,
    areas: true,
    months: true,
    weeks: true,
    days: true,
    notes_pool: true,
  };
  const { weekdays, weekends, weeks } = countWeekdaysAndWeekends(cfg.year || 2027);

  const yearPages = inc.year ? 1 : 0;

  const projItems = cfg.projects?.items?.length ?? 0;
  const projSpares = Math.max(0, cfg.projects?.spares ?? 0);
  const projNotes = Math.max(0, cfg.projects?.notes_per_item ?? 0);
  const projTotalSlots = projItems + projSpares;
  const projectPages = inc.projects && projTotalSlots > 0 ? 1 + projTotalSlots * (1 + projNotes) : 0;

  const areaItems = cfg.areas?.items?.length ?? 0;
  const areaSpares = Math.max(0, cfg.areas?.spares ?? 0);
  const areaNotes = Math.max(0, cfg.areas?.notes_per_item ?? 0);
  const areaTotalSlots = areaItems + areaSpares;
  const areaPages = inc.areas && areaTotalSlots > 0 ? 1 + areaTotalSlots * (1 + areaNotes) : 0;

  const monthPages = inc.months ? 12 : 0;
  const weekPages = inc.weeks ? weeks : 0;
  const daysWeekday = inc.days ? weekdays : 0;
  const daysWeekend = inc.days ? weekends : 0;
  const weekdayNotes = inc.days && cfg.options?.weekday_notes_page ? weekdays : 0;

  const poolCount =
    Math.max(0, cfg.notes_pool?.dotted ?? 0) +
    Math.max(0, cfg.notes_pool?.lined ?? 0) +
    Math.max(0, cfg.notes_pool?.blank ?? 0);
  const notesIndex = cfg.notes_pool?.index !== false ? 1 : 0;
  const notesPoolPages = inc.notes_pool && poolCount > 0 ? notesIndex + poolCount : 0;

  const customPages = (cfg.options?.custom_pages ?? []).filter((c) => c.enabled !== false).length;

  const total =
    yearPages +
    projectPages +
    areaPages +
    monthPages +
    weekPages +
    daysWeekday +
    daysWeekend +
    weekdayNotes +
    notesPoolPages +
    customPages;

  return {
    year: yearPages,
    projects: projectPages,
    areas: areaPages,
    months: monthPages,
    weeks: weekPages,
    days_weekday: daysWeekday,
    days_weekend: daysWeekend,
    weekday_notes: weekdayNotes,
    notes_pool: notesPoolPages,
    custom_pages: customPages,
    total,
  };
}

export function validateConfig(cfg: unknown): { ok: true; config: PlannerConfig } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!cfg || typeof cfg !== "object") {
    return { ok: false, errors: ["Config must be an object"] };
  }
  const c = cfg as PlannerConfig;

  if (!Number.isInteger(c.year) || c.year < 2020 || c.year > 2100) {
    errors.push("year must be an integer between 2020 and 2100");
  }

  // Validate areas first so project.area links can be checked cleanly
  const areaSlugs = new Set<string>();
  const areaItems = c.areas?.items ?? [];
  if (!Array.isArray(areaItems)) {
    errors.push("areas.items must be an array");
  } else {
    for (const [i, a] of areaItems.entries()) {
      if (!isValidSlug(a.slug)) errors.push(`areas.items[${i}].slug '${a.slug}' must match [a-z0-9-]`);
      if (a.slug?.startsWith("spare-")) errors.push(`areas.items[${i}].slug cannot start with reserved prefix 'spare-'`);
      if (areaSlugs.has(a.slug)) errors.push(`Duplicate area slug: '${a.slug}'`);
      areaSlugs.add(a.slug);
      if (!a.title || typeof a.title !== "string" || !a.title.trim()) {
        errors.push(`areas.items[${i}].title must be non-empty`);
      }
    }
  }
  const areaSpares = c.areas?.spares ?? 0;
  const areaNotes = c.areas?.notes_per_item ?? 0;
  if (!Number.isInteger(areaSpares) || areaSpares < 0 || areaSpares > 16) {
    errors.push("areas.spares must be an integer 0..16");
  }
  if (!Number.isInteger(areaNotes) || areaNotes < 0 || areaNotes > 6) {
    errors.push("areas.notes_per_item must be an integer 0..6");
  }
  if (areaItems.length + areaSpares > 20) {
    errors.push("Total areas (active + spares) must be <= 20 to preserve 7 mm index tap targets");
  }

  // Validate projects
  const projSlugs = new Set<string>();
  const projItems = c.projects?.items ?? [];
  if (!Array.isArray(projItems)) {
    errors.push("projects.items must be an array");
  } else {
    for (const [i, p] of projItems.entries()) {
      if (!isValidSlug(p.slug)) errors.push(`projects.items[${i}].slug '${p.slug}' must match [a-z0-9-]`);
      if (p.slug?.startsWith("spare-")) errors.push(`projects.items[${i}].slug cannot start with reserved prefix 'spare-'`);
      if (projSlugs.has(p.slug)) errors.push(`Duplicate project slug: '${p.slug}'`);
      projSlugs.add(p.slug);
      if (!p.title || typeof p.title !== "string" || !p.title.trim()) {
        errors.push(`projects.items[${i}].title must be non-empty`);
      }
      if (p.area && !areaSlugs.has(p.area)) {
        errors.push(`projects.items[${i}].area '${p.area}' does not match any active area slug`);
      }
    }
  }
  const projSpares = c.projects?.spares ?? 0;
  const projNotes = c.projects?.notes_per_item ?? 0;
  if (!Number.isInteger(projSpares) || projSpares < 0 || projSpares > 24) {
    errors.push("projects.spares must be an integer 0..24");
  }
  if (!Number.isInteger(projNotes) || projNotes < 0 || projNotes > 6) {
    errors.push("projects.notes_per_item must be an integer 0..6");
  }
  if (projItems.length + projSpares > 20) {
    errors.push("Total projects (active + spares) must be <= 20 to preserve 7 mm index tap targets");
  }

  // Validate notes pool
  const dotted = c.notes_pool?.dotted ?? 0;
  const lined = c.notes_pool?.lined ?? 0;
  const blank = c.notes_pool?.blank ?? 0;
  for (const [k, v] of [
    ["notes_pool.dotted", dotted],
    ["notes_pool.lined", lined],
    ["notes_pool.blank", blank],
  ] as const) {
    if (!Number.isInteger(v) || v < 0 || v > 54) errors.push(`${k} must be an integer 0..54`);
  }
  if (dotted + lined + blank > 54) {
    errors.push("Total notes_pool pages (dotted + lined + blank) must be <= 54 to preserve 7 mm index tap targets");
  }

  // Validate custom pages
  const customSlugs = new Set<string>();
  const customPages = c.options?.custom_pages ?? [];
  if (!Array.isArray(customPages)) {
    errors.push("options.custom_pages must be an array");
  } else {
    for (const [i, cp] of customPages.entries()) {
      if (!isValidSlug(cp.slug)) errors.push(`options.custom_pages[${i}].slug '${cp.slug}' must match [a-z0-9-]`);
      if (customSlugs.has(cp.slug)) errors.push(`Duplicate custom page slug: '${cp.slug}'`);
      customSlugs.add(cp.slug);
      if (!cp.title || typeof cp.title !== "string" || !cp.title.trim()) {
        errors.push(`options.custom_pages[${i}].title must be non-empty`);
      }
      if (!VALID_STYLES.has(cp.style)) {
        errors.push(`options.custom_pages[${i}].style must be dotted, lined, or blank`);
      }
    }
  }

  // Validate fixed dates
  for (const [i, fd] of (c.fixed_dates ?? []).entries()) {
    if (!ISO_DATE_RE.test(fd.date)) errors.push(`fixed_dates[${i}].date must be YYYY-MM-DD`);
    if (!fd.name || !fd.name.trim()) errors.push(`fixed_dates[${i}].name must be non-empty`);
  }

  // Ensure at least 1 page is enabled
  if (errors.length === 0) {
    const bd = computePageBreakdown(c);
    if (bd.total === 0) {
      errors.push("At least one page section must be enabled (total pages cannot be 0)");
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, config: c };
}

export function validateProfile(prof: unknown): { ok: true; profile: Record<string, unknown> } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!prof || typeof prof !== "object") {
    return { ok: false, errors: ["Profile must be an object"] };
  }
  const p = prof as Record<string, any>;
  if (!["manta", "rmpro"].includes(p.name)) {
    errors.push("profile.name must be 'manta' or 'rmpro'");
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
      const v = Number(p.strokes_pt[key]);
      if (!Number.isFinite(v) || v <= 0 || v > 5) {
        errors.push(`profile.strokes_pt.${key} must be a number in (0, 5]`);
      }
    }
  }
  if (!p.margins_pt || typeof p.margins_pt !== "object") {
    errors.push("profile.margins_pt is required");
  } else {
    for (const key of ["top", "bottom", "left", "right"]) {
      const v = Number(p.margins_pt[key]);
      if (!Number.isFinite(v) || v < 0 || v > 100) {
        errors.push(`profile.margins_pt.${key} must be in [0, 100]`);
      }
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, profile: p };
}

export const PAGE_CATALOG = [
  { id: "year", label: "Year Index", group: "Calendar", file: "pages/year.typ" },
  { id: "month-jan", label: "Month (January)", group: "Calendar", file: "pages/month.typ" },
  { id: "month-may", label: "Month (May · 5 holidays)", group: "Calendar", file: "pages/month.typ" },
  { id: "week", label: "Week (W02)", group: "Calendar", file: "pages/week.typ" },
  { id: "day-weekday", label: "Weekday (Fri 15 Jan)", group: "Daily", file: "pages/day.typ" },
  { id: "day-notes", label: "Weekday Notes (Fri 15 Jan)", group: "Daily", file: "pages/day.typ" },
  { id: "day-weekend", label: "Weekend (Sat 16 Jan)", group: "Daily", file: "pages/day.typ" },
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
] as const;

export const ALLOWED_PAGE_IDS = new Set<string>(PAGE_CATALOG.map((p) => p.id));
