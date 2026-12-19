// Diary 2027 Typst entry point.
// Inputs:
//   --input profile=manta|rmpro
//   --input config=config/2027.yaml
//   --input mode=sampler|full|page|templates
//   --input page_type=year|year-goals|reading-log|tv-log|quarter-1|month-jan|month-habits|...|tpl:<slug>|tpl-bare:<slug>

#import "lib/calendar.typ": MONTH_NAMES, MONTH_SHORT, pad2, week-info, year-weeks, holidays-map
#import "lib/nav.typ": (
  lbl-year, lbl-month, lbl-week, lbl-day, lbl-day-notes, lbl-custom,
  lbl-year-goals, lbl-reading-log, lbl-tv-log, lbl-quarter,
  lbl-month-habits, lbl-month-fitness, lbl-month-gratitude, lbl-month-review,
  lbl-projects, lbl-project, lbl-project-note,
  lbl-areas, lbl-area, lbl-area-note,
  lbl-notes-index, lbl-notes-pool,
  lbl-templates-index, lbl-template,
)
#import "lib/adaptive.typ": (
  lbl-hub, lbl-templates-index-page, templates-index-page-count,
  lbl-notes-index-page, lbl-note-section-page, notes-toc-page-count,
  lbl-crafted-page, lbl-crafted-quarter, lbl-crafted-month, lbl-crafted-week,
)
#import "pages/year.typ": year-page
#import "pages/month.typ": month-page
#import "pages/week.typ": week-page
#import "pages/day.typ": day-page, day-notes-page
#import "pages/projects.typ": project-slots, projects-index-page, project-page
#import "pages/areas.typ": area-slots, areas-index-page, area-page
#import "pages/notes.typ": (
  notes-pool-slots, notes-index-page, notes-page,
  enabled-note-sections, note-section-expanded-pages, note-section-copy-slots,
)
#import "pages/extras.typ": (
  year-goals-page, reading-log-page, tv-log-page, quarter-page,
  month-habits-page, month-fitness-page, month-gratitude-page, month-review-page,
)
#import "pages/templates.typ": (
  TEMPLATE_CATALOG, template-meta, templates-index-page, template-page,
)
#import "pages/hub.typ": hub-page, crafted-host-page
#import "crafted/registry.typ": (
  CRAFTED_ALTERNATIVES, CRAFTED_TEMPLATES, CRAFTED_PAGES,
  crafted-alt-meta, crafted-page-meta, crafted-pages-enabled,
)

#let profile-name = sys.inputs.at("profile", default: "rmpro")
#let config-path = sys.inputs.at("config", default: "config/2027.yaml")
#let build-mode = sys.inputs.at("mode", default: "sampler")
#let single-page-type = sys.inputs.at("page_type", default: "day-weekday")

#let cfg = yaml(config-path)
#let prof = yaml("profiles/" + profile-name + ".yaml")
#let hols = holidays-map(cfg)
#let year = cfg.year
#let week-start = cfg.at("week_start", default: "monday")
#assert(week-start in ("monday", "sunday"), message: "week_start must be 'monday' or 'sunday' (got '" + str(week-start) + "')")

#let opts = cfg.at("options", default: (:))
#let week-variant = opts.at("week_variant", default: "classic")
#let month-variant = opts.at("month_variant", default: "classic")
#let workday-variant = opts.at("workday_variant", default: "classic")
#let weekend-variant = opts.at("weekend_variant", default: if opts.at("weekend_lighter", default: true) { "plans-diary" } else { "same-as-workday" })
#let weekday-notes-style = opts.at("weekday_notes_style", default: "dotted")
#assert(week-variant == "classic" or crafted-alt-meta("week", week-variant) != none, message: "Invalid week_variant: " + str(week-variant))
#assert(month-variant == "classic" or crafted-alt-meta("month", month-variant) != none, message: "Invalid month_variant: " + str(month-variant))
#assert(workday-variant in ("classic", "deep-work", "cornell", "reflection") or crafted-alt-meta("workday", workday-variant) != none, message: "Invalid workday_variant: " + str(workday-variant))
#assert(weekend-variant in ("plans-diary", "open-journal", "same-as-workday") or crafted-alt-meta("weekend", weekend-variant) != none, message: "Invalid weekend_variant: " + str(weekend-variant))
#assert(weekday-notes-style in ("dotted", "lined", "blank") or crafted-alt-meta("notes", weekday-notes-style) != none, message: "Invalid weekday_notes_style: " + str(weekday-notes-style))

#let inc = opts.at("include", default: (:))
#let inc-year = inc.at("year", default: true)
#let inc-year-goals = inc.at("year_goals", default: true)
#let inc-reading-log = inc.at("reading_log", default: true)
#let inc-tv-log = inc.at("tv_log", default: true)
#let inc-quarters = inc.at("quarters", default: true)
#let inc-projects = inc.at("projects", default: true)
#let inc-areas = inc.at("areas", default: true)
#let inc-months = inc.at("months", default: true)
#let inc-month-habits = inc.at("month_habits", default: true)
#let inc-month-fitness = inc.at("month_fitness", default: true)
#let inc-month-gratitude = inc.at("month_gratitude", default: true)
#let inc-month-review = inc.at("month_review", default: true)
#let inc-weeks = inc.at("weeks", default: true)
#let inc-days = inc.at("days", default: true)
#let inc-notes-pool = inc.at("notes_pool", default: true)
#let weekday-notes-on = opts.at("weekday_notes_page", default: false)
#let custom-pages = opts.at("custom_pages", default: ()).filter(c => c.at("enabled", default: true))
#let enabled-templates = opts.at("enabled_templates", default: ())
#let crafted-yearly = crafted-pages-enabled(cfg, cadence: "yearly")
#let crafted-diary = crafted-pages-enabled(cfg, cadence: "diary")
#let crafted-quarterly = crafted-pages-enabled(cfg, cadence: "quarterly")
#let crafted-monthly = crafted-pages-enabled(cfg, cadence: "monthly")
#let crafted-weekly = crafted-pages-enabled(cfg, cadence: "weekly")
#let has-any-crafted-pages = (
  crafted-yearly.len() + crafted-diary.len() + crafted-quarterly.len() + crafted-monthly.len() + crafted-weekly.len()
) > 0
#let needs-hub = has-any-crafted-pages
#let all-templates = TEMPLATE_CATALOG + CRAFTED_TEMPLATES
#let tpl-index-pages-n = if enabled-templates.len() > 0 { templates-index-page-count(enabled-templates.len()) } else { 0 }

