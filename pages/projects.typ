// Projects index and Project overview page templates.

#import "../lib/calendar.typ": pad2
#import "../lib/nav.typ": (
  lbl-year, lbl-week, lbl-projects, lbl-project, lbl-project-note,
  lbl-areas, lbl-area, page-anchor, safe-link,
)
#import "../lib/components.typ": (
  p-pt, p-col, sans, mono, hrule, section-label, top-nav, page-footer,
  lined-block, task-list-block, dot-notes-block,
)

// Ordered list of all project slots (active + reserved spares) from config/2027.yaml.
#let project-slots(cfg) = {
  let p = cfg.at("projects", default: (:))
  let items = p.at("items", default: ())
  let spares = p.at("spares", default: 0)
  let out = ()
  for (i, item) in items.enumerate() {
    out.push((
      num: i + 1,
      slug: item.slug,
      title: item.title,
      area: item.at("area", default: none),
      is_spare: false,
    ))
  }
  let base = out.len()
  for s in range(1, spares + 1) {
    out.push((
      num: base + s,
      slug: "spare-" + pad2(s),
      title: "Spare " + pad2(s),
      area: none,
      is_spare: true,
    ))
  }
  out
}

#let area-title-by-slug(cfg, slug) = {
  if slug == none { return none }
  let a = cfg.at("areas", default: (:))
  for item in a.at("items", default: ()) {
    if item.slug == slug { return item.title }
  }
  none
}

