// Day page templates:
// Workday variants (4):
//   - "classic"    : 07-21 hourly schedule left; Top 3, 7 Tasks, Dotted Notes right
//   - "deep-work"  : Top 3 Priorities banner; 3 Focus Timeblock cards left; 5 Key Tasks + Scratchpad right
//   - "cornell"    : Left Cue & Action column (6 Actions + Cues) + Wide Dotted Meeting Notes right + Bottom Summary
//   - "reflection" : Compact 07-20 schedule left; Top 3, 5 Tasks, Evening Reflection, Dotted Notes right
// Weekend variants (3):
//   - "plans-diary"     : Top Weekend Plans (3 lines) + 5 Tasks; bottom ~70% open dotted diary
//   - "open-journal"    : Compact Highlights & Gratitude top strip; expansive ~80% open dotted journal
//   - "same-as-workday" : Uses the active workday_variant
// Plus day-notes-page: optional paired weekday dotted notes page with identical weekday header.

#import "../lib/calendar.typ": (
  MONTH_NAMES, WEEKDAY_NAMES, WEEKDAY_SHORT, pad2, pad3,
  days-in-year, iso-date, week-info,
)
#import "../lib/nav.typ": (
  lbl-year, lbl-month, lbl-week, lbl-day, lbl-day-notes, page-anchor, safe-link,
)
#import "../lib/components.typ": (
  p-pt, p-col, sans, mono, hrule, vrule, section-label, top-nav, page-footer, week-strip,
  schedule-block, priorities-block, task-list-block, lined-block, dot-notes-block,
)
#import "../lib/adaptive.typ": header-nav-tabs
#import "../crafted/registry.typ": crafted-alt-meta, render-crafted-alternative

