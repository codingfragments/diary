// Adaptive navigation, crafted-page label helpers, and pill-bar overflow layout.
// Kept in its own dedicated module so upgrades remain 100% compatible even when a user
// has older private template overrides of lib/components.typ or lib/nav.typ in ~/.local/cf-diary/templates/.

#import "calendar.typ": pad2
#import "nav.typ": safe-link
#import "components.typ": p-pt, p-col, mono

// ---------- ADAPTIVE & CRAFTED SEMANTIC LABELS ----------
#let lbl-hub() = "hub"
#let lbl-templates-index-page(n) = if n <= 1 { "templates" } else { "templates-" + str(n) }
#let lbl-notes-index-page(n) = if n <= 1 { "notes-index" } else { "notes-index-" + str(n) }
#let lbl-note-section-page(slug, copy-idx, page-idx) = "notes-sec-" + slug + "-" + pad2(copy-idx) + "-p" + pad2(page-idx)
#let lbl-section-toc(slug, page-num: 1) = if page-num <= 1 { "sec-" + slug } else { "sec-" + slug + "-toc-" + str(page-num) }
#let lbl-section-item-page(slug, copy-idx, page-idx) = "sec-" + slug + "-" + pad2(copy-idx) + "-p" + pad2(page-idx)
#let lbl-sections-others(page-num: 1) = if page-num <= 1 { "sections-others" } else { "sections-others-" + str(page-num) }
#let lbl-crafted-page(slug) = "crafted-" + slug
#let lbl-crafted-quarter(slug, year, q) = "crafted-" + slug + "-" + str(year) + "-Q" + str(q)
#let lbl-crafted-month(slug, year, month) = "crafted-" + slug + "-" + str(year) + "-" + pad2(month)
#let lbl-crafted-week(slug, iso-year, iso-week) = "crafted-" + slug + "-" + str(iso-year) + "-W" + pad2(iso-week)

#let templates-index-page-count(total) = {
  if total <= 30 { 1 } else { calc.ceil(total / 24) }
}

#let section-toc-capacity(variant) = {
  if variant == "notes-12" or variant == "brainstorm-shortlist" { 12 } else { 24 }
}

#let section-toc-page-count(item-count, variant: "compact-24") = {
  let cap = section-toc-capacity(variant)
  calc.max(1, calc.ceil(calc.max(1, item-count) / cap))
}

// Expand a unified section's `pages` sequence by each entry's `copies`.
#let section-expanded-pages(sec) = {
  let out = ()
  for p in sec.at("pages", default: ()) {
    let tpl = p.at("template", default: "paper-dotted")
    let cnt = calc.max(1, p.at("copies", default: 1))
    for _ in range(cnt) {
      out.push(tpl)
    }
  }
  out
}

#let enabled-sections(cfg) = {
  cfg.at("sections", default: ()).filter(s =>
    s.at("enabled", default: true) and
    s.at("copies", default: 1) > 0 and
    s.at("pages", default: ()).len() > 0
  )
}

// Safely slice first `n` Unicode characters of a string in Typst.
#let str-prefix(s, n) = {
  let chars = s.clusters()
  if chars.len() <= n { s } else { chars.slice(0, n).join() }
}

#let nav-tab-est-w(label-str) = {
  calc.max(20.5pt, label-str.clusters().len() * 4.5pt + 9.5pt)
}

// Compute reactive top-nav section tabs + Others (<...>) overflow partition within the 137.8 pt budget
// (375.8 pt total - 238 pt Year+Months). Fits up to 6 tabs (or 5 + <...>) at >= 20 pt tap targets.
#let compute-header-sections(cfg) = {
  let secs = enabled-sections(cfg)
  let nav-cfg = cfg.at("sections_nav", default: (:))
  let overflow-lbl-raw = nav-cfg.at("overflow_label", default: "...").trim()
  let overflow-lbl = if overflow-lbl-raw == "" { "..." } else { str-prefix(overflow-lbl-raw, 4) }

  let pinned-all = secs.filter(s => s.at("show_in_header", default: true))
  let unpinned = secs.filter(s => not s.at("show_in_header", default: true))

  let has-overflow = unpinned.len() > 0 or pinned-all.len() > 6
  let max-pinned = if has-overflow { 5 } else { 6 }
  let shown-secs = if pinned-all.len() > max-pinned { pinned-all.slice(0, max-pinned) } else { pinned-all }
  let spilled = if pinned-all.len() > max-pinned { pinned-all.slice(max-pinned) } else { () }
  let others = spilled + unpinned

  // Build candidate tab lists across 3 progressive label-shortening tiers (full -> 3-char -> 1-char)
  let budget = 137.8pt
  let build-tier(mode) = {
    let list = ()
    for s in shown-secs {
      let custom = s.at("short_label", default: "").trim()
      let base = if custom != "" { custom } else { s.title.trim() }
      let txt = if mode == "full" {
        base
      } else if mode == "short3" {
        if custom != "" and custom.clusters().len() <= 3 { custom } else { str-prefix(base, 3) }
      } else {
        str-prefix(base, 1)
      }
      let w = if mode == "short1" { 20.5pt } else { nav-tab-est-w(txt) }
      list.push((slug: s.slug, text: txt, w: w, dest: lbl-section-toc(s.slug), is_others: false))
    }
    if others.len() > 0 {
      let o-txt = if mode == "short1" { str-prefix(overflow-lbl, 3) } else { overflow-lbl }
      let o-w = if mode == "short1" { 20.5pt } else { nav-tab-est-w(o-txt) }
      list.push((slug: "__others__", text: o-txt, w: o-w, dest: lbl-sections-others(), is_others: true))
    }
    list
  }

  let sum-w(list) = list.fold(0pt, (acc, it) => acc + it.w)
  let t-full = build-tier("full")
  let chosen = if sum-w(t-full) <= budget {
    t-full
  } else {
    let t3 = build-tier("short3")
    if sum-w(t3) <= budget { t3 } else { build-tier("short1") }
  }

  (
    tabs: chosen,
    shown: shown-secs,
    others: others,
    overflow_label: overflow-lbl,
    others_slugs: others.map(s => s.slug),
  )
}