// ---------- PROJECTS INDEX PAGE ----------
#let projects-index-page(prof, cfg, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)

  let year = cfg.year
  let slots = project-slots(cfg)
  let pcfg = cfg.at("projects", default: (:))
  let notes-n = pcfg.at("notes_per_item", default: 0)

  page-anchor(lbl-projects())
  top-nav(
    prof,
    year: year,
    active: "projects",
    active-week-lbl: lbl-week(year, 1),
    active-week-num: 1,
    available: available,
  )

  // Header
  place(top + left, dx: ml, dy: 47pt, section-label(prof, "Index"))
  place(top + left, dx: ml - 2pt, dy: 62pt,
    sans(prof, size: 32pt, weight: "light", color: "ink")[Projects]
  )
  place(top + left, dx: ml, dy: 105pt,
    mono(prof, size: 6.8pt, color: "mid")[#pcfg.at("items", default: ()).len() ACTIVE · #pcfg.at("spares", default: 0) SPARES · #notes-n NOTES PAGES EACH]
  )
  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  // Table header
  let hdr-h = 16pt
  let col-num = 24pt
  let col-notes = calc.max(56pt, notes-n * 26pt)
  let col-status = 54pt
  let col-area = 70pt
  let col-proj = body-w - col-num - col-area - col-status - col-notes

  place(top + left, dx: ml, dy: body-top,
    stack(dir: ltr,
      box(width: col-num, height: hdr-h, align(left + horizon, mono(prof, size: 6pt, weight: "bold", color: "mid")[#("#")])),
      box(width: col-proj, height: hdr-h, align(left + horizon, mono(prof, size: 6pt, weight: "bold", color: "mid")[PROJECT])),
      box(width: col-area, height: hdr-h, align(left + horizon, mono(prof, size: 6pt, weight: "bold", color: "mid")[AREA])),
      box(width: col-status, height: hdr-h, align(left + horizon, mono(prof, size: 6pt, weight: "bold", color: "mid")[STATUS])),
      box(width: col-notes, height: hdr-h, align(right + horizon, mono(prof, size: 6pt, weight: "bold", color: "mid")[NOTES])),
    )
  )
  hrule(prof, ml, pw - mr, body-top + hdr-h, color: "line", width: p-pt(prof.strokes_pt.rule))

  let list-top = body-top + hdr-h + 2pt
  let row-h = if slots.len() > 0 { calc.min(38pt, (body-bot - list-top) / slots.len()) } else { 32pt }

  for (idx, sl) in slots.enumerate() {
    let ry = list-top + idx * row-h
    let plbl = lbl-project(sl.slug)
    let atitle = area-title-by-slug(cfg, sl.area)
    let albl = if atitle != none { lbl-area(sl.area) } else { none }

    place(top + left, dx: ml, dy: ry,
      stack(dir: ltr,
        // Row number -> project
        safe-link(plbl, available,
          box(width: col-num, height: row-h, align(left + horizon,
            mono(prof, size: 7.5pt, weight: "bold", color: if sl.is_spare { "line" } else { "mid" })[#pad2(sl.num)]
          ))
        ),
        // Project title (unlinked; empty on spares for handwriting)
        box(width: col-proj, height: row-h, inset: (right: 8pt), align(left + horizon,
          if not sl.is_spare {
            sans(prof, size: 9.5pt, weight: "medium", color: "ink")[#sl.title]
          }
        )),
        // Area link
        safe-link(albl, available,
          box(width: col-area, height: row-h, align(left + horizon,
            if atitle != none {
              mono(prof, size: 6.8pt, color: "mid")[#atitle ›]
            } else if not sl.is_spare {
              mono(prof, size: 6.5pt, color: "faint")[·]
            }
          ))
        ),
        // Writable status space
        box(width: col-status, height: row-h, align(left + horizon,
          box(width: 8pt, height: 8pt, radius: 2pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"))
        )),
        // Direct note links N1, N2
        box(width: col-notes, height: row-h, align(right + horizon,
          stack(dir: ltr, spacing: 4pt,
            ..range(1, notes-n + 1).map(n =>
              safe-link(lbl-project-note(sl.slug, n), available,
                box(
                  width: 22pt,
                  height: 18pt,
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
    ((str(year), lbl-year(year)), ("Projects", lbl-projects())),
    str(slots.len()) + " slots",
    available: available,
  )
}

// ---------- PROJECT OVERVIEW PAGE ----------
#let project-page(prof, cfg, slot, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)

  let year = cfg.year
  let plbl = lbl-project(slot.slug)
  let atitle = area-title-by-slug(cfg, slot.area)
  let albl = if atitle != none { lbl-area(slot.area) } else { none }
  let notes-n = cfg.at("projects", default: (:)).at("notes_per_item", default: 0)

  page-anchor(plbl)
  top-nav(
    prof,
    year: year,
    active: "projects",
    active-week-lbl: lbl-week(year, 1),
    active-week-num: 1,
    available: available,
  )

  // Header
  place(top + left, dx: ml, dy: 47pt, section-label(prof, if slot.is_spare { "Project · Spare" } else { "Project" }))
  place(top + left, dx: ml - 3pt, dy: 55pt,
    sans(prof, size: 54pt, weight: "light", color: "ink")[#pad2(slot.num)]
  )

  let hx = ml + 76pt
  let clean-title = slot.at("title", default: "").trim()
  if slot.is_spare {
    place(top + left, dx: hx, dy: 66pt,
      sans(prof, size: 15pt, weight: "light", color: "line")[#slot.title]
    )
    hrule(prof, hx, pw - mr - 110pt, 90pt, color: "line", width: p-pt(prof.strokes_pt.hairline))
  } else if clean-title == "" {
    hrule(prof, hx, pw - mr, 88pt, color: "line", width: p-pt(prof.strokes_pt.hairline))
  } else {
    place(top + left, dx: hx, dy: 64pt,
      sans(prof, size: 18pt, weight: "medium", color: "ink")[#clean-title]
    )
  }

  // Sub-links: back to Projects + parent Area
  place(top + left, dx: hx, dy: 100pt,
    stack(dir: ltr, spacing: 10pt,
      safe-link(lbl-projects(), available, mono(prof, size: 6.8pt, color: "mid")[‹ All projects]),
      if albl != none {
        safe-link(albl, available, mono(prof, size: 6.8pt, weight: "bold", color: "accent")[Area: #atitle ›])
      },
    )
  )

  // Right header: linked Notes pills (20 pt tall = 7 mm; compact N1..N4 when > 2 so they never overlap Area link)
  if notes-n > 0 {
    let compact = notes-n > 2
    place(top + right, dx: -mr, dy: 96pt,
      stack(dir: ltr, spacing: if compact { 4pt } else { 6pt },
        ..range(1, notes-n + 1).map(n =>
          safe-link(lbl-project-note(slot.slug, n), available,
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

  // Body driven by config/2027.yaml -> templates.project
  let goal-lines = 3
  let actions-cnt = 7
  let log-lines = 5
  for blk in cfg.templates.project.blocks {
    let lbl = blk.at("label", default: "")
    if lbl == "Goal & Outcome" { goal-lines = blk.at("lines", default: 3) }
    else if blk.at("type", default: "") == "task_list" { actions-cnt = blk.at("count", default: 7) }
    else if lbl == "Progress Log" { log-lines = blk.at("lines", default: 5) }
  }

  // Top: Goal & Outcome
  lined-block(prof, ml, body-top, body-w, label-text: "Goal & Outcome", lines: goal-lines, spacing: 20pt)

  // Middle 2-column: Next Actions (left) + Progress Log (right)
  let mid-y = body-top + 20pt + goal-lines * 20pt + 12pt
  let gap = 16pt
  let col-w = (body-w - gap) / 2
  task-list-block(prof, ml, mid-y, col-w, label-text: "Next Actions", count: actions-cnt, spacing: 18.5pt)
  lined-block(prof, ml + col-w + gap, mid-y, col-w, label-text: "Progress Log", lines: log-lines, spacing: 22pt)

  // Bottom: Dotted Notes
  let notes-y = mid-y + 18pt + actions-cnt * 18.5pt + 14pt
  dot-notes-block(prof, ml, notes-y, body-w, body-bot - notes-y, label-text: "Notes")

  let crumb-title = if clean-title != "" { clean-title } else { "P" + pad2(slot.num) }
  page-footer(
    prof,
    (
      (str(year), lbl-year(year)),
      ("Projects", lbl-projects()),
      (crumb-title, plbl),
    ),
    "P" + pad2(slot.num),
    available: available,
  )
}
