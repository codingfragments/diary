// Default-enabled Diary Extra pages:
//   Yearly (3):    year-goals-page (#4), reading-log-page (#10a), tv-log-page (#10b)
//   Quarterly (4): quarter-page (#2, Q1..Q4)
//   Monthly (48):  month-habits-page (#3), month-fitness-page (#12),
//                  month-gratitude-page (#14), month-review-page (#7)

#import "../lib/calendar.typ": (
  MONTH_NAMES, MONTH_SHORT, WEEKDAY_LETTERS, pad2, days-in-month, quarter-of,
)
#import "../lib/nav.typ": (
  lbl-year, lbl-month, lbl-week, lbl-day,
  lbl-year-goals, lbl-reading-log, lbl-tv-log, lbl-quarter,
  lbl-month-habits, lbl-month-fitness, lbl-month-gratitude, lbl-month-review,
  page-anchor, safe-link,
)
#import "../lib/components.typ": (
  p-pt, p-col, sans, mono, hrule, vrule, section-label, top-nav, page-footer,
  lined-block, priorities-block, task-list-block, dot-notes-block,
)
#import "../lib/adaptive.typ": lbl-hub, lbl-crafted-quarter, header-nav-tabs, adaptive-pill-bar
#import "../crafted/registry.typ": crafted-pages-enabled

// Helper: pill button >= 20 pt tall
#let nav-pill(prof, text-str, dest, active: false, available: none) = {
  safe-link(dest, available,
    box(
      height: 20pt,
      inset: (x: 7pt),
      radius: 4.5pt,
      fill: if active { p-col(prof, "accent") } else { none },
      stroke: if active { none } else { p-pt(prof.strokes_pt.rule) + p-col(prof, "line") },
      align(center + horizon,
        mono(prof, size: 6.2pt, weight: "bold", color: if active { "base" } else { "ink" })[#text-str]
      )
    )
  )
}

// Helper: monthly companion pill strip (used on month companion pages)
#let month-companion-pills(prof, year, month, active-kind, available: none) = {
  let mr = p-pt(prof.margins_pt.right)
  place(top + right, dx: -mr, dy: 100pt,
    stack(dir: ltr, spacing: 4pt,
      nav-pill(prof, "Month", lbl-month(year, month), active: active-kind == "month", available: available),
      nav-pill(prof, "Habits", lbl-month-habits(year, month), active: active-kind == "habits", available: available),
      nav-pill(prof, "Fitness", lbl-month-fitness(year, month), active: active-kind == "fitness", available: available),
      nav-pill(prof, "Gratitude", lbl-month-gratitude(year, month), active: active-kind == "gratitude", available: available),
      nav-pill(prof, "Review", lbl-month-review(year, month), active: active-kind == "review", available: available),
    )
  )
}

