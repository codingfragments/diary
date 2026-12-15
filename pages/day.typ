// Day page template (handles both weekday and lighter weekend layouts from config/2027.yaml).

#import "../lib/calendar.typ": (
  MONTH_NAMES, WEEKDAY_NAMES, WEEKDAY_SHORT, pad2, pad3,
  days-in-year, iso-date, iso-week-info,
)
#import "../lib/nav.typ": (
  lbl-year, lbl-month, lbl-week, lbl-day, page-anchor, safe-link,
)
#import "../lib/components.typ": (
  p-pt, p-col, sans, mono, hrule, top-nav, page-footer, week-strip,
  schedule-block, priorities-block, task-list-block, lined-block, dot-notes-block,
)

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
  let winfo = iso-week-info(d)
  let wlbl = lbl-week(winfo.iso_year, winfo.iso_week)
  let dlbl = lbl-day(d)
  let doy = d.ordinal()
  let diy = days-in-year(year)
  let is-weekend = d.weekday() >= 6

  // Prev / next day labels (within same year)
  let prev-d = d - duration(days: 1)
  let next-d = d + duration(days: 1)
  let prev-lbl = if prev-d.year() == year { lbl-day(prev-d) } else { none }
  let next-lbl = if next-d.year() == year { lbl-day(next-d) } else { none }

  // Holiday / fixed date tags for this date
  let date-key = iso-date(d)
  let day-events = holidays-by-date.at(date-key, default: ())

  // Anchor + top nav bar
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

  // ---------- HEADER (y = 50 .. 130 pt) ----------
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

  // Meta line: W02 · DAY 015 · 350 TO GO + prev/next day arrows
  place(top + left, dx: hx, dy: 100pt,
    stack(dir: ltr, spacing: 6pt,
      safe-link(prev-lbl, available, mono(prof, size: 7pt, color: if prev-lbl != none { "mid" } else { "faint" })[‹]),
      mono(prof, size: 6.8pt, color: "mid", tracking: 0.3pt)[W#pad2(winfo.iso_week) · DAY #pad3(doy) · #(diy - doy) TO GO],
      safe-link(next-lbl, available, mono(prof, size: 7pt, color: if next-lbl != none { "mid" } else { "faint" })[›]),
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

  // Heavy header divider
  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  // ---------- BODY (y = 140 .. 564 pt) ----------
  if not is-weekend {
    // Weekday template driven by config/2027.yaml -> templates.day_weekday
    let tmpl = cfg.templates.day_weekday
    let gap = 16pt
    let left-w = 172pt
    let right-x = ml + left-w + gap
    let right-w = body-w - left-w - gap

    // Left column blocks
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

    // Right column blocks stacked cleanly inside [body-top .. body-bot]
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
    // Lighter Weekend template driven by config/2027.yaml -> templates.day_weekend
    let tmpl = cfg.templates.day_weekend
    let gap = 16pt
    let col-w = (body-w - gap) / 2
    let top-h = 114pt

    // Top row: Plans (left) + 5 Tasks (right)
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

    // Bottom ~72%: Large open 5 mm dotted diary & notes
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

  // ---------- FOOTER (y = 570 .. 584 pt) ----------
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