// Validate enabled_templates slugs eagerly
#for slug in enabled-templates {
  assert(template-meta(slug) != none, message: "Unknown template slug in options.enabled_templates: '" + str(slug) + "'")
}

#let proj-list = project-slots(cfg)
#let area-list = area-slots(cfg)
#let pool-list = notes-pool-slots(cfg)
#let note-sections = enabled-note-sections(cfg)
#let note-section-copies = note-section-copy-slots(cfg)
#let eff-pool-count = if inc-notes-pool { pool-list.len() } else { 0 }
#let all-weeks = year-weeks(year, week-start: week-start)
#let proj-notes-n = cfg.at("projects", default: (:)).at("notes_per_item", default: 0)
#let area-notes-n = cfg.at("areas", default: (:)).at("notes_per_item", default: 0)
#let notes-has-index = cfg.at("notes_pool", default: (:)).at("index", default: true)
#let notes-index-pages-n = if notes-has-index { notes-toc-page-count(eff-pool-count, note-section-copies.len()) } else { 0 }

// Validate capacities & custom page styles eagerly (protects direct YAML builds as well as web studio)
#assert(pool-list.len() <= 54, message: "notes_pool exceeds 54-page index capacity (got " + str(pool-list.len()) + ")")
#assert(proj-list.len() <= 20, message: "Total projects (active + spares) exceeds 20-slot index capacity (got " + str(proj-list.len()) + ")")
#assert(area-list.len() <= 20, message: "Total areas (active + spares) exceeds 20-slot index capacity (got " + str(area-list.len()) + ")")
#assert(proj-notes-n <= 4, message: "projects.notes_per_item must be <= 4 (got " + str(proj-notes-n) + ")")
#assert(area-notes-n <= 4, message: "areas.notes_per_item must be <= 4 (got " + str(area-notes-n) + ")")
#let is-valid-note-pattern(st) = {
  st in ("dotted", "lined", "blank") or crafted-alt-meta("notes", st) != none or template-meta(st) != none
}
#for cp in custom-pages {
  let st = cp.at("style", default: "dotted")
  assert(
    is-valid-note-pattern(st),
    message: "Invalid custom page style '" + str(st) + "' for slug '" + str(cp.slug) + "'",
  )
}
#for sec in note-sections {
  for p in sec.at("pages", default: ()) {
    let tpl = p.at("template", default: "dotted")
    assert(
      is-valid-note-pattern(tpl),
      message: "Invalid note_sections template '" + str(tpl) + "' in section '" + str(sec.slug) + "'",
    )
  }
}

// Exact dynamically computed full-build label list (preserves page order invariants)
#let full-labels = {
  let out = ()
  if inc-year { out.push(lbl-year(year)) }
  if needs-hub { out.push(lbl-hub()) }
  if inc-year-goals { out.push(lbl-year-goals(year)) }
  if inc-reading-log { out.push(lbl-reading-log(year)) }
  if inc-tv-log { out.push(lbl-tv-log(year)) }
  for item in crafted-yearly { out.push(lbl-crafted-page(item.slug)) }
  if inc-projects and proj-list.len() > 0 {
    out.push(lbl-projects())
    for sl in proj-list {
      out.push(lbl-project(sl.slug))
      for n in range(1, proj-notes-n + 1) {
        out.push(lbl-project-note(sl.slug, n))
      }
    }
  }
  if inc-areas and area-list.len() > 0 {
    out.push(lbl-areas())
    for sl in area-list {
      out.push(lbl-area(sl.slug))
      for n in range(1, area-notes-n + 1) {
        out.push(lbl-area-note(sl.slug, n))
      }
    }
  }
  for m in range(1, 13) {
    if inc-quarters and calc.rem(m - 1, 3) == 0 {
      let q = calc.quo(m - 1, 3) + 1
      out.push(lbl-quarter(year, q))
      for item in crafted-quarterly { out.push(lbl-crafted-quarter(item.slug, year, q)) }
    }
    if inc-months { out.push(lbl-month(year, m)) }
    if inc-month-habits { out.push(lbl-month-habits(year, m)) }
    if inc-month-fitness { out.push(lbl-month-fitness(year, m)) }
    if inc-month-gratitude { out.push(lbl-month-gratitude(year, m)) }
    for item in crafted-monthly { out.push(lbl-crafted-month(item.slug, year, m)) }
    for wk in all-weeks {
      if wk.owner_month == m {
        if inc-weeks { out.push(lbl-week(wk.iso_year, wk.iso_week)) }
        for item in crafted-weekly { out.push(lbl-crafted-week(item.slug, wk.iso_year, wk.iso_week)) }
        if inc-days {
          for d in wk.in_year_days {
            out.push(lbl-day(d))
            if weekday-notes-on and d.weekday() <= 5 {
              out.push(lbl-day-notes(d))
            }
          }
        }
      }
    }
    if inc-month-review { out.push(lbl-month-review(year, m)) }
  }
  if notes-index-pages-n > 0 {
    for p in range(1, notes-index-pages-n + 1) { out.push(lbl-notes-index-page(p)) }
  }
  if inc-notes-pool and pool-list.len() > 0 {
    for item in pool-list { out.push(lbl-notes-pool(item.num)) }
  }
  for sc in note-section-copies {
    for pi in range(1, sc.page_count + 1) {
      out.push(lbl-note-section-page(sc.slug, sc.copy_num, pi))
    }
  }
  for cp in custom-pages {
    out.push(lbl-custom(cp.slug))
  }
  for item in crafted-diary {
    out.push(lbl-crafted-page(item.slug))
  }
  // Dedicated Templates section: ONLY rendered when >= 1 template is selected!
  if enabled-templates.len() > 0 {
    for p in range(1, tpl-index-pages-n + 1) {
      out.push(lbl-templates-index-page(p))
    }
    for slug in enabled-templates {
      out.push(lbl-template(slug))
    }
  }
  out
}

