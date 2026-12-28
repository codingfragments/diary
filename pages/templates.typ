// Dedicated Templates Section (22 opt-in templates, ALL disabled by default):
//   13 Structured: project-overview, area-overview, meeting-notes, one-on-one,
//                  future-log, brain-dump, eisenhower, finance, mood-sleep, travel,
//                  kanban, decision-journal, home-maintenance
//    9 Simple Paper: paper-dotted, paper-lined, paper-blank, paper-hexagonal,
//                    paper-storybook, paper-storybook-dotted, paper-slides,
//                    paper-slides-dotted, paper-isometric
//
// Two render modes:
//   headerless: false -> Diary Templates section (top header nav ONLY, no footer)
//   headerless: true  -> Standalone Template Export (NO header nav, NO footer, pure full-page canvas)
//
// Landscape (SETUP.md section 7): every renderer is frame driven. `f.w > f.h`
// selects the landscape arrangement; row counts and block heights derive from
// f.h / f.bot so content never extends past the frame in ANY host (standalone,
// diary section, or section item page). Portrait paths keep their original fixed
// values byte-identically.

#import "../lib/calendar.typ": pad2
#import "../lib/nav.typ": lbl-week, lbl-templates-index, lbl-template, page-anchor, safe-link
#import "../lib/adaptive.typ": lbl-templates-index-page, templates-index-page-count, header-nav-tabs
#import "../lib/components.typ": (
  p-pt, p-mm, p-col, sans, mono, hrule, vrule, section-label, top-nav,
  lined-block, task-list-block, dot-grid-box, dot-notes-block,
)
#import "../crafted/registry.typ": CRAFTED_TEMPLATES, render-crafted-template

#let TEMPLATE_CATALOG = (
  (slug: "project-overview", title: "Project Overview", group: "Structured"),
  (slug: "area-overview", title: "Area Overview", group: "Structured"),
  (slug: "meeting-notes", title: "Meeting Notes", group: "Structured"),
  (slug: "one-on-one", title: "1:1 / Stakeholder Notes", group: "Structured"),
  (slug: "future-log", title: "Future Log (6 Months)", group: "Structured"),
  (slug: "brain-dump", title: "Brain Dump & Inbox", group: "Structured"),
  (slug: "eisenhower", title: "Eisenhower Priority Matrix", group: "Structured"),
  (slug: "finance", title: "Finance & Budget Tracker", group: "Structured"),
  (slug: "mood-sleep", title: "Mood & Sleep Tracker", group: "Structured"),
  (slug: "travel", title: "Travel & Trip Planner", group: "Structured"),
  (slug: "kanban", title: "Kanban / Sprint Board", group: "Structured"),
  (slug: "decision-journal", title: "Decision Journal", group: "Structured"),
  (slug: "home-maintenance", title: "Home Maintenance & Cleaning", group: "Structured"),
  (slug: "paper-dotted", title: "Simple Notes · Dotted (5 mm)", group: "Paper"),
  (slug: "paper-lined", title: "Simple Notes · Lined", group: "Paper"),
  (slug: "paper-blank", title: "Simple Notes · Blank", group: "Paper"),
  (slug: "paper-hexagonal", title: "Simple Notes · Hexagonal", group: "Paper"),
  (slug: "paper-storybook", title: "Simple Notes · Storybook", group: "Paper"),
  (slug: "paper-storybook-dotted", title: "Simple Notes · Storybook (Dotted)", group: "Paper"),
  (slug: "paper-slides", title: "Simple Notes · Slides / Storyboard", group: "Paper"),
  (slug: "paper-slides-dotted", title: "Simple Notes · Slides (Dotted)", group: "Paper"),
  (slug: "paper-isometric", title: "Simple Notes · Isometric", group: "Paper"),
)

#let ALL_TEMPLATES = TEMPLATE_CATALOG + CRAFTED_TEMPLATES

#let template-meta(slug) = {
  for t in ALL_TEMPLATES {
    if t.slug == slug { return t }
  }
  none
}

// Pure geometry for template pages, derived from the resolved profile so it is
// orientation independent (SETUP.md section 7):
//   - Diary section (headerless: false): top-nav ONLY, body from nav_bottom + 14 to footer_bottom - 2
//   - Standalone export (headerless: true): NO header nav, NO footer, body y = 20..ph - 20 pt, balanced margins
#let tpl-geom(prof, headerless: false) = {
  let pw = p-pt(prof.page.width_pt)
  let ph = p-pt(prof.page.height_pt)
  let ml = if headerless { 24pt } else { p-pt(prof.margins_pt.left) }
  let mr = p-pt(prof.margins_pt.right)
  let top-y = if headerless { 20pt } else { p-pt(prof.zones_pt.nav_bottom + 14) }
  let bot-y = if headerless { ph - 20pt } else { p-pt(prof.zones_pt.footer_bottom - 2) }
  (pw: pw, ph: ph, ml: ml, mr: mr, w: pw - ml - mr, top: top-y, bot: bot-y, h: bot-y - top-y)
}

#let tpl-chrome(prof, cfg, page-id, headerless: false, available: none) = {
  if page-id != none {
    page-anchor(page-id)
  }
  if not headerless {
    top-nav(
      prof,
      year: cfg.year,
      active: "templates",
      active-week-lbl: lbl-week(cfg.year, 1),
      active-week-num: 1,
      nav-tabs: header-nav-tabs(cfg),
      available: available,
    )
  }
}

// Landscape fit helpers (SETUP.md section 7 adaptive layout contract).
// lined-block places its last rule at 20 + (n-1)*spacing from the block origin;
// task-list-block's last checkbox + rule land at 23.5 + (n-1)*spacing. These
// derive the maximum count that fits a given height with a 4 pt bottom inset.
#let tpl-fit-lines(h, spacing: 19pt) = calc.max(1, 1 + calc.floor((h - 24pt) / spacing))
#let tpl-fit-tasks(h, spacing: 19pt) = calc.max(1, 1 + calc.floor((h - 27.5pt) / spacing))

// Shared Slides / Storyboard grid geometry: 2 cols x 3 rows portrait,
// 3 cols x 2 rows landscape, exact 16:9 frames in both.
#let slide-grid(f, cgap: 14pt, rgap: 12pt) = {
  let cols = if f.w > f.h { 3 } else { 2 }
  let rows = if f.w > f.h { 2 } else { 3 }
  let cw = (f.w - (cols - 1) * cgap) / cols
  let slot-h = (f.h - (rows - 1) * rgap) / rows
  (cols: cols, rows: rows, cw: cw, slot-h: slot-h, slide-h: cw * 9 / 16)
}

