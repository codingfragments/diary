// Month page template (calendar grid + month goals + dotted notes from config/2027.yaml).

#import "../lib/calendar.typ": (
  MONTH_NAMES, MONTH_SHORT, WEEKDAY_SHORT, weekday-shorts, is-weekend-col, pad2,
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
  top-nav, page-footer, lined-block, task-list-block, dot-notes-block,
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
  let custom-alt = if month-variant != "classic" and month-variant != "simple-vertical-month" { crafted-alt-meta("month", month-variant) } else { none }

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
  } else if month-variant == "simple-vertical-month" {
    // Built-in Alternative: Simple Vertical Month
    // Left (40%): vertical list of days with date, short weekday, holiday tags, and day links.
    // Right (60%): rounded Motto box, 5 checkbox Tasks, and full-height dotted Notes.
    let x0 = ml
    let y0 = body-top
    let bw = body-w
    let bh = body-bot - body-top
    let gutter = 14pt
    let left-w = bw * 0.40
    let right-x = x0 + left-w + gutter
    let right-w = bw - left-w - gutter

    // Landscape (SETUP.md section 7): dates split across three parallel lists of
    // up to 11 days (comfortable 24.6 pt pitch), Motto/Tasks/Notes in a right rail.
    if bw > bh {
      let num-days-ls = days-in-month(year, month)
      let rail-w-ls = 165pt
      let list-area-w = bw - rail-w-ls - gutter
      let list-gap = 8pt
      let list-w = (list-area-w - 2 * list-gap) / 3
      let rows-per-list = calc.max(1, calc.ceil(num-days-ls / 3))
      let row-h-ls = bh / rows-per-list
      let start-wd-ls = if ws == "sunday" { 7 } else { 1 }
      let wknd-fill-ls = if prof.at("color", default: false) { rgb("#f3f5f8") } else { rgb("#f3f3f3") }

      for day-num in range(1, num-days-ls + 1) {
        let d = datetime(year: year, month: month, day: day-num)
        let li = calc.floor((day-num - 1) / rows-per-list)
        let ri = calc.rem(day-num - 1, rows-per-list)
        let lx = x0 + li * (list-w + list-gap)
        let ry = y0 + ri * row-h-ls
        let wd = d.weekday()
        let wd-short = WEEKDAY_SHORT.at(wd - 1)
        let is-weekend = wd >= 6
        let evs = holidays-by-date.at(iso-date(d), default: ())
        let has-hol = evs.len() > 0

        if is-weekend {
          place(top + left, dx: lx, dy: ry,
            rect(width: list-w, height: row-h-ls, fill: wknd-fill-ls, stroke: none)
          )
        }
        if ri > 0 {
          let is-week-start = wd == start-wd-ls
          hrule(
            prof, lx, lx + list-w, ry,
            color: if is-week-start { "line" } else { "faint" },
            width: p-pt(if is-week-start { prof.strokes_pt.rule } else { prof.strokes_pt.hairline }),
          )
        }

        let num-col = if has-hol { "accent" } else if is-weekend { "mid" } else { "ink" }
        let wd-col = if has-hol { "accent" } else if is-weekend { "line" } else { "mid" }
        let day-label = box(
          width: list-w,
          height: row-h-ls,
          inset: (left: 2pt),
          align(left + horizon,
            stack(dir: ltr, spacing: 4pt,
              box(width: 13pt, align(right + horizon,
                sans(prof, size: 7.4pt, weight: if has-hol { "bold" } else if is-weekend { "regular" } else { "medium" }, color: num-col)[#pad2(day-num)]
              )),
              mono(prof, size: 5.8pt, color: wd-col)[#wd-short],
            )
          )
        )
        place(top + left, dx: lx, dy: ry, safe-link(lbl-day(d), available, day-label))

        if has-hol {
          let hol-txt = evs.at(0).short
          place(top + left, dx: lx + 44pt, dy: ry,
            box(width: list-w - 46pt, height: row-h-ls, clip: true, align(right + horizon,
              mono(prof, size: 5.2pt, color: "accent")[#hol-txt]
            ))
          )
        }
      }
      for li in range(3) {
        let lx = x0 + li * (list-w + list-gap)
        hrule(prof, lx, lx + list-w, body-bot, color: "line", width: p-pt(prof.strokes_pt.hairline))
      }
      vrule(prof, x0 + list-area-w + gutter / 2, y0, body-bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))

      // Right rail: Motto + Tasks + full-height Notes
      let rail-x-ls = x0 + list-area-w + gutter
      place(top + left, dx: rail-x-ls, dy: y0, section-label(prof, "Motto", color: "accent"))
      place(top + left, dx: rail-x-ls, dy: y0 + 14pt,
        rect(width: rail-w-ls, height: 38pt, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"), fill: none)
      )
      let tasks-y-ls = y0 + 66pt
      task-list-block(prof, rail-x-ls, tasks-y-ls, rail-w-ls, label-text: "Tasks", count: 5, spacing: 20pt)
      let notes-y-ls = tasks-y-ls + 118pt
      dot-notes-block(prof, rail-x-ls, notes-y-ls, rail-w-ls, body-bot - notes-y-ls, label-text: "Notes")
      return
    }

    vrule(prof, x0 + left-w + gutter / 2, y0, body-bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))

    let num-days = days-in-month(year, month)
    let row-h = bh / num-days
    let start-wd = if ws == "sunday" { 7 } else { 1 }
    let wknd-fill = if prof.at("color", default: false) { rgb("#f3f5f8") } else { rgb("#f3f3f3") }

    for day-num in range(1, num-days + 1) {
      let d = datetime(year: year, month: month, day: day-num)
      let ry = y0 + (day-num - 1) * row-h
      let wd = d.weekday()
      let wd-short = WEEKDAY_SHORT.at(wd - 1)
      let is-weekend = wd >= 6
      let evs = holidays-by-date.at(iso-date(d), default: ())
      let has-hol = evs.len() > 0

      if is-weekend {
        place(top + left, dx: x0, dy: ry,
          rect(width: left-w, height: row-h, fill: wknd-fill, stroke: none)
        )
      }
      if day-num > 1 {
        let is-week-start = wd == start-wd
        hrule(
          prof,
          x0,
          x0 + left-w,
          ry,
          color: if is-week-start { "line" } else { "faint" },
          width: p-pt(if is-week-start { prof.strokes_pt.rule } else { prof.strokes_pt.hairline }),
        )
      }

      let num-col = if has-hol { "accent" } else if is-weekend { "mid" } else { "ink" }
      let wd-col = if has-hol { "accent" } else if is-weekend { "line" } else { "mid" }
      let day-label = box(
        width: 42pt,
        height: row-h,
        inset: (left: 2pt),
        align(left + horizon,
          stack(dir: ltr, spacing: 4pt,
            box(width: 13pt, align(right + horizon,
              sans(prof, size: 7.4pt, weight: if has-hol { "bold" } else if is-weekend { "regular" } else { "medium" }, color: num-col)[#pad2(day-num)]
            )),
            mono(prof, size: 5.8pt, color: wd-col)[#wd-short],
          )
        )
      )
      place(top + left, dx: x0, dy: ry, safe-link(lbl-day(d), available, day-label))

      if has-hol {
        let hol-txt = evs.at(0).short
        place(top + left, dx: x0 + 44pt, dy: ry,
          box(width: left-w - 46pt, height: row-h, clip: true, align(right + horizon,
            mono(prof, size: 5.2pt, color: "accent")[#hol-txt]
          ))
        )
      }
    }
    hrule(prof, x0, x0 + left-w, body-bot, color: "line", width: p-pt(prof.strokes_pt.hairline))

    // Right column: Motto box + 5 Tasks + Dotted Notes
    place(top + left, dx: right-x, dy: y0, section-label(prof, "Motto", color: "accent"))
    place(top + left, dx: right-x, dy: y0 + 14pt,
      rect(width: right-w, height: 38pt, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"), fill: none)
    )
    let tasks-y = y0 + 66pt
    task-list-block(prof, right-x, tasks-y, right-w, label-text: "Tasks", count: 5, spacing: 20pt)
    let notes-y = tasks-y + 118pt
    dot-notes-block(prof, right-x, notes-y, right-w, body-bot - notes-y, label-text: "Notes")
  } else {
  // ---------- BODY TOP: MONTH CALENDAR GRID ----------
  // Landscape (SETUP.md section 7): full-height calendar on the left, Month
  // Goals and Notes stacked in a right rail beside it.
  let ls-m = body-w > (body-bot - body-top)
  let grid-top = body-top
  let grid-h = if ls-m { body-bot - grid-top } else { 296pt }
  let wd-h = 15pt
  let wk-w = 20pt
  let cal-w = if ls-m { body-w * 0.72 } else { body-w }
  let col-w = (cal-w - wk-w) / 7
  let grid-right = if ls-m { ml + cal-w } else { pw - mr }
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
  hrule(prof, ml, grid-right, grid-top + wd-h, color: "line", width: p-pt(prof.strokes_pt.rule))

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

    hrule(prof, ml, grid-right, ry + row-h, color: "faint", width: p-pt(prof.strokes_pt.hairline))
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

  let gap = 16pt
  if ls-m {
    // Right rail: Month Goals at the top, Notes filling the rest
    let rail-x = ml + cal-w + gap
    let rail-w = body-w - cal-w - gap
    let goal-h = 20pt + (goal-lines - 1) * 22pt
    lined-block(prof, rail-x, body-top, rail-w, label-text: "Month Goals", lines: goal-lines, spacing: 22pt)
    dot-notes-block(prof, rail-x, body-top + goal-h + 14pt, rail-w, body-bot - body-top - goal-h - 14pt, label-text: notes-lbl)
  } else {
    let bot-y = grid-top + grid-h + 12pt
    let bot-h = body-bot - bot-y
    let left-w = body-w * 0.48
    let right-x = ml + left-w + gap
    let right-w = body-w - left-w - gap

    let goal-spacing = if goal-lines > 1 { calc.min(22pt, (bot-h - 24pt) / (goal-lines - 1)) } else { 22pt }
    lined-block(prof, ml, bot-y, left-w, label-text: "Month Goals", lines: goal-lines, spacing: goal-spacing)
    dot-notes-block(prof, right-x, bot-y, right-w, bot-h, label-text: notes-lbl)
  }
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