// Assert label uniqueness across all generated pages
#let _check-unique = {
  let seen = (:)
  for lbl in full-labels {
    assert(not (lbl in seen), message: "Duplicate page label detected in config: '" + lbl + "'")
    seen.insert(lbl, true)
  }
}

#let total-pages = full-labels.len()

#set document(
  title: "Diary " + str(year) + " (" + prof.device + ")",
)
#set page(
  width: prof.page.width_pt * 1pt,
  height: prof.page.height_pt * 1pt,
  margin: 0pt,
  fill: rgb(prof.colors.base),
)
#set text(font: prof.fonts.sans, size: 8pt, fill: rgb(prof.colors.ink))

// Helper: emit project notes page
#let emit-project-note(slot, n, available) = {
  let n-max = calc.max(n, proj-notes-n)
  let plbl = lbl-project(slot.slug)
  let id = lbl-project-note(slot.slug, n)
  let prev = if n > 1 { lbl-project-note(slot.slug, n - 1) } else { plbl }
  let next = if n < proj-notes-n { lbl-project-note(slot.slug, n + 1) } else { none }
  let raw-title = slot.at("title", default: "").trim()
  let disp-title = if raw-title != "" { raw-title } else { "Project " + pad2(slot.num) }
  let short-crumb = if raw-title != "" { raw-title } else { "P" + pad2(slot.num) }
  notes-page(
    prof,
    cfg,
    page-id: id,
    kicker: "Project Notes · " + str(n) + " / " + str(n-max),
    title: disp-title,
    style: "dotted",
    owner-label: plbl,
    owner-title: short-crumb,
    prev-lbl: prev,
    next-lbl: next,
    crumbs: (
      (str(year), lbl-year(year)),
      ("Projects", lbl-projects()),
      (short-crumb, plbl),
      ("Notes " + str(n), id),
    ),
    right-counter: "P" + pad2(slot.num) + " · N" + str(n),
    active-nav: "projects",
    available: available,
  )
}

// Helper: emit area notes page
#let emit-area-note(slot, n, available) = {
  let n-max = calc.max(n, area-notes-n)
  let albl = lbl-area(slot.slug)
  let id = lbl-area-note(slot.slug, n)
  let prev = if n > 1 { lbl-area-note(slot.slug, n - 1) } else { albl }
  let next = if n < area-notes-n { lbl-area-note(slot.slug, n + 1) } else { none }
  notes-page(
    prof,
    cfg,
    page-id: id,
    kicker: "Area Notes · " + str(n) + " / " + str(n-max),
    title: slot.title,
    style: "dotted",
    owner-label: albl,
    owner-title: slot.title,
    prev-lbl: prev,
    next-lbl: next,
    crumbs: (
      (str(year), lbl-year(year)),
      ("Areas", lbl-areas()),
      (slot.title, albl),
      ("Notes " + str(n), id),
    ),
    right-counter: "A" + pad2(slot.num) + " · N" + str(n),
    active-nav: "areas",
    available: available,
  )
}

// Helper: emit pool notes page
#let emit-pool-note(item, available, total-override: none) = {
  let total-n = if total-override != none { total-override } else { calc.max(item.num, pool-list.len()) }
  let id = lbl-notes-pool(item.num)
  let prev = if item.num > 1 { lbl-notes-pool(item.num - 1) } else { none }
  let next = if item.num < pool-list.len() { lbl-notes-pool(item.num + 1) } else { none }
  let style-name = if item.style == "dotted" { "Dotted" } else if item.style == "lined" { "Lined" } else { "Blank" }
  notes-page(
    prof,
    cfg,
    page-id: id,
    kicker: "Notes Pool · " + style-name,
    title: "Note #" + pad2(item.num),
    style: item.style,
    owner-label: lbl-notes-index(),
    owner-title: "Notes",
    prev-lbl: prev,
    next-lbl: next,
    crumbs: (
      (str(year), lbl-year(year)),
      ("Notes", lbl-notes-index()),
      ("#" + pad2(item.num), id),
    ),
    right-counter: pad2(item.num) + " / " + str(total-n),
    active-nav: "notes",
    available: available,
  )
}

// Helper: emit custom optional page
#let emit-custom-page(cp, available) = {
  let id = lbl-custom(cp.slug)
  let style = cp.at("style", default: "dotted")
  let style-name = if style == "dotted" { "Dotted" } else if style == "lined" { "Lined" } else { "Blank" }
  notes-page(
    prof,
    cfg,
    page-id: id,
    kicker: "Custom Page · " + style-name,
    title: cp.title,
    style: style,
    owner-label: lbl-year(year),
    owner-title: str(year),
    crumbs: (
      (str(year), lbl-year(year)),
      (cp.title, id),
    ),
    right-counter: "Custom",
    active-nav: "notes",
    available: available,
  )
}

#let emit-note-section-page(sc, page-idx, available) = {
  let id = lbl-note-section-page(sc.slug, sc.copy_num, page-idx)
  let tpl = sc.pages.at(page-idx - 1)
  let prev-l = if page-idx > 1 { lbl-note-section-page(sc.slug, sc.copy_num, page-idx - 1) } else { none }
  let next-l = if page-idx < sc.page_count { lbl-note-section-page(sc.slug, sc.copy_num, page-idx + 1) } else { none }
  let copy-suffix = if sc.total_copies > 1 { " · " + pad2(sc.copy_num) } else { "" }
  let page-title = sc.title + copy-suffix
  let tpl-m = template-meta(tpl)
  let tpl-sub = if tpl-m != none { tpl-m.title } else { upper(tpl) }
  notes-page(
    prof,
    cfg,
    page-id: id,
    kicker: "Notes Section · " + tpl-sub,
    title: page-title,
    style: tpl,
    owner-label: lbl-notes-index(),
    owner-title: "Notes",
    prev-lbl: prev-l,
    next-lbl: next-l,
    crumbs: (
      (str(year), lbl-year(year)),
      ("Notes", lbl-notes-index()),
      (page-title, lbl-note-section-page(sc.slug, sc.copy_num, 1)),
    ),
    right-counter: str(page-idx) + " / " + str(sc.page_count),
    active-nav: "notes",
    available: available,
  )
}

