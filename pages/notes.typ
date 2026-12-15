// Notes index and reusable Notes page templates (dotted, lined, blank).
// Used both for per-project/area linked notes and the 30-page back-of-book notes pool.

#import "../lib/calendar.typ": pad2
#import "../lib/nav.typ": (
  lbl-year, lbl-week, lbl-notes-index, lbl-notes-pool, page-anchor, safe-link,
)
#import "../lib/components.typ": (
  p-pt, p-col, sans, mono, hrule, section-label, top-nav, page-footer, dot-grid-box,
)

// Ordered list of all notes pool pages from config/2027.yaml.
#let notes-pool-slots(cfg) = {
  let np = cfg.at("notes_pool", default: (:))
  let out = ()
  let idx = 1
  for _ in range(np.at("dotted", default: 0)) {
    out.push((num: idx, style: "dotted", tag: "DOT"))
    idx += 1
  }
  for _ in range(np.at("lined", default: 0)) {
    out.push((num: idx, style: "lined", tag: "LIN"))
    idx += 1
  }
  for _ in range(np.at("blank", default: 0)) {
    out.push((num: idx, style: "blank", tag: "BLK"))
    idx += 1
  }
  out
}

// ---------- NOTES POOL INDEX PAGE ----------
#let notes-index-page(prof, cfg, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)

  let year = cfg.year
  let pool = notes-pool-slots(cfg)
  let np = cfg.at("notes_pool", default: (:))

  page-anchor(lbl-notes-index())
  top-nav(
    prof,
    year: year,
    active: "notes",
    active-week-lbl: lbl-week(year, 1),
    active-week-num: 1,
    available: available,
  )

  // Header
  place(top + left, dx: ml, dy: 47pt, section-label(prof, "Index"))
  place(top + left, dx: ml - 2pt, dy: 62pt,
    sans(prof, size: 32pt, weight: "light", color: "ink")[Notes]
  )
  place(top + left, dx: ml, dy: 105pt,
    mono(prof, size: 6.8pt, color: "mid")[#pool.len() POOL PAGES · #np.at("dotted", default: 0) DOTTED · #np.at("lined", default: 0) LINED · #np.at("blank", default: 0) BLANK]
  )
  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  // Multi-column tappable index (2 cols up to 34 items, 3 cols up to 54 items; keeps >= 20 pt tap height)
  let ncols = if pool.len() > 34 { 3 } else { 2 }
  let gap = if ncols == 3 { 10pt } else { 16pt }
  let col-w = (body-w - (ncols - 1) * gap) / ncols
  let per-col = calc.max(1, calc.ceil(pool.len() / ncols))
  let row-h = calc.max(20pt, calc.min(28pt, (body-bot - body-top) / per-col))
  let box-h = calc.max(20pt, row-h - 4pt)

  for (idx, item) in pool.enumerate() {
    let col = calc.quo(idx, per-col)
    let r = calc.rem(idx, per-col)
    if col >= ncols { continue }
    let cx = ml + col * (col-w + gap)
    let ry = body-top + r * row-h
    let dest = lbl-notes-pool(item.num)

    place(top + left, dx: cx, dy: ry,
      stack(dir: ltr, spacing: 5pt,
        safe-link(dest, available,
          box(
            width: 24pt,
            height: box-h,
            radius: 4pt,
            stroke: p-pt(prof.strokes_pt.hairline) + p-col(prof, "line"),
            align(center + horizon, mono(prof, size: 6.8pt, weight: "bold", color: "ink")[#pad2(item.num)])
          )
        ),
        box(width: 20pt, height: box-h, align(left + horizon,
          mono(prof, size: 5.5pt, color: "line")[#item.tag]
        )),
      )
    )
    hrule(prof, cx + 50pt, cx + col-w, ry + box-h - 2pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
  }

  page-footer(
    prof,
    ((str(year), lbl-year(year)), ("Notes", lbl-notes-index())),
    str(pool.len()) + " pages",
    available: available,
  )
}

// ---------- REUSABLE NOTES PAGE (dotted | lined | blank) ----------
#let notes-page(
  prof,
  cfg,
  page-id: "",
  kicker: "Notes",
  title: "Notes",
  style: "dotted",
  owner-label: none,
  owner-title: "Notes Index",
  prev-lbl: none,
  next-lbl: none,
  crumbs: (),
  right-counter: "",
  active-nav: "notes",
  available: none,
) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-bot = p-pt(prof.zones_pt.body_bottom)
  let year = cfg.year

  page-anchor(page-id)
  top-nav(
    prof,
    year: year,
    active: active-nav,
    active-week-lbl: lbl-week(year, 1),
    active-week-num: 1,
    available: available,
  )

  // Compact header (y = 48 .. 94 pt) to maximize writing canvas
  place(top + left, dx: ml, dy: 47pt, section-label(prof, kicker))
  place(top + left, dx: ml, dy: 60pt,
    sans(prof, size: 16pt, weight: "medium", color: "ink")[#title]
  )

  // Right header: back to owner + prev/next pills (20 pt tall = 7 mm)
  place(top + right, dx: -mr, dy: 60pt,
    stack(dir: ltr, spacing: 5pt,
      if owner-label != none {
        safe-link(owner-label, available,
          box(
            height: 20pt,
            inset: (x: 7pt),
            radius: 4.5pt,
            stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"),
            align(center + horizon, mono(prof, size: 6.4pt, weight: "bold", color: "ink")[‹ #owner-title])
          )
        )
      },
      if prev-lbl != none {
        safe-link(prev-lbl, available,
          box(
            width: 22pt,
            height: 20pt,
            radius: 4.5pt,
            stroke: p-pt(prof.strokes_pt.hairline) + p-col(prof, "line"),
            align(center + horizon, mono(prof, size: 7pt, color: "mid")[‹])
          )
        )
      },
      if next-lbl != none {
        safe-link(next-lbl, available,
          box(
            width: 22pt,
            height: 20pt,
            radius: 4.5pt,
            stroke: p-pt(prof.strokes_pt.hairline) + p-col(prof, "line"),
            align(center + horizon, mono(prof, size: 7pt, color: "mid")[›])
          )
        )
      },
    )
  )

  let canvas-top = 92pt
  hrule(prof, ml, pw - mr, canvas-top, color: "ink", width: p-pt(prof.strokes_pt.heavy))

  // Writing canvas (y = 102 .. 564 pt)
  let ctop = canvas-top + 10pt
  let ch = body-bot - ctop

  if style == "dotted" {
    place(top + left, dx: ml, dy: ctop, dot-grid-box(prof, body-w, ch))
  } else if style == "lined" {
    let step = 21pt
    let y = ctop + step
    while y <= body-bot - 4pt {
      hrule(prof, ml, pw - mr, y, color: "faint", width: p-pt(prof.strokes_pt.hairline))
      y += step
    }
  } else {
    // Blank canvas with ultra-subtle corner crop marks
    let cm = 8pt
    let st = p-pt(prof.strokes_pt.hairline) + p-col(prof, "faint")
    place(top + left, dx: ml, dy: ctop, line(length: cm, stroke: st))
    place(top + left, dx: ml, dy: ctop, line(angle: 90deg, length: cm, stroke: st))
    place(top + left, dx: pw - mr - cm, dy: ctop, line(length: cm, stroke: st))
    place(top + left, dx: pw - mr, dy: ctop, line(angle: 90deg, length: cm, stroke: st))
    place(top + left, dx: ml, dy: body-bot, line(length: cm, stroke: st))
    place(top + left, dx: ml, dy: body-bot - cm, line(angle: 90deg, length: cm, stroke: st))
    place(top + left, dx: pw - mr - cm, dy: body-bot, line(length: cm, stroke: st))
    place(top + left, dx: pw - mr, dy: body-bot - cm, line(angle: 90deg, length: cm, stroke: st))
  }

  page-footer(prof, crumbs, right-counter, available: available)
}
