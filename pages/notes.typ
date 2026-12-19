// Notes index and reusable Notes page templates (dotted, lined, blank).
// Used both for per-project/area linked notes and the 30-page back-of-book notes pool.

#import "../lib/calendar.typ": pad2
#import "../lib/nav.typ": (
  lbl-year, lbl-week, lbl-notes-index, lbl-notes-pool, lbl-custom, page-anchor, safe-link,
)
#import "../lib/adaptive.typ": (
  lbl-crafted-page, lbl-notes-index-page, lbl-note-section-page, notes-toc-page-count,
)
#import "../lib/components.typ": (
  p-pt, p-col, sans, mono, hrule, section-label, top-nav, page-footer, dot-grid-box,
)
#import "../crafted/registry.typ": (
  crafted-alt-meta, crafted-pages-enabled, render-crafted-alternative,
)
#import "templates.typ": template-meta, render-template-body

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

// Expand a single note_section's `pages` sequence by each entry's `copies`.
#let note-section-expanded-pages(sec) = {
  let out = ()
  for p in sec.at("pages", default: ()) {
    let tpl = p.at("template", default: "dotted")
    let cnt = calc.max(1, p.at("copies", default: 1))
    for _ in range(cnt) {
      out.push(tpl)
    }
  }
  out
}

// Ordered list of enabled composable note_sections from options.note_sections.
#let enabled-note-sections(cfg) = {
  let opts = cfg.at("options", default: (:))
  opts.at("note_sections", default: ()).filter(s => s.at("enabled", default: true) and s.at("copies", default: 1) > 0 and s.at("pages", default: ()).len() > 0)
}

// Ordered list of every Note Section copy (1 entry per copy, for the Notes Index TOC).
#let note-section-copy-slots(cfg) = {
  let out = ()
  for sec in enabled-note-sections(cfg) {
    let pages = note-section-expanded-pages(sec)
    if pages.len() == 0 { continue }
    let copies = calc.max(1, sec.at("copies", default: 1))
    for c in range(1, copies + 1) {
      out.push((
        slug: sec.slug,
        title: sec.title,
        copy_num: c,
        total_copies: copies,
        page_count: pages.len(),
        pages: pages,
        dest: lbl-note-section-page(sec.slug, c, 1),
      ))
    }
  }
  out
}

