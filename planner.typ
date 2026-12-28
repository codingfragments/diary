// Diary 2027 Typst entry point.
// Inputs:
//   --input profile=manta|rmpro|nomad|<custom>
//   --input config=config/2027.yaml
//   --input mode=sampler|full|page|templates|templates-all
//   --input page_type=year|...|sec-toc:<slug>|sec-page:<slug>:<p>|sections-others|toc-alt:<id>|tpl:<slug>|tpl-bare:<slug>|crafted:<slug>
//   --input orientation=portrait|landscape (default portrait; SETUP.md section 7)

#import "lib/calendar.typ": MONTH_NAMES, MONTH_SHORT, pad2, week-info, year-weeks, holidays-map
#import "lib/nav.typ": (
  lbl-year, lbl-month, lbl-week, lbl-day, lbl-day-notes,
  lbl-year-goals, lbl-reading-log, lbl-tv-log, lbl-quarter,
  lbl-month-habits, lbl-month-fitness, lbl-month-gratitude, lbl-month-review,
  lbl-templates-index, lbl-template,
)
#import "lib/adaptive.typ": (
  lbl-hub, lbl-templates-index-page, templates-index-page-count,
  lbl-section-toc, lbl-section-item-page, lbl-sections-others,
  section-toc-page-count, section-expanded-pages, enabled-sections, compute-header-sections,
  lbl-crafted-page, lbl-crafted-quarter, lbl-crafted-month, lbl-crafted-week,
)
#import "pages/year.typ": year-page
#import "pages/month.typ": month-page
#import "pages/week.typ": week-page
#import "pages/day.typ": day-page, day-notes-page
#import "pages/extras.typ": (
  year-goals-page, reading-log-page, tv-log-page, quarter-page,
  month-habits-page, month-fitness-page, month-gratitude-page, month-review-page,
)
#import "pages/sections.typ": section-toc-page, others-toc-page, section-item-page
#import "pages/templates.typ": (
  TEMPLATE_CATALOG, template-meta, templates-index-page, template-page,
)
#import "pages/hub.typ": hub-page, crafted-host-page
#import "crafted/registry.typ": (
  CRAFTED_ALTERNATIVES, CRAFTED_TEMPLATES, CRAFTED_PAGES,
  crafted-alt-meta, crafted-page-meta, crafted-pages-enabled,
)
#import "lib/orientation.typ": resolve-profile

#let profile-name = sys.inputs.at("profile", default: "rmpro")
#let config-path = sys.inputs.at("config", default: "config/2027.yaml")
#let orientation = sys.inputs.at("orientation", default: "portrait")
#assert(orientation in ("portrait", "landscape"), message: "orientation must be 'portrait' or 'landscape' (got '" + str(orientation) + "')")
#let build-mode = sys.inputs.at("mode", default: "sampler")
#let single-page-type = sys.inputs.at("page_type", default: "day-weekday")

#let cfg = yaml(config-path)
#let prof = resolve-profile(yaml("profiles/" + profile-name + ".yaml"), orientation)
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
#assert(week-variant in ("classic", "compact-schedule") or crafted-alt-meta("week", week-variant) != none, message: "Invalid week_variant: " + str(week-variant))
#assert(month-variant in ("classic", "simple-vertical-month") or crafted-alt-meta("month", month-variant) != none, message: "Invalid month_variant: " + str(month-variant))
#assert(workday-variant in ("classic", "deep-work", "cornell", "reflection") or crafted-alt-meta("workday", workday-variant) != none, message: "Invalid workday_variant: " + str(workday-variant))
#assert(weekend-variant in ("plans-diary", "open-journal", "same-as-workday") or crafted-alt-meta("weekend", weekend-variant) != none, message: "Invalid weekend_variant: " + str(weekend-variant))
#assert(weekday-notes-style in ("dotted", "lined", "blank") or crafted-alt-meta("notes", weekday-notes-style) != none, message: "Invalid weekday_notes_style: " + str(weekday-notes-style))

#let inc = opts.at("include", default: (:))
#let inc-year = inc.at("year", default: true)
#let inc-year-goals = inc.at("year_goals", default: true)
#let inc-reading-log = inc.at("reading_log", default: true)
#let inc-tv-log = inc.at("tv_log", default: true)
#let inc-quarters = inc.at("quarters", default: true)
#let inc-months = inc.at("months", default: true)
#let inc-month-habits = inc.at("month_habits", default: true)
#let inc-month-fitness = inc.at("month_fitness", default: true)
#let inc-month-gratitude = inc.at("month_gratitude", default: true)
#let inc-month-review = inc.at("month_review", default: true)
#let inc-weeks = inc.at("weeks", default: true)
#let inc-days = inc.at("days", default: true)
#let weekday-notes-on = opts.at("weekday_notes_page", default: false)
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

