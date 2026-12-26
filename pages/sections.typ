// Unified Flexible Sections: Section TOC (compact-24 | notes-12 | brainstorm-shortlist | crafted),
// Others (<...>) TOC, and Composable Section Pages.

#import "../lib/calendar.typ": pad2
#import "../lib/nav.typ": (
  lbl-year, lbl-week, page-anchor, safe-link,
)
#import "../lib/adaptive.typ": (
  lbl-section-toc, lbl-section-item-page, lbl-sections-others,
  section-toc-capacity, section-toc-page-count, section-expanded-pages,
  compute-header-sections, header-nav-tabs,
)
#import "../lib/components.typ": (
  p-pt, p-col, sans, mono, hrule, vrule, section-label, top-nav, page-footer,
  dot-grid-box, dot-notes-block,
)
#import "../crafted/registry.typ": (
  crafted-alt-meta, render-crafted-alternative,
)
#import "templates.typ": template-meta, render-template-body

// Render a 2-column tappable TOC list inside [list-top .. list-bot].
#let render-toc-grid(prof, ml, body-w, list-top, list-bot, slice, max-per-col: 12, available: none) = {
  if slice.len() == 0 { return none }
  let ncols = 2
  let gap = 16pt
  let col-w = (body-w - gap) / ncols
  let per-col = calc.max(1, calc.min(max-per-col, calc.ceil(slice.len() / ncols)))
  let row-h = calc.max(22pt, calc.min(34pt, (list-bot - list-top) / per-col))
  let box-h = calc.max(20pt, calc.min(24pt, row-h - 5pt))

  for (idx, item) in slice.enumerate() {
    let col = calc.quo(idx, per-col)
    let r = calc.rem(idx, per-col)
    if col >= ncols { continue }
    let cx = ml + col * (col-w + gap)
    let ry = list-top + r * row-h
    let is-accent = item.at("accent", default: false)
    let title-str = item.at("title", default: "").trim()
    let meta-str = item.at("meta", default: "")

    // Tappable >= 20 pt badge
    place(top + left, dx: cx, dy: ry,
      safe-link(item.dest, available,
        box(
          width: 24pt,
          height: box-h,
          radius: 4pt,
          stroke: p-pt(if is-accent { prof.strokes_pt.rule } else { prof.strokes_pt.hairline }) + p-col(prof, if is-accent { "accent" } else { "line" }),
          align(center + horizon, mono(prof, size: 6.8pt, weight: "bold", color: if is-accent { "accent" } else { "ink" })[#item.badge])
        )
      )
    )

    if title-str != "" {
      place(top + left, dx: cx + 30pt, dy: ry,
        box(width: col-w - 30pt - 28pt, height: box-h, clip: true, align(left + horizon,
          sans(prof, size: 8.5pt, weight: "medium", color: "ink")[#title-str]
        ))
      )
    } else {
      hrule(prof, cx + 30pt, cx + col-w - 28pt, ry + box-h - 3pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    }

    if meta-str != "" {
      place(top + left, dx: cx + col-w - 26pt, dy: ry,
        box(width: 26pt, height: box-h, align(right + horizon,
          mono(prof, size: 5.6pt, color: "line")[#meta-str]
        ))
      )
    }
  }
}

// Variant 1: compact-24 (up to 24 links per page, 2 cols x 12 rows)
#let render-toc-compact-24(prof, ml, body-w, body-top, body-bot, slice, available: none) = {
  render-toc-grid(prof, ml, body-w, body-top, body-bot, slice, max-per-col: 12, available: available)
}

// Variant 2: notes-12 (top ~25% blank canvas -> middle 2x6 link list (up to 12) -> bottom 5 mm dotted notes)
#let render-toc-notes-12(prof, ml, pw, mr, body-w, body-top, body-bot, slice, available: none) = {
  let total-h = body-bot - body-top
  let blank-h = total-h * 0.24
  let blank-bot = body-top + blank-h

  // Subtle corner crop marks framing the top 25% blank notes area
  let cm = 7pt
  let st = p-pt(prof.strokes_pt.hairline) + p-col(prof, "faint")
  place(top + left, dx: ml, dy: body-top, line(length: cm, stroke: st))
  place(top + left, dx: ml, dy: body-top, line(angle: 90deg, length: cm, stroke: st))
  place(top + left, dx: pw - mr - cm, dy: body-top, line(length: cm, stroke: st))
  place(top + left, dx: pw - mr, dy: body-top, line(angle: 90deg, length: cm, stroke: st))
  hrule(prof, ml, pw - mr, blank-bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))

  // Middle: up to 12 links (2 cols x 6 rows)
  let list-top = blank-bot + 8pt
  let list-h = 162pt
  let list-bot = list-top + list-h
  render-toc-grid(prof, ml, body-w, list-top, list-bot, slice, max-per-col: 6, available: available)

  // Bottom: 5 mm dotted notes area
  let dots-top = list-bot + 6pt
  let dots-h = body-bot - dots-top
  if dots-h > 24pt {
    hrule(prof, ml, pw - mr, dots-top - 3pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    dot-notes-block(prof, ml, dots-top + 2pt, body-w, dots-h - 2pt, label-text: "Notes")
  }
}

// Variant 3: brainstorm-shortlist (left 45% up to 12 shortlist links + dotted empty slots -> right 55% dotted "Ideas" notes)
#let render-toc-brainstorm-shortlist(prof, ml, body-w, body-top, body-bot, slice, available: none) = {
  let max-slots = 12
  let gap = 14pt
  let left-w = calc.min(182pt, body-w * 0.45)
  let right-x = ml + left-w + gap
  let right-w = body-w - left-w - gap
  let div-x = ml + left-w + gap / 2

  place(top + left, dx: ml, dy: body-top, section-label(prof, "Shortlist"))
  let count-str = str(calc.min(slice.len(), max-slots)) + "/" + str(max-slots)
  place(top + left, dx: ml + left-w - 32pt, dy: body-top,
    box(width: 32pt, align(right + horizon, mono(prof, size: 6.2pt, color: "line")[#count-str]))
  )

  let list-top = body-top + 16pt
  let list-h = body-bot - list-top
  let row-h = list-h / max-slots
  let box-h = calc.max(20pt, calc.min(24pt, row-h - 5pt))
  let badge-w = 24pt
  let meta-w = 24pt

  for idx in range(0, max-slots) {
    let ry = list-top + idx * row-h
    let by = ry + (row-h - box-h) / 2
    if idx < slice.len() {
      let item = slice.at(idx)
      let is-accent = item.at("accent", default: false)
      let title-str = item.at("title", default: "").trim()
      let meta-str = item.at("meta", default: "")
      let badge-str = item.at("badge", default: pad2(idx + 1))

      place(top + left, dx: ml, dy: by,
        safe-link(item.dest, available,
          box(
            width: badge-w,
            height: box-h,
            radius: 4pt,
            stroke: p-pt(if is-accent { prof.strokes_pt.rule } else { prof.strokes_pt.hairline })
              + p-col(prof, if is-accent { "accent" } else { "line" }),
            align(center + horizon,
              mono(prof, size: 6.8pt, weight: "bold", color: if is-accent { "accent" } else { "ink" })[#badge-str]
            ),
          )
        )
      )

      let text-x = ml + badge-w + 6pt
      let text-w = left-w - badge-w - 6pt - (if meta-str != "" { meta-w + 2pt } else { 0pt })
      if title-str != "" {
        place(top + left, dx: text-x, dy: by,
          safe-link(item.dest, available,
            box(width: text-w, height: box-h, clip: true, align(left + horizon,
              sans(prof, size: 8.2pt, weight: "medium", color: "ink")[#title-str]
            ))
          )
        )
      } else {
        hrule(prof, text-x, text-x + text-w, by + box-h - 3pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
      }

      if meta-str != "" {
        place(top + left, dx: ml + left-w - meta-w, dy: by,
          box(width: meta-w, height: box-h, align(right + horizon,
            mono(prof, size: 5.6pt, color: "line")[#meta-str]
          ))
        )
      }
    } else {
      place(top + left, dx: ml, dy: by,
        box(
          width: badge-w,
          height: box-h,
          radius: 4pt,
          stroke: (paint: p-col(prof, "faint"), thickness: p-pt(prof.strokes_pt.hairline), dash: "densely-dotted"),
          align(center + horizon,
            mono(prof, size: 6.5pt, color: "faint")[#pad2(idx + 1)]
          ),
        )
      )
      hrule(prof, ml + badge-w + 6pt, ml + left-w, by + box-h - 3pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    }
  }

  vrule(prof, div-x, body-top, body-bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))
  dot-notes-block(prof, right-x, body-top, right-w, body-bot - body-top, label-text: "Ideas")
}

// Shared TOC page shell (used by both Section TOC and Others <...> TOC)
#let render-toc-shell(
  prof,
  cfg,
  page-id: "",
  kicker: "Section TOC",
  title: "Section",
  subtitle: "",
  variant: "compact-24",
  items: (),
  page-num: 1,
  total-index-pages: 1,
  prev-toc-lbl: none,
  next-toc-lbl: none,
  active-section: none,
  crumbs: (),
  right-counter: "",
  available: none,
) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)
  let year = cfg.year

  page-anchor(page-id)
  top-nav(
    prof,
    year: year,
    active: "section",
    active-week-lbl: lbl-week(year, 1),
    active-week-num: 1,
    nav-tabs: header-nav-tabs(cfg, active-section: active-section),
    available: available,
  )

  place(top + left, dx: ml, dy: 47pt, section-label(prof, kicker))
  place(top + left, dx: ml - 2pt, dy: 62pt,
    sans(prof, size: 30pt, weight: "light", color: "ink")[#title]
  )
  let sub-full = if total-index-pages > 1 {
    subtitle + " · PAGE " + str(page-num) + "/" + str(total-index-pages)
  } else { subtitle }
  place(top + left, dx: ml, dy: 105pt,
    mono(prof, size: 6.8pt, color: "mid")[#sub-full]
  )

  if total-index-pages > 1 {
    place(top + right, dx: -mr, dy: 103pt,
      stack(dir: ltr, spacing: 5pt,
        if prev-toc-lbl != none {
          safe-link(prev-toc-lbl, available,
            box(height: 20pt, inset: (x: 7pt), radius: 4.5pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"),
              align(center + horizon, mono(prof, size: 6.2pt, weight: "bold", color: "ink")[‹ Prev]))
          )
        },
        if next-toc-lbl != none {
          safe-link(next-toc-lbl, available,
            box(height: 20pt, inset: (x: 7pt), radius: 4.5pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"),
              align(center + horizon, mono(prof, size: 6.2pt, weight: "bold", color: "ink")[Next ›]))
          )
        },
      )
    )
  }

  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  let cap = section-toc-capacity(variant)
  let start-i = (page-num - 1) * cap
  let end-i = calc.min(items.len(), start-i + cap)
  let slice = if start-i < end-i { items.slice(start-i, end-i) } else { () }

  let custom-toc = if variant != "compact-24" and variant != "notes-12" and variant != "brainstorm-shortlist" { crafted-alt-meta("toc", variant) } else { none }
  if custom-toc != none {
    render-crafted-alternative(
      "toc",
      variant,
      prof,
      cfg,
      (
        title: title,
        kicker: kicker,
        items: slice,
        all_items: items,
        page_num: page-num,
        total_pages: total-index-pages,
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
  } else if variant == "notes-12" {
    render-toc-notes-12(prof, ml, pw, mr, body-w, body-top, body-bot, slice, available: available)
  } else if variant == "brainstorm-shortlist" {
    render-toc-brainstorm-shortlist(prof, ml, body-w, body-top, body-bot, slice, available: available)
  } else {
    render-toc-compact-24(prof, ml, body-w, body-top, body-bot, slice, available: available)
  }

  page-footer(prof, crumbs, right-counter, available: available)
}

// ---------- SECTION TOC PAGE ----------
#let section-toc-page(prof, cfg, sec, page-num: 1, total-index-pages: 1, variant-override: none, available: none) = {
  let year = cfg.year
  let pages = section-expanded-pages(sec)
  let copies = calc.max(1, sec.at("copies", default: 1))
  let titles = sec.at("titles", default: ())
  let variant = if variant-override != none { variant-override } else { sec.at("toc_variant", default: "compact-24") }

  let items = range(1, copies + 1).map(c => {
    let t = if c - 1 < titles.len() { str(titles.at(c - 1)).trim() } else { "" }
    (
      badge: pad2(c),
      title: t,
      meta: str(pages.len()) + "p",
      dest: lbl-section-item-page(sec.slug, c, 1),
      accent: false,
    )
  })

  let prev-l = if page-num > 1 { lbl-section-toc(sec.slug, page-num: page-num - 1) } else { none }
  let next-l = if page-num < total-index-pages { lbl-section-toc(sec.slug, page-num: page-num + 1) } else { none }
  let total-p = copies * pages.len()

  render-toc-shell(
    prof,
    cfg,
    page-id: lbl-section-toc(sec.slug, page-num: page-num),
    kicker: "Section · Table of Contents",
    title: sec.title,
    subtitle: str(copies) + " COPIES · " + str(pages.len()) + " PAGES EACH (" + str(total-p) + " TOTAL)",
    variant: variant,
    items: items,
    page-num: page-num,
    total-index-pages: total-index-pages,
    prev-toc-lbl: prev-l,
    next-toc-lbl: next-l,
    active-section: sec.slug,
    crumbs: ((str(year), lbl-year(year)), (sec.title, lbl-section-toc(sec.slug))),
    right-counter: str(total-p) + " pages",
    available: available,
  )
}

// ---------- OTHERS (<...>) TOC PAGE ----------
#let others-toc-page(prof, cfg, page-num: 1, total-index-pages: 1, variant-override: none, available: none) = {
  let year = cfg.year
  let info = compute-header-sections(cfg)
  let nav-cfg = cfg.at("sections_nav", default: (:))
  let variant = if variant-override != none { variant-override } else { nav-cfg.at("others_toc_variant", default: "compact-24") }

  let items = info.others.enumerate().map(((idx, sec)) => {
    let p-per = section-expanded-pages(sec).len()
    let copies = calc.max(1, sec.at("copies", default: 1))
    (
      badge: pad2(idx + 1),
      title: sec.title,
      meta: str(copies) + "×" + str(p-per) + "p",
      dest: lbl-section-toc(sec.slug),
      accent: true,
    )
  })

  let prev-l = if page-num > 1 { lbl-sections-others(page-num: page-num - 1) } else { none }
  let next-l = if page-num < total-index-pages { lbl-sections-others(page-num: page-num + 1) } else { none }

  render-toc-shell(
    prof,
    cfg,
    page-id: lbl-sections-others(page-num: page-num),
    kicker: "Sections Directory",
    title: "More Sections",
    subtitle: str(info.others.len()) + " SECTIONS",
    variant: variant,
    items: items,
    page-num: page-num,
    total-index-pages: total-index-pages,
    prev-toc-lbl: prev-l,
    next-toc-lbl: next-l,
    active-section: "__others__",
    crumbs: ((str(year), lbl-year(year)), ("More Sections", lbl-sections-others())),
    right-counter: str(info.others.len()) + " sections",
    available: available,
  )
}

// ---------- COMPOSABLE SECTION ITEM PAGE ----------
#let section-item-page(prof, cfg, sec, copy-idx, page-idx, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-bot = p-pt(prof.zones_pt.body_bottom)
  let year = cfg.year

  let pages = section-expanded-pages(sec)
  let page-count = pages.len()
  let copies = calc.max(1, sec.at("copies", default: 1))
  let short-raw = sec.at("short_label", default: "").trim()
  let sec-header-name = if short-raw != "" { short-raw } else { sec.title }
  let titles = sec.at("titles", default: ())
  let custom-title = if copy-idx - 1 < titles.len() { str(titles.at(copy-idx - 1)).trim() } else { "" }
  let page-title = if custom-title != "" {
    custom-title
  } else if copies > 1 {
    sec-header-name + " · " + pad2(copy-idx)
  } else {
    sec-header-name
  }

  let tpl = pages.at(page-idx - 1)
  let tpl-m = template-meta(tpl)
  let tpl-sub = if tpl-m != none { tpl-m.title } else { upper(tpl) }
  let id = lbl-section-item-page(sec.slug, copy-idx, page-idx)
  let prev-l = if page-idx > 1 { lbl-section-item-page(sec.slug, copy-idx, page-idx - 1) } else { none }
  let next-l = if page-idx < page-count { lbl-section-item-page(sec.slug, copy-idx, page-idx + 1) } else { none }
  let toc-l = lbl-section-toc(sec.slug)

  page-anchor(id)
  top-nav(
    prof,
    year: year,
    active: "section",
    active-week-lbl: lbl-week(year, 1),
    active-week-num: 1,
    nav-tabs: header-nav-tabs(cfg, active-section: sec.slug),
    available: available,
  )

  // Compact header (y = 47 .. 92 pt) — uses section short_label when configured
  place(top + left, dx: ml, dy: 47pt, section-label(prof, sec-header-name + " · " + tpl-sub))
  place(top + left, dx: ml, dy: 60pt,
    sans(prof, size: 16pt, weight: "medium", color: "ink")[#page-title]
  )

  // Right header: back to Section TOC + Prev/Next arrows (>= 20 pt tall tap targets)
  place(top + right, dx: -mr, dy: 60pt,
    stack(dir: ltr, spacing: 5pt,
      safe-link(toc-l, available,
        box(
          height: 20pt,
          inset: (x: 7pt),
          radius: 4.5pt,
          stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"),
          align(center + horizon, mono(prof, size: 6.4pt, weight: "bold", color: "ink")[‹ #sec-header-name])
        )
      ),
      if prev-l != none {
        safe-link(prev-l, available,
          box(
            width: 22pt,
            height: 20pt,
            radius: 4.5pt,
            stroke: p-pt(prof.strokes_pt.hairline) + p-col(prof, "line"),
            align(center + horizon, mono(prof, size: 7pt, color: "mid")[‹])
          )
        )
      },
      if next-l != none {
        safe-link(next-l, available,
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

  // Body canvas (y = 102 .. 564 pt)
  let ctop = canvas-top + 10pt
  let ch = body-bot - ctop

  if tpl == "dotted" {
    place(top + left, dx: ml, dy: ctop, dot-grid-box(prof, body-w, ch))
  } else if tpl == "lined" {
    let step = 21pt
    let y = ctop + step
    while y <= body-bot - 4pt {
      hrule(prof, ml, pw - mr, y, color: "faint", width: p-pt(prof.strokes_pt.hairline))
      y += step
    }
  } else if tpl == "blank" {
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
  } else if crafted-alt-meta("notes", tpl) != none {
    render-crafted-alternative(
      "notes",
      tpl,
      prof,
      cfg,
      (
        kind: "section",
        title: page-title,
        kicker: sec-header-name,
        year: year,
        ml: ml,
        mr: mr,
        pw: pw,
        ph: p-pt(prof.page.height_pt),
        body_top: ctop,
        body_bot: body-bot,
        body_w: body-w,
        body_h: ch,
        available: available,
      ),
    )
  } else if template-meta(tpl) != none {
    render-template-body(
      prof,
      (pw: pw, ph: p-pt(prof.page.height_pt), ml: ml, mr: mr, w: body-w, top: ctop, bot: body-bot, h: ch),
      tpl,
    )
  } else {
    place(top + left, dx: ml, dy: ctop, dot-grid-box(prof, body-w, ch))
  }

  page-footer(
    prof,
    (
      (str(year), lbl-year(year)),
      (sec-header-name, toc-l),
      (page-title, lbl-section-item-page(sec.slug, copy-idx, 1)),
    ),
    str(page-idx) + " / " + str(page-count),
    available: available,
  )
}
