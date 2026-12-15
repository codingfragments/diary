// Diary 2027 Typst entry point.
// Modes:
//   mode=sampler  -> 12-page sampler (one of every page type, working cross-links)
//   mode=full     -> complete 524-page 2027 planner in exact SETUP.md frozen order

#import "lib/calendar.typ": pad2, iso-week-info, year-weeks, holidays-map
#import "lib/nav.typ": (
  lbl-year, lbl-month, lbl-week, lbl-day,
  lbl-projects, lbl-project, lbl-project-note,
  lbl-areas, lbl-area, lbl-area-note,
  lbl-notes-index, lbl-notes-pool,
)
#import "pages/year.typ": year-page
#import "pages/month.typ": month-page
#import "pages/week.typ": week-page
#import "pages/day.typ": day-page
#import "pages/projects.typ": project-slots, projects-index-page, project-page
#import "pages/areas.typ": area-slots, areas-index-page, area-page
#import "pages/notes.typ": notes-pool-slots, notes-index-page, notes-page

#let profile-name = sys.inputs.at("profile", default: "rmpro")
#let build-mode = sys.inputs.at("mode", default: "sampler")

#let cfg = yaml("config/2027.yaml")
#let prof = yaml("profiles/" + profile-name + ".yaml")
#let hols = holidays-map(cfg)
#let year = cfg.year

#let proj-list = project-slots(cfg)
#let area-list = area-slots(cfg)
#let pool-list = notes-pool-slots(cfg)
#let all-weeks = year-weeks(year)

#let total-pages = (
  1 // year index
  + 1 + proj-list.len() * (1 + cfg.projects.notes_per_item)
  + 1 + area-list.len() * (1 + cfg.areas.notes_per_item)
  + 12 // months
  + all-weeks.len() // 53 weeks
  + all-weeks.map(w => w.in_year_days.len()).sum() // 365 days
  + 1 + pool-list.len() // notes index + 30 pool
)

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
  let n-max = cfg.projects.notes_per_item
  let plbl = lbl-project(slot.slug)
  let id = lbl-project-note(slot.slug, n)
  let prev = if n > 1 { lbl-project-note(slot.slug, n - 1) } else { plbl }
  let next = if n < n-max { lbl-project-note(slot.slug, n + 1) } else { none }
  notes-page(
    prof,
    cfg,
    page-id: id,
    kicker: "Project Notes · " + str(n) + " / " + str(n-max),
    title: slot.title,
    style: "dotted",
    owner-label: plbl,
    owner-title: slot.title,
    prev-lbl: prev,
    next-lbl: next,
    crumbs: (
      (str(year), lbl-year(year)),
      ("Projects", lbl-projects()),
      (slot.title, plbl),
      ("Notes " + str(n), id),
    ),
    right-counter: "P" + pad2(slot.num) + " · N" + str(n),
    active-nav: "projects",
    available: available,
  )
}

// Helper: emit area notes page
#let emit-area-note(slot, n, available) = {
  let n-max = cfg.areas.notes_per_item
  let albl = lbl-area(slot.slug)
  let id = lbl-area-note(slot.slug, n)
  let prev = if n > 1 { lbl-area-note(slot.slug, n - 1) } else { albl }
  let next = if n < n-max { lbl-area-note(slot.slug, n + 1) } else { none }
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
#let emit-pool-note(item, available) = {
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
    right-counter: pad2(item.num) + " / " + str(pool-list.len()),
    active-nav: "notes",
    available: available,
  )
}

#if build-mode == "sampler" {
  // 12-page sampler: one of every page type with full working cross-links
  let p1 = proj-list.at(0)
  let a1 = area-list.at(0)
  let d-fri = datetime(year: year, month: 1, day: 15)
  let d-sat = datetime(year: year, month: 1, day: 16)
  let w02 = iso-week-info(d-fri)
  let lined-pool = pool-list.at(20) // #21 = lined

  let avail = (
    lbl-year(year),
    lbl-projects(),
    lbl-project(p1.slug),
    lbl-project-note(p1.slug, 1),
    lbl-areas(),
    lbl-area(a1.slug),
    lbl-month(year, 1),
    lbl-week(w02.iso_year, w02.iso_week),
    lbl-day(d-fri),
    lbl-day(d-sat),
    lbl-notes-index(),
    lbl-notes-pool(lined-pool.num),
  )

  year-page(prof, cfg, holidays-by-date: hols, total-pages: total-pages, available: avail)
  pagebreak()
  projects-index-page(prof, cfg, available: avail)
  pagebreak()
  project-page(prof, cfg, p1, available: avail)
  pagebreak()
  emit-project-note(p1, 1, avail)
  pagebreak()
  areas-index-page(prof, cfg, available: avail)
  pagebreak()
  area-page(prof, cfg, a1, available: avail)
  pagebreak()
  month-page(prof, cfg, 1, holidays-by-date: hols, available: avail)
  pagebreak()
  week-page(prof, cfg, w02, holidays-by-date: hols, available: avail)
  pagebreak()
  day-page(prof, cfg, d-fri, holidays-by-date: hols, available: avail)
  pagebreak()
  day-page(prof, cfg, d-sat, holidays-by-date: hols, available: avail)
  pagebreak()
  notes-index-page(prof, cfg, available: avail)
  pagebreak()
  emit-pool-note(lined-pool, avail)
} else if build-mode == "full" {
  // Complete 524-page 2027 planner — strict compile-time link verification (available: none)
  year-page(prof, cfg, holidays-by-date: hols, total-pages: total-pages, available: none)

  // Projects index + 12 projects * (1 overview + 2 notes)
  pagebreak()
  projects-index-page(prof, cfg, available: none)
  for sl in proj-list {
    pagebreak()
    project-page(prof, cfg, sl, available: none)
    for n in range(1, cfg.projects.notes_per_item + 1) {
      pagebreak()
      emit-project-note(sl, n, none)
    }
  }

  // Areas index + 8 areas * (1 overview + 2 notes)
  pagebreak()
  areas-index-page(prof, cfg, available: none)
  for sl in area-list {
    pagebreak()
    area-page(prof, cfg, sl, available: none)
    for n in range(1, cfg.areas.notes_per_item + 1) {
      pagebreak()
      emit-area-note(sl, n, none)
    }
  }

  // Months -> Weeks (by Monday, with 2026-W53 in Jan) -> In-year Days
  for m in range(1, 13) {
    pagebreak()
    month-page(prof, cfg, m, holidays-by-date: hols, available: none)
    for (wi, wk) in all-weeks.enumerate() {
      if wk.owner_month == m {
        let prev-w = if wi > 0 {
          let pw = all-weeks.at(wi - 1)
          lbl-week(pw.iso_year, pw.iso_week)
        } else { none }
        let next-w = if wi + 1 < all-weeks.len() {
          let nw = all-weeks.at(wi + 1)
          lbl-week(nw.iso_year, nw.iso_week)
        } else { none }
        pagebreak()
        week-page(prof, cfg, wk, prev-week-lbl: prev-w, next-week-lbl: next-w, holidays-by-date: hols, available: none)
        for d in wk.in_year_days {
          pagebreak()
          day-page(prof, cfg, d, holidays-by-date: hols, available: none)
        }
      }
    }
  }

  // Notes index + 30 back-of-book pool pages
  pagebreak()
  notes-index-page(prof, cfg, available: none)
  for item in pool-list {
    pagebreak()
    emit-pool-note(item, none)
  }
} else {
  panic("Unknown build mode: " + build-mode + " (expected 'sampler' or 'full')")
}
