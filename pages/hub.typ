// Adaptive Directory Hub page and Crafted Page Host chrome.
// Emitted only when header pill bars overflow or crafted pages are enabled,
// keeping default 2027 manifests 100% identical to manifest.frozen.json.

#import "../lib/calendar.typ": MONTH_NAMES, MONTH_SHORT, pad2
#import "../lib/nav.typ": (
  lbl-year, lbl-month, lbl-week, lbl-quarter, lbl-custom,
  lbl-year-goals, lbl-reading-log, lbl-tv-log,
  lbl-projects, lbl-areas, lbl-notes-index, lbl-templates-index,
  page-anchor, safe-link,
)
#import "../lib/adaptive.typ": (
  lbl-hub, lbl-section-toc, lbl-sections-others,
  enabled-sections, compute-header-sections, header-nav-tabs,
  lbl-crafted-page, lbl-crafted-quarter, lbl-crafted-month, lbl-crafted-week,
)
#import "../lib/components.typ": (
  p-pt, p-col, sans, mono, hrule, section-label, top-nav, page-footer,
)
#import "../crafted/registry.typ": (
  CRAFTED_PAGES, crafted-pages-enabled, render-crafted-page,
)

#let hub-chip(prof, text-lbl, dest, accent: false, available: none) = {
  safe-link(dest, available,
    box(
      height: 21pt,
      inset: (x: 7pt),
      radius: 4.5pt,
      stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, if accent { "accent" } else { "line" }),
      align(center + horizon, mono(prof, size: 6.2pt, weight: "bold", color: if accent { "accent" } else { "ink" })[#text-lbl])
    )
  )
}

// ---------- ADAPTIVE DIRECTORY HUB PAGE ----------
#let hub-page(prof, cfg, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)
  let year = cfg.year
  let opts = cfg.at("options", default: (:))
  let inc = opts.at("include", default: (:))
  let custom-pages = opts.at("custom_pages", default: ()).filter(c => c.at("enabled", default: true))
  let enabled-tpls = opts.at("enabled_templates", default: ())

  let c-yearly = crafted-pages-enabled(cfg, cadence: "yearly")
  let c-diary = crafted-pages-enabled(cfg, cadence: "diary")
  let c-quarterly = crafted-pages-enabled(cfg, cadence: "quarterly")
  let c-monthly = crafted-pages-enabled(cfg, cadence: "monthly")
  let c-weekly = crafted-pages-enabled(cfg, cadence: "weekly")

  page-anchor(lbl-hub())
  top-nav(
    prof,
    year: year,
    active: "year",
    active-week-lbl: lbl-week(year, 1),
    active-week-num: 1,
    nav-tabs: header-nav-tabs(cfg),
    available: available,
  )

  place(top + left, dx: ml, dy: 47pt, section-label(prof, "Adaptive Navigation"))
  place(top + left, dx: ml - 2pt, dy: 62pt,
    sans(prof, size: 30pt, weight: "light", color: "ink")[Index Hub]
  )
  place(top + left, dx: ml, dy: 105pt,
    mono(prof, size: 6.6pt, color: "mid")[ALL SECTIONS · EXTRA & CRAFTED PAGES]
  )
  place(top + right, dx: -mr, dy: 103pt,
    hub-chip(prof, "‹ " + str(year) + " Year", lbl-year(year), available: available)
  )
  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))

  // Build categorized flow blocks cleanly inside [body-top .. body-bot]
  let blocks = ()

  // 1. Core & Yearly sections
  let core-items = ()
  if inc.at("year_goals", default: true) { core-items.push(("Annual Goals", lbl-year-goals(year), false)) }
  if inc.at("reading_log", default: true) { core-items.push(("Reading Log", lbl-reading-log(year), false)) }
  if inc.at("tv_log", default: true) { core-items.push(("TV & Film", lbl-tv-log(year), false)) }
  for sec in enabled-sections(cfg) {
    core-items.push((sec.title, lbl-section-toc(sec.slug), false))
  }
  if compute-header-sections(cfg).others.len() > 0 {
    core-items.push(("More Sections", lbl-sections-others(), false))
  }
  if enabled-tpls.len() > 0 { core-items.push(("Templates (" + str(enabled-tpls.len()) + ")", lbl-templates-index(), false)) }
  for item in c-yearly {
    core-items.push((item.title, lbl-crafted-page(item.slug), true))
  }
  if core-items.len() > 0 {
    blocks.push((heading: "Core & Sections", chips: core-items))
  }

  // 2. Crafted Diary standalone pages
  let diary-items = ()
  for item in c-diary {
    diary-items.push((item.title, lbl-crafted-page(item.slug), true))
  }
  if diary-items.len() > 0 {
    blocks.push((heading: "Crafted Diary Pages", chips: diary-items))
  }

  // 3. Quarterly crafted companions
  for item in c-quarterly {
    let q-chips = range(1, 5).map(q => (item.pill_label + " Q" + str(q), lbl-crafted-quarter(item.slug, year, q), true))
    blocks.push((heading: item.title + " (Quarterly)", chips: q-chips))
  }

  // 4. Monthly crafted companions
  for item in c-monthly {
    let m-chips = range(1, 13).map(m => (MONTH_SHORT.at(m - 1), lbl-crafted-month(item.slug, year, m), true))
    blocks.push((heading: item.title + " (Monthly)", chips: m-chips))
  }

  // 5. Weekly crafted companions (quick jumps to start of each quarter)
  for item in c-weekly {
    let w-chips = (
      ("W01", lbl-crafted-week(item.slug, year, 1), true),
      ("W14 (Q2)", lbl-crafted-week(item.slug, year, 14), true),
      ("W27 (Q3)", lbl-crafted-week(item.slug, year, 27), true),
      ("W40 (Q4)", lbl-crafted-week(item.slug, year, 40), true),
    )
    blocks.push((heading: item.title + " (Weekly Companions)", chips: w-chips))
  }

  place(top + left, dx: ml, dy: body-top,
    box(width: body-w, height: body-bot - body-top, clip: true,
      stack(spacing: 13pt,
        ..blocks.map(blk => {
          stack(spacing: 6pt,
            section-label(prof, blk.heading),
            block(width: body-w,
              blk.chips.map(((lbl, dest, is-acc)) =>
                box(inset: (right: 4pt, bottom: 4pt), hub-chip(prof, lbl, dest, accent: is-acc, available: available))
              ).join()
            )
          )
        })
      )
    )
  )

  page-footer(
    prof,
    ((str(year), lbl-year(year)), ("Index Hub", lbl-hub())),
    "Directory",
    available: available,
  )
}