// ---------- NOTES POOL & SECTIONS INDEX (TOC) PAGE ----------
#let notes-index-page(prof, cfg, page-num: 1, total-index-pages: 1, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)

  let year = cfg.year
  let opts = cfg.at("options", default: (:))
  let inc = opts.at("include", default: (:))
  let inc-pool = inc.at("notes_pool", default: true)
  let pool = if inc-pool { notes-pool-slots(cfg) } else { () }
  let np = cfg.at("notes_pool", default: (:))
  let sec-copies = note-section-copy-slots(cfg)
  let pid = lbl-notes-index-page(page-num)

  page-anchor(pid)
  top-nav(
    prof,
    year: year,
    active: "notes",
    active-week-lbl: lbl-week(year, 1),
    active-week-num: 1,
    available: available,
  )

  // Header
  place(top + left, dx: ml, dy: 47pt,
    if sec-copies.len() > 0 { section-label(prof, "Table of Contents") } else { section-label(prof, "Index") }
  )
  place(top + left, dx: ml - 2pt, dy: 62pt,
    sans(prof, size: 32pt, weight: "light", color: "ink")[Notes]
  )
  let sub-text = if sec-copies.len() > 0 {
    let total-sec-pages = sec-copies.fold(0, (acc, s) => acc + s.page_count)
    let page-tag = if total-index-pages > 1 { " · PAGE " + str(page-num) + "/" + str(total-index-pages) } else { "" }
    let pool-part = if pool.len() > 0 { str(pool.len()) + " POOL · " } else { "" }
    pool-part + str(sec-copies.len()) + " SECTIONS (" + str(total-sec-pages) + " PAGES)" + page-tag
  } else {
    str(pool.len()) + " POOL PAGES · " + str(np.at("dotted", default: 0)) + " DOTTED · " + str(np.at("lined", default: 0)) + " LINED · " + str(np.at("blank", default: 0)) + " BLANK"
  }
  place(top + left, dx: ml, dy: 105pt,
    mono(prof, size: 6.8pt, color: "mid")[#sub-text]
  )

  // Prev / Next pagination pills when Notes Index TOC spans multiple pages (>= 20 pt tall)
  if total-index-pages > 1 {
    let prev-idx = if page-num > 1 { lbl-notes-index-page(page-num - 1) } else { none }
    let next-idx = if page-num < total-index-pages { lbl-notes-index-page(page-num + 1) } else { none }
    place(top + right, dx: -mr, dy: 103pt,
      stack(dir: ltr, spacing: 5pt,
        if prev-idx != none {
          safe-link(prev-idx, available,
            box(height: 20pt, inset: (x: 7pt), radius: 4.5pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"),
              align(center + horizon, mono(prof, size: 6.2pt, weight: "bold", color: "ink")[‹ Prev]))
          )
        },
        if next-idx != none {
          safe-link(next-idx, available,
            box(height: 20pt, inset: (x: 7pt), radius: 4.5pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"),
              align(center + horizon, mono(prof, size: 6.2pt, weight: "bold", color: "ink")[Next ›]))
          )
        },
      )
    )
  }

  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  let custom-pages = opts.at("custom_pages", default: ()).filter(c => c.at("enabled", default: true))
  let crafted-diary = crafted-pages-enabled(cfg, cadence: "diary")
  let extra-links = ()
  for item in crafted-diary {
    extra-links.push((item.title, lbl-crafted-page(item.slug), true))
  }
  for cp in custom-pages {
    extra-links.push((cp.title, lbl-custom(cp.slug), false))
  }

  // Show Custom & Crafted Diary band on the last TOC page (or page 1 when single page)
  let show-extra-band = extra-links.len() > 0 and page-num == total-index-pages
  let extra-band-h = if show-extra-band {
    let erows = calc.min(3, calc.ceil(extra-links.len() / 3))
    24pt + erows * 26pt
  } else { 0pt }
  let pool-bot = body-bot - extra-band-h

  if sec-copies.len() == 0 {
    // Legacy pure Notes Pool layout (exact 1:1 preservation when zero note_sections exist)
    let max-rows-2col = calc.max(1, calc.floor((pool-bot - body-top) / 20pt))
    let ncols = if pool.len() > max-rows-2col * 2 or pool.len() > 34 { 3 } else { 2 }
    let gap = if ncols == 3 { 10pt } else { 16pt }
    let col-w = (body-w - (ncols - 1) * gap) / ncols
    let per-col = calc.max(1, calc.ceil(pool.len() / ncols))
    let row-h = calc.max(20pt, calc.min(28pt, (pool-bot - body-top) / per-col))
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
  } else {
    // Unified paginated Notes TOC: Pool rows + per-copy Note Section rows with writable title lines
    let entries = ()
    for item in pool {
      entries.push((kind: "pool", badge: pad2(item.num), tag: item.tag, title: "", dest: lbl-notes-pool(item.num)))
    }
    for sc in sec-copies {
      let lbl = sc.title + " · " + str(sc.page_count) + "p"
      entries.push((kind: "section", badge: pad2(sc.copy_num), tag: str(sc.page_count) + "P", title: lbl, dest: sc.dest))
    }

    let per-page = 26
    let start-i = (page-num - 1) * per-page
    let end-i = calc.min(entries.len(), start-i + per-page)
    let slice = if start-i < end-i { entries.slice(start-i, end-i) } else { () }

    let ncols = 2
    let gap = 16pt
    let col-w = (body-w - gap) / ncols
    let per-col = calc.max(1, calc.min(13, calc.ceil(slice.len() / ncols)))
    let row-h = calc.max(22pt, calc.min(31pt, (pool-bot - body-top) / per-col))
    let box-h = calc.max(20pt, row-h - 5pt)

    for (idx, ent) in slice.enumerate() {
      let col = calc.quo(idx, per-col)
      let r = calc.rem(idx, per-col)
      if col >= ncols { continue }
      let cx = ml + col * (col-w + gap)
      let ry = body-top + r * row-h

      if ent.kind == "pool" {
        place(top + left, dx: cx, dy: ry,
          stack(dir: ltr, spacing: 5pt,
            safe-link(ent.dest, available,
              box(
                width: 24pt,
                height: box-h,
                radius: 4pt,
                stroke: p-pt(prof.strokes_pt.hairline) + p-col(prof, "line"),
                align(center + horizon, mono(prof, size: 6.8pt, weight: "bold", color: "ink")[#ent.badge])
              )
            ),
            box(width: 20pt, height: box-h, align(left + horizon,
              mono(prof, size: 5.5pt, color: "line")[#ent.tag]
            )),
          )
        )
        hrule(prof, cx + 50pt, cx + col-w, ry + box-h - 2pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
      } else {
        // Section copy TOC row: accent-bordered tappable badge + section title + generous hand-writable line
        place(top + left, dx: cx, dy: ry,
          safe-link(ent.dest, available,
            box(
              width: 24pt,
              height: box-h,
              radius: 4pt,
              stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "accent"),
              align(center + horizon, mono(prof, size: 6.8pt, weight: "bold", color: "accent")[#ent.badge])
            )
          )
        )
        place(top + left, dx: cx + 30pt, dy: ry - 1pt,
          box(width: col-w - 30pt, height: 11pt, clip: true, align(left + top,
            mono(prof, size: 5.5pt, weight: "bold", color: "mid")[#upper(ent.title)]
          ))
        )
        hrule(prof, cx + 30pt, cx + col-w, ry + box-h - 2pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
      }
    }
  }

  // Dedicated Custom & Crafted Diary Pages band when any exist
  if show-extra-band {
    let band-y = pool-bot + 6pt
    hrule(prof, ml, pw - mr, band-y, color: "line", width: p-pt(prof.strokes_pt.rule))
    place(top + left, dx: ml, dy: band-y + 6pt, section-label(prof, "Custom & Crafted Diary Pages"))
    place(top + left, dx: ml, dy: band-y + 20pt,
      box(width: body-w, height: body-bot - (band-y + 20pt), clip: true,
        extra-links.map(((lbl, dest, is-acc)) =>
          box(inset: (right: 4pt, bottom: 4pt),
            safe-link(dest, available,
              box(
                height: 21pt,
                inset: (x: 7pt),
                radius: 4.5pt,
                stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, if is-acc { "accent" } else { "line" }),
                align(center + horizon, mono(prof, size: 6.2pt, weight: "bold", color: if is-acc { "accent" } else { "ink" })[#lbl])
              )
            )
          )
        ).join()
      )
    )
  }

  let total-notes-pages = pool.len() + sec-copies.fold(0, (acc, s) => acc + s.page_count)
  page-footer(
    prof,
    ((str(year), lbl-year(year)), ("Notes", lbl-notes-index())),
    str(total-notes-pages) + " pages",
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
  } else if style != "blank" and crafted-alt-meta("notes", style) != none {
    render-crafted-alternative(
      "notes",
      style,
      prof,
      cfg,
      (
        kind: "notes",
        title: title,
        kicker: kicker,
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
  } else if style != "blank" and template-meta(style) != none {
    render-template-body(
      prof,
      (pw: pw, ph: p-pt(prof.page.height_pt), ml: ml, mr: mr, w: body-w, top: ctop, bot: body-bot, h: ch),
      style,
    )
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