#let tpl-title-bar(prof, f, title, subtitle: none) = {
  place(top + left, dx: f.ml, dy: f.top,
    sans(prof, size: 15pt, weight: "medium", color: "ink")[#title]
  )
  if subtitle != none {
    place(top + right, dx: -f.mr, dy: f.top + 5pt,
      mono(prof, size: 6pt, color: "mid")[#subtitle]
    )
  }
  hrule(prof, f.ml, f.pw - f.mr, f.top + 23pt, color: "ink", width: p-pt(prof.strokes_pt.heavy))
}

// ---------- TEMPLATES SECTION INDEX (header nav ONLY, no footer) ----------
#let templates-index-page(prof, cfg, enabled-slugs, page-num: 1, total-index-pages: 1, available: none) = {
  let f = tpl-geom(prof, headerless: false)
  let pid = lbl-templates-index-page(page-num)
  tpl-chrome(prof, cfg, pid, headerless: false, available: available)
  let sub = if total-index-pages > 1 {
    str(enabled-slugs.len()) + " ENABLED · PAGE " + str(page-num) + "/" + str(total-index-pages)
  } else {
    str(enabled-slugs.len()) + " ENABLED"
  }
  tpl-title-bar(prof, f, "Templates", subtitle: sub)

  if total-index-pages > 1 {
    let prev-idx = if page-num > 1 { lbl-templates-index-page(page-num - 1) } else { none }
    let next-idx = if page-num < total-index-pages { lbl-templates-index-page(page-num + 1) } else { none }
    place(top + right, dx: -f.mr, dy: f.top - 2pt,
      stack(dir: ltr, spacing: 5pt,
        if prev-idx != none {
          safe-link(prev-idx, available,
            box(height: 20pt, inset: (x: 7pt), radius: 4.5pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"),
              align(center + horizon, mono(prof, size: 6pt, weight: "bold", color: "ink")[‹ Prev]))
          )
        },
        if next-idx != none {
          safe-link(next-idx, available,
            box(height: 20pt, inset: (x: 7pt), radius: 4.5pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"),
              align(center + horizon, mono(prof, size: 6pt, weight: "bold", color: "ink")[Next ›]))
          )
        },
      )
    )
  }

  let body-y = f.top + 32pt
  let per-page = if total-index-pages > 1 { 24 } else { enabled-slugs.len() }
  let start-i = (page-num - 1) * per-page
  let end-i = calc.min(enabled-slugs.len(), start-i + per-page)
  let slice = if start-i < end-i { enabled-slugs.slice(start-i, end-i) } else { () }

  // Adaptive columns: 2 cols up to 18 items, 3 cols for 19+ items (guarantees >= 20 pt tap height)
  let cols = if slice.len() > 18 { 3 } else { 2 }
  let gap = if cols == 3 { 8pt } else { 12pt }
  let cw = (f.w - (cols - 1) * gap) / cols
  let rows = calc.max(1, calc.ceil(slice.len() / cols))
  let rh = calc.max(24pt, calc.min(48pt, (f.bot - body-y) / rows))
  let box-h = calc.max(20pt, rh - 6pt)

  for (local-idx, slug) in slice.enumerate() {
    let global-idx = start-i + local-idx
    let meta = template-meta(slug)
    let title = if meta != none { meta.title } else { slug }
    let grp = if meta != none { meta.group } else { "Template" }
    let col = calc.rem(local-idx, cols)
    let r = calc.quo(local-idx, cols)
    let cx = f.ml + col * (cw + gap)
    let cy = body-y + r * rh

    place(top + left, dx: cx, dy: cy,
      safe-link(lbl-template(slug), available,
        box(
          width: cw,
          height: box-h,
          inset: (x: if cols == 3 { 7pt } else { 10pt }),
          radius: 5pt,
          stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"),
          align(horizon, grid(
            columns: (auto, 1fr, auto),
            column-gutter: if cols == 3 { 5pt } else { 7pt },
            align: (left + horizon, left + horizon, right + horizon),
            mono(prof, size: if cols == 3 { 6.2pt } else { 7pt }, weight: "bold", color: "accent")[#pad2(global-idx + 1)],
            sans(prof, size: if cols == 3 { 7.4pt } else { 8.5pt }, weight: "medium", color: "ink")[#title],
            mono(prof, size: if cols == 3 { 5pt } else { 5.5pt }, color: "line")[#upper(grp) ›],
          ))
        )
      )
    )
  }
}

// ---------- STRUCTURED TEMPLATES (13) ----------

#let render-meeting-notes(prof, f) = {
  let y = f.top
  // Meta fields row
  let gap = 12pt
  let cw = (f.w - gap) / 2
  lined-block(prof, f.ml, y, cw, label-text: "Date & Meeting Title", lines: 2, spacing: 19pt)
  lined-block(prof, f.ml + cw + gap, y, cw, label-text: "Attendees", lines: 2, spacing: 19pt)

  if f.w > f.h {
    // Landscape: meta row on top, then 60/40 split (discussion dots left,
    // Decisions and Action Items stacked right, counts derived from the frame)
    let mid-y = y + 66pt
    let left-w = f.w * 0.60
    let right-w = f.w - left-w - gap
    dot-notes-block(prof, f.ml, mid-y, left-w, f.bot - mid-y, label-text: "Agenda & Discussion Notes")
    let rx = f.ml + left-w + gap
    let half-h = (f.bot - mid-y - 10pt) / 2
    lined-block(prof, rx, mid-y, right-w, label-text: "Decisions Made", lines: tpl-fit-lines(half-h - 5pt, spacing: 19pt), spacing: 19pt, color: "faint")
    let act-y = mid-y + half-h + 5pt
    task-list-block(prof, rx, act-y, right-w, label-text: "Action Items (Owner · Due)", count: tpl-fit-tasks(f.bot - act-y, spacing: 18pt), spacing: 18pt)
  } else {
    let mid-y = y + 66pt
    let notes-h = (f.bot - mid-y) * 0.56
    dot-notes-block(prof, f.ml, mid-y, f.w, notes-h, label-text: "Agenda & Discussion Notes")

    let bot-y = mid-y + notes-h + 10pt
    hrule(prof, f.ml, f.pw - f.mr, bot-y - 4pt, color: "line", width: p-pt(prof.strokes_pt.rule))
    lined-block(prof, f.ml, bot-y + 2pt, cw, label-text: "Decisions Made", lines: 5, spacing: 19pt, color: "faint")
    task-list-block(prof, f.ml + cw + gap, bot-y + 2pt, cw, label-text: "Action Items (Owner · Due)", count: 6, spacing: 18pt)
  }
}

#let render-one-on-one(prof, f) = {
  let y = f.top
  let gap = 12pt
  let cw = (f.w - gap) / 2
  lined-block(prof, f.ml, y, cw, label-text: "Person & Role", lines: 1, spacing: 18pt)
  lined-block(prof, f.ml + cw + gap, y, cw, label-text: "Date", lines: 1, spacing: 18pt)

  if f.w > f.h {
    // Landscape: three columns 30/40/30. Outer columns stack topics over
    // follow-ups; the middle column is a full-height discussion canvas.
    let y2 = y + 46pt
    let inner = f.w - 2 * gap
    let c1 = inner * 0.30
    let c2 = inner * 0.40
    let c3 = inner - c1 - c2
    let x2 = f.ml + c1 + gap
    let x3 = x2 + c2 + gap
    let col-h = f.bot - y2
    let half-h = (col-h - 24pt) / 2
    lined-block(prof, f.ml, y2, c1, label-text: "Their Topics / Agenda", lines: 5, spacing: 19pt, color: "faint")
    task-list-block(prof, f.ml, y2 + half-h + 12pt, c1, label-text: "My Follow-Ups", count: tpl-fit-tasks(f.bot - (y2 + half-h + 12pt), spacing: 18pt), spacing: 18pt)
    dot-notes-block(prof, x2, y2, c2, col-h, label-text: "Discussion, Feedback & Context")
    lined-block(prof, x3, y2, c3, label-text: "My Topics / Updates", lines: 5, spacing: 19pt, color: "faint")
    task-list-block(prof, x3, y2 + half-h + 12pt, c3, label-text: "Their Follow-Ups", count: tpl-fit-tasks(f.bot - (y2 + half-h + 12pt), spacing: 18pt), spacing: 18pt)
  } else {
    let y2 = y + 46pt
    lined-block(prof, f.ml, y2, cw, label-text: "Their Topics / Agenda", lines: 5, spacing: 19pt, color: "faint")
    lined-block(prof, f.ml + cw + gap, y2, cw, label-text: "My Topics / Updates", lines: 5, spacing: 19pt, color: "faint")

    let y3 = y2 + 122pt
    let notes-h = 184pt
    dot-notes-block(prof, f.ml, y3, f.w, notes-h, label-text: "Discussion, Feedback & Context")

    let y4 = y3 + notes-h + 12pt
    task-list-block(prof, f.ml, y4, cw, label-text: "My Follow-Ups", count: 5, spacing: 18pt)
    task-list-block(prof, f.ml + cw + gap, y4, cw, label-text: "Their Follow-Ups", count: 5, spacing: 18pt)
  }
}

#let render-future-log(prof, f) = {
  tpl-title-bar(prof, f, "Future Log", subtitle: "6-MONTH HORIZON")
  let y = f.top + 32pt
  let gap = 10pt
  // Landscape: 3 columns x 2 rows (wider month cells); portrait: 2 x 3
  let cols = if f.w > f.h { 3 } else { 2 }
  let rows = calc.quo(6, cols)
  let cw = (f.w - (cols - 1) * gap) / cols
  let ch = (f.bot - y - (rows - 1) * gap) / rows
  for i in range(6) {
    let r = calc.quo(i, cols)
    let c = calc.rem(i, cols)
    let cx = f.ml + c * (cw + gap)
    let cy = y + r * (ch + gap)
    place(top + left, dx: cx, dy: cy,
      rect(width: cw, height: ch, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "faint"), fill: none)
    )
    place(top + left, dx: cx + 8pt, dy: cy + 7pt,
      mono(prof, size: 6.2pt, weight: "bold", color: "mid")[MONTH #pad2(i + 1)]
    )
    hrule(prof, cx + 8pt, cx + cw - 8pt, cy + 22pt, color: "line", width: p-pt(prof.strokes_pt.hairline))
    let ly = cy + 38pt
    while ly < cy + ch - 6pt {
      hrule(prof, cx + 8pt, cx + cw - 8pt, ly, color: "faint", width: p-pt(prof.strokes_pt.hairline))
      ly += 17pt
    }
  }
}