// Crafted page host emitters (yearly, diary, quarterly, monthly, weekly)
#let emit-crafted-standalone(meta, available) = {
  let id = lbl-crafted-page(meta.slug)
  let is-yearly = meta.cadence == "yearly"
  crafted-host-page(
    prof,
    cfg,
    meta,
    id,
    kicker: if is-yearly { "Yearly · " + str(year) } else { "Diary · Custom" },
    title: meta.title,
    subtitle: if meta.at("description", default: "") != "" { meta.description } else { str(year) },
    back-label: if is-yearly { lbl-year(year) } else { lbl-notes-index() },
    back-title: if is-yearly { str(year) } else { "Notes" },
    crumbs: ((str(year), lbl-year(year)), (meta.title, id)),
    right-counter: if is-yearly { "Yearly" } else { "Diary" },
    active-nav: if is-yearly { "year" } else { "notes" },
    available: available,
  )
}

#let emit-crafted-quarter(meta, q, available) = {
  let id = lbl-crafted-quarter(meta.slug, year, q)
  let prev-q = if q > 1 { lbl-crafted-quarter(meta.slug, year, q - 1) } else { none }
  let next-q = if q < 4 { lbl-crafted-quarter(meta.slug, year, q + 1) } else { none }
  crafted-host-page(
    prof,
    cfg,
    meta,
    id,
    kicker: "Quarterly · Q" + str(q) + " " + str(year),
    title: meta.title + " · Q" + str(q),
    subtitle: str(year) + " · QUARTER " + str(q),
    back-label: lbl-quarter(year, q),
    back-title: "Q" + str(q),
    prev-lbl: prev-q,
    next-lbl: next-q,
    crumbs: ((str(year), lbl-year(year)), ("Q" + str(q), lbl-quarter(year, q)), (meta.pill_label, id)),
    right-counter: "Q" + str(q) + " / 4",
    active-nav: "year",
    active-month: (q - 1) * 3 + 1,
    ctx-extra: (quarter: q),
    available: available,
  )
}

#let emit-crafted-month(meta, m, available) = {
  let id = lbl-crafted-month(meta.slug, year, m)
  let prev-m = if m > 1 { lbl-crafted-month(meta.slug, year, m - 1) } else { none }
  let next-m = if m < 12 { lbl-crafted-month(meta.slug, year, m + 1) } else { none }
  crafted-host-page(
    prof,
    cfg,
    meta,
    id,
    kicker: "Monthly · " + MONTH_NAMES.at(m - 1) + " " + str(year),
    title: meta.title + " · " + MONTH_SHORT.at(m - 1),
    subtitle: upper(MONTH_NAMES.at(m - 1)) + " " + str(year),
    back-label: lbl-month(year, m),
    back-title: MONTH_SHORT.at(m - 1),
    prev-lbl: prev-m,
    next-lbl: next-m,
    crumbs: ((str(year), lbl-year(year)), (MONTH_NAMES.at(m - 1), lbl-month(year, m)), (meta.pill_label, id)),
    right-counter: pad2(m) + " / 12",
    active-nav: "month",
    active-month: m,
    ctx-extra: (month: m, month_name: MONTH_NAMES.at(m - 1)),
    available: available,
  )
}

#let emit-crafted-week(meta, wk, prev-w-meta: none, next-w-meta: none, available: none) = {
  let id = lbl-crafted-week(meta.slug, wk.iso_year, wk.iso_week)
  let wlbl = lbl-week(wk.iso_year, wk.iso_week)
  let a = wk.at("start", default: wk.monday)
  let b = wk.at("end", default: wk.sunday)
  let owner-m = wk.at("owner_month", default: if a.year() < year { 1 } else { a.month() })
  let prev-id = if prev-w-meta != none { lbl-crafted-week(meta.slug, prev-w-meta.iso_year, prev-w-meta.iso_week) } else { none }
  let next-id = if next-w-meta != none { lbl-crafted-week(meta.slug, next-w-meta.iso_year, next-w-meta.iso_week) } else { none }
  crafted-host-page(
    prof,
    cfg,
    meta,
    id,
    kicker: "Weekly · W" + pad2(wk.iso_week) + " " + str(year),
    title: meta.title + " · W" + pad2(wk.iso_week),
    subtitle: pad2(a.day()) + " " + MONTH_SHORT.at(a.month() - 1) + " – " + pad2(b.day()) + " " + MONTH_SHORT.at(b.month() - 1),
    back-label: wlbl,
    back-title: "W" + pad2(wk.iso_week),
    prev-lbl: prev-id,
    next-lbl: next-id,
    crumbs: ((str(year), lbl-year(year)), ("W" + pad2(wk.iso_week), wlbl), (meta.pill_label, id)),
    right-counter: "W" + pad2(wk.iso_week),
    active-nav: "week",
    active-month: owner-m,
    active-week-lbl: wlbl,
    active-week-num: wk.iso_week,
    ctx-extra: (week: wk, owner_month: owner-m),
    available: available,
  )
}

// Render a sequence of content pages separated cleanly by pagebreak()
#let join-pages(pages) = {
  for (i, pg) in pages.enumerate() {
    if i > 0 { pagebreak() }
    pg
  }
}

// Derive a real Friday & Saturday in January of `year`.
#let sample-weekend-pair(year) = {
  let jan10 = datetime(year: year, month: 1, day: 10)
  let to-fri = calc.rem(5 - jan10.weekday() + 7, 7)
  let d-fri = jan10 + duration(days: to-fri)
  (fri: d-fri, sat: d-fri + duration(days: 1))
}

