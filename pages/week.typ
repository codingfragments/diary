// Week page template driven by config/2027.yaml -> templates.week.

#import "../lib/calendar.typ": (
  MONTH_NAMES, MONTH_SHORT, weekday-shorts, pad2,
  iso-date, quarter-of,
)
#import "../lib/nav.typ": (
  lbl-year, lbl-month, lbl-week, lbl-day,
  page-anchor, safe-link,
)
#import "../lib/components.typ": (
  p-pt, p-col, sans, mono, hrule, section-label, top-nav, page-footer,
  mini-month, lined-block, habit-tracker-block, dot-grid-box,
)
#import "../lib/adaptive.typ": lbl-hub, lbl-crafted-week, header-nav-tabs, adaptive-pill-bar
#import "../crafted/registry.typ": (
  crafted-alt-meta, crafted-pages-enabled, render-crafted-alternative,
)

// Render one Week page for a week entry from calendar.typ / iso-week-info.
#let week-page(
  prof,
  cfg,
  week,
  prev-week-lbl: none,
  next-week-lbl: none,
  holidays-by-date: (:),
  variant-override: none,
  available: none,
) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)

  let year = cfg.year
  let ws = cfg.at("week_start", default: "monday")
  let wd-shorts = weekday-shorts(week-start: ws)
  let wlbl = lbl-week(week.iso_year, week.iso_week)
  let a = week.at("start", default: week.monday)
  let b = week.at("end", default: week.sunday)
  let owner-month = week.at("owner_month", default: if a.year() < year { 1 } else { a.month() })

  // Date range title (en dash allowed in ranges per AGENTS.md)
  let range-title = if a.month() == b.month() {
    str(a.day()) + " – " + str(b.day()) + " " + MONTH_NAMES.at(b.month() - 1)
  } else {
    str(a.day()) + " " + MONTH_SHORT.at(a.month() - 1) + " – " + str(b.day()) + " " + MONTH_SHORT.at(b.month() - 1)
  }
  let range-footer = pad2(a.day()) + " " + MONTH_SHORT.at(a.month() - 1) + " – " + pad2(b.day()) + " " + MONTH_SHORT.at(b.month() - 1)

  page-anchor(wlbl)
  top-nav(
    prof,
    year: year,
    active: "week",
    active-month: owner-month,
    active-week-lbl: wlbl,
    active-week-num: week.iso_week,
    nav-tabs: header-nav-tabs(cfg),
    available: available,
  )

  // ---------- HEADER (y = 50 .. 130 pt) ----------
  place(top + left, dx: ml, dy: 47pt, section-label(prof, "Week"))
  place(top + left, dx: ml - 3pt, dy: 55pt,
    sans(prof, size: 58pt, weight: "light", color: "ink")[#pad2(week.iso_week)]
  )

  let hx = ml + 82pt
  place(top + left, dx: hx, dy: 64pt,
    sans(prof, size: 17pt, weight: "medium", color: "ink")[#range-title]
  )
  let sub-meta = if week.iso_year != year {
    str(year) + " · ISO " + str(week.iso_year) + "-W" + pad2(week.iso_week)
  } else {
    str(year) + " · Q" + str(quarter-of(owner-month))
  }
  place(top + left, dx: hx, dy: 88pt,
    sans(prof, size: 11.5pt, weight: "light", color: "mid")[#sub-meta]
  )
  // Prev / next week navigation
  place(top + left, dx: hx, dy: 106pt,
    stack(dir: ltr, spacing: 8pt,
      safe-link(prev-week-lbl, available, mono(prof, size: 6.8pt, color: if prev-week-lbl != none { "mid" } else { "faint" })[‹ Prev week]),
      safe-link(next-week-lbl, available, mono(prof, size: 6.8pt, color: if next-week-lbl != none { "mid" } else { "faint" })[Next week ›]),
    )
  )

  // Mini month (header right)
  mini-month(prof, year, owner-month, highlight-monday: a, week-start: ws, available: available)

  // Heavy header divider
  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  // Optional adaptive weekly companion strip (ONLY rendered when >= 1 crafted weekly page is enabled)
  let opts = cfg.at("options", default: (:))
  let weekly-companions = crafted-pages-enabled(cfg, cadence: "weekly")
  let eff-body-top = body-top
  if weekly-companions.len() > 0 {
    let w-pills = weekly-companions.map(item => (item.pill_label, lbl-crafted-week(item.slug, week.iso_year, week.iso_week)))
    adaptive-pill-bar(
      prof,
      w-pills,
      y: body-top - 2pt,
      dx: ml,
      align-right: false,
      max-w: body-w,
      font-size: 6pt,
      inset-x: 6pt,
      spacing: 4pt,
      hub-dest: lbl-hub(),
      hub-prefix: "Hub",
      available: available,
    )
    eff-body-top = body-top + 24pt
  }

  let week-variant = if variant-override != none { variant-override } else { opts.at("week_variant", default: "classic") }
  let custom-alt = if week-variant != "classic" and week-variant != "compact-schedule" { crafted-alt-meta("week", week-variant) } else { none }

  if custom-alt != none {
    render-crafted-alternative(
      "week",
      week-variant,
      prof,
      cfg,
      (
        year: year,
        week: week,
        owner_month: owner-month,
        week_start: ws,
        weekday_shorts: wd-shorts,
        prev_week_lbl: prev-week-lbl,
        next_week_lbl: next-week-lbl,
        holidays: holidays-by-date,
        ml: ml,
        mr: mr,
        pw: pw,
        ph: p-pt(prof.page.height_pt),
        body_top: eff-body-top,
        body_bot: body-bot,
        body_w: body-w,
        body_h: body-bot - eff-body-top,
        available: available,
      ),
    )
  } else if week-variant == "compact-schedule" {
    // Built-in Compact Schedule week alternative:
    // Mon-Fri individual lined cards + combined Sat/Sun header-only card + full-width Next Week dotted notes.
    let tmpl = cfg.templates.week
    let intent-lines = 3
    let habit-rows = 4
    let habit-days = 7
    for blk in tmpl.blocks {
      if blk.type == "intentions" {
        intent-lines = blk.at("lines", default: 3)
      } else if blk.type == "habit_tracker" {
        habit-rows = blk.at("rows", default: 4)
        habit-days = blk.at("days", default: 7)
      }
    }

    let gap = 8pt
    let top-box-h = calc.max(76pt, 22pt + (habit-rows - 1) * 14pt + 12pt)
    let top-margin = body-top - p-pt(prof.zones_pt.header_bottom)
    let footer-rule-y = p-pt(prof.zones_pt.footer_top) - 4pt
    let gtop = eff-body-top + top-box-h + gap
    let gbot = footer-rule-y - top-margin
    // Landscape (SETUP.md section 7): cards in 3 x 2, NEXT WEEK as a full-height
    // rail in the fourth column. Portrait keeps 2 x 3 cards + full-width rail row.
    let ls = body-w > (body-bot - body-top)
    let rail-w = if ls { 140pt } else { 0pt }
    let cols = if ls { 3 } else { 2 }
    let cwid = if ls { (body-w - rail-w - 3 * gap) / 3 } else { (body-w - gap) / 2 }
    let intent-w = cwid
    let habit-x = ml + cwid + gap
    let habit-w = cwid

    place(top + left, dx: ml, dy: eff-body-top,
      rect(width: intent-w, height: top-box-h, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "faint"), fill: none)
    )
    place(top + left, dx: ml + 9pt, dy: eff-body-top + 7pt, section-label(prof, "Intentions"))
    place(top + left, dx: ml + 9pt, dy: eff-body-top + 19pt, dot-grid-box(prof, intent-w - 18pt, top-box-h - 24pt))

    place(top + left, dx: habit-x, dy: eff-body-top,
      rect(width: habit-w, height: top-box-h, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "faint"), fill: none)
    )
    habit-tracker-block(prof, habit-x + 9pt, eff-body-top + 7pt, habit-w - 18pt, rows: habit-rows, days: habit-days, week-start: ws)

    let rows-n = if ls { 2 } else { 3 }
    let ch = (gbot - gtop - (rows-n - 1) * gap) / rows-n

    for k in range(6) {
      let r = calc.quo(k, cols)
      let col = calc.rem(k, cols)
      let cx = ml + col * (cwid + gap)
      let cy = gtop + r * (ch + gap)

      place(top + left, dx: cx, dy: cy,
        rect(width: cwid, height: ch, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "faint"), fill: none)
      )

      if k < 5 {
        let d = week.days.at(k)
        let in-year = d.year() == year
        let dlbl = if in-year { lbl-day(d) } else { none }
        let is-we = d.weekday() >= 6
        let evs = holidays-by-date.at(iso-date(d), default: ())
        let ev-short = if evs.len() > 0 { evs.at(0).short } else { none }
        let header-col = if not in-year { "faint" } else if is-we { "mid" } else { "ink" }

        let card-hdr = box(
          width: cwid,
          height: 22pt,
          inset: (x: 9pt),
          align(horizon, grid(
            columns: (auto, auto, 1fr, auto),
            column-gutter: 5pt,
            align: (left + horizon, left + horizon, left + horizon, right + horizon),
            mono(prof, size: 6.5pt, weight: "bold", color: header-col, tracking: 0.8pt)[#upper(wd-shorts.at(k))],
            sans(prof, size: 9.5pt, weight: "medium", color: header-col)[#d.day()],
            if ev-short != none and in-year {
              mono(prof, size: 5.5pt, color: "accent")[#ev-short]
            } else { [] },
            if in-year {
              sans(prof, size: 10pt, color: "line")[›]
            } else {
              mono(prof, size: 5.2pt, color: "faint")[#d.year()]
            },
          ))
        )
        place(top + left, dx: cx, dy: cy, safe-link(dlbl, available, card-hdr))

        let ly = cy + 34pt
        while ly < cy + ch - 6pt {
          hrule(prof, cx + 9pt, cx + cwid - 9pt, ly, color: "faint", width: p-pt(prof.strokes_pt.hairline))
          ly += 14.5pt
        }
      } else {
        // Combined weekend card: Sat + Sun side-by-side in header only, same lined body as weekdays
        let half-w = cwid / 2
        place(top + left, dx: cx + half-w, dy: cy + 5pt,
          line(start: (0pt, 0pt), end: (0pt, 12pt), stroke: p-pt(prof.strokes_pt.hairline) + p-col(prof, "faint"))
        )
        // Weekend card days selected by weekday (Sat/Sun), preserving the
        // configured week order; index fallback keeps legacy Monday behavior.
        let we-idx = ()
        for (i, dd) in week.days.enumerate() {
          if dd.weekday() >= 6 { we-idx.push(i) }
        }
        if we-idx.len() < 2 { we-idx = (5, 6) }
        for (idx, day-i) in we-idx.enumerate() {
          let d = week.days.at(day-i)
          let in-year = d.year() == year
          let dlbl = if in-year { lbl-day(d) } else { none }
          let evs = holidays-by-date.at(iso-date(d), default: ())
          let ev-short = if evs.len() > 0 { evs.at(0).short } else { none }
          let header-col = if not in-year { "faint" } else { "mid" }

          let sub-hdr = box(
            width: half-w,
            height: 22pt,
            inset: if idx == 0 { (left: 9pt, right: 6pt) } else { (left: 6pt, right: 9pt) },
            align(horizon, grid(
              columns: (auto, auto, 1fr, auto),
              column-gutter: 4pt,
              align: (left + horizon, left + horizon, left + horizon, right + horizon),
              mono(prof, size: 6.5pt, weight: "bold", color: header-col, tracking: 0.8pt)[#upper(wd-shorts.at(day-i))],
              sans(prof, size: 9.5pt, weight: "medium", color: header-col)[#d.day()],
              if ev-short != none and in-year {
                mono(prof, size: 5.5pt, color: "accent")[#ev-short]
              } else { [] },
              if in-year {
                sans(prof, size: 10pt, color: "line")[›]
              } else {
                mono(prof, size: 5.2pt, color: "faint")[#d.year()]
              },
            ))
          )
          place(top + left, dx: cx + idx * half-w, dy: cy, safe-link(dlbl, available, sub-hdr))
        }
        let ly = cy + 34pt
        while ly < cy + ch - 6pt {
          hrule(prof, cx + 9pt, cx + cwid - 9pt, ly, color: "faint", width: p-pt(prof.strokes_pt.hairline))
          ly += 14.5pt
        }
      }
    }

    let nw-x = if ls { ml + 3 * (cwid + gap) + gap } else { ml }
    let nwy = if ls { gtop } else { gtop + 3 * (ch + gap) }
    let nw-w = if ls { rail-w } else { body-w }
    let nw-h = if ls { gbot - gtop } else { ch }
    place(top + left, dx: nw-x, dy: nwy,
      rect(width: nw-w, height: nw-h, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "faint"), fill: none)
    )
    let nw-hdr = box(
      width: nw-w,
      height: 22pt,
      inset: (x: 9pt),
      align(horizon, grid(
        columns: (1fr, auto),
        align: (left + horizon, right + horizon),
        mono(prof, size: 6.5pt, weight: "bold", color: "mid", tracking: 0.8pt)[NEXT WEEK],
        if next-week-lbl != none { sans(prof, size: 10pt, color: "line")[›] } else { [] },
      ))
    )
    place(top + left, dx: nw-x, dy: nwy, safe-link(next-week-lbl, available, nw-hdr))
    place(top + left, dx: nw-x + 9pt, dy: nwy + 23pt, dot-grid-box(prof, nw-w - 18pt, nw-h - 29pt))
  } else {
  // ---------- BODY TOP: INTENTIONS + HABITS (from config/2027.yaml) ----------
  let tmpl = cfg.templates.week
  let intent-lines = 3
  let habit-rows = 4
  let habit-days = 7
  for blk in tmpl.blocks {
    if blk.type == "intentions" {
      intent-lines = blk.at("lines", default: 3)
    } else if blk.type == "habit_tracker" {
      habit-rows = blk.at("rows", default: 4)
      habit-days = blk.at("days", default: 7)
    }
  }

  let gap = 8pt
  let top-box-h = calc.max(76pt, 22pt + (habit-rows - 1) * 14pt + 12pt)
  let top-margin-cl = body-top - p-pt(prof.zones_pt.header_bottom)
  let footer-rule-y-cl = p-pt(prof.zones_pt.footer_top) - 4pt
  let gtop-cl = eff-body-top + top-box-h + gap
  let gbot-cl = footer-rule-y-cl - top-margin-cl
  // Landscape (SETUP.md section 7): day cards in 4 x 2 instead of 2 x 4.
  let ls-cl = body-w > (body-bot - body-top)
  let cols-cl = if ls-cl { 4 } else { 2 }
  let rows-cl = if ls-cl { 2 } else { 4 }
  let cwid = (body-w - (cols-cl - 1) * gap) / cols-cl
  let intent-w = cwid
  let habit-x = ml + cwid + gap
  let habit-w = cwid

  place(top + left, dx: ml, dy: eff-body-top,
    rect(width: intent-w, height: top-box-h, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "faint"), fill: none)
  )
  place(top + left, dx: ml + 9pt, dy: eff-body-top + 7pt, section-label(prof, "Intentions"))
  place(top + left, dx: ml + 9pt, dy: eff-body-top + 19pt, dot-grid-box(prof, intent-w - 18pt, top-box-h - 24pt))

  place(top + left, dx: habit-x, dy: eff-body-top,
    rect(width: habit-w, height: top-box-h, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "faint"), fill: none)
  )
  habit-tracker-block(prof, habit-x + 9pt, eff-body-top + 7pt, habit-w - 18pt, rows: habit-rows, days: habit-days, week-start: ws)

  // ---------- BODY MAIN: DAY CARD GRID (portrait 2 x 4, landscape 4 x 2) ----------
  let gtop = gtop-cl
  let gbot = gbot-cl
  let ch = (gbot - gtop - (rows-cl - 1) * gap) / rows-cl

  for k in range(8) {
    let r = calc.quo(k, cols-cl)
    let col = calc.rem(k, cols-cl)
    let cx = ml + col * (cwid + gap)
    let cy = gtop + r * (ch + gap)

    // Card frame
    place(top + left, dx: cx, dy: cy,
      rect(width: cwid, height: ch, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "faint"), fill: none)
    )

    if k < 7 {
      let d = week.days.at(k)
      let in-year = d.year() == year
      let dlbl = if in-year { lbl-day(d) } else { none }
      let is-we = d.weekday() >= 6
      let evs = holidays-by-date.at(iso-date(d), default: ())
      let ev-short = if evs.len() > 0 { evs.at(0).short } else { none }

      let header-col = if not in-year { "faint" } else if is-we { "mid" } else { "ink" }

      // Clickable card header (full width x 22 pt = >7 mm tap target!)
      let card-hdr = box(
        width: cwid,
        height: 22pt,
        inset: (x: 9pt),
        align(horizon, grid(
          columns: (auto, auto, 1fr, auto),
          column-gutter: 5pt,
          align: (left + horizon, left + horizon, left + horizon, right + horizon),
          mono(prof, size: 6.5pt, weight: "bold", color: header-col, tracking: 0.8pt)[#upper(wd-shorts.at(k))],
          sans(prof, size: 9.5pt, weight: "medium", color: header-col)[#d.day()],
          if ev-short != none and in-year {
            mono(prof, size: 5.5pt, color: "accent")[#ev-short]
          } else { [] },
          if in-year {
            sans(prof, size: 10pt, color: "line")[›]
          } else {
            mono(prof, size: 5.2pt, color: "faint")[#d.year()]
          },
        ))
      )
      place(top + left, dx: cx, dy: cy, safe-link(dlbl, available, card-hdr))

      // Subtle writing lines inside card
      let ly = cy + 34pt
      while ly < cy + ch - 6pt {
        hrule(prof, cx + 9pt, cx + cwid - 9pt, ly, color: "faint", width: p-pt(prof.strokes_pt.hairline))
        ly += 14.5pt
      }
    } else {
      // 8th card: NEXT WEEK (header links to next week!)
      let nw-hdr = box(
        width: cwid,
        height: 22pt,
        inset: (x: 9pt),
        align(horizon, grid(
          columns: (1fr, auto),
          align: (left + horizon, right + horizon),
          mono(prof, size: 6.5pt, weight: "bold", color: "mid", tracking: 0.8pt)[NEXT WEEK],
          if next-week-lbl != none { sans(prof, size: 10pt, color: "line")[›] } else { [] },
        ))
      )
      place(top + left, dx: cx, dy: cy, safe-link(next-week-lbl, available, nw-hdr))
      place(top + left, dx: cx + 9pt, dy: cy + 23pt, dot-grid-box(prof, cwid - 18pt, ch - 29pt))
    }
  }
  }

  // ---------- FOOTER (y = 570 .. 584 pt) ----------
  page-footer(
    prof,
    (
      (str(year), lbl-year(year)),
      (MONTH_NAMES.at(owner-month - 1), lbl-month(year, owner-month)),
      ("Week " + pad2(week.iso_week), wlbl),
    ),
    range-footer,
    available: available,
  )
}