// ---------- CRAFTED PAGE HOST CHROME ----------
// Renders guaranteed safe-zone top-nav, header with reciprocal back/prev/next links,
// footer, and passes safe body bounds to the LLM-authored render(prof, cfg, ctx) function.
#let crafted-host-page(
  prof,
  cfg,
  meta,
  page-id,
  kicker: "Crafted",
  title: none,
  subtitle: "",
  back-label: none,
  back-title: "Year",
  prev-lbl: none,
  next-lbl: none,
  crumbs: (),
  right-counter: "",
  active-nav: "year",
  active-month: none,
  active-week-lbl: none,
  active-week-num: none,
  ctx-extra: (:),
  available: none,
) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let header-bot = 96pt
  let body-top = 106pt
  let body-bot = p-pt(prof.zones_pt.body_bottom)
  let body-h = body-bot - body-top
  let year = cfg.year
  let display-title = if title != none { title } else { meta.title }

  page-anchor(page-id)
  top-nav(
    prof,
    year: year,
    active: active-nav,
    active-month: active-month,
    active-week-lbl: if active-week-lbl != none { active-week-lbl } else { lbl-week(year, 1) },
    active-week-num: if active-week-num != none { active-week-num } else { 1 },
    nav-tabs: header-nav-tabs(cfg),
    available: available,
  )

  place(top + left, dx: ml, dy: 47pt, section-label(prof, kicker))
  place(top + left, dx: ml, dy: 60pt,
    sans(prof, size: 17pt, weight: "medium", color: "ink")[#display-title]
  )
  if subtitle != "" {
    place(top + left, dx: ml, dy: 82pt,
      mono(prof, size: 6.2pt, color: "mid")[#subtitle]
    )
  }

  // Right header: back pill + prev/next navigation (>= 20 pt tall tap targets)
  place(top + right, dx: -mr, dy: 62pt,
    stack(dir: ltr, spacing: 5pt,
      if back-label != none {
        safe-link(back-label, available,
          box(
            height: 20pt,
            inset: (x: 7pt),
            radius: 4.5pt,
            stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"),
            align(center + horizon, mono(prof, size: 6.2pt, weight: "bold", color: "ink")[‹ #back-title])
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

  hrule(prof, ml, pw - mr, header-bot, color: "ink", width: p-pt(prof.strokes_pt.heavy))

  let ctx = (
    slug: meta.slug,
    title: display-title,
    subtitle: subtitle,
    year: year,
    ml: ml,
    mr: mr,
    pw: pw,
    ph: p-pt(prof.page.height_pt),
    body_top: body-top,
    body_bot: body-bot,
    body_w: body-w,
    body_h: body-h,
    available: available,
  ) + ctx-extra

  render-crafted-page(meta.slug, prof, cfg, ctx)

  page-footer(
    prof,
    if crumbs.len() > 0 { crumbs } else { ((str(year), lbl-year(year)), (display-title, page-id)) },
    right-counter,
    available: available,
  )
}