#let all-weeks = year-weeks(year, week-start: week-start)
#let sections-list = enabled-sections(cfg)
#let header-info = compute-header-sections(cfg)
#let others-list = header-info.others
#let sections-nav-cfg = cfg.at("sections_nav", default: (:))
#let others-toc-variant = sections-nav-cfg.at("others_toc_variant", default: "compact-24")
#let others-toc-pages-n = if others-list.len() > 0 { section-toc-page-count(others-list.len(), variant: others-toc-variant) } else { 0 }

#let is-valid-note-pattern(st) = {
  st in ("dotted", "lined", "blank") or crafted-alt-meta("notes", st) != none or template-meta(st) != none
}
#let is-valid-toc-variant(v) = {
  v in ("compact-24", "notes-12", "brainstorm-shortlist") or crafted-alt-meta("toc", v) != none
}

#assert(is-valid-toc-variant(others-toc-variant), message: "Invalid sections_nav.others_toc_variant: '" + str(others-toc-variant) + "'")
#for slug in enabled-templates {
  assert(template-meta(slug) != none, message: "Unknown template slug in options.enabled_templates: '" + str(slug) + "'")
}
#for sec in sections-list {
  let tv = sec.at("toc_variant", default: "compact-24")
  assert(is-valid-toc-variant(tv), message: "Invalid toc_variant '" + str(tv) + "' for section '" + str(sec.slug) + "'")
  for p in sec.at("pages", default: ()) {
    let tpl = p.at("template", default: "paper-dotted")
    assert(is-valid-note-pattern(tpl), message: "Invalid template '" + str(tpl) + "' in section '" + str(sec.slug) + "'")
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
  if others-toc-pages-n > 0 {
    for p in range(1, others-toc-pages-n + 1) { out.push(lbl-sections-others(page-num: p)) }
  }
  for sec in sections-list {
    let copies = calc.max(1, sec.at("copies", default: 1))
    let pages = section-expanded-pages(sec)
    let toc-n = section-toc-page-count(copies, variant: sec.at("toc_variant", default: "compact-24"))
    for p in range(1, toc-n + 1) { out.push(lbl-section-toc(sec.slug, page-num: p)) }
    for c in range(1, copies + 1) {
      for pi in range(1, pages.len() + 1) {
        out.push(lbl-section-item-page(sec.slug, c, pi))
      }
    }
  }
  for item in crafted-diary {
    out.push(lbl-crafted-page(item.slug))
  }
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
    back-label: lbl-year(year),
    back-title: str(year),
    crumbs: ((str(year), lbl-year(year)), (meta.title, id)),
    right-counter: if is-yearly { "Yearly" } else { "Diary" },
    active-nav: "year",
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

#let join-pages(pages) = {
  for (i, pg) in pages.enumerate() {
    if i > 0 { pagebreak() }
    pg
  }
}

#let sample-weekend-pair(year) = {
  let jan10 = datetime(year: year, month: 1, day: 10)
  let to-fri = calc.rem(5 - jan10.weekday() + 7, 7)
  let d-fri = jan10 + duration(days: to-fri)
  (fri: d-fri, sat: d-fri + duration(days: 1))
}

#let fallback-preview-section = (
  slug: "notes",
  title: "Notes",
  short_label: "",
  show_in_header: true,
  toc_variant: "compact-24",
  enabled: true,
  copies: 12,
  titles: (),
  pages: ((template: "paper-dotted", copies: 1),),
)