#let render-brain-dump(prof, f) = {
  tpl-title-bar(prof, f, "Brain Dump & Inbox", subtitle: "CAPTURE THEN TRIAGE")
  let y = f.top + 32pt
  if f.w > f.h {
    // Landscape: Free Capture (34%) left, three triage lists right,
    // task counts derived from the frame height
    let gap = 10pt
    let cap-w = f.w * 0.34
    let tri-w = (f.w - cap-w - 3 * gap) / 3
    dot-notes-block(prof, f.ml, y, cap-w, f.bot - y, label-text: "Free Capture")
    let cnt = tpl-fit-tasks(f.bot - y, spacing: 19pt)
    for (i, lbl) in ("Do Soon", "Waiting For", "Someday").enumerate() {
      task-list-block(prof, f.ml + cap-w + gap + i * (tri-w + gap), y, tri-w, label-text: lbl, count: cnt, spacing: 19pt)
    }
  } else {
    let top-h = (f.bot - y) * 0.56
    dot-notes-block(prof, f.ml, y, f.w, top-h, label-text: "Free Capture")

    let bot-y = y + top-h + 12pt
    hrule(prof, f.ml, f.pw - f.mr, bot-y - 5pt, color: "line", width: p-pt(prof.strokes_pt.rule))
    let gap = 10pt
    let cw = (f.w - 2 * gap) / 3
    task-list-block(prof, f.ml, bot-y + 2pt, cw, label-text: "Do Soon", count: 8, spacing: 19pt)
    task-list-block(prof, f.ml + cw + gap, bot-y + 2pt, cw, label-text: "Waiting For", count: 8, spacing: 19pt)
    task-list-block(prof, f.ml + 2 * (cw + gap), bot-y + 2pt, cw, label-text: "Someday", count: 8, spacing: 19pt)
  }
}

