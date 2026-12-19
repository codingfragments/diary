// Year index page template (12 tappable mini months + index links).

#import "../lib/calendar.typ": (
  MONTH_NAMES, MONTH_SHORT, weekday-letters, is-weekend-col, pad2,
  month-calendar-rows, week-info, year-weeks, days-in-year, iso-date,
)
#import "../lib/nav.typ": (
  lbl-year, lbl-month, lbl-week, lbl-day,
  lbl-year-goals, lbl-reading-log, lbl-tv-log,
  lbl-projects, lbl-areas, lbl-notes-index, lbl-templates-index,
  page-anchor, safe-link,
)
#import "../lib/components.typ": (
  p-pt, p-col, sans, mono, hrule, top-nav, page-footer,
)
#import "../lib/adaptive.typ": lbl-hub, lbl-crafted-page, adaptive-pill-bar
#import "../crafted/registry.typ": crafted-pages-enabled

#let year-page(prof, cfg, holidays-by-date: (:), total-pages: 524, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)
  let body-h = body-bot - body-top

  let year = cfg.year
  let ws = cfg.at("week_start", default: "monday")
  let letters = weekday-letters(week-start: ws)
  let ylbl = lbl-year(year)

  page-anchor(ylbl)
  top-nav(
    prof,
    year: year,
    active: "year",
    active-month: none,
    active-week-lbl: lbl-week(year, 1),
    active-week-num: 1,
    available: available,
  )

  // ---------- HEADER (y = 50 .. 130 pt) ----------
  place(top + left, dx: ml - 3pt, dy: 52pt,
    sans(prof, size: 58pt, weight: "light", color: "ink")[#year]
  )
  place(top + left, dx: ml + 148pt, dy: 68pt,
    sans(prof, size: 14pt, weight: "medium", color: "ink")[Year Overview]
  )
  let wk-cnt = year-weeks(year, week-start: ws).len()
  let day-cnt = days-in-year(year)
  let wk-meta = if ws == "sunday" { str(wk-cnt) + " WEEKS (SUN START)" } else { str(wk-cnt) + " ISO WEEKS" }
  place(top + left, dx: ml + 148pt, dy: 89pt,
    mono(prof, size: 6.8pt, color: "mid")[#wk-meta · #day-cnt DAYS · #total-pages PAGES]
  )

  // Quick-jump index pills (only show enabled sections; Templates pill ONLY when >= 1 template selected!)
  // Uses adaptive-pill-bar so adding crafted yearly/diary pages cleanly spills into `+N Hub` without shrinking tap targets.
  let opts = cfg.at("options", default: (:))
  let inc = opts.at("include", default: (:))
  let enabled-tpls = opts.at("enabled_templates", default: ())
  let pill-items = ()
  if inc.at("year_goals", default: true) { pill-items.push(("Goals", lbl-year-goals(year))) }
  if inc.at("reading_log", default: true) { pill-items.push(("Books", lbl-reading-log(year))) }
  if inc.at("tv_log", default: true) { pill-items.push(("TV", lbl-tv-log(year))) }
  if inc.at("projects", default: true) { pill-items.push(("Projects", lbl-projects())) }
  if inc.at("areas", default: true) { pill-items.push(("Areas", lbl-areas())) }
  let has-note-secs = opts.at("note_sections", default: ()).filter(s => s.at("enabled", default: true) and s.at("copies", default: 1) > 0 and s.at("pages", default: ()).len() > 0).len() > 0
  if inc.at("notes_pool", default: true) or has-note-secs { pill-items.push(("Notes", lbl-notes-index())) }
  if enabled-tpls.len() > 0 { pill-items.push(("Templates", lbl-templates-index())) }
  for item in crafted-pages-enabled(cfg, cadence: "yearly") {
    pill-items.push((item.pill_label, lbl-crafted-page(item.slug)))
  }
  for item in crafted-pages-enabled(cfg, cadence: "diary") {
    pill-items.push((item.pill_label, lbl-crafted-page(item.slug)))
  }

  adaptive-pill-bar(
    prof,
    pill-items,
    y: 103pt,
    dx: -mr,
    align-right: true,
    max-w: body-w - 58pt,
    font-size: 6.2pt,
    inset-x: 6pt,
    spacing: 4pt,
    hub-dest: lbl-hub(),
    hub-prefix: "Hub",
    available: available,
  )

  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  // ---------- BODY: 3 x 4 GRID OF 12 MINI MONTHS ----------
  let cols = 3
  let rows-cnt = 4
  let cgap = 12pt
  let rgap = 9pt
  let card-w = (body-w - (cols - 1) * cgap) / cols
  let card-h = (body-h - (rows-cnt - 1) * rgap) / rows-cnt

  let wk-col-w = 18pt
  let day-col-w = (card-w - wk-col-w) / 7
  let hdr-h = 13pt
  let wd-h = 9pt
  let row-h = (card-h - hdr-h - wd-h - 2pt) / 6

  for m in range(1, 13) {
    let idx = m - 1
    let r = calc.quo(idx, cols)
    let c = calc.rem(idx, cols)
    let cx = ml + c * (card-w + cgap)
    let cy = body-top + r * (card-h + rgap)
    let mlbl = lbl-month(year, m)
    let cal-rows = month-calendar-rows(year, m, week-start: ws)

    // Month header (tappable to Month page)
    place(top + left, dx: cx, dy: cy,
      safe-link(mlbl, available,
        box(width: card-w, height: hdr-h,
          grid(
            columns: (1fr, auto),
            align: (left + horizon, right + horizon),
            mono(prof, size: 7pt, weight: "bold", color: "ink", tracking: 0.8pt)[#upper(MONTH_NAMES.at(idx))],
            mono(prof, size: 6pt, color: "line")[#pad2(m) ›],
          )
        )
      )
    )
    hrule(prof, cx, cx + card-w, cy + hdr-h, color: "faint", width: p-pt(prof.strokes_pt.hairline))

    // Weekday letters
    place(top + left, dx: cx, dy: cy + hdr-h + 1pt,
      stack(dir: ltr,
        box(width: wk-col-w, height: wd-h, align(left + horizon, mono(prof, size: 5pt, color: "faint")[W])),
        ..range(7).map(i =>
          box(width: day-col-w, height: wd-h, align(center + horizon,
            mono(prof, size: 5.2pt, color: if is-weekend-col(i, week-start: ws) { "line" } else { "mid" })[#letters.at(i)]
          ))
        )
      )
    )

    // Week rows
    for (ri, wrow) in cal-rows.enumerate() {
      let ry = cy + hdr-h + wd-h + 2pt + ri * row-h
      let winfo = week-info(wrow.at(0), year: year, week-start: ws)
      let wlbl = lbl-week(winfo.iso_year, winfo.iso_week)

      place(top + left, dx: cx, dy: ry,
        stack(dir: ltr,
          // Tappable week number
          safe-link(wlbl, available,
            box(width: wk-col-w, height: row-h, align(left + horizon,
              text(
                font: prof.fonts.mono,
                size: 5.2pt,
                fill: p-col(prof, "line"),
                top-edge: "cap-height",
                bottom-edge: "baseline",
              )[#pad2(winfo.iso_week)]
            ))
          ),
          // 7 tappable dates
          ..wrow.enumerate().map(((di, d)) => {
            if d.month() != m {
              box(width: day-col-w, height: row-h)
            } else {
              let has-hol = holidays-by-date.at(iso-date(d), default: ()).len() > 0
              let dcol = if has-hol { "accent" } else if is-weekend-col(di, week-start: ws) { "mid" } else { "ink" }
              safe-link(lbl-day(d), available,
                box(width: day-col-w, height: row-h, align(center + horizon,
                  text(
                    font: prof.fonts.sans,
                    size: 6.4pt,
                    weight: if has-hol { "medium" } else { "regular" },
                    fill: p-col(prof, dcol),
                    top-edge: "cap-height",
                    bottom-edge: "baseline",
                  )[#d.day()]
                ))
              )
            }
          })
        )
      )
    }
  }

  // ---------- FOOTER ----------
  page-footer(
    prof,
    ((str(year), ylbl),),
    str(total-pages) + " pages",
    available: available,
  )
}
