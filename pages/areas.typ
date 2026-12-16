// Areas index and Area overview page templates.

#import "../lib/calendar.typ": pad2
#import "../lib/nav.typ": (
  lbl-year, lbl-week, lbl-areas, lbl-area, lbl-area-note,
  lbl-project, page-anchor, safe-link,
)
#import "../lib/components.typ": (
  p-pt, p-col, sans, mono, hrule, section-label, top-nav, page-footer,
  lined-block, dot-notes-block,
)

// Ordered list of all area slots (active + reserved spares) from config/2027.yaml.
#let area-slots(cfg) = {
  let a = cfg.at("areas", default: (:))
  let items = a.at("items", default: ())
  let spares = a.at("spares", default: 0)
  let out = ()
  for (i, item) in items.enumerate() {
    out.push((
      num: i + 1,
      slug: item.slug,
      title: item.title,
      is_spare: false,
    ))
  }
  let base = out.len()
  for s in range(1, spares + 1) {
    out.push((
      num: base + s,
      slug: "spare-" + pad2(s),
      title: "Spare " + pad2(s),
      is_spare: true,
    ))
  }
  out
}

// ---------- AREAS INDEX PAGE ----------
#let areas-index-page(prof, cfg, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)

  let year = cfg.year
  let slots = area-slots(cfg)
  let acfg = cfg.at("areas", default: (:))
  let notes-n = acfg.at("notes_per_item", default: 0)

  page-anchor(lbl-areas())
  top-nav(
    prof,
    year: year,
    active: "areas",
    active-week-lbl: lbl-week(year, 1),
    active-week-num: 1,
    available: available,
  )

  // Header
  place(top + left, dx: ml, dy: 47pt, section-label(prof, "Index"))
  place(top + left, dx: ml - 2pt, dy: 62pt,
    sans(prof, size: 32pt, weight: "light", color: "ink")[Areas]
  )
  place(top + left, dx: ml, dy: 105pt,
    mono(prof, size: 6.8pt, color: "mid")[#acfg.at("items", default: ()).len() ACTIVE · #acfg.at("spares", default: 0) SPARES · #notes-n NOTES PAGES EACH]
  )
  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  // Table header
  let hdr-h = 16pt
  let col-num = 24pt
  let col-notes = calc.max(56pt, notes-n * 26pt)
  let col-area = 120pt
  let col-focus = body-w - col-num - col-area - col-notes

  place(top + left, dx: ml, dy: body-top,
    stack(dir: ltr,
      box(width: col-num, height: hdr-h, align(left + horizon, mono(prof, size: 6pt, weight: "bold", color: "mid")[#("#")])),
      box(width: col-area, height: hdr-h, align(left + horizon, mono(prof, size: 6pt, weight: "bold", color: "mid")[AREA])),
      box(width: col-focus, height: hdr-h, align(left + horizon, mono(prof, size: 6pt, weight: "bold", color: "mid")[FOCUS / STANDARD])),
      box(width: col-notes, height: hdr-h, align(right + horizon, mono(prof, size: 6pt, weight: "bold", color: "mid")[NOTES])),
    )
  )
  hrule(prof, ml, pw - mr, body-top + hdr-h, color: "line", width: p-pt(prof.strokes_pt.rule))

  let list-top = body-top + hdr-h + 2pt
  let row-h = if slots.len() > 0 { calc.min(48pt, (body-bot - list-top) / slots.len()) } else { 40pt }

  for (idx, sl) in slots.enumerate() {
    let ry = list-top + idx * row-h
    let albl = lbl-area(sl.slug)

    place(top + left, dx: ml, dy: ry,
      stack(dir: ltr,
        safe-link(albl, available,
          box(width: col-num, height: row-h, align(left + horizon,
            mono(prof, size: 7.5pt, weight: "bold", color: if sl.is_spare { "line" } else { "mid" })[#pad2(sl.num)]
          ))
        ),
        box(width: col-area, height: row-h, inset: (right: 8pt), align(left + horizon,
          if not sl.is_spare {
            sans(prof, size: 10pt, weight: "medium", color: "ink")[#sl.title]
          }
        )),
        box(width: col-focus, height: row-h),
        box(width: col-notes, height: row-h, align(right + horizon,
          stack(dir: ltr, spacing: 4pt,
            ..range(1, notes-n + 1).map(n =>
              safe-link(lbl-area-note(sl.slug, n), available,
                box(
                  width: 22pt,
                  height: 20pt,
                  radius: 4pt,
                  stroke: p-pt(prof.strokes_pt.hairline) + p-col(prof, "line"),
                  align(center + horizon, mono(prof, size: 6.2pt, color: "mid")[N#n])
                )
              )
            )
          )
        )),
      )
    )
    if idx < slots.len() - 1 {
      hrule(prof, ml, pw - mr, ry + row-h, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    }
  }

  page-footer(
    prof,
    ((str(year), lbl-year(year)), ("Areas", lbl-areas())),
    str(slots.len()) + " slots",
    available: available,
  )
}

// ---------- AREA OVERVIEW PAGE ----------
#let area-page(prof, cfg, slot, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)

  let year = cfg.year
  let albl = lbl-area(slot.slug)
  let notes-n = cfg.at("areas", default: (:)).at("notes_per_item", default: 0)
  let linked-projs = cfg.at("projects", default: (:)).at("items", default: ()).filter(p => p.at("area", default: none) == slot.slug)

  page-anchor(albl)
  top-nav(
    prof,
    year: year,
    active: "areas",
    active-week-lbl: lbl-week(year, 1),
    active-week-num: 1,
    available: available,
  )

  // Header
  place(top + left, dx: ml, dy: 47pt, section-label(prof, if slot.is_spare { "Area · Spare" } else { "Area" }))
  place(top + left, dx: ml - 3pt, dy: 55pt,
    sans(prof, size: 54pt, weight: "light", color: "ink")[#pad2(slot.num)]
  )

  let hx = ml + 76pt
  if slot.is_spare {
    place(top + left, dx: hx, dy: 66pt,
      sans(prof, size: 15pt, weight: "light", color: "line")[#slot.title]
    )
    hrule(prof, hx, pw - mr - 110pt, 90pt, color: "line", width: p-pt(prof.strokes_pt.hairline))
  } else {
    place(top + left, dx: hx, dy: 64pt,
      sans(prof, size: 18pt, weight: "medium", color: "ink")[#slot.title]
    )
  }

  place(top + left, dx: hx, dy: 100pt,
    safe-link(lbl-areas(), available, mono(prof, size: 6.8pt, color: "mid")[‹ All areas])
  )

  // Right header: linked Notes pills (compact N1..N4 when > 2)
  if notes-n > 0 {
    let compact = notes-n > 2
    place(top + right, dx: -mr, dy: 96pt,
      stack(dir: ltr, spacing: if compact { 4pt } else { 6pt },
        ..range(1, notes-n + 1).map(n =>
          safe-link(lbl-area-note(slot.slug, n), available,
            box(
              width: if compact { 24pt } else { auto },
              height: 20pt,
              inset: (x: if compact { 0pt } else { 8pt }),
              radius: 4.5pt,
              stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"),
              align(center + horizon, mono(prof, size: 6.5pt, weight: "bold", color: "ink")[#(if compact { "N" + str(n) } else { "Notes " + str(n) + " ›" })])
            )
          )
        )
      )
    )
  }

  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  // Body driven by config/2027.yaml -> templates.area
  let purpose-lines = 4
  for blk in cfg.templates.area.blocks {
    if blk.at("label", default: "") == "Purpose & Standards" { purpose-lines = blk.at("lines", default: 4) }
  }

  // Top: Purpose & Standards
  lined-block(prof, ml, body-top, body-w, label-text: "Purpose & Standards", lines: purpose-lines, spacing: 21pt)

  // Middle: Active Projects (wrapping 3-col grid so even 10+ projects never overflow horizontally)
  let proj-y = body-top + 22pt + purpose-lines * 21pt + 14pt
  place(top + left, dx: ml, dy: proj-y, section-label(prof, "Active Projects"))
  let shown-projs = linked-projs.slice(0, calc.min(linked-projs.len(), 12))
  let chip-rows = if shown-projs.len() > 0 { calc.ceil(shown-projs.len() / 3) } else { 0 }
  if shown-projs.len() > 0 {
    place(top + left, dx: ml, dy: proj-y + 15pt,
      box(width: body-w,
        grid(
          columns: (1fr, 1fr, 1fr),
          column-gutter: 6pt,
          row-gutter: 6pt,
          ..shown-projs.map(p => {
            let p-title = p.at("title", default: "").trim()
            let chip-lbl = if p-title != "" { p-title } else { "Project " + p.slug }
            safe-link(lbl-project(p.slug), available,
              box(
                width: 100%,
                height: 20pt,
                inset: (x: 6pt),
                radius: 4.5pt,
                stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "accent"),
                align(center + horizon, mono(prof, size: 6.4pt, weight: "bold", color: "accent")[#chip-lbl ›])
              )
            )
          })
        )
      )
    )
  }
  let extra-start = proj-y + (if chip-rows > 0 { 22pt + chip-rows * 26pt } else { 24pt })
  let extra-lines = calc.max(1, calc.min(3, calc.floor((body-bot - extra-start - 90pt) / 20pt)))
  for i in range(extra-lines) {
    hrule(prof, ml, pw - mr, extra-start + i * 20pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
  }

  // Bottom: Dotted Notes
  let notes-y = extra-start + extra-lines * 20pt + 10pt
  dot-notes-block(prof, ml, notes-y, body-w, body-bot - notes-y, label-text: "Notes")

  page-footer(
    prof,
    (
      (str(year), lbl-year(year)),
      ("Areas", lbl-areas()),
      (slot.title, albl),
    ),
    "A" + pad2(slot.num),
    available: available,
  )
}