#let render-eisenhower(prof, f) = {
  tpl-title-bar(prof, f, "Eisenhower Matrix", subtitle: "URGENT VS IMPORTANT")
  let y = f.top + 32pt
  let gap = 10pt
  let cw = (f.w - gap) / 2
  let ch = (f.bot - y - gap) / 2
  let quads = (
    ("Q1 · DO NOW", "Urgent & Important"),
    ("Q2 · SCHEDULE", "Not Urgent & Important"),
    ("Q3 · DELEGATE", "Urgent & Less Important"),
    ("Q4 · ELIMINATE / LATER", "Not Urgent & Less Important"),
  )
  for (i, (title, sub)) in quads.enumerate() {
    let r = calc.quo(i, 2)
    let c = calc.rem(i, 2)
    let cx = f.ml + c * (cw + gap)
    let cy = y + r * (ch + gap)
    place(top + left, dx: cx, dy: cy,
      rect(width: cw, height: ch, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"), fill: none)
    )
    place(top + left, dx: cx + 9pt, dy: cy + 8pt, mono(prof, size: 6.4pt, weight: "bold", color: if i == 0 { "accent" } else { "ink" })[#title])
    place(top + left, dx: cx + 9pt, dy: cy + 19pt, mono(prof, size: 5.4pt, color: "mid")[#sub])
    hrule(prof, cx + 9pt, cx + cw - 9pt, cy + 29pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    let cnt = calc.floor((ch - 38pt) / 19pt)
    for k in range(cnt) {
      let ty = cy + 36pt + k * 19pt
      place(top + left, dx: cx + 10pt, dy: ty,
        rect(width: 8pt, height: 8pt, radius: 2pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"), fill: none)
      )
      hrule(prof, cx + 23pt, cx + cw - 9pt, ty + 8pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    }
  }
}

#let render-finance(prof, f) = {
  tpl-title-bar(prof, f, "Finance & Budget", subtitle: "BILLS · EXPENSES · SAVINGS")
  let y = f.top + 32pt
  if f.w > f.h {
    // Landscape: 36/64 split. Bills + Savings stacked left, expense table
    // full height right with Description absorbing the spare width and
    // row counts derived for a comfortable writing pitch.
    let gap = 14pt
    let left-w = f.w * 0.36
    let right-w = f.w - left-w - gap
    let rx = f.ml + left-w + gap
    let half-h = (f.bot - y - 12pt) / 2
    task-list-block(prof, f.ml, y, left-w, label-text: "Recurring Bills / Subscriptions", count: 6, spacing: 18pt)
    lined-block(prof, f.ml, y + half-h + 6pt, left-w, label-text: "Budget Targets & Savings", lines: 6, spacing: 18pt, color: "faint")

    let tbl-y = y
    let hdr-h = 15pt
    let c-date = 44pt
    let c-cat = 72pt
    let c-amt = 64pt
    let c-item = right-w - c-date - c-cat - c-amt
    place(top + left, dx: rx, dy: tbl-y,
      stack(dir: ltr,
        box(width: c-date, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[DATE])),
        box(width: c-item, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[DESCRIPTION])),
        box(width: c-cat, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[CATEGORY])),
        box(width: c-amt, height: hdr-h, align(right + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[AMOUNT])),
      )
    )
    hrule(prof, rx, rx + right-w, tbl-y + hdr-h, color: "line", width: p-pt(prof.strokes_pt.rule))
    let rows = calc.max(8, calc.floor((f.bot - tbl-y - hdr-h - 2pt) / 18pt))
    let list-top = tbl-y + hdr-h + 2pt
    let rh = (f.bot - list-top) / rows
    for i in range(rows) {
      let ry = list-top + i * rh
      if i < rows - 1 {
        hrule(prof, rx, rx + right-w, ry + rh, color: "faint", width: p-pt(prof.strokes_pt.hairline))
      }
    }
    vrule(prof, rx + c-date - 3pt, list-top, f.bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    vrule(prof, rx + c-date + c-item - 3pt, list-top, f.bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    vrule(prof, rx + c-date + c-item + c-cat - 3pt, list-top, f.bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))
  } else {
    let gap = 14pt
    let cw = (f.w - gap) / 2
    // Top: Recurring Bills (left) + Savings & Goals (right)
    task-list-block(prof, f.ml, y, cw, label-text: "Recurring Bills / Subscriptions", count: 6, spacing: 18pt)
    lined-block(prof, f.ml + cw + gap, y, cw, label-text: "Budget Targets & Savings", lines: 6, spacing: 18pt, color: "faint")

    // Bottom: Expense Log Table
    let tbl-y = y + 136pt
    let hdr-h = 15pt
    let c-date = 44pt
    let c-item = 160pt
    let c-cat = 72pt
    let c-amt = f.w - c-date - c-item - c-cat

    place(top + left, dx: f.ml, dy: tbl-y,
      stack(dir: ltr,
        box(width: c-date, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[DATE])),
        box(width: c-item, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[DESCRIPTION])),
        box(width: c-cat, height: hdr-h, align(left + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[CATEGORY])),
        box(width: c-amt, height: hdr-h, align(right + horizon, mono(prof, size: 5.8pt, weight: "bold", color: "mid")[AMOUNT])),
      )
    )
    hrule(prof, f.ml, f.pw - f.mr, tbl-y + hdr-h, color: "line", width: p-pt(prof.strokes_pt.rule))
    let rows = 15
    let list-top = tbl-y + hdr-h + 2pt
    let rh = (f.bot - list-top) / rows
    for i in range(rows) {
      let ry = list-top + i * rh
      if i < rows - 1 {
        hrule(prof, f.ml, f.pw - f.mr, ry + rh, color: "faint", width: p-pt(prof.strokes_pt.hairline))
      }
    }
    vrule(prof, f.ml + c-date - 3pt, list-top, f.bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    vrule(prof, f.ml + c-date + c-item - 3pt, list-top, f.bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    vrule(prof, f.ml + c-date + c-item + c-cat - 3pt, list-top, f.bot, color: "faint", width: p-pt(prof.strokes_pt.hairline))
  }
}

#let render-mood-sleep(prof, f) = {
  tpl-title-bar(prof, f, "Mood & Sleep Tracker", subtitle: "31-DAY GRAPH")
  let y = f.top + 32pt
  if f.w > f.h {
    // Landscape: 70/30 split. Sleep graph over mood grid in the left column
    // (graph height derived from the frame), Patterns & Triggers dots right.
    let gap = 14pt
    let left-w = f.w * 0.70
    let right-w = f.w - left-w - gap
    let rx = f.ml + left-w + gap
    let lbl-h = 16pt
    let sep-h = 24pt
    let m-rh = 20pt
    let g-h = (f.bot - y) - 2 * lbl-h - sep-h - 5 * m-rh - 8pt

    place(top + left, dx: f.ml, dy: y, section-label(prof, "Sleep Hours (4 to 10 h)"))
    let g-top = y + lbl-h
    let lbl-w = 24pt
    let col-w = (left-w - lbl-w) / 31
    let hours = (10, 9, 8, 7, 6, 5, 4)
    let row-h = g-h / (hours.len() - 1)
    for (i, hr) in hours.enumerate() {
      let hy = g-top + i * row-h
      place(top + left, dx: f.ml, dy: hy - 3.5pt, mono(prof, size: 5.5pt, color: "mid")[#pad2(hr)h])
      hrule(prof, f.ml + lbl-w, f.ml + left-w, hy, color: if hr == 7 or hr == 8 { "line" } else { "faint" }, width: p-pt(prof.strokes_pt.hairline))
    }
    for d in range(1, 32) {
      let dx = f.ml + lbl-w + (d - 1) * col-w + col-w / 2
      vrule(prof, dx, g-top, g-top + g-h, color: "faint", width: 0.25pt)
      if calc.rem(d, 2) == 1 or d == 31 {
        place(top + left, dx: dx - 4pt, dy: g-top + g-h + 3pt,
          box(width: 8pt, align(center, mono(prof, size: 4.8pt, color: "mid")[#d]))
        )
      }
    }

    let m-top = g-top + g-h + sep-h
    place(top + left, dx: f.ml, dy: m-top, section-label(prof, "Mood & Energy (5 = High · 1 = Low)"))
    let mg-top = m-top + lbl-h
    let levels = ("5 · Great", "4 · Good", "3 · Steady", "2 · Low", "1 · Rough")
    let m-lbl-w = 48pt
    let m-col-w = (left-w - m-lbl-w) / 31
    for (i, lv) in levels.enumerate() {
      let ly = mg-top + i * m-rh
      place(top + left, dx: f.ml, dy: ly + 6pt, mono(prof, size: 5.2pt, color: "mid")[#lv])
      for d in range(1, 32) {
        let cx = f.ml + m-lbl-w + (d - 1) * m-col-w + m-col-w / 2
        place(top + left, dx: cx - 2.3pt, dy: ly + 8pt,
          circle(radius: 2.3pt, stroke: p-pt(prof.strokes_pt.hairline) + p-col(prof, "line"), fill: none)
        )
      }
      hrule(prof, f.ml, f.ml + left-w, ly + m-rh, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    }

    dot-notes-block(prof, rx, y, right-w, f.bot - y, label-text: "Patterns & Triggers")
  } else {
    // Sleep Hours Graph (4h..10h across 31 days)
    place(top + left, dx: f.ml, dy: y, section-label(prof, "Sleep Hours (4 to 10 h)"))
    let g-top = y + 16pt
    let g-h = 154pt
    let lbl-w = 24pt
    let col-w = (f.w - lbl-w) / 31
    let hours = (10, 9, 8, 7, 6, 5, 4)
    let row-h = g-h / (hours.len() - 1)

    for (i, hr) in hours.enumerate() {
      let hy = g-top + i * row-h
      place(top + left, dx: f.ml, dy: hy - 3.5pt, mono(prof, size: 5.5pt, color: "mid")[#pad2(hr)h])
      hrule(prof, f.ml + lbl-w, f.pw - f.mr, hy, color: if hr == 7 or hr == 8 { "line" } else { "faint" }, width: p-pt(prof.strokes_pt.hairline))
    }
    for d in range(1, 32) {
      let dx = f.ml + lbl-w + (d - 1) * col-w + col-w / 2
      vrule(prof, dx, g-top, g-top + g-h, color: "faint", width: 0.25pt)
      if calc.rem(d, 2) == 1 or d == 31 {
        place(top + left, dx: dx - 4pt, dy: g-top + g-h + 3pt,
          box(width: 8pt, align(center, mono(prof, size: 4.8pt, color: "mid")[#d]))
        )
      }
    }

    // Mood & Energy 5-level matrix across 31 days
    let m-top = g-top + g-h + 24pt
    place(top + left, dx: f.ml, dy: m-top, section-label(prof, "Mood & Energy (5 = High · 1 = Low)"))
    let mg-top = m-top + 16pt
    let levels = ("5 · Great", "4 · Good", "3 · Steady", "2 · Low", "1 · Rough")
    let m-rh = 20pt
    let m-lbl-w = 48pt
    let m-col-w = (f.w - m-lbl-w) / 31
    for (i, lv) in levels.enumerate() {
      let ly = mg-top + i * m-rh
      place(top + left, dx: f.ml, dy: ly + 6pt, mono(prof, size: 5.2pt, color: "mid")[#lv])
      for d in range(1, 32) {
        let cx = f.ml + m-lbl-w + (d - 1) * m-col-w + m-col-w / 2
        place(top + left, dx: cx - 2.3pt, dy: ly + 8pt,
          circle(radius: 2.3pt, stroke: p-pt(prof.strokes_pt.hairline) + p-col(prof, "line"), fill: none)
        )
      }
      hrule(prof, f.ml, f.pw - f.mr, ly + m-rh, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    }

    let notes-y = mg-top + levels.len() * m-rh + 14pt
    dot-notes-block(prof, f.ml, notes-y, f.w, f.bot - notes-y, label-text: "Patterns & Triggers")
  }
}

#let render-travel(prof, f) = {
  tpl-title-bar(prof, f, "Travel & Trip Planner", subtitle: "ITINERARY · LOGISTICS · PACKING")
  let y = f.top + 32pt
  if f.w > f.h {
    // Landscape: three columns 34/38/28. Metadata stacked left,
    // full-height Itinerary and Packing List in the other columns.
    let gap = 12pt
    let c1 = f.w * 0.34
    let c2 = f.w * 0.38
    let c3 = f.w - c1 - c2 - 2 * gap
    let x2 = f.ml + c1 + gap
    let x3 = x2 + c2 + gap
    let col-h = f.bot - y
    lined-block(prof, f.ml, y, c1, label-text: "Destination & Dates", lines: 2, spacing: 18pt)
    lined-block(prof, f.ml, y + 48pt, c1, label-text: "Flights / Rail / Confirmations", lines: 2, spacing: 18pt)
    lined-block(prof, f.ml, y + 96pt, c1, label-text: "Hotel / Lodging & Address", lines: 3, spacing: 18pt, color: "faint")
    lined-block(prof, f.ml, y + 162pt, c1, label-text: "Contacts & Notes", lines: 3, spacing: 18pt, color: "faint")
    lined-block(prof, x2, y, c2, label-text: "Day-by-Day Itinerary", lines: tpl-fit-lines(col-h, spacing: 21pt), spacing: 21pt, color: "faint")
    task-list-block(prof, x3, y, c3, label-text: "Packing List", count: tpl-fit-tasks(col-h, spacing: 19pt), spacing: 19pt)
  } else {
    let gap = 12pt
    let cw = (f.w - gap) / 2
    lined-block(prof, f.ml, y, cw, label-text: "Destination & Dates", lines: 2, spacing: 18pt)
    lined-block(prof, f.ml + cw + gap, y, cw, label-text: "Flights / Rail / Confirmations", lines: 2, spacing: 18pt)

    let y2 = y + 66pt
    lined-block(prof, f.ml, y2, cw, label-text: "Hotel / Lodging & Address", lines: 3, spacing: 18pt, color: "faint")
    lined-block(prof, f.ml + cw + gap, y2, cw, label-text: "Contacts & Notes", lines: 3, spacing: 18pt, color: "faint")

    let y3 = y2 + 86pt
    let left-w = f.w * 0.60
    let right-w = f.w - left-w - gap
    lined-block(prof, f.ml, y3, left-w, label-text: "Day-by-Day Itinerary", lines: 14, spacing: 21pt, color: "faint")
    task-list-block(prof, f.ml + left-w + gap, y3, right-w, label-text: "Packing List", count: 15, spacing: 19pt)
  }
}

#let render-kanban(prof, f) = {
  let y = f.top
  let gap = 8pt
  // Landscape: six workflow lanes (wider board); portrait keeps four.
  // Card band count derives from the column height so bands keep a usable
  // writing height in every host frame. Accent follows the DOING lane by name.
  let cols = if f.w > f.h {
    ("BACKLOG", "READY", "DOING", "WAITING", "REVIEW", "DONE")
  } else {
    ("BACKLOG", "DOING", "WAITING", "DONE")
  }
  let n = cols.len()
  let cw = (f.w - (n - 1) * gap) / n
  let ch = f.bot - y
  let cards = if f.w > f.h { calc.max(3, calc.floor((ch - 26pt) / 56pt)) } else { 7 }
  for (i, name) in cols.enumerate() {
    let cx = f.ml + i * (cw + gap)
    place(top + left, dx: cx, dy: y,
      rect(width: cw, height: ch, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "faint"), fill: none)
    )
    place(top + left, dx: cx, dy: y,
      box(width: cw, height: 20pt, align(center + horizon,
        mono(prof, size: 6.2pt, weight: "bold", color: if name == "DOING" { "accent" } else { "mid" }, tracking: 0.7pt)[#name]
      ))
    )
    hrule(prof, cx + 6pt, cx + cw - 6pt, y + 20pt, color: "line", width: p-pt(prof.strokes_pt.hairline))
    let card-h = (ch - 26pt) / cards
    for k in range(1, cards) {
      hrule(prof, cx + 6pt, cx + cw - 6pt, y + 22pt + k * card-h, color: "faint", width: p-pt(prof.strokes_pt.hairline), dash: (2pt, 2pt))
    }
  }
}

#let render-decision-journal(prof, f) = {
  tpl-title-bar(prof, f, "Decision Journal", subtitle: "CONTEXT · OPTIONS · REVIEW")
  let y = f.top + 32pt
  if f.w > f.h {
    // Landscape: full-width Context, then a 3 x 2 grid of the six fields
    // with cell-derived writing counts.
    let gap = 12pt
    lined-block(prof, f.ml, y, f.w, label-text: "Decision & Context (What & Why Now)", lines: 3, spacing: 19pt)
    let g-y = y + 68pt
    let cw = (f.w - 2 * gap) / 3
    let chh = (f.bot - g-y - gap) / 2
    let fields = (
      ("Options Considered", "faint"), ("Key Assumptions & Unknowns", "faint"), ("Upside / Best Case", "faint"),
      ("Downside / Mitigation", "faint"), ("Choice Made & Expected Outcome", "line"), ("6-Month Review & Result", "faint"),
    )
    for (i, (lbl, colr)) in fields.enumerate() {
      let r = calc.quo(i, 3)
      let c = calc.rem(i, 3)
      lined-block(prof, f.ml + c * (cw + gap), g-y + r * (chh + gap), cw, label-text: lbl, lines: tpl-fit-lines(chh, spacing: 18pt), spacing: 18pt, color: colr)
    }
  } else {
    let gap = 14pt
    let cw = (f.w - gap) / 2
    lined-block(prof, f.ml, y, f.w, label-text: "Decision & Context (What & Why Now)", lines: 4, spacing: 19pt)
    let y2 = y + 106pt
    lined-block(prof, f.ml, y2, cw, label-text: "Options Considered", lines: 5, spacing: 19pt, color: "faint")
    lined-block(prof, f.ml + cw + gap, y2, cw, label-text: "Key Assumptions & Unknowns", lines: 5, spacing: 19pt, color: "faint")
    let y3 = y2 + 124pt
    lined-block(prof, f.ml, y3, cw, label-text: "Upside / Best Case", lines: 4, spacing: 19pt, color: "faint")
    lined-block(prof, f.ml + cw + gap, y3, cw, label-text: "Downside / Mitigation", lines: 4, spacing: 19pt, color: "faint")
    let y4 = y3 + 106pt
    lined-block(prof, f.ml, y4, f.w, label-text: "Choice Made & Expected Outcome", lines: 3, spacing: 19pt)
    let y5 = y4 + 84pt
    lined-block(prof, f.ml, y5, f.w, label-text: "6-Month Review Date & Actual Result", lines: 3, spacing: 19pt, color: "faint")
  }
}

#let render-home-maintenance(prof, f) = {
  tpl-title-bar(prof, f, "Home & Admin Maintenance", subtitle: "WEEKLY · MONTHLY · SEASONAL · ANNUAL")
  let y = f.top + 32pt
  let gap = 10pt
  let cw = (f.w - gap) / 2
  let ch = (f.bot - y - gap) / 2
  let sections = ("WEEKLY ROUTINES", "MONTHLY CHECKS", "SEASONAL / HOME & CAR", "ANNUAL / TAXES & RENEWALS")
  for (i, title) in sections.enumerate() {
    let r = calc.quo(i, 2)
    let c = calc.rem(i, 2)
    let cx = f.ml + c * (cw + gap)
    let cy = y + r * (ch + gap)
    place(top + left, dx: cx, dy: cy,
      rect(width: cw, height: ch, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "faint"), fill: none)
    )
    place(top + left, dx: cx + 9pt, dy: cy + 8pt, mono(prof, size: 6.2pt, weight: "bold", color: "mid", tracking: 0.6pt)[#title])
    let cnt = calc.floor((ch - 26pt) / 19pt)
    for k in range(cnt) {
      let ty = cy + 25pt + k * 19pt
      place(top + left, dx: cx + 9pt, dy: ty,
        rect(width: 8pt, height: 8pt, radius: 2pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"), fill: none)
      )
      hrule(prof, cx + 22pt, cx + cw - 9pt, ty + 8pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    }
  }
}

// ---------- SIMPLE NOTES / PAPER TEMPLATES (9) ----------

#let render-paper-dotted(prof, f) = {
  place(top + left, dx: f.ml, dy: f.top, dot-grid-box(prof, f.w, f.h))
}

#let render-paper-lined(prof, f) = {
  let step = 21pt
  let y = f.top + step
  while y <= f.bot - 4pt {
    hrule(prof, f.ml, f.pw - f.mr, y, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    y += step
  }
}

#let render-paper-blank(prof, f) = {
  // Pure blank canvas (nude paper)
}

// Regular pointy-top hexagonal grid clipped cleanly inside [f.ml..f.pw-f.mr, f.top..f.bot]
#let render-paper-hexagonal(prof, f) = {
  let r = 11pt // circumradius (~3.9 mm, ~7.8 mm across flats)
  let dx = r * calc.sqrt(3)
  let dy = r * 1.5
  let cols = calc.ceil(f.w / dx) + 2
  let rows = calc.ceil(f.h / dy) + 2
  let st = p-pt(prof.strokes_pt.hairline) + p-col(prof, "faint")

  place(top + left, dx: f.ml, dy: f.top,
    box(width: f.w, height: f.h, clip: true, {
      for row in range(rows) {
        let cy = row * dy
        let x-off = if calc.rem(row, 2) == 1 { dx / 2 } else { 0pt }
        for col in range(cols) {
          let cx = col * dx + x-off
          // Draw 3 edges per hex (top-left, top-right, left-vertical) to avoid double-stroking shared edges!
          let p0 = (cx, cy - r)
          let p1 = (cx + dx / 2, cy - r / 2)
          let p5 = (cx - dx / 2, cy - r / 2)
          let p4 = (cx - dx / 2, cy + r / 2)
          place(top + left, line(start: p5, end: p0, stroke: st))
          place(top + left, line(start: p0, end: p1, stroke: st))
          place(top + left, line(start: p5, end: p4, stroke: st))
        }
      }
    })
  )
}

// Storybook: top ~54% clean framed sketch canvas + bottom ~46% ruled lines
#let render-paper-storybook(prof, f) = {
  let sketch-h = f.h * 0.54
  place(top + left, dx: f.ml, dy: f.top,
    rect(width: f.w, height: sketch-h, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"), fill: none)
  )
  let step = 22pt
  let y = f.top + sketch-h + 24pt
  while y <= f.bot - 4pt {
    hrule(prof, f.ml, f.pw - f.mr, y, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    y += step
  }
}

// Slides / Storyboard: 6 crisp 16:9 slide wireframes (portrait 2 cols x 3 rows,
// landscape 3 cols x 2 rows) with speaker-notes lines under each
#let render-paper-slides(prof, f) = {
  let cgap = 14pt
  let rgap = 12pt
  let g = slide-grid(f, cgap: cgap, rgap: rgap)
  let cols = g.cols
  let cw = g.cw
  let slot-h = g.slot-h
  let slide-h = g.slide-h

  for i in range(6) {
    let r = calc.quo(i, cols)
    let c = calc.rem(i, cols)
    let cx = f.ml + c * (cw + cgap)
    let cy = f.top + r * (slot-h + rgap)
    place(top + left, dx: cx, dy: cy,
      rect(width: cw, height: slide-h, radius: 4pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"), fill: none)
    )
    place(top + left, dx: cx + 6pt, dy: cy + 5pt,
      mono(prof, size: 5.5pt, color: "line")[#pad2(i + 1)]
    )
    let ly = cy + slide-h + 15pt
    while ly <= cy + slot-h - 2pt {
      hrule(prof, cx, cx + cw, ly, color: "faint", width: p-pt(prof.strokes_pt.hairline))
      ly += 15pt
    }
  }
}

// Isometric triangular grid (vertical + 30 deg + 150 deg lines) clipped cleanly inside canvas
#let render-paper-isometric(prof, f) = {
  let s = 14.17pt // 5 mm grid step along vertical
  let dx = s * calc.sqrt(3) / 2
  let st = p-pt(prof.strokes_pt.hairline) + p-col(prof, "faint")
  let tan30 = 1 / calc.sqrt(3)
  let drop = f.w * tan30

  place(top + left, dx: f.ml, dy: f.top,
    box(width: f.w, height: f.h, clip: true, {
      // Vertical lines
      let x = 0pt
      while x <= f.w + 1pt {
        place(top + left, line(start: (x, 0pt), end: (x, f.h), stroke: st))
        x += dx
      }
      // +30 deg diagonals (going down-right)
      let y = -drop
      while y <= f.h + s {
        place(top + left, line(start: (0pt, y), end: (f.w, y + drop), stroke: st))
        y += s
      }
      // -30 deg diagonals (going up-right)
      let y2 = 0pt
      while y2 <= f.h + drop + s {
        place(top + left, line(start: (0pt, y2), end: (f.w, y2 - drop), stroke: st))
        y2 += s
      }
    })
  )
}

// Project Overview: Goal & Outcome, Milestones, Action Items, and Open Dotted Notes
// Landscape: left column stacks Goal, Milestones, Next Actions; right column is a
// full-height notes canvas.
#let render-project-overview(prof, f) = {
  let y = f.top
  if f.w > f.h {
    let gap = 14pt
    let cw = (f.w - gap) / 2
    let nx = f.ml + cw + gap
    lined-block(prof, f.ml, y, cw, label-text: "Goal & Outcome", lines: 3, spacing: 20pt)
    let mid-y = y + 74pt
    task-list-block(prof, f.ml, mid-y, cw, label-text: "Milestones", count: 5, spacing: 19pt)
    let act-y = mid-y + 114pt
    task-list-block(prof, f.ml, act-y, cw, label-text: "Next Actions", count: tpl-fit-tasks(f.bot - act-y, spacing: 19pt), spacing: 19pt)
    dot-notes-block(prof, nx, y, cw, f.bot - y, label-text: "Key Notes & Decisions")
  } else {
    lined-block(prof, f.ml, y, f.w, label-text: "Goal & Outcome", lines: 3, spacing: 20pt)
    let mid-y = y + 86pt
    let gap = 14pt
    let cw = (f.w - gap) / 2
    task-list-block(prof, f.ml, mid-y, cw, label-text: "Milestones", count: 5, spacing: 19pt)
    task-list-block(prof, f.ml + cw + gap, mid-y, cw, label-text: "Next Actions", count: 5, spacing: 19pt)
    let notes-y = mid-y + 120pt
    dot-notes-block(prof, f.ml, notes-y, f.w, f.bot - notes-y, label-text: "Key Notes & Decisions")
  }
}

// Area Overview: Purpose & Standards, Ongoing Routines, Active Initiatives, and Open Notes
// Landscape: left column stacks Purpose, Routines, Initiatives; right column is a
// full-height notes canvas.
#let render-area-overview(prof, f) = {
  let y = f.top
  if f.w > f.h {
    let gap = 14pt
    let cw = (f.w - gap) / 2
    let nx = f.ml + cw + gap
    lined-block(prof, f.ml, y, cw, label-text: "Purpose & Standards", lines: 4, spacing: 20pt)
    let mid-y = y + 94pt
    lined-block(prof, f.ml, mid-y, cw, label-text: "Ongoing Routines", lines: 4, spacing: 20pt)
    let ini-y = mid-y + 94pt
    task-list-block(prof, f.ml, ini-y, cw, label-text: "Active Initiatives", count: tpl-fit-tasks(f.bot - ini-y, spacing: 20pt), spacing: 20pt)
    dot-notes-block(prof, nx, y, cw, f.bot - y, label-text: "Open Notes")
  } else {
    lined-block(prof, f.ml, y, f.w, label-text: "Purpose & Standards", lines: 4, spacing: 20pt)
    let mid-y = y + 106pt
    let gap = 14pt
    let cw = (f.w - gap) / 2
    lined-block(prof, f.ml, mid-y, cw, label-text: "Ongoing Routines", lines: 4, spacing: 20pt)
    task-list-block(prof, f.ml + cw + gap, mid-y, cw, label-text: "Active Initiatives", count: 4, spacing: 20pt)
    let notes-y = mid-y + 108pt
    dot-notes-block(prof, f.ml, notes-y, f.w, f.bot - notes-y, label-text: "Open Notes")
  }
}

// Storybook (Dotted): top ~54% clean framed sketch canvas + bottom ~46% 5 mm dotted notes (1.5x dot gap below frame)
#let render-paper-storybook-dotted(prof, f) = {
  let sketch-h = f.h * 0.54
  place(top + left, dx: f.ml, dy: f.top,
    rect(width: f.w, height: sketch-h, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"), fill: none)
  )
  let step = p-mm(prof.grid.dot_spacing_mm)
  let r = p-pt(prof.strokes_pt.dot_radius)
  let first-row-y = f.top + sketch-h + step * 1.5
  let avail-h = f.bot - first-row-y - r
  if avail-h >= 0pt {
    let rows = calc.floor(avail-h / step)
    let notes-y = first-row-y - r
    let notes-h = rows * step + 2 * r
    place(top + left, dx: f.ml, dy: notes-y, dot-grid-box(prof, f.w, notes-h))
  }
}

// Slides (Dotted): 6 crisp 16:9 slide wireframes (portrait 2 cols x 3 rows,
// landscape 3 cols x 2 rows) with 5 mm dotted speaker notes (1.25x dot gap below frame)
#let render-paper-slides-dotted(prof, f) = {
  let cgap = 14pt
  let rgap = 12pt
  let g = slide-grid(f, cgap: cgap, rgap: rgap)
  let cols = g.cols
  let cw = g.cw
  let slot-h = g.slot-h
  let slide-h = g.slide-h
  let step = p-mm(prof.grid.dot_spacing_mm)
  let r-dot = p-pt(prof.strokes_pt.dot_radius)
  let dc = p-col(prof, "dot")
  let top-gap = 1.25 * step
  let cols-n = calc.floor(cw / step)
  let ox = (cw - cols-n * step) / 2
  let avail-h = slot-h - slide-h - top-gap
  // Landscape keeps the last dot row inside the slot by reserving the dot radius
  let rows = if avail-h >= 0pt {
    if f.w > f.h {
      if avail-h >= 2 * r-dot { calc.floor((avail-h - 2 * r-dot) / step) } else { -1 }
    } else {
      calc.floor(avail-h / step)
    }
  } else {
    -1
  }

  for i in range(6) {
    let r = calc.quo(i, cols)
    let c = calc.rem(i, cols)
    let cx = f.ml + c * (cw + cgap)
    let cy = f.top + r * (slot-h + rgap)
    place(top + left, dx: cx, dy: cy,
      rect(width: cw, height: slide-h, radius: 4pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"), fill: none)
    )
    place(top + left, dx: cx + 6pt, dy: cy + 5pt,
      mono(prof, size: 5.5pt, color: "line")[#pad2(i + 1)]
    )
    if rows >= 0 {
      let y0 = cy + slide-h + top-gap
      for row in range(rows + 1) {
        for col in range(cols-n + 1) {
          place(top + left, dx: cx + ox + col * step - r-dot, dy: y0 + row * step - r-dot,
            circle(radius: r-dot, fill: dc)
          )
        }
      }
    }
  }
}

// ---------- DISPATCHER ----------
// Reusable body renderer so Custom Pages and Composable Note Sections can embed any
// built-in or crafted template cleanly inside Notes chrome (`f = (pw, ph, ml, mr, w, top, bot, h)`).
#let render-template-body(prof, f, slug) = {
  if slug == "project-overview" { render-project-overview(prof, f) }
  else if slug == "area-overview" { render-area-overview(prof, f) }
  else if slug == "meeting-notes" { render-meeting-notes(prof, f) }
  else if slug == "one-on-one" { render-one-on-one(prof, f) }
  else if slug == "future-log" { render-future-log(prof, f) }
  else if slug == "brain-dump" { render-brain-dump(prof, f) }
  else if slug == "eisenhower" { render-eisenhower(prof, f) }
  else if slug == "finance" { render-finance(prof, f) }
  else if slug == "mood-sleep" { render-mood-sleep(prof, f) }
  else if slug == "travel" { render-travel(prof, f) }
  else if slug == "kanban" { render-kanban(prof, f) }
  else if slug == "decision-journal" { render-decision-journal(prof, f) }
  else if slug == "home-maintenance" { render-home-maintenance(prof, f) }
  else if slug == "paper-dotted" { render-paper-dotted(prof, f) }
  else if slug == "paper-lined" { render-paper-lined(prof, f) }
  else if slug == "paper-blank" { render-paper-blank(prof, f) }
  else if slug == "paper-hexagonal" { render-paper-hexagonal(prof, f) }
  else if slug == "paper-storybook" { render-paper-storybook(prof, f) }
  else if slug == "paper-storybook-dotted" { render-paper-storybook-dotted(prof, f) }
  else if slug == "paper-slides" { render-paper-slides(prof, f) }
  else if slug == "paper-slides-dotted" { render-paper-slides-dotted(prof, f) }
  else if slug == "paper-isometric" { render-paper-isometric(prof, f) }
  else if template-meta(slug) != none { render-crafted-template(slug, prof, f) }
  else { panic("Unknown template slug: " + str(slug)) }
}

#let template-page(prof, cfg, slug, headerless: false, available: none) = {
  let pid = if headerless { none } else { lbl-template(slug) }
  let f = tpl-geom(prof, headerless: headerless)
  tpl-chrome(prof, cfg, pid, headerless: headerless, available: available)
  render-template-body(prof, f, slug)
}
