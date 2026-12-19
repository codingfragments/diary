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
#let lbl-crafted-page(slug) = "crafted-" + slug
#let lbl-crafted-quarter(slug, year, q) = "crafted-" + slug + "-" + str(year) + "-Q" + str(q)
#let lbl-crafted-month(slug, year, month) = "crafted-" + slug + "-" + str(year) + "-" + pad2(month)
#let lbl-crafted-week(slug, iso-year, iso-week) = "crafted-" + slug + "-" + str(iso-year) + "-W" + pad2(iso-week)

#let templates-index-page-count(total) = {
  if total <= 30 { 1 } else { calc.ceil(total / 24) }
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
