// Day page templates:
// - day-page: weekday (schedule + Top 3 + tasks + notes) and lighter weekend layouts
// - day-notes-page: optional paired weekday notes page with identical weekday header + full dotted notes area

#import "../lib/calendar.typ": (
  MONTH_NAMES, WEEKDAY_NAMES, WEEKDAY_SHORT, pad2, pad3,
  days-in-year, iso-date, iso-week-info,
)
#import "../lib/nav.typ": (
  lbl-year, lbl-month, lbl-week, lbl-day, lbl-day-notes, page-anchor, safe-link,
)
#import "../lib/components.typ": (
  p-pt, p-col, sans, mono, hrule, top-nav, page-footer, week-strip,
  schedule-block, priorities-block, task-list-block, lined-block, dot-notes-block,
)

// Shared weekday/day header used identically on day-page and day-notes-page.
#let day-header(
  prof,
  cfg,
  d,
  winfo,
  wlbl,
  doy,
  diy,
  prev-lbl,
  next-lbl,
  day-events,
  action-pill: none, // optional (label-text, dest-label) rendered bottom-right of header
  available: none,
) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let year = cfg.year

  // Big light date numeral
  place(top + left, dx: ml - 3pt, dy: 52pt,
    sans(prof, size: 60pt, weight: "light", color: "ink")[#pad2(d.day())]
  )

  let hx = ml + 82pt
  place(top + left, dx: hx, dy: 58pt,
    sans(prof, size: 19pt, weight: "medium", color: "ink")[#WEEKDAY_NAMES.at(d.weekday() - 1)]
  )
  place(top + left, dx: hx, dy: 82pt,
    sans(prof, size: 11.5pt, weight: "light", color: "mid")[#MONTH_NAMES.at(d.month() - 1) #d.year()]
  )

  // Meta line: W02 · DAY 015 · 350 TO GO + 20x20 pt (7 mm) prev/next day tap targets
  place(top + left, dx: hx - 6pt, dy: 93pt,
    stack(dir: ltr, spacing: 2pt,
      safe-link(prev-lbl, available,
        box(width: 20pt, height: 20pt, align(center + horizon,
          mono(prof, size: 7.5pt, color: if prev-lbl != none { "mid" } else { "faint" })[‹]
        ))
      ),
      box(height: 20pt, align(left + horizon,
        mono(prof, size: 6.8pt, color: "mid", tracking: 0.3pt)[W#pad2(winfo.iso_week) · DAY #pad3(doy) · #(diy - doy) TO GO]
      )),
      safe-link(next-lbl, available,
        box(width: 20pt, height: 20pt, align(center + horizon,
          mono(prof, size: 7.5pt, color: if next-lbl != none { "mid" } else { "faint" })[›]
        ))
      ),
    )
  )

  // Holiday badge if present
  if day-events.len() > 0 {
    let ev-text = day-events.map(e => e.name + " (" + e.region + ")").join(" · ")
    place(top + left, dx: hx, dy: 113pt,
      mono(prof, size: 6.2pt, weight: "bold", color: "accent")[#ev-text]
    )
  }

  // Week strip (header right)
  week-strip(prof, winfo.days, d, winfo.iso_week, wlbl, year: year, available: available)

  // Optional right-aligned 20 pt (7 mm) action pill below week strip ("Notes >" or "< Day")
  if action-pill != none {
    let (pill-text, pill-dest) = action-pill
    place(top + right, dx: -mr, dy: 106pt,
      safe-link(pill-dest, available,
        box(
          height: 20pt,
          inset: (x: 8pt),
          radius: 4.5pt,
          stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"),
          align(center + horizon, mono(prof, size: 6.4pt, weight: "bold", color: "ink")[#pill-text])
        )
      )
    )
  }

  // Heavy header divider
  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))
}

// Render one Day page for datetime `d`.
#let day-page(prof, cfg, d, holidays-by-date: (:), available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)
  let body-h = body-bot - body-top

  let year = cfg.year
  let opts = cfg.at("options", default: (:))
  let has-weekday-notes = opts.at("weekday_notes_page", default: false)
  let weekend-lighter = opts.at("weekend_lighter", default: true)

  let winfo = iso-week-info(d)
  let wlbl = lbl-week(winfo.iso_year, winfo.iso_week)
  let dlbl = lbl-day(d)
  let doy = d.ordinal()
  let diy = days-in-year(year)
  let is-weekend = d.weekday() >= 6

  let prev-d = d - duration(days: 1)
  let next-d = d + duration(days: 1)
  let prev-lbl = if prev-d.year() == year { lbl-day(prev-d) } else { none }
  let next-lbl = if next-d.year() == year { lbl-day(next-d) } else { none }

  let date-key = iso-date(d)
  let day-events = holidays-by-date.at(date-key, default: ())

  let pill = if (not is-weekend) and has-weekday-notes {
    ("Notes ›", lbl-day-notes(d))
  } else {
    none
  }

  page-anchor(dlbl)
  top-nav(
    prof,
    year: year,
    active: "day",
    active-month: d.month(),
    active-week-lbl: wlbl,
    active-week-num: winfo.iso_week,
    available: available,
  )

  day-header(
    prof, cfg, d, winfo, wlbl, doy, diy, prev-lbl, next-lbl, day-events,
    action-pill: pill,
    available: available,
  )

  // ---------- BODY (y = 140 .. 564 pt) ----------
  if not (is-weekend and weekend-lighter) {
    let tmpl = cfg.templates.day_weekday
    let gap = 16pt
    let left-w = 172pt
    let right-x = ml + left-w + gap
    let right-w = body-w - left-w - gap

    for blk in tmpl.left {
      if blk.type == "schedule" {
        schedule-block(
          prof,
          ml,
          body-top,
          left-w,
          body-h,
          start-hour: blk.at("start_hour", default: 7),
          end-hour: blk.at("end_hour", default: 21),
          half-hour-ticks: blk.at("half_hour_ticks", default: true),
        )
      }
    }

    let cy = body-top
    for blk in tmpl.right {
      if blk.type == "top_priorities" {
        let cnt = blk.at("count", default: 3)
        priorities-block(prof, right-x, cy, right-w, label-text: blk.at("label", default: "Top 3"), count: cnt, spacing: 24pt)
        cy += 22pt + cnt * 24pt + 12pt
      } else if blk.type == "task_list" {
        let cnt = blk.at("count", default: 7)
        task-list-block(prof, right-x, cy, right-w, label-text: blk.at("label", default: "Tasks"), count: cnt, spacing: 18.5pt)
        cy += 18pt + cnt * 18.5pt + 12pt
      } else if blk.type == "dot_notes" {
        let rem-h = body-bot - cy
        dot-notes-block(prof, right-x, cy, right-w, rem-h, label-text: blk.at("label", default: "Notes"))
        cy = body-bot
      }
    }
  } else {
    let tmpl = cfg.templates.day_weekend
    let gap = 16pt
    let col-w = (body-w - gap) / 2
    let top-max-h = 114pt
    for blk in tmpl.top {
      if blk.type == "lined_block" {
        let lh = 20pt + blk.at("lines", default: 3) * 24pt + 6pt
        if lh > top-max-h { top-max-h = lh }
      } else if blk.type == "task_list" {
        let th = 16pt + blk.at("count", default: 5) * 18pt + 6pt
        if th > top-max-h { top-max-h = th }
      }
    }
    let top-h = top-max-h

    for (idx, blk) in tmpl.top.enumerate() {
      let bx = if idx == 0 { ml } else { ml + col-w + gap }
      if blk.type == "lined_block" {
        lined-block(
          prof,
          bx,
          body-top,
          col-w,
          label-text: blk.at("label", default: "Weekend Plans"),
          lines: blk.at("lines", default: 3),
          spacing: 24pt,
        )
      } else if blk.type == "task_list" {
        task-list-block(
          prof,
          bx,
          body-top,
          col-w,
          label-text: blk.at("label", default: "Tasks"),
          count: blk.at("count", default: 5),
          spacing: 18pt,
        )
      }
    }

    let notes-y = body-top + top-h + 8pt
    let notes-h = body-bot - notes-y
    for blk in tmpl.bottom {
      if blk.type == "dot_notes" {
        dot-notes-block(
          prof,
          ml,
          notes-y,
          body-w,
          notes-h,
          label-text: blk.at("label", default: "Diary & Notes"),
        )
      }
    }
  }

  let day-crumb = WEEKDAY_SHORT.at(d.weekday() - 1) + " " + pad2(d.day())
  page-footer(
    prof,
    (
      (str(year), lbl-year(year)),
      (MONTH_NAMES.at(d.month() - 1), lbl-month(year, d.month())),
      ("Week " + pad2(winfo.iso_week), wlbl),
      (day-crumb, dlbl),
    ),
    pad3(doy) + " / " + str(diy),
    available: available,
  )
}

// Optional paired notes page emitted right after each weekday (Mon to Fri).
// Shares the exact weekday header and fills the entire body with a 5 mm dotted notes grid.
#let day-notes-page(prof, cfg, d, holidays-by-date: (:), available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)
  let body-h = body-bot - body-top

  let year = cfg.year
  let winfo = iso-week-info(d)
  let wlbl = lbl-week(winfo.iso_year, winfo.iso_week)
  let dlbl = lbl-day(d)
  let dnlbl = lbl-day-notes(d)
  let doy = d.ordinal()
  let diy = days-in-year(year)

  let prev-d = d - duration(days: 1)
  let next-d = d + duration(days: 1)
  let prev-lbl = if prev-d.year() == year { lbl-day(prev-d) } else { none }
  let next-lbl = if next-d.year() == year { lbl-day(next-d) } else { none }

  let date-key = iso-date(d)
  let day-events = holidays-by-date.at(date-key, default: ())

  page-anchor(dnlbl)
  top-nav(
    prof,
    year: year,
    active: "day",
    active-month: d.month(),
    active-week-lbl: wlbl,
    active-week-num: winfo.iso_week,
    available: available,
  )

  day-header(
    prof, cfg, d, winfo, wlbl, doy, diy, prev-lbl, next-lbl, day-events,
    action-pill: ("‹ Day", dlbl),
    available: available,
  )

  dot-notes-block(prof, ml, body-top, body-w, body-h, label-text: "Daily Notes")

  let day-crumb = WEEKDAY_SHORT.at(d.weekday() - 1) + " " + pad2(d.day())
  page-footer(
    prof,
    (
      (str(year), lbl-year(year)),
      (MONTH_NAMES.at(d.month() - 1), lbl-month(year, d.month())),
      ("Week " + pad2(winfo.iso_week), wlbl),
      (day-crumb, dlbl),
      ("Notes", dnlbl),
    ),
    pad3(doy) + " / " + str(diy) + " · Notes",
    available: available,
  )
}