// Convert computed header sections into top-nav `nav-tabs` tuples with active highlighting.
#let header-nav-tabs(cfg, active-section: none) = {
  let secs = enabled-sections(cfg)
  if secs.len() == 0 { return () }
  let info = compute-header-sections(cfg)
  let in-others = active-section == "__others__" or (active-section != none and active-section in info.others_slugs)
  info.tabs.map(t => (
    text: t.text,
    w: t.w,
    dest: t.dest,
    on: if t.is_others { in-others } else { active-section == t.slug },
  ))
}

// Notes Index TOC page count:
// - When zero note_sections exist, stays 1 page (exact legacy Notes Pool layout up to 54 pool pages).
// - When note_sections exist, renders 26 rows per page (2 cols x 13 rows, >= 22 pt tall) and auto-paginates.
#let notes-toc-page-count(pool-len, section-copies-len) = {
  if section-copies-len <= 0 {
    if pool-len > 0 { 1 } else { 0 }
  } else {
    let total = pool-len + section-copies-len
    calc.max(1, calc.ceil(total / 26))
  }
}

// ---------- ADAPTIVE HEADER PILL BAR ----------
// Estimate rendered width of a mono nav pill so adaptive bars never collide with titles or shrink below 20 pt.
#let pill-est-width(lbl, font-size: 6.2pt, inset-x: 6pt) = {
  calc.max(20pt, lbl.len() * font-size * 0.64 + inset-x * 2 + 2pt)
}

// Split an ordered list of (label, dest) pills into those fitting within `max-w` and an overflow count.
#let pills-fit-split(pills, max-w, font-size: 6.2pt, inset-x: 6pt, spacing: 4pt, hub-label: "+0 Hub") = {
  if pills.len() == 0 {
    return (shown: (), overflow: 0)
  }
  let total = 0pt
  for (i, pair) in pills.enumerate() {
    if i > 0 { total += spacing }
    total += pill-est-width(pair.at(0), font-size: font-size, inset-x: inset-x)
  }
  if total <= max-w {
    return (shown: pills, overflow: 0)
  }
  let hub-w = pill-est-width(hub-label, font-size: font-size, inset-x: inset-x)
  let budget = max-w - hub-w - spacing
  let shown = ()
  let used = 0pt
  for pair in pills {
    let pw = pill-est-width(pair.at(0), font-size: font-size, inset-x: inset-x)
    let next-used = if shown.len() == 0 { pw } else { used + spacing + pw }
    if next-used <= budget {
      shown.push(pair)
      used = next-used
    } else {
      break
    }
  }
  (shown: shown, overflow: pills.len() - shown.len())
}

// Adaptive right-aligned (or left-aligned) header pill bar that guarantees >= 20 pt tap targets
// and automatically spills excess items into a `+N Hub` pill linking to `hub-dest`.
#let adaptive-pill-bar(
  prof,
  pills,
  y: 103pt,
  dx: -24pt,
  align-right: true,
  max-w: 240pt,
  font-size: 6.2pt,
  inset-x: 6pt,
  spacing: 4pt,
  hub-dest: none,
  hub-prefix: "Hub",
  available: none,
) = {
  if pills.len() == 0 { return none }
  let split = pills-fit-split(
    pills,
    max-w,
    font-size: font-size,
    inset-x: inset-x,
    spacing: spacing,
    hub-label: "+" + str(pills.len()) + " " + hub-prefix,
  )
  let rendered = split.shown.map(((lbl, dest)) =>
    safe-link(dest, available,
      box(
        height: 20pt,
        inset: (x: inset-x),
        radius: 4.5pt,
        stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"),
        align(center + horizon, mono(prof, size: font-size, weight: "bold", color: "ink")[#lbl])
      )
    )
  )
  if split.overflow > 0 and hub-dest != none {
    let hub-lbl = "+" + str(split.overflow) + " " + hub-prefix
    rendered.push(
      safe-link(hub-dest, available,
        box(
          height: 20pt,
          inset: (x: inset-x),
          radius: 4.5pt,
          stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "accent"),
          align(center + horizon, mono(prof, size: font-size, weight: "bold", color: "accent")[#hub-lbl])
        )
      )
    )
  }
  place(
    if align-right { top + right } else { top + left },
    dx: dx,
    dy: y,
    stack(dir: ltr, spacing: spacing, ..rendered),
  )
}