// ---------- 1. ANNUAL GOALS & YEAR COMPASS (Yearly, #4) ----------
#let year-goals-page(prof, cfg, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)
  let year = cfg.year
  let id = lbl-year-goals(year)

  page-anchor(id)
  top-nav(prof, year: year, active: "year", active-week-lbl: lbl-week(year, 1), active-week-num: 1, nav-tabs: header-nav-tabs(cfg), available: available)

  // Header
  place(top + left, dx: ml, dy: 47pt, section-label(prof, "Year Compass"))
  place(top + left, dx: ml - 2pt, dy: 61pt, sans(prof, size: 28pt, weight: "light", color: "ink")[Annual Goals #year])
  place(top + left, dx: ml, dy: 103pt,
    stack(dir: ltr, spacing: 8pt,
      safe-link(lbl-year(year), available, mono(prof, size: 6.8pt, color: "mid")[‹ Year overview]),
      safe-link(lbl-reading-log(year), available, mono(prof, size: 6.8pt, color: "mid")[Reading ›]),
      safe-link(lbl-tv-log(year), available, mono(prof, size: 6.8pt, color: "mid")[TV Log ›]),
    )
  )
  place(top + right, dx: -mr, dy: 99pt,
    stack(dir: ltr, spacing: 4pt,
      ..range(1, 5).map(q => nav-pill(prof, "Q" + str(q), lbl-quarter(year, q), available: available))
    )
  )
  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  // Landscape (SETUP.md section 7): Theme + 2 x 2 goal cards left, Quarterly
  // Milestones + Year-End Reflection right. Portrait keeps the stacked tiers.
  if body-w > (body-bot - body-top) {
    let vgap = 14pt
    let left-w = body-w * 0.575
    let right-x = ml + left-w + vgap
    let right-w = body-w - left-w - vgap

    place(top + left, dx: ml, dy: body-top, section-label(prof, "Theme / Word of the Year"))
    place(top + left, dx: ml, dy: body-top + 13pt,
      rect(width: left-w, height: 34pt, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"), fill: none)
    )
    let g-top-ls = body-top + 58pt
    place(top + left, dx: ml, dy: g-top-ls, section-label(prof, "Big 4 Goals & Outcomes"))
    let gap-ls = 10pt
    let cw-ls = (left-w - gap-ls) / 2
    let ch-ls = 84pt
    let labels-ls = ("01 · WORK & CRAFT", "02 · HEALTH & ENERGY", "03 · FAMILY & RELATIONSHIPS", "04 · PERSONAL & LEARNING")
    for i in range(4) {
      let r = calc.quo(i, 2)
      let c = calc.rem(i, 2)
      let cx = ml + c * (cw-ls + gap-ls)
      let cy = g-top-ls + 14pt + r * (ch-ls + gap-ls)
      place(top + left, dx: cx, dy: cy,
        rect(width: cw-ls, height: ch-ls, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "faint"), fill: none)
      )
      place(top + left, dx: cx + 8pt, dy: cy + 7pt, mono(prof, size: 5.8pt, weight: "bold", color: "mid", tracking: 0.6pt)[#labels-ls.at(i)])
      for l in range(3) {
        hrule(prof, cx + 8pt, cx + cw-ls - 8pt, cy + 32pt + l * 19pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
      }
    }

    place(top + left, dx: right-x, dy: body-top, section-label(prof, "Quarterly Milestones"))
    let qgap-ls = 8pt
    let qw-ls = (right-w - qgap-ls) / 2
    for q in range(1, 5) {
      let r = calc.quo(q - 1, 2)
      let c = calc.rem(q - 1, 2)
      let qx = right-x + c * (qw-ls + qgap-ls)
      let qy = body-top + 14pt + r * (20pt + 3 * 18pt + 14pt)
      place(top + left, dx: qx, dy: qy,
        safe-link(lbl-quarter(year, q), available,
          box(width: qw-ls, height: 20pt, align(left + horizon, mono(prof, size: 6.5pt, weight: "bold", color: "accent")[Q#q ›]))
        )
      )
      for l in range(3) {
        hrule(prof, qx, qx + qw-ls, qy + 30pt + l * 18pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
      }
    }
    let ref-y-ls = body-top + 14pt + 2 * (20pt + 3 * 18pt + 14pt) + 8pt
    lined-block(prof, right-x, ref-y-ls, right-w, label-text: "Year-End Reflection", lines: 3, spacing: 18pt, color: "faint")

    page-footer(prof, ((str(year), lbl-year(year)), ("Annual Goals", id)), "Goals", available: available)
    return
  }

  // Top banner: Word of the Year / Theme
  place(top + left, dx: ml, dy: body-top, section-label(prof, "Theme / Word of the Year"))
  place(top + left, dx: ml, dy: body-top + 13pt,
    rect(width: body-w, height: 34pt, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"), fill: none)
  )

  // Middle: Big 4 Annual Goals (2x2 cards)
  let g-top = body-top + 58pt
  place(top + left, dx: ml, dy: g-top, section-label(prof, "Big 4 Goals & Outcomes"))
  let gap = 10pt
  let cw = (body-w - gap) / 2
  let ch = 84pt
  let labels = ("01 · WORK & CRAFT", "02 · HEALTH & ENERGY", "03 · FAMILY & RELATIONSHIPS", "04 · PERSONAL & LEARNING")
  for i in range(4) {
    let r = calc.quo(i, 2)
    let c = calc.rem(i, 2)
    let cx = ml + c * (cw + gap)
    let cy = g-top + 14pt + r * (ch + gap)
    place(top + left, dx: cx, dy: cy,
      rect(width: cw, height: ch, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "faint"), fill: none)
    )
    place(top + left, dx: cx + 8pt, dy: cy + 7pt, mono(prof, size: 5.8pt, weight: "bold", color: "mid", tracking: 0.6pt)[#labels.at(i)])
    for l in range(3) {
      hrule(prof, cx + 8pt, cx + cw - 8pt, cy + 32pt + l * 19pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    }
  }

  // Bottom: Quarterly Milestones (4 columns) + End-of-Year Reflection
  let q-top = g-top + 14pt + 2 * ch + gap + 12pt
  place(top + left, dx: ml, dy: q-top, section-label(prof, "Quarterly Milestones"))
  let qgap = 8pt
  let qw = (body-w - 3 * qgap) / 4
  for q in range(1, 5) {
    let qx = ml + (q - 1) * (qw + qgap)
    place(top + left, dx: qx, dy: q-top + 14pt,
      safe-link(lbl-quarter(year, q), available,
        box(width: qw, height: 20pt, align(left + horizon, mono(prof, size: 6.5pt, weight: "bold", color: "accent")[Q#q ›]))
      )
    )
    for l in range(3) {
      hrule(prof, qx, qx + qw, q-top + 44pt + l * 18pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    }
  }

  let ref-y = q-top + 104pt
  lined-block(prof, ml, ref-y, body-w, label-text: "Year-End Reflection", lines: 3, spacing: 18pt, color: "faint")

  page-footer(prof, ((str(year), lbl-year(year)), ("Annual Goals", id)), "Goals", available: available)
}

// ---------- 2. READING LOG / BOOKS (Yearly, #10a) ----------
#let reading-log-page(prof, cfg, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)
  let year = cfg.year
  let id = lbl-reading-log(year)

  page-anchor(id)
  top-nav(prof, year: year, active: "year", active-week-lbl: lbl-week(year, 1), active-week-num: 1, nav-tabs: header-nav-tabs(cfg), available: available)

  place(top + left, dx: ml, dy: 47pt, section-label(prof, "Collection"))
  place(top + left, dx: ml - 2pt, dy: 61pt, sans(prof, size: 28pt, weight: "light", color: "ink")[Reading Log])
  place(top + left, dx: ml, dy: 103pt,
    stack(dir: ltr, spacing: 8pt,
      safe-link(lbl-year(year), available, mono(prof, size: 6.8pt, color: "mid")[‹ Year]),
      safe-link(lbl-year-goals(year), available, mono(prof, size: 6.8pt, color: "mid")[Goals ›]),
      safe-link(lbl-tv-log(year), available, mono(prof, size: 6.8pt, color: "mid")[TV Log ›]),
    )
  )
  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  // Table columns: # | Title & Author | Finished | Rating | Key Takeaway
  let hdr-h = 16pt
  let c-num = 20pt
  let c-title = 148pt
  let c-date = 48pt
  let c-rate = 44pt
  let c-note = body-w - c-num - c-title - c-date - c-rate

  place(top + left, dx: ml, dy: body-top,
    stack(dir: ltr,
      box(width: c-num, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[#("#")])),
      box(width: c-title, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[BOOK / AUTHOR])),
      box(width: c-date, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[DATE])),
      box(width: c-rate, height: hdr-h, align(center + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[RATING])),
      box(width: c-note, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[TAKEAWAY])),
    )
  )
  hrule(prof, ml, pw - mr, body-top + hdr-h, color: "line", width: p-pt(prof.strokes_pt.rule))

  let rows-cnt = 19
  let list-top = body-top + hdr-h + 2pt
  let row-h = (body-bot - list-top) / rows-cnt

  for i in range(rows-cnt) {
    let ry = list-top + i * row-h
    place(top + left, dx: ml, dy: ry,
      box(width: c-num, height: row-h, align(left + horizon, mono(prof, size: 6.2pt, color: "line")[#pad2(i + 1)]))
    )
    // 5 subtle rating dots
    let rx = ml + c-num + c-title + c-date + 5pt
    for s in range(5) {
      place(top + left, dx: rx + s * 7pt, dy: ry + row-h / 2 - 2.2pt,
        circle(radius: 2.2pt, stroke: p-pt(prof.strokes_pt.hairline) + p-col(prof, "faint"), fill: none)
      )
    }
    if i < rows-cnt - 1 {
      hrule(prof, ml, pw - mr, ry + row-h, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    }
  }
  vrule(prof, ml + c-num + c-title - 3pt, list-top, body-bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))
  vrule(prof, ml + c-num + c-title + c-date - 3pt, list-top, body-bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))
  vrule(prof, ml + c-num + c-title + c-date + c-rate - 2pt, list-top, body-bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))

  page-footer(prof, ((str(year), lbl-year(year)), ("Reading Log", id)), "Books", available: available)
}

// ---------- 3. TV & FILM LOG (Yearly, #10b) ----------
#let tv-log-page(prof, cfg, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)
  let year = cfg.year
  let id = lbl-tv-log(year)

  page-anchor(id)
  top-nav(prof, year: year, active: "year", active-week-lbl: lbl-week(year, 1), active-week-num: 1, nav-tabs: header-nav-tabs(cfg), available: available)

  place(top + left, dx: ml, dy: 47pt, section-label(prof, "Collection"))
  place(top + left, dx: ml - 2pt, dy: 61pt, sans(prof, size: 28pt, weight: "light", color: "ink")[TV & Film Log])
  place(top + left, dx: ml, dy: 103pt,
    stack(dir: ltr, spacing: 8pt,
      safe-link(lbl-year(year), available, mono(prof, size: 6.8pt, color: "mid")[‹ Year]),
      safe-link(lbl-reading-log(year), available, mono(prof, size: 6.8pt, color: "mid")[Reading Log ›]),
      safe-link(lbl-year-goals(year), available, mono(prof, size: 6.8pt, color: "mid")[Goals ›]),
    )
  )
  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  // Table columns: # | Title | Platform / Season | Status | Rating | Notes
  let hdr-h = 16pt
  let c-num = 20pt
  let c-title = 128pt
  let c-plat = 68pt
  let c-stat = 24pt
  let c-rate = 44pt
  let c-note = body-w - c-num - c-title - c-plat - c-stat - c-rate

  place(top + left, dx: ml, dy: body-top,
    stack(dir: ltr,
      box(width: c-num, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[#("#")])),
      box(width: c-title, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[SHOW / FILM])),
      box(width: c-plat, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[SEASON / APP])),
      box(width: c-stat, height: hdr-h, align(center + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[OK])),
      box(width: c-rate, height: hdr-h, align(center + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[RATING])),
      box(width: c-note, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[NOTES])),
    )
  )
  hrule(prof, ml, pw - mr, body-top + hdr-h, color: "line", width: p-pt(prof.strokes_pt.rule))

  let rows-cnt = 19
  let list-top = body-top + hdr-h + 2pt
  let row-h = (body-bot - list-top) / rows-cnt

  for i in range(rows-cnt) {
    let ry = list-top + i * row-h
    place(top + left, dx: ml, dy: ry,
      box(width: c-num, height: row-h, align(left + horizon, mono(prof, size: 6.2pt, color: "line")[#pad2(i + 1)]))
    )
    // Watched checkbox
    let cx = ml + c-num + c-title + c-plat + (c-stat - 8pt) / 2
    place(top + left, dx: cx, dy: ry + (row-h - 8pt) / 2,
      rect(width: 8pt, height: 8pt, radius: 2pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"), fill: none)
    )
    // 5 rating dots
    let rx = ml + c-num + c-title + c-plat + c-stat + 5pt
    for s in range(5) {
      place(top + left, dx: rx + s * 7pt, dy: ry + row-h / 2 - 2.2pt,
        circle(radius: 2.2pt, stroke: p-pt(prof.strokes_pt.hairline) + p-col(prof, "faint"), fill: none)
      )
    }
    if i < rows-cnt - 1 {
      hrule(prof, ml, pw - mr, ry + row-h, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    }
  }
  vrule(prof, ml + c-num + c-title - 3pt, list-top, body-bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))
  vrule(prof, ml + c-num + c-title + c-plat - 3pt, list-top, body-bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))
  vrule(prof, ml + c-num + c-title + c-plat + c-stat + c-rate - 2pt, list-top, body-bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))

  page-footer(prof, ((str(year), lbl-year(year)), ("TV & Film Log", id)), "Watchlist", available: available)
}

// ---------- 4. QUARTERLY PLANNER & REVIEW (Quarterly, #2, Q1..Q4) ----------
#let quarter-page(prof, cfg, q, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)
  let year = cfg.year
  let id = lbl-quarter(year, q)
  let m-start = (q - 1) * 3 + 1
  let months-in-q = (m-start, m-start + 1, m-start + 2)
  let range-lbl = MONTH_NAMES.at(m-start - 1) + " – " + MONTH_NAMES.at(m-start + 1)
  let prev-q = if q > 1 { lbl-quarter(year, q - 1) } else { none }
  let next-q = if q < 4 { lbl-quarter(year, q + 1) } else { none }

  page-anchor(id)
  top-nav(prof, year: year, active: "year", active-month: m-start, active-week-lbl: lbl-week(year, 1), active-week-num: 1, nav-tabs: header-nav-tabs(cfg), available: available)

  // Header
  place(top + left, dx: ml - 3pt, dy: 52pt,
    sans(prof, size: 58pt, weight: "light", color: "ink")[Q#q]
  )
  let hx = ml + 86pt
  place(top + left, dx: hx, dy: 58pt,
    sans(prof, size: 18pt, weight: "medium", color: "ink")[#range-lbl]
  )
  place(top + left, dx: hx, dy: 83pt,
    sans(prof, size: 11.5pt, weight: "light", color: "mid")[#year · Quarter #q Planning & Review]
  )
  place(top + left, dx: hx, dy: 103pt,
    stack(dir: ltr, spacing: 10pt,
      safe-link(prev-q, available, mono(prof, size: 6.8pt, color: if prev-q != none { "mid" } else { "faint" })[‹ Prev Q]),
      safe-link(next-q, available, mono(prof, size: 6.8pt, color: if next-q != none { "mid" } else { "faint" })[Next Q ›]),
    )
  )
  let q-pills = months-in-q.map(m => (MONTH_SHORT.at(m - 1) + " ›", lbl-month(year, m)))
  for item in crafted-pages-enabled(cfg, cadence: "quarterly") {
    q-pills.push((item.pill_label, lbl-crafted-quarter(item.slug, year, q)))
  }
  adaptive-pill-bar(
    prof,
    q-pills,
    y: 99pt,
    dx: -mr,
    align-right: true,
    max-w: body-w - 190pt,
    font-size: 6pt,
    inset-x: 6pt,
    spacing: 4pt,
    hub-dest: lbl-hub(),
    hub-prefix: "Hub",
    available: available,
  )
  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  // Landscape (SETUP.md section 7): goals + milestones rail left; month focus
  // cards, Wins & Lessons and Notes in the wider right area.
  if body-w > (body-bot - body-top) {
    let vgap = 14pt
    let rail-w = 165pt
    let rail-x = ml
    let right-x-ls = ml + rail-w + vgap
    let right-w-ls = body-w - rail-w - vgap

    priorities-block(prof, rail-x, body-top, rail-w, label-text: "Top 3 Quarterly Goals / OKRs", count: 3, spacing: 23pt)
    task-list-block(prof, rail-x, body-top + 100pt, rail-w, label-text: "Key Milestones", count: 5, spacing: 18pt)

    let mgap-ls = 8pt
    let mw-ls = (right-w-ls - 2 * mgap-ls) / 3
    let mh-ls = 112pt
    for (idx, m) in months-in-q.enumerate() {
      let mx = right-x-ls + idx * (mw-ls + mgap-ls)
      place(top + left, dx: mx, dy: body-top,
        rect(width: mw-ls, height: mh-ls, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "faint"), fill: none)
      )
      place(top + left, dx: mx, dy: body-top,
        safe-link(lbl-month(year, m), available,
          box(width: mw-ls, height: 22pt, inset: (x: 8pt), align(left + horizon,
            mono(prof, size: 6.5pt, weight: "bold", color: "accent")[#upper(MONTH_NAMES.at(m - 1)) ›]
          ))
        )
      )
      for l in range(4) {
        hrule(prof, mx + 8pt, mx + mw-ls - 8pt, body-top + 38pt + l * 19pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
      }
    }
    let low-y-ls = body-top + mh-ls + 14pt
    let wins-w-ls = right-w-ls * 0.45
    lined-block(prof, right-x-ls, low-y-ls, wins-w-ls, label-text: "Wins & Lessons Learned", lines: 5, spacing: 18pt, color: "faint")
    let notes-x-ls = right-x-ls + wins-w-ls + vgap
    dot-notes-block(prof, notes-x-ls, low-y-ls, right-w-ls - wins-w-ls - vgap, body-bot - low-y-ls, label-text: "Notes & Adjustments")

    page-footer(prof, ((str(year), lbl-year(year)), ("Q" + str(q), id)), "Q" + str(q) + " / 4", available: available)
    return
  }

  // Top: Top 3 Quarterly OKRs / Goals
  priorities-block(prof, ml, body-top, body-w, label-text: "Top 3 Quarterly Goals / OKRs", count: 3, spacing: 23pt)

  // Middle: 3 Month Focus Cards side-by-side
  let m-top = body-top + 100pt
  let mgap = 8pt
  let mw = (body-w - 2 * mgap) / 3
  let mh = 112pt
  for (idx, m) in months-in-q.enumerate() {
    let mx = ml + idx * (mw + mgap)
    place(top + left, dx: mx, dy: m-top,
      rect(width: mw, height: mh, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "faint"), fill: none)
    )
    place(top + left, dx: mx, dy: m-top,
      safe-link(lbl-month(year, m), available,
        box(width: mw, height: 22pt, inset: (x: 8pt), align(left + horizon,
          mono(prof, size: 6.5pt, weight: "bold", color: "accent")[#upper(MONTH_NAMES.at(m - 1)) ›]
        ))
      )
    )
    for l in range(4) {
      hrule(prof, mx + 8pt, mx + mw - 8pt, m-top + 38pt + l * 19pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    }
  }

  // Lower split: Key Milestones (left) + End-of-Quarter Review (right)
  let low-y = m-top + mh + 14pt
  let lgap = 16pt
  let lw = (body-w - lgap) / 2
  task-list-block(prof, ml, low-y, lw, label-text: "Key Milestones", count: 5, spacing: 18pt)
  lined-block(prof, ml + lw + lgap, low-y, lw, label-text: "Wins & Lessons Learned", lines: 5, spacing: 18pt, color: "faint")

  // Bottom dotted notes
  let notes-y = low-y + 116pt
  dot-notes-block(prof, ml, notes-y, body-w, body-bot - notes-y, label-text: "Notes & Adjustments")

  page-footer(prof, ((str(year), lbl-year(year)), ("Q" + str(q), id)), "Q" + str(q) + " / 4", available: available)
}

// ---------- 5. MONTHLY 31-DAY HABIT & ROUTINE GRID (Monthly, #3) ----------
#let month-habits-page(prof, cfg, month, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)
  let year = cfg.year
  let id = lbl-month-habits(year, month)
  let ndays = days-in-month(year, month)

  page-anchor(id)
  top-nav(prof, year: year, active: "month", active-month: month, active-week-lbl: lbl-week(year, 1), active-week-num: 1, nav-tabs: header-nav-tabs(cfg), available: available)

  place(top + left, dx: ml - 3pt, dy: 52pt, sans(prof, size: 54pt, weight: "light", color: "ink")[#pad2(month)])
  let hx = ml + 76pt
  place(top + left, dx: hx, dy: 58pt, sans(prof, size: 17pt, weight: "medium", color: "ink")[#MONTH_NAMES.at(month - 1) Habits])
  month-companion-pills(prof, year, month, "habits", available: available)
  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  // Matrix: Habit label (86 pt) + 31 day columns + Total (22 pt)
  // Landscape (SETUP.md section 7): 16 pt matrix rows with two staggered 20 pt
  // day-header rows (odd/even dates) so every day link keeps a 20 x 20 pt area.
  let ls-hb = body-w > (body-bot - body-top)
  let hdr-rows = if ls-hb { 2 } else { 1 }
  let lbl-w = if ls-hb { 76pt } else { 84pt }
  let tot-w = 22pt
  let day-w = (body-w - lbl-w - tot-w) / 31
  // Two staggered 20 pt rows at offsets 0 and 20: every day link keeps a true
  // 20 x 20 pt hit area even though the day columns are narrower than 20 pt.
  let hdr-h = if ls-hb { 42pt } else { 18pt }
  let n-habits = 10
  let row-h = if ls-hb { 16pt } else { 24pt }

  place(top + left, dx: ml, dy: body-top,
    box(width: lbl-w, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[HABIT]))
  )
  for d in range(1, ndays + 1) {
    let dt = datetime(year: year, month: month, day: d)
    let is-we = dt.weekday() >= 6
    let dx = ml + lbl-w + (d - 1) * day-w
    if hdr-rows == 2 {
      // Landscape: 20 pt wide box centered on the (narrower) day column
      let stagger-dy = if calc.rem(d, 2) == 1 { 0pt } else { 20pt }
      place(top + left, dx: dx + day-w / 2 - 10pt, dy: body-top + stagger-dy,
        safe-link(lbl-day(dt), available,
          box(width: 20pt, height: 20pt, align(center + horizon,
            mono(prof, size: 4.8pt, weight: if is-we { "bold" } else { "regular" }, color: if is-we { "accent" } else { "mid" })[#d]
          ))
        )
      )
    } else {
      place(top + left, dx: dx, dy: body-top,
        safe-link(lbl-day(dt), available,
          box(width: day-w, height: hdr-h, align(center + horizon,
            mono(prof, size: 4.8pt, weight: if is-we { "bold" } else { "regular" }, color: if is-we { "accent" } else { "mid" })[#d]
          ))
        )
      )
    }
  }
  place(top + left, dx: ml + lbl-w + 31 * day-w, dy: if hdr-rows == 2 { body-top } else { body-top },
    box(width: tot-w, height: if hdr-rows == 2 { 20pt } else { hdr-h }, align(right + horizon, mono(prof, size: 5.5pt, weight: "bold", color: "mid")[TOT]))
  )
  hrule(prof, ml, pw - mr, body-top + hdr-h, color: "line", width: p-pt(prof.strokes_pt.rule))

  let grid-top = body-top + hdr-h + 2pt
  for r in range(n-habits) {
    let ry = grid-top + r * row-h
    place(top + left, dx: ml, dy: ry,
      box(width: 14pt, height: row-h, align(left + horizon, mono(prof, size: 5.6pt, color: "line")[#pad2(r + 1)]))
    )
    for d in range(1, ndays + 1) {
      let cx = ml + lbl-w + (d - 1) * day-w + day-w / 2
      place(top + left, dx: cx - 3pt, dy: ry + row-h / 2 - 3pt,
        rect(width: 6pt, height: 6pt, radius: 1.2pt, stroke: p-pt(prof.strokes_pt.hairline) + p-col(prof, "line"), fill: none)
      )
    }
    hrule(prof, ml, pw - mr, ry + row-h, color: "faint", width: p-pt(prof.strokes_pt.hairline))
  }

  // Bottom notes & routine adjustments
  let notes-y = grid-top + n-habits * row-h + 14pt
  dot-notes-block(prof, ml, notes-y, body-w, body-bot - notes-y, label-text: "Routine Reflections & Adjustments")

  page-footer(
    prof,
    ((str(year), lbl-year(year)), (MONTH_NAMES.at(month - 1), lbl-month(year, month)), ("Habits", id)),
    pad2(month) + " / 12",
    available: available,
  )
}

// ---------- 6. MONTHLY FITNESS & HEALTH LOG (Monthly, #12) ----------
#let month-fitness-page(prof, cfg, month, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)
  let year = cfg.year
  let id = lbl-month-fitness(year, month)

  page-anchor(id)
  top-nav(prof, year: year, active: "month", active-month: month, active-week-lbl: lbl-week(year, 1), active-week-num: 1, nav-tabs: header-nav-tabs(cfg), available: available)

  place(top + left, dx: ml - 3pt, dy: 52pt, sans(prof, size: 54pt, weight: "light", color: "ink")[#pad2(month)])
  let hx = ml + 76pt
  place(top + left, dx: hx, dy: 58pt, sans(prof, size: 17pt, weight: "medium", color: "ink")[#MONTH_NAMES.at(month - 1) Fitness])
  place(top + left, dx: hx, dy: 81pt, mono(prof, size: 6.5pt, color: "mid")[WORKOUTS · MOVEMENT · HEALTH LOG])
  month-companion-pills(prof, year, month, "fitness", available: available)
  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  // Top split: Monthly Fitness Goals (left) + Body / Health Metrics (right)
  let gap = 16pt
  let lw = body-w * 0.54
  let rw = body-w - lw - gap
  lined-block(prof, ml, body-top, lw, label-text: "Movement & Training Goals", lines: 3, spacing: 18pt)
  lined-block(prof, ml + lw + gap, body-top, rw, label-text: "Metrics / Checkups", lines: 3, spacing: 18pt)

  // Activity Log Table
  let tbl-top = body-top + 74pt
  let hdr-h = 15pt
  let c-date = 40pt
  let c-act = 136pt
  let c-met = 90pt
  let c-notes = body-w - c-date - c-act - c-met

  place(top + left, dx: ml, dy: tbl-top,
    stack(dir: ltr,
      box(width: c-date, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[DATE])),
      box(width: c-act, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[ACTIVITY / WORKOUT])),
      box(width: c-met, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[TIME / METRICS])),
      box(width: c-notes, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[ENERGY / NOTES])),
    )
  )
  hrule(prof, ml, pw - mr, tbl-top + hdr-h, color: "line", width: p-pt(prof.strokes_pt.rule))

  let rows-cnt = 15
  let list-top = tbl-top + hdr-h + 2pt
  let row-h = (body-bot - list-top) / rows-cnt
  for i in range(rows-cnt) {
    let ry = list-top + i * row-h
    if i < rows-cnt - 1 {
      hrule(prof, ml, pw - mr, ry + row-h, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    }
  }
  vrule(prof, ml + c-date - 3pt, list-top, body-bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))
  vrule(prof, ml + c-date + c-act - 3pt, list-top, body-bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))
  vrule(prof, ml + c-date + c-act + c-met - 3pt, list-top, body-bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))

  page-footer(
    prof,
    ((str(year), lbl-year(year)), (MONTH_NAMES.at(month - 1), lbl-month(year, month)), ("Fitness", id)),
    pad2(month) + " / 12",
    available: available,
  )
}

// ---------- 7. MONTHLY GRATITUDE & LINE-A-DAY HIGHLIGHTS (Monthly, #14) ----------
#let month-gratitude-page(prof, cfg, month, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)
  let year = cfg.year
  let id = lbl-month-gratitude(year, month)
  let ndays = days-in-month(year, month)

  page-anchor(id)
  top-nav(prof, year: year, active: "month", active-month: month, active-week-lbl: lbl-week(year, 1), active-week-num: 1, nav-tabs: header-nav-tabs(cfg), available: available)

  place(top + left, dx: ml - 3pt, dy: 52pt, sans(prof, size: 54pt, weight: "light", color: "ink")[#pad2(month)])
  let hx = ml + 76pt
  place(top + left, dx: hx, dy: 58pt, sans(prof, size: 17pt, weight: "medium", color: "ink")[#MONTH_NAMES.at(month - 1) Gratitude])
  place(top + left, dx: hx, dy: 81pt, mono(prof, size: 6.5pt, color: "mid")[LINE-A-DAY HIGHLIGHTS & GRATITUDE])
  month-companion-pills(prof, year, month, "gratitude", available: available)
  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  // 2-column Line-a-Day grid (1..16 left, 17..ndays right — every day number tappable >= 20 pt tall!)
  // Landscape (SETUP.md section 7): four columns x up to eight days so every
  // day link keeps a 28 x 33.8 pt target instead of 16.9 pt rows.
  let gap = 14pt
  let ls-gr = body-w > (body-bot - body-top)
  let n-cols = if ls-gr { 4 } else { 2 }
  let per-col = if ls-gr { 8 } else { 16 }
  let col-w = (body-w - (n-cols - 1) * gap) / n-cols
  let row-h = (body-bot - body-top) / per-col

  for d in range(1, ndays + 1) {
    let dt = datetime(year: year, month: month, day: d)
    let col = calc.quo(d - 1, per-col)
    let r = calc.rem(d - 1, per-col)
    let cx = ml + col * (col-w + gap)
    let ry = body-top + r * row-h
    let is-we = dt.weekday() >= 6
    let wd-ltr = WEEKDAY_LETTERS.at(dt.weekday() - 1)

    place(top + left, dx: cx, dy: ry,
      safe-link(lbl-day(dt), available,
        box(width: 28pt, height: row-h, align(left + horizon,
          mono(prof, size: 6.5pt, weight: "bold", color: if is-we { "accent" } else { "mid" })[#pad2(d) #wd-ltr]
        ))
      )
    )
    hrule(prof, cx + 30pt, cx + col-w, ry + row-h - 4pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
  }

  page-footer(
    prof,
    ((str(year), lbl-year(year)), (MONTH_NAMES.at(month - 1), lbl-month(year, month)), ("Gratitude", id)),
    pad2(month) + " / 12",
    available: available,
  )
}

// ---------- 8. MONTHLY REVIEW & REFLECTION (Monthly, #7) ----------
#let month-review-page(prof, cfg, month, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)
  let year = cfg.year
  let id = lbl-month-review(year, month)

  page-anchor(id)
  top-nav(prof, year: year, active: "month", active-month: month, active-week-lbl: lbl-week(year, 1), active-week-num: 1, nav-tabs: header-nav-tabs(cfg), available: available)

  place(top + left, dx: ml - 3pt, dy: 52pt, sans(prof, size: 54pt, weight: "light", color: "ink")[#pad2(month)])
  let hx = ml + 76pt
  place(top + left, dx: hx, dy: 58pt, sans(prof, size: 17pt, weight: "medium", color: "ink")[#MONTH_NAMES.at(month - 1) Review])
  month-companion-pills(prof, year, month, "review", available: available)
  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  // Landscape (SETUP.md section 7): three parallel content columns instead of
  // three stacked tiers.
  if body-w > (body-bot - body-top) {
    let gap-rv = 12pt
    let cw-rv = (body-w - 2 * gap-rv) / 3
    lined-block(prof, ml, body-top, cw-rv, label-text: "Biggest Wins & Highlights", lines: 6, spacing: 19pt)
    let c2-x = ml + cw-rv + gap-rv
    lined-block(prof, c2-x, body-top, cw-rv, label-text: "What Worked / Gave Energy", lines: 4, spacing: 19pt, color: "faint")
    lined-block(prof, c2-x, body-top + 104pt, cw-rv, label-text: "What Drained / To Adjust", lines: 4, spacing: 19pt, color: "faint")
    let c3-x = ml + 2 * (cw-rv + gap-rv)
    task-list-block(prof, c3-x, body-top, cw-rv, label-text: "Migrate to Next Month", count: 6, spacing: 18.5pt)
    lined-block(prof, c3-x, body-top + 142pt, cw-rv, label-text: "Next Month Focus", lines: 3, spacing: 20pt)
    dot-notes-block(prof, c3-x, body-top + 216pt, cw-rv, body-bot - body-top - 216pt, label-text: "Notes")
    page-footer(
      prof,
      ((str(year), lbl-year(year)), (MONTH_NAMES.at(month - 1), lbl-month(year, month)), ("Review", id)),
      pad2(month) + " / 12",
      available: available,
    )
    return
  }

  // Top: Biggest Wins (4 lines)
  lined-block(prof, ml, body-top, body-w, label-text: "Biggest Wins & Highlights", lines: 4, spacing: 20pt)

  // Middle split: What Gave Energy / What Drained Energy
  let mid-y = body-top + 108pt
  let gap = 16pt
  let cw = (body-w - gap) / 2
  lined-block(prof, ml, mid-y, cw, label-text: "What Worked / Gave Energy", lines: 4, spacing: 19pt, color: "faint")
  lined-block(prof, ml + cw + gap, mid-y, cw, label-text: "What Drained / To Adjust", lines: 4, spacing: 19pt, color: "faint")

  // Lower split: Carry Over / Migrate (left, 6 checkboxes) + Next Month Focus (right, 3 lines + dots)
  let low-y = mid-y + 106pt
  task-list-block(prof, ml, low-y, cw, label-text: "Migrate to Next Month", count: 6, spacing: 18.5pt)
  lined-block(prof, ml + cw + gap, low-y, cw, label-text: "Next Month Focus", lines: 3, spacing: 20pt)
  dot-notes-block(prof, ml + cw + gap, low-y + 84pt, cw, body-bot - (low-y + 84pt), label-text: "Notes")

  // Bottom left extra notes if any room
  let left-rem-y = low-y + 132pt
  if body-bot - left-rem-y > 30pt {
    dot-notes-block(prof, ml, left-rem-y, cw, body-bot - left-rem-y, label-text: "Lessons")
  }

  page-footer(
    prof,
    ((str(year), lbl-year(year)), (MONTH_NAMES.at(month - 1), lbl-month(year, month)), ("Review", id)),
    pad2(month) + " / 12",
    available: available,
  )
}