#if build-mode == "templates" {
  assert(enabled-templates.len() > 0, message: "No templates are enabled in options.enabled_templates for headerless template export.")
  join-pages(enabled-templates.map(slug => template-page(prof, cfg, slug, headerless: true, available: ())))
} else if build-mode == "templates-all" {
  join-pages(all-templates.map(t => template-page(prof, cfg, t.slug, headerless: true, available: ())))
} else if build-mode == "page" {
  let pair = sample-weekend-pair(year)
  let d-fri = pair.fri
  let d-sat = pair.sat
  let w02 = week-info(d-fri, year: year, week-start: week-start)
  let empty-avail = ()
  let first-sec = if sections-list.len() > 0 { sections-list.at(0) } else { fallback-preview-section }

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
  } else if single-page-type == "hub" {
    hub-page(prof, cfg, available: empty-avail)
  } else if single-page-type == "sections-others" {
    let tot = calc.max(1, others-toc-pages-n)
    others-toc-page(prof, cfg, page-num: 1, total-index-pages: tot, available: empty-avail)
  } else if single-page-type.starts-with("sections-others:") {
    let pnum = int(single-page-type.slice(16))
    let tot = calc.max(1, others-toc-pages-n)
    others-toc-page(prof, cfg, page-num: calc.min(tot, calc.max(1, pnum)), total-index-pages: tot, available: empty-avail)
  } else if single-page-type.starts-with("sec-toc:") {
    let parts = single-page-type.slice(8).split(":")
    let slug = parts.at(0)
    let pnum = if parts.len() > 1 { int(parts.at(1)) } else { 1 }
    let matched = sections-list.filter(s => s.slug == slug)
    assert(matched.len() > 0, message: "Unknown or disabled section slug: " + slug)
    let sec = matched.at(0)
    let tot = section-toc-page-count(calc.max(1, sec.at("copies", default: 1)), variant: sec.at("toc_variant", default: "compact-24"))
    section-toc-page(prof, cfg, sec, page-num: calc.min(tot, calc.max(1, pnum)), total-index-pages: tot, available: empty-avail)
  } else if single-page-type.starts-with("sec-page:") {
    let parts = single-page-type.slice(9).split(":")
    let slug = parts.at(0)
    let pidx = if parts.len() > 1 { int(parts.at(1)) } else { 1 }
    let matched = sections-list.filter(s => s.slug == slug)
    assert(matched.len() > 0, message: "Unknown or disabled section slug: " + slug)
    let sec = matched.at(0)
    let max-p = section-expanded-pages(sec).len()
    section-item-page(prof, cfg, sec, 1, calc.min(max-p, calc.max(1, pidx)), available: empty-avail)
  } else if single-page-type.starts-with("toc-alt:") {
    let vid = single-page-type.slice(8)
    section-toc-page(prof, cfg, first-sec, page-num: 1, total-index-pages: 1, variant-override: vid, available: empty-avail)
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
    let tmp-sec = (slug: "notes-preview", title: "Notes Style", copies: 1, titles: (), pages: ((template: vid, copies: 1),))
    section-item-page(prof, cfg, tmp-sec, 1, 1, available: empty-avail)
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
  } else {
    panic("Unknown page_type: " + single-page-type)
  }
} else if build-mode == "sampler" {
  let pair = sample-weekend-pair(year)
  let d-fri = pair.fri
  let d-sat = pair.sat
  let w02 = week-info(d-fri, year: year, week-start: week-start)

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
  if others-toc-pages-n > 0 {
    for p in range(1, others-toc-pages-n + 1) { avail.push(lbl-sections-others(page-num: p)) }
  }
  for sec in sections-list {
    let sec-pages = section-expanded-pages(sec)
    avail.push(lbl-section-toc(sec.slug, page-num: 1))
    for pi in range(1, sec-pages.len() + 1) {
      avail.push(lbl-section-item-page(sec.slug, 1, pi))
    }
  }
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
  if others-toc-pages-n > 0 {
    for p in range(1, others-toc-pages-n + 1) {
      pages.push(others-toc-page(prof, cfg, page-num: p, total-index-pages: others-toc-pages-n, available: avail))
    }
  }
  for sec in sections-list {
    let sec-pages = section-expanded-pages(sec)
    pages.push(section-toc-page(prof, cfg, sec, page-num: 1, total-index-pages: 1, available: avail))
    for pi in range(1, sec-pages.len() + 1) {
      pages.push(section-item-page(prof, cfg, sec, 1, pi, available: avail))
    }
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
  let all-sections-on = (
    inc-year and inc-year-goals and inc-reading-log and inc-tv-log and inc-quarters
    and inc-months and inc-month-habits and inc-month-fitness and inc-month-gratitude and inc-month-review
    and inc-weeks and inc-days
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
  if others-toc-pages-n > 0 {
    for p in range(1, others-toc-pages-n + 1) {
      pages.push(others-toc-page(prof, cfg, page-num: p, total-index-pages: others-toc-pages-n, available: link-avail))
    }
  }
  for sec in sections-list {
    let copies = calc.max(1, sec.at("copies", default: 1))
    let sec-pages = section-expanded-pages(sec)
    let toc-n = section-toc-page-count(copies, variant: sec.at("toc_variant", default: "compact-24"))
    for p in range(1, toc-n + 1) {
      pages.push(section-toc-page(prof, cfg, sec, page-num: p, total-index-pages: toc-n, available: link-avail))
    }
    for c in range(1, copies + 1) {
      for pi in range(1, sec-pages.len() + 1) {
        pages.push(section-item-page(prof, cfg, sec, c, pi, available: link-avail))
      }
    }
  }
  for item in crafted-diary {
    pages.push(emit-crafted-standalone(item, link-avail))
  }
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
