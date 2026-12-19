// Month page template (calendar grid + month goals + dotted notes from config/2027.yaml).

#import "../lib/calendar.typ": (
  MONTH_NAMES, MONTH_SHORT, weekday-shorts, is-weekend-col, pad2,
  month-calendar-rows, week-info, iso-date, quarter-of, days-in-month,
  enabled-holidays,
)
#import "../lib/nav.typ": (
  lbl-year, lbl-month, lbl-week, lbl-day, lbl-quarter,
  lbl-month-habits, lbl-month-fitness, lbl-month-gratitude, lbl-month-review,
  page-anchor, safe-link,
)
#import "../lib/components.typ": (
  p-pt, p-col, sans, mono, hrule, vrule, section-label,
  top-nav, page-footer, lined-block, dot-notes-block,
)
#import "../lib/adaptive.typ": lbl-hub, lbl-crafted-month, header-nav-tabs, adaptive-pill-bar
#import "../crafted/registry.typ": (
  crafted-alt-meta, crafted-pages-enabled, render-crafted-alternative,
)

#let month-page(prof, cfg, month, holidays-by-date: (:), variant-override: none, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)

  let year = cfg.year
  let ws = cfg.at("week_start", default: "monday")
  let wd-shorts = weekday-shorts(week-start: ws)
  let mlbl = lbl-month(year, month)
  let prev-lbl = if month > 1 { lbl-month(year, month - 1) } else { none }
  let next-lbl = if month < 12 { lbl-month(year, month + 1) } else { none }
  let rows = month-calendar-rows(year, month, week-start: ws)
  let first-winfo = week-info(rows.at(0).at(0), year: year, week-start: ws)
  let first-wlbl = lbl-week(first-winfo.iso_year, first-winfo.iso_week)

  // Collect enabled holidays occurring in this month for compact header summary
  let month-prefix = str(year) + "-" + pad2(month) + "-"
  let month-hols = enabled-holidays(cfg).filter(h => h.date.starts-with(month-prefix))

  page-anchor(mlbl)
  top-nav(
    prof,
    year: year,
    active: "month",
    active-month: month,
    active-week-lbl: first-wlbl,
    active-week-num: first-winfo.iso_week,
    nav-tabs: header-nav-tabs(cfg),
    available: available,
  )

  // ---------- HEADER (y = 50 .. 130 pt) ----------
  place(top + left, dx: ml - 3pt, dy: 52pt,
    sans(prof, size: 60pt, weight: "light", color: "ink")[#pad2(month)]
  )
  let hx = ml + 82pt
  place(top + left, dx: hx, dy: 58pt,
    sans(prof, size: 19pt, weight: "medium", color: "ink")[#MONTH_NAMES.at(month - 1)]
  )
  place(top + left, dx: hx, dy: 83pt,
    sans(prof, size: 11.5pt, weight: "light", color: "mid")[#year · Q#quarter-of(month) · #days-in-month(year, month) days]
  )
  place(top + left, dx: hx, dy: 103pt,
    stack(dir: ltr, spacing: 10pt,
      safe-link(prev-lbl, available, mono(prof, size: 6.8pt, color: if prev-lbl != none { "mid" } else { "faint" })[‹ Prev month]),
      safe-link(next-lbl, available, mono(prof, size: 6.8pt, color: if next-lbl != none { "mid" } else { "faint" })[Next month ›]),
    )
  )

  // Right header: holiday list for this month (max 4 items so companion pills fit cleanly at y = 103 pt)
  if month-hols.len() > 0 {
    let shown = month-hols.slice(0, calc.min(month-hols.len(), 4))
    place(top + right, dx: -mr, dy: 48pt,
      box(width: 170pt,
        stack(spacing: 2.8pt,
          align(right, mono(prof, size: 5.4pt, weight: "bold", color: "mid", tracking: 0.8pt)[HOLIDAYS]),
          ..shown.map(h => {
            let day-str = h.date.slice(8, 10)
            align(right, mono(prof, size: 5.5pt, color: "accent")[#day-str · #h.short (#h.region)])
          })
        )
      )
    )
  }

  // Monthly companion pills (Habits, Fitness, Gratitude, Review, Quarter + crafted monthly companions)
  // Adaptive pill bar prevents header collision and spills cleanly to `+N Hub` when crowded.
  let opts = cfg.at("options", default: (:))
  let inc = opts.at("include", default: (:))
  let m-pills = ()
  if inc.at("quarters", default: true) { m-pills.push(("Q" + str(quarter-of(month)), lbl-quarter(year, quarter-of(month)))) }
  if inc.at("month_habits", default: true) { m-pills.push(("Habits", lbl-month-habits(year, month))) }
  if inc.at("month_fitness", default: true) { m-pills.push(("Fitness", lbl-month-fitness(year, month))) }
  if inc.at("month_gratitude", default: true) { m-pills.push(("Gratitude", lbl-month-gratitude(year, month))) }
  if inc.at("month_review", default: true) { m-pills.push(("Review", lbl-month-review(year, month))) }
  for item in crafted-pages-enabled(cfg, cadence: "monthly") {
    m-pills.push((item.pill_label, lbl-crafted-month(item.slug, year, month)))
  }
  adaptive-pill-bar(
    prof,
    m-pills,
    y: 103pt,
    dx: -mr,
    align-right: true,
    max-w: body-w - 186pt,
    font-size: 5.8pt,
    inset-x: 5.5pt,
    spacing: 3.5pt,
    hub-dest: lbl-hub(),
    hub-prefix: "Hub",
    available: available,
  )

  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  let month-variant = if variant-override != none { variant-override } else { opts.at("month_variant", default: "classic") }
  let custom-alt = if month-variant != "classic" { crafted-alt-meta("month", month-variant) } else { none }

  if custom-alt != none {
    render-crafted-alternative(
      "month",
      month-variant,
      prof,
      cfg,
      (
        year: year,
        month: month,
        month_name: MONTH_NAMES.at(month - 1),
        week_start: ws,
        rows: rows,
        holidays: holidays-by-date,
        month_holidays: month-hols,
        ml: ml,
        mr: mr,
        pw: pw,
        ph: p-pt(prof.page.height_pt),
        body_top: body-top,
        body_bot: body-bot,
        body_w: body-w,
        body_h: body-bot - body-top,
        available: available,
      ),
    )
  } else {
  // ---------- BODY TOP: MONTH CALENDAR GRID ----------
  let grid-top = body-top
  let grid-h = 296pt
  let wd-h = 15pt
  let wk-w = 20pt
  let col-w = (body-w - wk-w) / 7
  let num-rows = rows.len()
  let row-h = (grid-h - wd-h) / num-rows

  // Weekday header bar
  place(top + left, dx: ml, dy: grid-top,
    stack(dir: ltr,
      box(width: wk-w, height: wd-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "line")[WK])),
      ..range(7).map(i =>
        box(width: col-w, height: wd-h, inset: (left: 4pt), align(left + horizon,
          mono(prof, size: 6pt, weight: "bold", color: if is-weekend-col(i, week-start: ws) { "line" } else { "mid" }, tracking: 0.6pt)[#upper(wd-shorts.at(i))]
        ))
      )
    )
  )
  hrule(prof, ml, pw - mr, grid-top + wd-h, color: "line", width: p-pt(prof.strokes_pt.rule))

  // Vertical column separators
  for i in range(7) {
    vrule(prof, ml + wk-w + i * col-w, grid-top + wd-h, grid-top + grid-h, color: "faint", width: p-pt(prof.strokes_pt.hairline))
  }

  // Rows
  for (r, wrow) in rows.enumerate() {
    let ry = grid-top + wd-h + r * row-h
    let winfo = week-info(wrow.at(0), year: year, week-start: ws)
    let wlbl = lbl-week(winfo.iso_year, winfo.iso_week)

    // Left clickable week number (tall tap target)
    place(top + left, dx: ml, dy: ry,
      safe-link(wlbl, available,
        box(width: wk-w, height: row-h, align(left + top,
          pad(top: 5pt, mono(prof, size: 6.2pt, weight: "bold", color: "mid")[W#pad2(winfo.iso_week)])
        ))
      )
    )

    // 7 day cells
    for (c, d) in wrow.enumerate() {
      let cx = ml + wk-w + c * col-w
      let in-m = d.month() == month
      let in-y = d.year() == year
      let dest = if in-y { lbl-day(d) } else { none }
      let evs = if in-m { holidays-by-date.at(iso-date(d), default: ()) } else { () }
      let dcol = if not in-m { "faint" } else if evs.len() > 0 { "accent" } else if is-weekend-col(c, week-start: ws) { "mid" } else { "ink" }

      // Top 20 pt (7 mm) of every cell is tappable to that day
      place(top + left, dx: cx, dy: ry,
        safe-link(dest, available,
          box(width: col-w, height: 20pt, inset: (x: 4pt, top: 3.5pt),
            stack(spacing: 1.5pt,
              sans(prof, size: 8.5pt, weight: if in-m { "medium" } else { "regular" }, color: dcol)[#d.day()],
              if evs.len() > 0 {
                mono(prof, size: 4.8pt, color: "accent")[#evs.at(0).short]
              }
            )
          )
        )
      )
    }

    hrule(prof, ml, pw - mr, ry + row-h, color: "faint", width: p-pt(prof.strokes_pt.hairline))
  }

  // ---------- BODY BOTTOM: GOALS + DOTTED NOTES (from config/2027.yaml) ----------
  let goal-lines = 4
  let notes-lbl = "Notes"
  for blk in cfg.templates.month.blocks {
    if blk.type == "month_goals" {
      goal-lines = blk.at("lines", default: 4)
    } else if blk.type == "dot_notes" {
      notes-lbl = blk.at("label", default: "Notes")
    }
  }

  let bot-y = grid-top + grid-h + 12pt
  let bot-h = body-bot - bot-y
  let gap = 16pt
  let left-w = body-w * 0.48
  let right-x = ml + left-w + gap
  let right-w = body-w - left-w - gap

  let goal-spacing = if goal-lines > 1 { calc.min(22pt, (bot-h - 24pt) / (goal-lines - 1)) } else { 22pt }
  lined-block(prof, ml, bot-y, left-w, label-text: "Month Goals", lines: goal-lines, spacing: goal-spacing)
  dot-notes-block(prof, right-x, bot-y, right-w, bot-h, label-text: notes-lbl)
  }

  // ---------- FOOTER ----------
  page-footer(
    prof,
    (
      (str(year), lbl-year(year)),
      (MONTH_NAMES.at(month - 1), mlbl),
    ),
    pad2(month) + " / 12",
    available: available,
  )
}