#if build-mode == "templates" {
  // Standalone headerless export of enabled templates (NO header nav, NO footer)
  assert(enabled-templates.len() > 0, message: "No templates are enabled in options.enabled_templates for headerless template export.")
  join-pages(enabled-templates.map(slug => template-page(prof, cfg, slug, headerless: true, available: ())))
} else if build-mode == "templates-all" {
  // Standalone headerless export of ALL templates (built-in + crafted) regardless of enabled_templates
  join-pages(all-templates.map(t => template-page(prof, cfg, t.slug, headerless: true, available: ())))
} else if build-mode == "page" {
  // Single-page fast preview for Diary Studio web app
  let pair = sample-weekend-pair(year)
  let d-fri = pair.fri
  let d-sat = pair.sat
  let w02 = week-info(d-fri, year: year, week-start: week-start)
  let p1 = if proj-list.len() > 0 { proj-list.at(0) } else { (num: 1, slug: "01", title: "Project 01", area: none, is_spare: false) }
  let a1 = if area-list.len() > 0 { area-list.at(0) } else { (num: 1, slug: "01", title: "Area 01", is_spare: false) }
  let empty-avail = ()

  if single-page-type == "year" {
    year-page(prof, cfg, holidays-by-date: hols, total-pages: total-pages, available: empty-avail)
  } else if single-page-type == "year-goals" {
    year-goals-page(prof, cfg, available: empty-avail)
  } else if single-page-type == "reading-log" {
    reading-log-page(prof, cfg, available: empty-avail)
  } else if single-page-type == "tv-log" {
    tv-log-page(prof, cfg, available: empty-avail)
  } else if single-page-type == "quarter-1" {
    quarter-page(prof, cfg, 1, available: empty-avail)
  } else if single-page-type == "month-jan" {
    month-page(prof, cfg, 1, holidays-by-date: hols, available: empty-avail)
  } else if single-page-type == "month-may" {
    month-page(prof, cfg, 5, holidays-by-date: hols, available: empty-avail)
  } else if single-page-type == "month-habits" {
    month-habits-page(prof, cfg, 1, available: empty-avail)
  } else if single-page-type == "month-fitness" {
    month-fitness-page(prof, cfg, 1, available: empty-avail)
  } else if single-page-type == "month-gratitude" {
    month-gratitude-page(prof, cfg, 1, available: empty-avail)
  } else if single-page-type == "month-review" {
    month-review-page(prof, cfg, 1, available: empty-avail)
  } else if single-page-type == "week" {
    week-page(prof, cfg, w02, holidays-by-date: hols, available: empty-avail)
  } else if single-page-type == "day-weekday" {
    day-page(prof, cfg, d-fri, holidays-by-date: hols, available: empty-avail)
  } else if single-page-type == "day-workday-classic" {
    day-page(prof, cfg, d-fri, holidays-by-date: hols, variant-override: "classic", available: empty-avail)
  } else if single-page-type == "day-workday-deep-work" {
    day-page(prof, cfg, d-fri, holidays-by-date: hols, variant-override: "deep-work", available: empty-avail)
  } else if single-page-type == "day-workday-cornell" {
    day-page(prof, cfg, d-fri, holidays-by-date: hols, variant-override: "cornell", available: empty-avail)
  } else if single-page-type == "day-workday-reflection" {
    day-page(prof, cfg, d-fri, holidays-by-date: hols, variant-override: "reflection", available: empty-avail)
  } else if single-page-type == "day-notes" {
    day-notes-page(prof, cfg, d-fri, holidays-by-date: hols, available: empty-avail)
  } else if single-page-type == "day-notes-dotted" {
    day-notes-page(prof, cfg, d-fri, holidays-by-date: hols, style-override: "dotted", available: empty-avail)
  } else if single-page-type == "day-notes-lined" {
    day-notes-page(prof, cfg, d-fri, holidays-by-date: hols, style-override: "lined", available: empty-avail)
  } else if single-page-type == "day-notes-blank" {
    day-notes-page(prof, cfg, d-fri, holidays-by-date: hols, style-override: "blank", available: empty-avail)
  } else if single-page-type == "day-weekend" {
    day-page(prof, cfg, d-sat, holidays-by-date: hols, available: empty-avail)
  } else if single-page-type == "day-weekend-plans-diary" {
    day-page(prof, cfg, d-sat, holidays-by-date: hols, variant-override: "plans-diary", available: empty-avail)
  } else if single-page-type == "day-weekend-open-journal" {
    day-page(prof, cfg, d-sat, holidays-by-date: hols, variant-override: "open-journal", available: empty-avail)
  } else if single-page-type == "projects-index" {
    projects-index-page(prof, cfg, available: empty-avail)
  } else if single-page-type == "project" {
    project-page(prof, cfg, p1, available: empty-avail)
  } else if single-page-type == "project-note" {
    emit-project-note(p1, 1, empty-avail)
  } else if single-page-type == "areas-index" {
    areas-index-page(prof, cfg, available: empty-avail)
  } else if single-page-type == "area" {
    area-page(prof, cfg, a1, available: empty-avail)
  } else if single-page-type == "area-note" {
    emit-area-note(a1, 1, empty-avail)
  } else if single-page-type == "notes-index" {
    if notes-index-pages-n > 1 {
      notes-index-page(prof, cfg, page-num: 1, total-index-pages: notes-index-pages-n, available: empty-avail)
    } else {
      notes-index-page(prof, cfg, available: empty-avail)
    }
  } else if single-page-type.starts-with("notes-index-p:") {
    let pnum = int(single-page-type.slice(14))
    let tot = calc.max(1, notes-index-pages-n)
    notes-index-page(prof, cfg, page-num: calc.min(tot, calc.max(1, pnum)), total-index-pages: tot, available: empty-avail)
  } else if single-page-type.starts-with("notes-sec:") {
    let rest = single-page-type.slice(10)
    let parts = rest.split(":")
    let slug = parts.at(0)
    let p-idx = if parts.len() > 1 { int(parts.at(1)) } else { 1 }
    let matched = note-section-copies.filter(s => s.slug == slug and s.copy_num == 1)
    assert(matched.len() > 0, message: "Unknown or disabled note section slug: " + slug)
    let sc = matched.at(0)
    let clamped = calc.min(sc.page_count, calc.max(1, p-idx))
    emit-note-section-page(sc, clamped, empty-avail)
  } else if single-page-type == "notes-dotted" {
    let hit = pool-list.filter(x => x.style == "dotted")
    let item = if hit.len() > 0 { hit.at(0) } else { (num: 1, style: "dotted", tag: "DOT") }
    emit-pool-note(item, empty-avail, total-override: if pool-list.len() > 0 { pool-list.len() } else { 1 })
  } else if single-page-type == "notes-lined" {
    let hit = pool-list.filter(x => x.style == "lined")
    let item = if hit.len() > 0 { hit.at(0) } else { (num: 1, style: "lined", tag: "LIN") }
    emit-pool-note(item, empty-avail, total-override: if pool-list.len() > 0 { pool-list.len() } else { 1 })
  } else if single-page-type == "notes-blank" {
    let hit = pool-list.filter(x => x.style == "blank")
    let item = if hit.len() > 0 { hit.at(0) } else { (num: 1, style: "blank", tag: "BLK") }
    emit-pool-note(item, empty-avail, total-override: if pool-list.len() > 0 { pool-list.len() } else { 1 })
  } else if single-page-type == "hub" {
    hub-page(prof, cfg, available: empty-avail)
  } else if single-page-type == "templates-index" {
    let preview-slugs = if enabled-templates.len() > 0 { enabled-templates } else { all-templates.map(t => t.slug) }
    if templates-index-page-count(preview-slugs.len()) > 1 {
      templates-index-page(prof, cfg, preview-slugs, page-num: 1, total-index-pages: templates-index-page-count(preview-slugs.len()), available: empty-avail)
    } else {
      templates-index-page(prof, cfg, preview-slugs, available: empty-avail)
    }
  } else if single-page-type.starts-with("week-alt:") {
    let vid = single-page-type.slice(9)
    week-page(prof, cfg, w02, holidays-by-date: hols, variant-override: vid, available: empty-avail)
  } else if single-page-type.starts-with("month-alt:") {
    let vid = single-page-type.slice(10)
    month-page(prof, cfg, 1, holidays-by-date: hols, variant-override: vid, available: empty-avail)
  } else if single-page-type.starts-with("workday-alt:") {
    let vid = single-page-type.slice(12)
    day-page(prof, cfg, d-fri, holidays-by-date: hols, variant-override: vid, available: empty-avail)
  } else if single-page-type.starts-with("weekend-alt:") {
    let vid = single-page-type.slice(12)
    day-page(prof, cfg, d-sat, holidays-by-date: hols, variant-override: vid, available: empty-avail)
  } else if single-page-type.starts-with("notes-alt:") {
    let vid = single-page-type.slice(10)
    let item = (num: 1, style: vid, tag: "ALT")
    emit-pool-note(item, empty-avail, total-override: if pool-list.len() > 0 { pool-list.len() } else { 1 })
  } else if single-page-type.starts-with("day-notes-alt:") {
    let vid = single-page-type.slice(14)
    day-notes-page(prof, cfg, d-fri, holidays-by-date: hols, style-override: vid, available: empty-avail)
  } else if single-page-type.starts-with("crafted:") {
    let slug = single-page-type.slice(8)
    let meta = crafted-page-meta(slug)
    assert(meta != none, message: "Unknown crafted page slug: " + slug)
    if meta.cadence == "quarterly" {
      emit-crafted-quarter(meta, 1, empty-avail)
    } else if meta.cadence == "monthly" {
      emit-crafted-month(meta, 1, empty-avail)
    } else if meta.cadence == "weekly" {
      emit-crafted-week(meta, w02, available: empty-avail)
    } else {
      emit-crafted-standalone(meta, empty-avail)
    }
  } else if single-page-type.starts-with("tpl-bare:") {
    let slug = single-page-type.slice(9)
    assert(template-meta(slug) != none, message: "Unknown template slug: " + slug)
    template-page(prof, cfg, slug, headerless: true, available: empty-avail)
  } else if single-page-type.starts-with("tpl:") {
    let slug = single-page-type.slice(4)
    assert(template-meta(slug) != none, message: "Unknown template slug: " + slug)
    template-page(prof, cfg, slug, headerless: false, available: empty-avail)
  } else if single-page-type.starts-with("custom:") {
    let slug = single-page-type.slice(7)
    let matched = custom-pages.filter(c => c.slug == slug)
    if matched.len() > 0 {
      emit-custom-page(matched.at(0), empty-avail)
    } else {
      panic("Unknown custom page slug: " + slug)
    }
  } else {
    panic("Unknown page_type: " + single-page-type)
  }
} else if build-mode == "sampler" {
  // Sampler: one of every active page type with working cross-links
  let p1 = if proj-list.len() > 0 { proj-list.at(0) } else { none }
  let a1 = if area-list.len() > 0 { area-list.at(0) } else { none }
  let pair = sample-weekend-pair(year)
  let d-fri = pair.fri
  let d-sat = pair.sat
  let w02 = week-info(d-fri, year: year, week-start: week-start)
  let lined-pool = if pool-list.len() > 20 { pool-list.at(20) } else if pool-list.len() > 0 { pool-list.at(0) } else { none }

  let avail = ()
  if inc-year { avail.push(lbl-year(year)) }
  if needs-hub { avail.push(lbl-hub()) }
  if inc-year-goals { avail.push(lbl-year-goals(year)) }
  if inc-reading-log { avail.push(lbl-reading-log(year)) }
  if inc-tv-log { avail.push(lbl-tv-log(year)) }
  for item in crafted-yearly { avail.push(lbl-crafted-page(item.slug)) }
  if inc-quarters {
    avail.push(lbl-quarter(year, 1))
    for item in crafted-quarterly { avail.push(lbl-crafted-quarter(item.slug, year, 1)) }
  }
  if inc-projects and p1 != none {
    avail.push(lbl-projects())
    avail.push(lbl-project(p1.slug))
    if proj-notes-n > 0 { avail.push(lbl-project-note(p1.slug, 1)) }
  }
  if inc-areas and a1 != none {
    avail.push(lbl-areas())
    avail.push(lbl-area(a1.slug))
  }
  if inc-months { avail.push(lbl-month(year, 1)) }
  if inc-month-habits { avail.push(lbl-month-habits(year, 1)) }
  if inc-month-fitness { avail.push(lbl-month-fitness(year, 1)) }
  if inc-month-gratitude { avail.push(lbl-month-gratitude(year, 1)) }
  for item in crafted-monthly { avail.push(lbl-crafted-month(item.slug, year, 1)) }
  if inc-month-review { avail.push(lbl-month-review(year, 1)) }
  if inc-weeks { avail.push(lbl-week(w02.iso_year, w02.iso_week)) }
  for item in crafted-weekly { avail.push(lbl-crafted-week(item.slug, w02.iso_year, w02.iso_week)) }
  if inc-days {
    avail.push(lbl-day(d-fri))
    if weekday-notes-on { avail.push(lbl-day-notes(d-fri)) }
    avail.push(lbl-day(d-sat))
  }
  if notes-index-pages-n > 0 {
    for p in range(1, notes-index-pages-n + 1) { avail.push(lbl-notes-index-page(p)) }
  }
  if inc-notes-pool and lined-pool != none {
    avail.push(lbl-notes-pool(lined-pool.num))
  }
  for sc in note-section-copies.filter(s => s.copy_num == 1) {
    for pi in range(1, sc.page_count + 1) {
      avail.push(lbl-note-section-page(sc.slug, 1, pi))
    }
  }
  for cp in custom-pages { avail.push(lbl-custom(cp.slug)) }
  for item in crafted-diary { avail.push(lbl-crafted-page(item.slug)) }
  if enabled-templates.len() > 0 {
    for p in range(1, tpl-index-pages-n + 1) { avail.push(lbl-templates-index-page(p)) }
    for slug in enabled-templates { avail.push(lbl-template(slug)) }
  }

  let pages = ()
  if inc-year { pages.push(year-page(prof, cfg, holidays-by-date: hols, total-pages: total-pages, available: avail)) }
  if needs-hub { pages.push(hub-page(prof, cfg, available: avail)) }
  if inc-year-goals { pages.push(year-goals-page(prof, cfg, available: avail)) }
  if inc-reading-log { pages.push(reading-log-page(prof, cfg, available: avail)) }
  if inc-tv-log { pages.push(tv-log-page(prof, cfg, available: avail)) }
  for item in crafted-yearly { pages.push(emit-crafted-standalone(item, avail)) }
  if inc-quarters {
    pages.push(quarter-page(prof, cfg, 1, available: avail))
    for item in crafted-quarterly { pages.push(emit-crafted-quarter(item, 1, avail)) }
  }
  if inc-projects and p1 != none {
    pages.push(projects-index-page(prof, cfg, available: avail))
    pages.push(project-page(prof, cfg, p1, available: avail))
    if proj-notes-n > 0 { pages.push(emit-project-note(p1, 1, avail)) }
  }
  if inc-areas and a1 != none {
    pages.push(areas-index-page(prof, cfg, available: avail))
    pages.push(area-page(prof, cfg, a1, available: avail))
  }
  if inc-months { pages.push(month-page(prof, cfg, 1, holidays-by-date: hols, available: avail)) }
  if inc-month-habits { pages.push(month-habits-page(prof, cfg, 1, available: avail)) }
  if inc-month-fitness { pages.push(month-fitness-page(prof, cfg, 1, available: avail)) }
  if inc-month-gratitude { pages.push(month-gratitude-page(prof, cfg, 1, available: avail)) }
  for item in crafted-monthly { pages.push(emit-crafted-month(item, 1, avail)) }
  if inc-weeks { pages.push(week-page(prof, cfg, w02, holidays-by-date: hols, available: avail)) }
  for item in crafted-weekly { pages.push(emit-crafted-week(item, w02, available: avail)) }
  if inc-days {
    pages.push(day-page(prof, cfg, d-fri, holidays-by-date: hols, available: avail))
    if weekday-notes-on {
      pages.push(day-notes-page(prof, cfg, d-fri, holidays-by-date: hols, available: avail))
    }
    pages.push(day-page(prof, cfg, d-sat, holidays-by-date: hols, available: avail))
  }
  if inc-month-review { pages.push(month-review-page(prof, cfg, 1, available: avail)) }
  if notes-index-pages-n > 0 {
    if notes-index-pages-n > 1 {
      for p in range(1, notes-index-pages-n + 1) {
        pages.push(notes-index-page(prof, cfg, page-num: p, total-index-pages: notes-index-pages-n, available: avail))
      }
    } else {
      pages.push(notes-index-page(prof, cfg, available: avail))
    }
  }
  if inc-notes-pool and lined-pool != none {
    pages.push(emit-pool-note(lined-pool, avail))
  }
  for sc in note-section-copies.filter(s => s.copy_num == 1) {
    for pi in range(1, sc.page_count + 1) {
      pages.push(emit-note-section-page(sc, pi, avail))
    }
  }
  for cp in custom-pages {
    pages.push(emit-custom-page(cp, avail))
  }
  for item in crafted-diary {
    pages.push(emit-crafted-standalone(item, avail))
  }
  if enabled-templates.len() > 0 {
    if tpl-index-pages-n > 1 {
      for p in range(1, tpl-index-pages-n + 1) {
        pages.push(templates-index-page(prof, cfg, enabled-templates, page-num: p, total-index-pages: tpl-index-pages-n, available: avail))
      }
    } else {
      pages.push(templates-index-page(prof, cfg, enabled-templates, available: avail))
    }
    for slug in enabled-templates {
      pages.push(template-page(prof, cfg, slug, headerless: false, available: avail))
    }
  }
  join-pages(pages)
} else if build-mode == "full" {
  // Full individual diary build.
  let all-sections-on = (
    inc-year and inc-year-goals and inc-reading-log and inc-tv-log and inc-quarters
    and inc-projects and inc-areas and inc-months
    and inc-month-habits and inc-month-fitness and inc-month-gratitude and inc-month-review
    and inc-weeks and inc-days and inc-notes-pool
    and proj-list.len() > 0 and area-list.len() > 0 and pool-list.len() > 0 and notes-has-index
  )
  let link-avail = if all-sections-on { none } else { full-labels }

  let pages = ()
  if inc-year {
    pages.push(year-page(prof, cfg, holidays-by-date: hols, total-pages: total-pages, available: link-avail))
  }
  if needs-hub { pages.push(hub-page(prof, cfg, available: link-avail)) }
  if inc-year-goals { pages.push(year-goals-page(prof, cfg, available: link-avail)) }
  if inc-reading-log { pages.push(reading-log-page(prof, cfg, available: link-avail)) }
  if inc-tv-log { pages.push(tv-log-page(prof, cfg, available: link-avail)) }
  for item in crafted-yearly { pages.push(emit-crafted-standalone(item, link-avail)) }
  if inc-projects and proj-list.len() > 0 {
    pages.push(projects-index-page(prof, cfg, available: link-avail))
    for sl in proj-list {
      pages.push(project-page(prof, cfg, sl, available: link-avail))
      for n in range(1, proj-notes-n + 1) {
        pages.push(emit-project-note(sl, n, link-avail))
      }
    }
  }
  if inc-areas and area-list.len() > 0 {
    pages.push(areas-index-page(prof, cfg, available: link-avail))
    for sl in area-list {
      pages.push(area-page(prof, cfg, sl, available: link-avail))
      for n in range(1, area-notes-n + 1) {
        pages.push(emit-area-note(sl, n, link-avail))
      }
    }
  }
  for m in range(1, 13) {
    if inc-quarters and calc.rem(m - 1, 3) == 0 {
      let q = calc.quo(m - 1, 3) + 1
      pages.push(quarter-page(prof, cfg, q, available: link-avail))
      for item in crafted-quarterly { pages.push(emit-crafted-quarter(item, q, link-avail)) }
    }
    if inc-months {
      pages.push(month-page(prof, cfg, m, holidays-by-date: hols, available: link-avail))
    }
    if inc-month-habits { pages.push(month-habits-page(prof, cfg, m, available: link-avail)) }
    if inc-month-fitness { pages.push(month-fitness-page(prof, cfg, m, available: link-avail)) }
    if inc-month-gratitude { pages.push(month-gratitude-page(prof, cfg, m, available: link-avail)) }
    for item in crafted-monthly { pages.push(emit-crafted-month(item, m, link-avail)) }
    for (wi, wk) in all-weeks.enumerate() {
      if wk.owner_month == m {
        let prev-w-meta = if wi > 0 { all-weeks.at(wi - 1) } else { none }
        let next-w-meta = if wi + 1 < all-weeks.len() { all-weeks.at(wi + 1) } else { none }
        if inc-weeks {
          let prev-w = if prev-w-meta != none { lbl-week(prev-w-meta.iso_year, prev-w-meta.iso_week) } else { none }
          let next-w = if next-w-meta != none { lbl-week(next-w-meta.iso_year, next-w-meta.iso_week) } else { none }
          pages.push(week-page(prof, cfg, wk, prev-week-lbl: prev-w, next-week-lbl: next-w, holidays-by-date: hols, available: link-avail))
        }
        for item in crafted-weekly {
          pages.push(emit-crafted-week(item, wk, prev-w-meta: prev-w-meta, next-w-meta: next-w-meta, available: link-avail))
        }
        if inc-days {
          for d in wk.in_year_days {
            pages.push(day-page(prof, cfg, d, holidays-by-date: hols, available: link-avail))
            if weekday-notes-on and d.weekday() <= 5 {
              pages.push(day-notes-page(prof, cfg, d, holidays-by-date: hols, available: link-avail))
            }
          }
        }
      }
    }
    if inc-month-review { pages.push(month-review-page(prof, cfg, m, available: link-avail)) }
  }
  if notes-index-pages-n > 0 {
    if notes-index-pages-n > 1 {
      for p in range(1, notes-index-pages-n + 1) {
        pages.push(notes-index-page(prof, cfg, page-num: p, total-index-pages: notes-index-pages-n, available: link-avail))
      }
    } else {
      pages.push(notes-index-page(prof, cfg, available: link-avail))
    }
  }
  if inc-notes-pool and pool-list.len() > 0 {
    for item in pool-list {
      pages.push(emit-pool-note(item, link-avail))
    }
  }
  for sc in note-section-copies {
    for pi in range(1, sc.page_count + 1) {
      pages.push(emit-note-section-page(sc, pi, link-avail))
    }
  }
  for cp in custom-pages {
    pages.push(emit-custom-page(cp, link-avail))
  }
  for item in crafted-diary {
    pages.push(emit-crafted-standalone(item, link-avail))
  }
  // Dedicated Templates section: ONLY rendered when >= 1 template is selected!
  if enabled-templates.len() > 0 {
    if tpl-index-pages-n > 1 {
      for p in range(1, tpl-index-pages-n + 1) {
        pages.push(templates-index-page(prof, cfg, enabled-templates, page-num: p, total-index-pages: tpl-index-pages-n, available: link-avail))
      }
    } else {
      pages.push(templates-index-page(prof, cfg, enabled-templates, available: link-avail))
    }
    for slug in enabled-templates {
      pages.push(template-page(prof, cfg, slug, headerless: false, available: link-avail))
    }
  }
  join-pages(pages)
} else {
  panic("Unknown build mode: " + build-mode + " (expected 'sampler', 'full', 'page', 'templates', or 'templates-all')")
}