// Shared weekday/day header used identically on day-page and day-notes-page.
#let day-header(
  prof,
  cfg,
  d,
  winfo,
  wlbl,
  doy,
  diy,
  prev-lbl,
  next-lbl,
  day-events,
  action-pill: none,
  notes-mode: false,
  available: none,
) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let year = cfg.year
  let ws = cfg.at("week_start", default: "monday")

  // Big light date numeral
  place(top + left, dx: ml - 3pt, dy: 52pt,
    sans(prof, size: 60pt, weight: "light", color: "ink")[#pad2(d.day())]
  )

  let hx = ml + 82pt
  place(top + left, dx: hx, dy: 58pt,
    sans(prof, size: 19pt, weight: "medium", color: "ink")[#WEEKDAY_NAMES.at(d.weekday() - 1)]
  )
  place(top + left, dx: hx, dy: 82pt,
    sans(prof, size: 11.5pt, weight: "light", color: "mid")[#MONTH_NAMES.at(d.month() - 1) #d.year()]
  )

  // Meta line: W02 · DAY 015 · 350 TO GO + 20x20 pt (7 mm) prev/next day tap targets
  place(top + left, dx: hx - 6pt, dy: 93pt,
    stack(dir: ltr, spacing: 2pt,
      safe-link(prev-lbl, available,
        box(width: 20pt, height: 20pt, align(center + horizon,
          mono(prof, size: 7.5pt, color: if prev-lbl != none { "mid" } else { "faint" })[‹]
        ))
      ),
      box(height: 20pt, align(left + horizon,
        mono(prof, size: 6.8pt, color: "mid", tracking: 0.3pt)[W#pad2(winfo.iso_week) · DAY #pad3(doy) · #(diy - doy) TO GO]
      )),
      safe-link(next-lbl, available,
        box(width: 20pt, height: 20pt, align(center + horizon,
          mono(prof, size: 7.5pt, color: if next-lbl != none { "mid" } else { "faint" })[›]
        ))
      ),
    )
  )

  // Holiday badge if present
  if day-events.len() > 0 {
    let ev-text = day-events.map(e => e.name + " (" + e.region + ")").join(" · ")
    place(top + left, dx: hx, dy: 113pt,
      mono(prof, size: 6.2pt, weight: "bold", color: "accent")[#ev-text]
    )
  }

  // Week strip (header right, respecting week_start)
  week-strip(prof, winfo.days, d, winfo.iso_week, wlbl, year: year, week-start: ws, notes-mode: notes-mode, available: available)

  // Optional right-aligned 20 pt (7 mm) action pill below week strip ("Notes >" or "< Day")
  if action-pill != none {
    let (pill-text, pill-dest) = action-pill
    place(top + right, dx: -mr, dy: 106pt,
      safe-link(pill-dest, available,
        box(
          height: 20pt,
          inset: (x: 8pt),
          radius: 4.5pt,
          stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"),
          align(center + horizon, mono(prof, size: 6.4pt, weight: "bold", color: "ink")[#pill-text])
        )
      )
    )
  }

  // Heavy header divider
  hrule(prof, ml, pw - mr, p-pt(prof.zones_pt.header_bottom), color: "ink", width: p-pt(prof.strokes_pt.heavy))
}

// ---------- WORKDAY BODY VARIANTS (all bounded inside y = body-top..body-bot = 140..564 pt) ----------

#let body-workday-classic(prof, cfg, ml, body-top, body-bot, body-w) = {
  let tmpl = cfg.templates.day_weekday
  let body-h = body-bot - body-top
  let gap = 16pt
  let left-w = 172pt
  let right-x = ml + left-w + gap
  let right-w = body-w - left-w - gap

  // Landscape (SETUP.md section 7): split the schedule into two side-by-side
  // columns so a full 07:00..24:00 day keeps a comfortable hour pitch, with the
  // planning rail and the writing area as independent columns.
  if body-w > body-h {
    let sched-list = tmpl.left.filter(b => b.type == "schedule")
    let sched-cfg = if sched-list.len() > 0 { sched-list.at(0) } else { (:) }
    let h0 = sched-cfg.at("start_hour", default: 7)
    let h1 = sched-cfg.at("end_hour", default: 24)
    let mid-h = h0 + calc.ceil((h1 - h0) / 2)
    let rail-gap = 10pt
    let sched-w = 120pt
    let plan-w = 135pt
    let write-w = body-w - 2 * sched-w - plan-w - 3 * rail-gap
    // Shared hour pitch derived from the longer half of the day
    let slot = (body-h - 20pt) / calc.max(1, mid-h - h0)
    let sched-b-h = 20pt + (h1 - mid-h) * slot
    schedule-block(prof, ml, body-top, sched-w, body-h, start-hour: h0, end-hour: mid-h,
      half-hour-ticks: sched-cfg.at("half_hour_ticks", default: true),
      working-hours: sched-cfg.at("working_hours", default: ()))
    schedule-block(prof, ml + sched-w + rail-gap, body-top, sched-w, sched-b-h, start-hour: mid-h, end-hour: h1,
      half-hour-ticks: sched-cfg.at("half_hour_ticks", default: true),
      working-hours: sched-cfg.at("working_hours", default: ()))
    let plan-x = ml + 2 * sched-w + 2 * rail-gap + rail-gap
    let cy = body-top
    for blk in tmpl.right {
      if blk.type == "top_priorities" {
        let cnt = blk.at("count", default: 3)
        priorities-block(prof, plan-x, cy, plan-w, label-text: blk.at("label", default: "Top 3"), count: cnt, spacing: 24pt)
        cy += 16pt + cnt * 24pt
      } else if blk.type == "task_list" {
        let cnt = blk.at("count", default: 7)
        task-list-block(prof, plan-x, cy, plan-w, label-text: blk.at("label", default: "Tasks"), count: cnt, spacing: 18.5pt)
        cy += 18pt + cnt * 18.5pt + 12pt
      }
    }
    let write-x = plan-x + plan-w + rail-gap
    dot-notes-block(prof, write-x, body-top, write-w, body-h, label-text: "Notes")
    return
  }

  for blk in tmpl.left {
    if blk.type == "schedule" {
      schedule-block(
        prof,
        ml,
        body-top,
        left-w,
        body-h,
        start-hour: blk.at("start_hour", default: 7),
        end-hour: blk.at("end_hour", default: 24),
        half-hour-ticks: blk.at("half_hour_ticks", default: true),
        working-hours: blk.at("working_hours", default: ()),
      )
    }
  }

  let cy = body-top
  for blk in tmpl.right {
    if blk.type == "top_priorities" {
      let cnt = blk.at("count", default: 3)
      priorities-block(prof, right-x, cy, right-w, label-text: blk.at("label", default: "Top 3"), count: cnt, spacing: 24pt)
      cy += 16pt + cnt * 24pt
    } else if blk.type == "task_list" {
      let cnt = blk.at("count", default: 7)
      task-list-block(prof, right-x, cy, right-w, label-text: blk.at("label", default: "Tasks"), count: cnt, spacing: 18.5pt)
      cy += 18pt + cnt * 18.5pt + 12pt
    } else if blk.type == "dot_notes" {
      dot-notes-block(prof, right-x, cy, right-w, body-bot - cy, label-text: blk.at("label", default: "Notes"))
      cy = body-bot
    }
  }
}

#let body-workday-deep-work(prof, cfg, ml, body-top, body-bot, body-w) = {
  let dw-body-h = body-bot - body-top
  // Landscape: priorities/tasks rail left, three full-height focus cards in a
  // middle column, scratchpad dot grid right.
  if body-w > dw-body-h {
    let top-blk-ls = cfg.templates.day_weekday.right.filter(b => b.type == "top_priorities")
    let top-cnt-ls = if top-blk-ls.len() > 0 { calc.min(3, top-blk-ls.at(0).at("count", default: 3)) } else { 3 }
    let gap = 12pt
    let rail-w = 150pt
    let cards-w = 205pt
    let scratch-w = body-w - rail-w - cards-w - 2 * gap
    let rail-x = ml
    let cards-x = ml + rail-w + gap
    let scratch-x = cards-x + cards-w + gap
    priorities-block(prof, rail-x, body-top, rail-w, label-text: "Top Focus Outcomes", count: top-cnt-ls, spacing: 21pt)
    let tasks-y-ls = body-top + 22pt + top-cnt-ls * 21pt + 12pt
    task-list-block(prof, rail-x, tasks-y-ls, rail-w, label-text: "Key Tasks", count: 5, spacing: 18pt)
    place(top + left, dx: cards-x, dy: body-top, section-label(prof, "Focus Timeblocks"))
    let cards-top-ls = body-top + 15pt
    let card-gap-ls = 9pt
    let ch-ls = (body-bot - cards-top-ls - 2 * card-gap-ls) / 3
    let blocks-ls = (
      ("BLOCK 1 · MORNING DEEP WORK", "08:00 – 11:30"),
      ("BLOCK 2 · MIDDAY / COLLAB", "12:30 – 15:00"),
      ("BLOCK 3 · AFTERNOON BUILD", "15:30 – 18:00"),
    )
    for (i, (title, span)) in blocks-ls.enumerate() {
      let cy = cards-top-ls + i * (ch-ls + card-gap-ls)
      place(top + left, dx: cards-x, dy: cy,
        rect(width: cards-w, height: ch-ls, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "faint"), fill: none)
      )
      place(top + left, dx: cards-x + 9pt, dy: cy + 7pt,
        mono(prof, size: 5.8pt, weight: "bold", color: "ink", tracking: 0.6pt)[#title]
      )
      place(top + left, dx: cards-x + cards-w - 58pt, dy: cy + 7pt,
        box(width: 50pt, align(right, mono(prof, size: 5.4pt, color: "line")[#span]))
      )
      let ly = cy + 31pt
      while ly < cy + ch-ls - 7pt {
        hrule(prof, cards-x + 9pt, cards-x + cards-w - 9pt, ly, color: "faint", width: p-pt(prof.strokes_pt.hairline))
        ly += 18pt
      }
    }
    dot-notes-block(prof, scratch-x, body-top, scratch-w, body-bot - body-top, label-text: "Scratchpad & Notes")
    return
  }
  // Top full-width priorities strip (y = 140..216 pt)
  let top-blk = cfg.templates.day_weekday.right.filter(b => b.type == "top_priorities")
  let top-cnt = if top-blk.len() > 0 { calc.min(3, top-blk.at(0).at("count", default: 3)) } else { 3 }
  priorities-block(prof, ml, body-top, body-w, label-text: "Top Focus Outcomes", count: top-cnt, spacing: 21pt)

  let split-y = body-top + 22pt + top-cnt * 21pt + 10pt
  let split-h = body-bot - split-y
  let gap = 16pt
  let left-w = 186pt
  let right-x = ml + left-w + gap
  let right-w = body-w - left-w - gap

  // Left: 3 Focus Timeblock cards
  place(top + left, dx: ml, dy: split-y, section-label(prof, "Focus Timeblocks"))
  let cards-top = split-y + 15pt
  let cards-h = body-bot - cards-top
  let card-gap = 9pt
  let ch = (cards-h - 2 * card-gap) / 3
  let blocks = (
    ("BLOCK 1 · MORNING DEEP WORK", "08:00 – 11:30"),
    ("BLOCK 2 · MIDDAY / COLLAB", "12:30 – 15:00"),
    ("BLOCK 3 · AFTERNOON BUILD", "15:30 – 18:00"),
  )
  for (i, (title, span)) in blocks.enumerate() {
    let cy = cards-top + i * (ch + card-gap)
    place(top + left, dx: ml, dy: cy,
      rect(width: left-w, height: ch, radius: 6pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "faint"), fill: none)
    )
    place(top + left, dx: ml + 9pt, dy: cy + 7pt,
      mono(prof, size: 5.8pt, weight: "bold", color: "ink", tracking: 0.6pt)[#title]
    )
    place(top + left, dx: ml + left-w - 58pt, dy: cy + 7pt,
      box(width: 50pt, align(right, mono(prof, size: 5.4pt, color: "line")[#span]))
    )
    let ly = cy + 31pt
    while ly < cy + ch - 7pt {
      hrule(prof, ml + 9pt, ml + left-w - 9pt, ly, color: "faint", width: p-pt(prof.strokes_pt.hairline))
      ly += 18pt
    }
  }

  // Right: 5 Key Tasks + Large Scratchpad Dot Grid
  let tasks-cnt = 5
  task-list-block(prof, right-x, split-y, right-w, label-text: "Key Tasks", count: tasks-cnt, spacing: 18pt)
  let notes-y = split-y + 18pt + tasks-cnt * 18pt + 12pt
  dot-notes-block(prof, right-x, notes-y, right-w, body-bot - notes-y, label-text: "Scratchpad & Notes")
}

#let body-workday-cornell(prof, cfg, ml, body-top, body-bot, body-w) = {
  // Landscape: full-height Actions/Cues rail left, broad dotted Notes column
  // right with the Summary strip underneath the notes column only.
  if body-w > (body-bot - body-top) {
    let summary-h-ls = 74pt
    let cue-w-ls = 150pt
    let gap-ls = 14pt
    let notes-x-ls = ml + cue-w-ls + gap-ls
    let notes-w-ls = body-w - cue-w-ls - gap-ls
    let main-bot-ls = body-bot - summary-h-ls - 10pt
    vrule(prof, ml + cue-w-ls + gap-ls / 2, body-top, body-bot, color: "line", width: p-pt(prof.strokes_pt.rule))
    task-list-block(prof, ml, body-top, cue-w-ls, label-text: "Actions", count: 6, spacing: 18.5pt)
    let cues-y-ls = body-top + 18pt + 6 * 18.5pt + 14pt
    let cue-lines-ls = calc.max(1, calc.floor((body-bot - cues-y-ls - 22pt) / 21pt))
    lined-block(prof, ml, cues-y-ls, cue-w-ls, label-text: "Cues & Decisions", lines: cue-lines-ls, spacing: 21pt, color: "faint")
    dot-notes-block(prof, notes-x-ls, body-top, notes-w-ls, main-bot-ls - body-top, label-text: "Meeting & Work Notes")
    hrule(prof, notes-x-ls, notes-x-ls + notes-w-ls, main-bot-ls + 4pt, color: "line", width: p-pt(prof.strokes_pt.rule))
    lined-block(prof, notes-x-ls, main-bot-ls + 10pt, notes-w-ls, label-text: "Summary & Takeaways", lines: 3, spacing: 19pt, color: "faint")
    return
  }
  // Bottom full-width Summary strip (76 pt tall)
  let summary-h = 74pt
  let main-bot = body-bot - summary-h - 10pt
  let cue-w = 136pt
  let gap = 14pt
  let notes-x = ml + cue-w + gap
  let notes-w = body-w - cue-w - gap

  // Vertical Cornell cue divider
  vrule(prof, ml + cue-w + gap / 2, body-top, main-bot, color: "line", width: p-pt(prof.strokes_pt.rule))

  // Left Cue column: 6 Actions + Key Cues / Decisions
  let actions-cnt = 6
  task-list-block(prof, ml, body-top, cue-w, label-text: "Actions", count: actions-cnt, spacing: 18.5pt)
  let cues-y = body-top + 18pt + actions-cnt * 18.5pt + 14pt
  let cue-lines = calc.max(4, calc.floor((main-bot - cues-y - 22pt) / 21pt))
  lined-block(prof, ml, cues-y, cue-w, label-text: "Cues & Decisions", lines: cue-lines, spacing: 21pt, color: "faint")

  // Right wide 5 mm dotted notes area
  dot-notes-block(prof, notes-x, body-top, notes-w, main-bot - body-top, label-text: "Meeting & Work Notes")

  // Bottom full-width Summary strip
  hrule(prof, ml, ml + body-w, main-bot + 4pt, color: "line", width: p-pt(prof.strokes_pt.rule))
  lined-block(prof, ml, main-bot + 10pt, body-w, label-text: "Summary & Takeaways", lines: 3, spacing: 19pt, color: "faint")
}

#let body-workday-reflection(prof, cfg, ml, body-top, body-bot, body-w) = {
  let body-h = body-bot - body-top
  // Landscape: same four-rail structure as Classic (split schedule, planning,
  // writing) with the Evening Reflection above the notes area.
  if body-w > body-h {
    let sched-list-ls = cfg.templates.day_weekday.left.filter(b => b.type == "schedule")
    let sched-cfg-ls = if sched-list-ls.len() > 0 { sched-list-ls.at(0) } else { (:) }
    let h0 = sched-cfg-ls.at("start_hour", default: 7)
    let h1 = sched-cfg-ls.at("end_hour", default: 24)
    let mid-h-ls = h0 + calc.ceil((h1 - h0) / 2)
    let rail-gap = 10pt
    let sched-w = 120pt
    let plan-w = 135pt
    let write-w = body-w - 2 * sched-w - plan-w - 3 * rail-gap
    let slot-ls = (body-h - 20pt) / calc.max(1, mid-h-ls - h0)
    let sched-b-h-ls = 20pt + (h1 - mid-h-ls) * slot-ls
    schedule-block(prof, ml, body-top, sched-w, body-h, start-hour: h0, end-hour: mid-h-ls,
      half-hour-ticks: sched-cfg-ls.at("half_hour_ticks", default: true),
      working-hours: sched-cfg-ls.at("working_hours", default: ()))
    schedule-block(prof, ml + sched-w + rail-gap, body-top, sched-w, sched-b-h-ls, start-hour: mid-h-ls, end-hour: h1,
      half-hour-ticks: sched-cfg-ls.at("half_hour_ticks", default: true),
      working-hours: sched-cfg-ls.at("working_hours", default: ()))
    let plan-x-ls = ml + 2 * sched-w + 3 * rail-gap
    priorities-block(prof, plan-x-ls, body-top, plan-w, label-text: "Top 3", count: 3, spacing: 22pt)
    task-list-block(prof, plan-x-ls, body-top + 22pt + 3 * 22pt + 10pt, plan-w, label-text: "Tasks", count: 5, spacing: 18pt)
    let write-x-ls = plan-x-ls + plan-w + rail-gap
    let refl-y-ls = body-top
    lined-block(prof, write-x-ls, refl-y-ls, write-w, label-text: "Evening Reflection", lines: 3, spacing: 20pt, color: "line")
    dot-notes-block(prof, write-x-ls, refl-y-ls + 20pt + 3 * 20pt + 12pt, write-w, body-bot - refl-y-ls - 20pt - 3 * 20pt - 12pt, label-text: "Notes")
    return
  }
  let gap = 16pt
  let left-w = 164pt
  let right-x = ml + left-w + gap
  let right-w = body-w - left-w - gap

  // Left: configured daily schedule with working hours & exclusion shading
  let sched-list = cfg.templates.day_weekday.left.filter(b => b.type == "schedule")
  let sched-cfg = if sched-list.len() > 0 { sched-list.at(0) } else { (:) }
  schedule-block(
    prof,
    ml,
    body-top,
    left-w,
    body-h,
    start-hour: sched-cfg.at("start_hour", default: 7),
    end-hour: sched-cfg.at("end_hour", default: 24),
    half-hour-ticks: sched-cfg.at("half_hour_ticks", default: true),
    working-hours: sched-cfg.at("working_hours", default: ()),
  )

  // Right: Top 3 + 5 Tasks + Evening Reflection (3 lines) + Dotted Notes
  let cy = body-top
  priorities-block(prof, right-x, cy, right-w, label-text: "Top 3", count: 3, spacing: 22pt)
  cy += 22pt + 3 * 22pt + 10pt

  task-list-block(prof, right-x, cy, right-w, label-text: "Tasks", count: 5, spacing: 18pt)
  cy += 18pt + 5 * 18pt + 12pt

  lined-block(prof, right-x, cy, right-w, label-text: "Evening Reflection", lines: 3, spacing: 20pt, color: "line")
  cy += 20pt + 3 * 20pt + 12pt

  dot-notes-block(prof, right-x, cy, right-w, body-bot - cy, label-text: "Notes")
}

// ---------- WEEKEND BODY VARIANTS ----------

#let body-weekend-plans-diary(prof, cfg, ml, body-top, body-bot, body-w) = {
  let tmpl = cfg.templates.day_weekend
  // Landscape: Plans/Tasks rail left, full-height Diary & Notes right.
  if body-w > (body-bot - body-top) {
    let gap-ls = 14pt
    let rail-w-ls = 195pt
    let diary-w-ls = body-w - rail-w-ls - gap-ls
    let col-w-ls = rail-w-ls
    for (idx, blk) in tmpl.top.enumerate() {
      let bx = if idx == 0 { ml } else { ml + col-w-ls + 0pt }
      let by = body-top + if idx == 0 { 0pt } else { 110pt }
      if blk.type == "lined_block" {
        lined-block(prof, bx, by, col-w-ls, label-text: blk.at("label", default: "Weekend Plans"), lines: blk.at("lines", default: 3), spacing: 24pt)
      } else if blk.type == "task_list" {
        task-list-block(prof, bx, by, col-w-ls, label-text: blk.at("label", default: "Tasks"), count: blk.at("count", default: 5), spacing: 18pt)
      }
    }
    let diary-x-ls = ml + rail-w-ls + gap-ls
    dot-notes-block(prof, diary-x-ls, body-top, diary-w-ls, body-bot - body-top, label-text: "Diary & Notes")
    return
  }
  let gap = 16pt
  let col-w = (body-w - gap) / 2
  let top-max-h = 114pt
  for blk in tmpl.top {
    if blk.type == "lined_block" {
      let lh = 20pt + blk.at("lines", default: 3) * 24pt + 6pt
      if lh > top-max-h { top-max-h = lh }
    } else if blk.type == "task_list" {
      let th = 16pt + blk.at("count", default: 5) * 18pt + 6pt
      if th > top-max-h { top-max-h = th }
    }
  }
  let top-h = top-max-h

  for (idx, blk) in tmpl.top.enumerate() {
    let bx = if idx == 0 { ml } else { ml + col-w + gap }
    if blk.type == "lined_block" {
      lined-block(
        prof,
        bx,
        body-top,
        col-w,
        label-text: blk.at("label", default: "Weekend Plans"),
        lines: blk.at("lines", default: 3),
        spacing: 24pt,
      )
    } else if blk.type == "task_list" {
      task-list-block(
        prof,
        bx,
        body-top,
        col-w,
        label-text: blk.at("label", default: "Tasks"),
        count: blk.at("count", default: 5),
        spacing: 18pt,
      )
    }
  }

  let notes-y = body-top + top-h + 8pt
  let notes-h = body-bot - notes-y
  for blk in tmpl.bottom {
    if blk.type == "dot_notes" {
      dot-notes-block(
        prof,
        ml,
        notes-y,
        body-w,
        notes-h,
        label-text: blk.at("label", default: "Diary & Notes"),
      )
    }
  }
}

#let body-weekend-open-journal(prof, cfg, ml, body-top, body-bot, body-w) = {
  // Compact 3-line Highlights & Gratitude header + ~80% open 5 mm dotted journal
  // Landscape: Highlights rail left, full-height open journal right.
  if body-w > (body-bot - body-top) {
    let gap-ls = 14pt
    let hl-w-ls = 125pt
    let journal-w-ls = body-w - hl-w-ls - gap-ls
    lined-block(prof, ml, body-top, hl-w-ls, label-text: "Highlights & Gratitude", lines: 3, spacing: 21pt, color: "line")
    dot-notes-block(prof, ml + hl-w-ls + gap-ls, body-top, journal-w-ls, body-bot - body-top, label-text: "Open Journal")
    return
  }
  lined-block(prof, ml, body-top, body-w, label-text: "Highlights & Gratitude", lines: 3, spacing: 21pt, color: "line")
  let journal-y = body-top + 22pt + 3 * 21pt + 12pt
  dot-notes-block(prof, ml, journal-y, body-w, body-bot - journal-y, label-text: "Open Journal")
}

#let render-workday-body(variant, prof, cfg, ml, body-top, body-bot, body-w, ctx-extra: (:)) = {
  if variant == "deep-work" {
    body-workday-deep-work(prof, cfg, ml, body-top, body-bot, body-w)
  } else if variant == "cornell" {
    body-workday-cornell(prof, cfg, ml, body-top, body-bot, body-w)
  } else if variant == "reflection" {
    body-workday-reflection(prof, cfg, ml, body-top, body-bot, body-w)
  } else if variant != "classic" and crafted-alt-meta("workday", variant) != none {
    render-crafted-alternative(
      "workday",
      variant,
      prof,
      cfg,
      (
        ml: ml,
        mr: p-pt(prof.margins_pt.right),
        pw: p-pt(prof.page.width_pt),
        ph: p-pt(prof.page.height_pt),
        body_top: body-top,
        body_bot: body-bot,
        body_w: body-w,
        body_h: body-bot - body-top,
      ) + ctx-extra,
    )
  } else {
    body-workday-classic(prof, cfg, ml, body-top, body-bot, body-w)
  }
}

// Render one Day page for datetime `d`.
// Optional `variant-override` lets the Studio preview any workday/weekend variant directly.
#let day-page(prof, cfg, d, holidays-by-date: (:), variant-override: none, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)

  let year = cfg.year
  let ws = cfg.at("week_start", default: "monday")
  let opts = cfg.at("options", default: (:))
  let has-weekday-notes = opts.at("weekday_notes_page", default: false)
  let workday-variant = opts.at("workday_variant", default: "classic")
  let weekend-lighter = opts.at("weekend_lighter", default: true)
  let weekend-variant = opts.at("weekend_variant", default: if weekend-lighter { "plans-diary" } else { "same-as-workday" })

  let winfo = week-info(d, year: year, week-start: ws)
  let wlbl = lbl-week(winfo.iso_year, winfo.iso_week)
  let dlbl = lbl-day(d)
  let doy = d.ordinal()
  let diy = days-in-year(year)
  let is-weekend = d.weekday() >= 6

  let prev-d = d - duration(days: 1)
  let next-d = d + duration(days: 1)
  let prev-lbl = if prev-d.year() == year { lbl-day(prev-d) } else { none }
  let next-lbl = if next-d.year() == year { lbl-day(next-d) } else { none }

  let date-key = iso-date(d)
  let day-events = holidays-by-date.at(date-key, default: ())

  let pill = if (not is-weekend) and has-weekday-notes {
    ("Notes ›", lbl-day-notes(d))
  } else {
    none
  }

  page-anchor(dlbl)
  top-nav(
    prof,
    year: year,
    active: "day",
    active-month: d.month(),
    active-week-lbl: wlbl,
    active-week-num: winfo.iso_week,
    nav-tabs: header-nav-tabs(cfg),
    available: available,
  )

  day-header(
    prof, cfg, d, winfo, wlbl, doy, diy, prev-lbl, next-lbl, day-events,
    action-pill: pill,
    available: available,
  )

  // ---------- BODY (y = 140 .. 564 pt) ----------
  let day-ctx = (date: d, year: year, month: d.month(), day: d.day(), weekday: d.weekday(), holidays: day-events, available: available)
  if not is-weekend {
    let wv = if variant-override != none { variant-override } else { workday-variant }
    render-workday-body(wv, prof, cfg, ml, body-top, body-bot, body-w, ctx-extra: day-ctx)
  } else {
    let ev = if variant-override != none { variant-override } else { weekend-variant }
    if ev == "open-journal" {
      body-weekend-open-journal(prof, cfg, ml, body-top, body-bot, body-w)
    } else if ev == "same-as-workday" {
      render-workday-body(workday-variant, prof, cfg, ml, body-top, body-bot, body-w, ctx-extra: day-ctx)
    } else if ev != "plans-diary" and crafted-alt-meta("weekend", ev) != none {
      render-crafted-alternative(
        "weekend",
        ev,
        prof,
        cfg,
        (
          ml: ml,
          mr: mr,
          pw: pw,
          ph: p-pt(prof.page.height_pt),
          body_top: body-top,
          body_bot: body-bot,
          body_w: body-w,
          body_h: body-bot - body-top,
        ) + day-ctx,
      )
    } else {
      body-weekend-plans-diary(prof, cfg, ml, body-top, body-bot, body-w)
    }
  }

  let day-crumb = WEEKDAY_SHORT.at(d.weekday() - 1) + " " + pad2(d.day())
  page-footer(
    prof,
    (
      (str(year), lbl-year(year)),
      (MONTH_NAMES.at(d.month() - 1), lbl-month(year, d.month())),
      ("Week " + pad2(winfo.iso_week), wlbl),
      (day-crumb, dlbl),
    ),
    pad3(doy) + " / " + str(diy),
    available: available,
  )
}

// Optional paired notes page emitted right after each weekday (Mon to Fri).
// Shares the exact weekday header and supports 3 body styles: "dotted", "lined", or "blank" (nude).
#let day-notes-page(prof, cfg, d, holidays-by-date: (:), style-override: none, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let body-w = pw - ml - mr
  let body-top = p-pt(prof.zones_pt.body_top)
  let body-bot = p-pt(prof.zones_pt.body_bottom)
  let body-h = body-bot - body-top

  let year = cfg.year
  let ws = cfg.at("week_start", default: "monday")
  let opts = cfg.at("options", default: (:))
  let notes-style = if style-override != none { style-override } else { opts.at("weekday_notes_style", default: "dotted") }
  let winfo = week-info(d, year: year, week-start: ws)
  let wlbl = lbl-week(winfo.iso_year, winfo.iso_week)
  let dlbl = lbl-day(d)
  let dnlbl = lbl-day-notes(d)
  let doy = d.ordinal()
  let diy = days-in-year(year)

  let prev-d = d - duration(days: 1)
  let next-d = d + duration(days: 1)
  let prev-lbl = if prev-d.year() == year {
    if prev-d.weekday() <= 5 { lbl-day-notes(prev-d) } else { lbl-day(prev-d) }
  } else { none }
  let next-lbl = if next-d.year() == year {
    if next-d.weekday() <= 5 { lbl-day-notes(next-d) } else { lbl-day(next-d) }
  } else { none }

  let date-key = iso-date(d)
  let day-events = holidays-by-date.at(date-key, default: ())

  page-anchor(dnlbl)
  top-nav(
    prof,
    year: year,
    active: "day",
    active-month: d.month(),
    active-week-lbl: wlbl,
    active-week-num: winfo.iso_week,
    nav-tabs: header-nav-tabs(cfg),
    available: available,
  )

  day-header(
    prof, cfg, d, winfo, wlbl, doy, diy, prev-lbl, next-lbl, day-events,
    action-pill: ("‹ Day", dlbl),
    notes-mode: true,
    available: available,
  )

  if notes-style == "lined" {
    let step = 21pt
    let y = body-top + 14pt
    while y <= body-bot - 4pt {
      hrule(prof, ml, pw - mr, y, color: "faint", width: p-pt(prof.strokes_pt.hairline))
      y += step
    }
  } else if notes-style == "blank" {
    // Nude / completely blank open canvas below the weekday header
  } else if notes-style != "dotted" and crafted-alt-meta("notes", notes-style) != none {
    render-crafted-alternative(
      "notes",
      notes-style,
      prof,
      cfg,
      (
        kind: "day-notes",
        date: d,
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
      ),
    )
  } else {
    dot-notes-block(prof, ml, body-top, body-w, body-h, label-text: none)
  }

  let day-crumb = WEEKDAY_SHORT.at(d.weekday() - 1) + " " + pad2(d.day())
  page-footer(
    prof,
    (
      (str(year), lbl-year(year)),
      (MONTH_NAMES.at(d.month() - 1), lbl-month(year, d.month())),
      ("Week " + pad2(winfo.iso_week), wlbl),
      (day-crumb, dlbl),
      ("Notes", dnlbl),
    ),
    pad3(doy) + " / " + str(diy) + " · Notes",
    available: available,
  )
}
