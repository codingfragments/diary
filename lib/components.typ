// Shared profile-aware chrome and reusable page components for Diary 2027.
// All measurements respect calibrated margins & exclusion zones from profiles/*.yaml.

#import "calendar.typ": MONTH_NAMES, MONTH_LETTERS, weekday-letters, pad2, month-calendar-rows, week-info
#import "nav.typ": lbl-year, lbl-month, lbl-week, lbl-day, lbl-day-notes, lbl-projects, lbl-areas, safe-link

// Profile accessors
#let p-col(prof, key) = rgb(prof.colors.at(key))
#let p-pt(v) = v * 1pt
#let p-mm(v) = v * 1mm

#let sans(prof, size: 8pt, weight: "regular", color: "ink", tracking: 0pt, body) = {
  text(font: prof.fonts.sans, size: size, weight: weight, fill: p-col(prof, color), tracking: tracking, body)
}

#let mono(prof, size: 7pt, weight: "regular", color: "ink", tracking: 0pt, body) = {
  text(font: prof.fonts.mono, size: size, weight: weight, fill: p-col(prof, color), tracking: tracking, body)
}

// Absolute helper: draw horizontal rule across [x1, x2] at y from top.
#let hrule(prof, x1, x2, y, color: "line", width: none, dash: none) = {
  let sw = if width == none { p-pt(prof.strokes_pt.hairline) } else { width }
  let st = if dash == none { sw + p-col(prof, color) } else { (paint: p-col(prof, color), thickness: sw, dash: dash) }
  place(top + left, dx: x1, dy: y,
    line(start: (0pt, 0pt), end: (x2 - x1, 0pt), stroke: st)
  )
}

// Absolute helper: draw vertical rule at x from y1 to y2.
#let vrule(prof, x, y1, y2, color: "faint", width: none) = {
  let sw = if width == none { p-pt(prof.strokes_pt.hairline) } else { width }
  place(top + left, dx: x, dy: y1,
    line(start: (0pt, 0pt), end: (0pt, y2 - y1), stroke: sw + p-col(prof, color))
  )
}

// Uppercase monospace section heading (aligned with prototype look)
#let section-label(prof, title, color: "mid") = {
  mono(prof, size: 6.5pt, weight: "bold", color: color, tracking: 1.2pt)[#upper(title)]
}

// ---------- SHARED CHROME: TOP NAV BAR ----------
// Strictly inside x = nav_inset_pt.left (42.5 pt) .. PAGE_W - nav_inset_pt.right (418.3 pt)
// and y = nav_top (14 pt) .. nav_bottom (34 pt), clearing both left toolbars AND Paper Pro's top-right x.
#let top-nav(
  prof,
  year: 2027,
  active: "day",          // "year" | "month" | "week" | "day" | "section" | "projects" | "areas"
  active-month: none,     // 1..12
  active-week-lbl: none,
  active-week-num: none,
  nav-tabs: none,         // optional dynamic array of (text, w, dest, on) for unified sections[]
  available: none,
) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let nx1 = p-pt(prof.nav_inset_pt.left)
  let nx2 = p-pt(prof.nav_inset_pt.right)
  let nav-y = p-pt(prof.zones_pt.nav_top)
  let h = p-pt(prof.zones_pt.nav_bottom - prof.zones_pt.nav_top) // 20 pt = 7 mm

  // Landscape (SETUP.md section 7): the wider nav row widens tab advances so every
  // rendered box keeps at least the 20 pt tap minimum; portrait values unchanged.
  let ls = pw > p-pt(prof.page.height_pt)
  let yr-w = if ls { 34pt } else { 28pt }
  let m-w = if ls { 24pt } else { 17pt }
  let sec-w = w => if ls { w + 6pt } else { w }

  // Left-aligned calendar zone: 28 + 12*17 = 232 pt (+ 6 pt min gap = 238 pt)
  let cal-items = (
    (text: str(year), w: yr-w, dest: lbl-year(year), on: active == "year", underline: false),
  )
  for m in range(1, 13) {
    let is_on = (active == "month" or active == "day") and active-month == m
    let is_ul = active == "week" and active-month == m
    cal-items.push((
      text: MONTH_LETTERS.at(m - 1),
      w: m-w,
      dest: lbl-month(year, m),
      on: is_on,
      underline: is_ul,
    ))
  }

  // Right-aligned section tabs (flush to pw - nx2, staying clear of top-right 15x15 mm safe zone)
  let sec-items = if nav-tabs != none {
    nav-tabs.map(nt => (text: nt.text, w: sec-w(nt.w), dest: nt.dest, on: nt.on, underline: false))
  } else {
    (
      (text: "Projects", w: sec-w(52pt), dest: lbl-projects(), on: active == "projects", underline: false),
      (text: "Areas", w: sec-w(42pt), dest: lbl-areas(), on: active == "areas", underline: false),
    )
  }

  let draw-tab(it, tx) = {
    let bw = it.w - 1.5pt
    let cell = box(
      width: bw,
      height: h,
      radius: 4.5pt,
      fill: if it.on { p-col(prof, "accent") } else { none },
      align(center + horizon,
        mono(
          prof,
          size: 7.2pt,
          weight: if it.on { "bold" } else { "regular" },
          color: if it.on { "base" } else { "mid" },
        )[#it.text]
      )
    )
    place(top + left, dx: tx, dy: nav-y, safe-link(it.dest, available, cell))
    if it.underline {
      hrule(prof, tx + 3pt, tx + bw - 3pt, nav-y + h - 2.5pt, color: "ink", width: 1pt)
    }
  }

  let x = nx1
  for it in cal-items {
    draw-tab(it, x)
    x += it.w
  }
  x += 6pt

  if sec-items.len() > 0 {
    let sec-total-w = sec-items.fold(0pt, (acc, it) => acc + it.w)
    let sx = calc.max(x, pw - nx2 - sec-total-w + 1.5pt)
    for it in sec-items {
      draw-tab(it, sx)
      sx += it.w
    }
  }

  // Faint separator rule below nav bar (aligned flush with nav_inset_pt on both sides)
  hrule(prof, nx1, pw - nx2, p-pt(prof.zones_pt.nav_bottom + 6), color: "faint", width: p-pt(prof.strokes_pt.rule))
}

// ---------- SHARED CHROME: FOOTER BREADCRUMBS ----------
// Positioned at y = footer_top..footer_bottom (570..584 pt), clear above Manta's bottom bar.
#let page-footer(prof, crumbs, right-text, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let ml = p-pt(prof.margins_pt.left)
  let mr = p-pt(prof.margins_pt.right)
  let ft = p-pt(prof.zones_pt.footer_top)
  let fh = p-pt(prof.zones_pt.footer_bottom - prof.zones_pt.footer_top)

  // Subtle top rule above footer
  hrule(prof, ml, pw - mr, ft - 4pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))

  // Breadcrumbs left (20 pt tall = 7 mm tap height, ending at footer_bottom = 584 pt)
  let tap-h = 20pt
  let tap-top = p-pt(prof.zones_pt.footer_bottom) - tap-h
  let crumb-nodes = ()
  for (idx, item) in crumbs.enumerate() {
    let (label-text, dest) = item
    let is-last = idx == crumbs.len() - 1
    let piece = box(
      height: tap-h,
      inset: (left: if idx == 0 { 0pt } else { 3pt }, right: if idx == 0 { 6pt } else { 3pt }),
      align(left + horizon,
        mono(prof, size: 7pt, weight: if is-last { "bold" } else { "regular" }, color: if is-last { "ink" } else { "mid" })[#label-text]
      )
    )
    crumb-nodes.push(safe-link(dest, available, piece))
    if not is-last {
      crumb-nodes.push(box(height: tap-h, align(center + horizon, mono(prof, size: 7pt, color: "faint", " / "))))
    }
  }
  place(top + left, dx: ml, dy: tap-top, stack(dir: ltr, ..crumb-nodes))

  // Position counter right
  place(top + right, dx: -mr, dy: tap-top,
    box(height: tap-h, align(right + horizon, mono(prof, size: 7pt, color: "mid")[#right-text]))
  )
}

// ---------- HEADER LOCAL NAVIGATOR: WEEK STRIP (for Day pages) ----------
#let week-strip(prof, week-days, current-day, iso-week, week-lbl, year: 2027, week-start: "monday", notes-mode: false, available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let mr = p-pt(prof.margins_pt.right)
  let letters = weekday-letters(week-start: week-start)
  let cw = 21.5pt
  let ch = 36pt
  let total-w = 7 * cw
  let sx = pw - mr - total-w
  let stop = 68pt

  // "WEEK NN >" link above the strip (20 pt = 7 mm tap height)
  place(top + left, dx: sx + total-w - 64pt, dy: stop - 21pt,
    safe-link(week-lbl, available,
      box(width: 64pt, height: 20pt, align(right + horizon,
        mono(prof, size: 6.5pt, color: "mid", tracking: 0.4pt)[WEEK #pad2(iso-week) ›]
      ))
    )
  )

  for (i, d) in week-days.enumerate() {
    let x = sx + i * cw
    let on = d == current-day
    let in-year = d.year() == year
    let dest = if in-year {
      if notes-mode and d.weekday() <= 5 { lbl-day-notes(d) } else { lbl-day(d) }
    } else { none }
    let wd-col = if on { "base" } else if not in-year { "faint" } else if d.weekday() <= 5 { "mid" } else { "line" }
    let day-col = if on { "base" } else if not in-year { "faint" } else { "ink" }
    let cell = box(
      width: cw - 1.5pt,
      height: ch,
      radius: 5.5pt,
      fill: if on { p-col(prof, "accent") } else { none },
      align(center + horizon, stack(spacing: 4pt,
        mono(prof, size: 6.2pt, weight: if on { "bold" } else { "regular" }, color: wd-col)[#letters.at(i)],
        sans(prof, size: 10.5pt, weight: if on { "medium" } else { "regular" }, color: day-col)[#d.day()],
      ))
    )
    place(top + left, dx: x + 0.75pt, dy: stop, safe-link(dest, available, cell))
  }
}

// ---------- HEADER LOCAL NAVIGATOR: MINI MONTH (for Week pages) ----------
#let mini-month(prof, year, month, highlight-monday: none, week-start: "monday", available: none) = {
  let pw = p-pt(prof.page.width_pt)
  let mr = p-pt(prof.margins_pt.right)
  let rows = month-calendar-rows(year, month, week-start: week-start)
  let letters = weekday-letters(week-start: week-start)
  let cw = 14pt
  let rh = 11pt
  let total-w = 7 * cw
  let mx = pw - mr - total-w
  let mtop = 45pt

  // Month title linked to month page
  place(top + left, dx: mx, dy: mtop,
    safe-link(lbl-month(year, month), available,
      box(width: total-w, height: 10pt, align(left + horizon,
        mono(prof, size: 6pt, weight: "bold", color: "mid", tracking: 1pt)[#upper(MONTH_NAMES.at(month - 1))]
      ))
    )
  )

  // Weekday headers
  for i in range(7) {
    place(top + left, dx: mx + i * cw, dy: mtop + 11pt,
      box(width: cw, height: 9pt, align(center + horizon,
        mono(prof, size: 5.4pt, color: "line")[#letters.at(i)]
      ))
    )
  }

  // Week rows (each row links to its week page)
  for (r, row) in rows.enumerate() {
    let rt = mtop + 21pt + r * rh
    let winfo = week-info(row.at(0), year: year, week-start: week-start)
    let wlbl = lbl-week(winfo.iso_year, winfo.iso_week)
    let is-this = highlight-monday != none and row.at(0) == highlight-monday
    let row-box = box(
      width: total-w + 2pt,
      height: rh,
      radius: 4.5pt,
      fill: if is-this { p-col(prof, "accent") } else { none },
      inset: (x: 1pt),
      stack(
        dir: ltr,
        ..row.map(d => box(
          width: cw,
          height: rh,
          align(center + horizon,
            if d.month() != month {
              []
            } else {
              text(
                font: prof.fonts.sans,
                size: 6pt,
                weight: if is-this { "medium" } else { "regular" },
                fill: p-col(prof, if is-this { "base" } else { "ink" }),
                top-edge: "cap-height",
                bottom-edge: "baseline",
              )[#d.day()]
            }
          )
        ))
      )
    )
    place(top + left, dx: mx - 1pt, dy: rt, safe-link(wlbl, available, row-box))
  }
}

// ---------- REUSABLE BODY BLOCKS ----------

// Dot grid filling a bounded box at exact 5 mm spacing using calibrated dot color & radius.
#let dot-grid-box(prof, width, height) = {
  let step = p-mm(prof.grid.dot_spacing_mm)
  let r = p-pt(prof.strokes_pt.dot_radius)
  let dc = p-col(prof, "dot")
  let cols = calc.floor(width / step)
  let rows = calc.floor(height / step)
  let ox = (width - cols * step) / 2
  let oy = (height - rows * step) / 2
  box(width: width, height: height, clip: true, {
    for row in range(rows + 1) {
      for col in range(cols + 1) {
        place(top + left, dx: ox + col * step - r, dy: oy + row * step - r,
          circle(radius: r, fill: dc)
        )
      }
    }
  })
}

// Parse "HH:MM" into minutes from 00:00 (supports up to "24:00" = 1440)
#let parse-hhmm(s) = {
  let parts = str(s).split(":")
  int(parts.at(0)) * 60 + int(parts.at(1))
}

// Schedule timeline (e.g., 07 to 24 with optional working_hours windows and shaded exclusion zones)
#let schedule-block(
  prof,
  x,
  y,
  width,
  height,
  start-hour: 7,
  end-hour: 24,
  half-hour-ticks: true,
  working-hours: (),
) = {
  let intervals = end-hour - start-hour
  let header-h = 14pt
  let usable-h = height - header-h - 6pt
  let slot = usable-h / intervals
  let t0 = y + header-h
  let min-start = start-hour * 60
  let min-end = end-hour * 60
  let min-to-y(m) = t0 + ((m - min-start) / 60.0) * slot

  place(top + left, dx: x, dy: y, section-label(prof, "Schedule"))

  // Compute exclusion bands (complement of working-hours inside [min-start, min-end])
  if working-hours.len() > 0 {
    let clamped = ()
    for wh in working-hours {
      let s = calc.max(min-start, calc.min(min-end, parse-hhmm(wh.start)))
      let e = calc.max(min-start, calc.min(min-end, parse-hhmm(wh.end)))
      if e > s { clamped.push((s: s, e: e)) }
    }
    let sorted = clamped.sorted(key: it => it.s)
    // Merge overlapping windows
    let merged = ()
    for w in sorted {
      if merged.len() == 0 or w.s > merged.last().e {
        merged.push(w)
      } else {
        let prev = merged.pop()
        merged.push((s: prev.s, e: calc.max(prev.e, w.e)))
      }
    }
    // Shade non-working exclusion bands subtly (legible on e-paper, light enough to still write over)
    // Start at x + 28pt (aligned with half-hour ticks) so the working-hours T-bracket at x + 17..26pt stays clear
    let excl-fill = if prof.at("color", default: false) { rgb("#eef1f6") } else { rgb("#ededed") }
    let excl-x = 28pt
    let cursor = min-start
    for w in merged {
      if w.s > cursor {
        let y1 = min-to-y(cursor)
        let y2 = min-to-y(w.s)
        place(top + left, dx: x + excl-x, dy: y1,
          rect(width: width - excl-x, height: y2 - y1, fill: excl-fill, stroke: none)
        )
      }
      cursor = calc.max(cursor, w.e)
    }
    if cursor < min-end {
      let y1 = min-to-y(cursor)
      let y2 = min-to-y(min-end)
      place(top + left, dx: x + excl-x, dy: y1,
        rect(width: width - excl-x, height: y2 - y1, fill: excl-fill, stroke: none)
      )
    }

    // Crisp vertical accent spine on active working-hour windows
    for w in merged {
      let y1 = min-to-y(w.s)
      let y2 = min-to-y(w.e)
      vrule(prof, x + 21.5pt, y1, y2, color: "accent", width: 1.5pt)
      // Subtle tick mark at exact half-hour start/end boundaries
      if calc.rem(w.s, 60) != 0 {
        hrule(prof, x + 17pt, x + 26pt, y1, color: "accent", width: 0.9pt)
      }
      if calc.rem(w.e, 60) != 0 {
        hrule(prof, x + 17pt, x + 26pt, y2, color: "accent", width: 0.9pt)
      }
    }
  }

  // Base vertical spine
  vrule(prof, x + 22pt, t0, t0 + intervals * slot, color: "faint", width: p-pt(prof.strokes_pt.hairline))

  for i in range(intervals + 1) {
    let hr = start-hour + i
    let ty = t0 + i * slot
    let hr-lbl = if hr == 24 { "24" } else { pad2(hr) }
    place(top + left, dx: x, dy: ty - 3.5pt,
      box(width: 17pt, align(center,
        mono(prof, size: if intervals > 15 { 6.6pt } else { 7.2pt }, color: "mid")[#hr-lbl]
      ))
    )
    hrule(prof, x + 17pt, x + width, ty, color: "line", width: p-pt(prof.strokes_pt.hairline))
    if half-hour-ticks and i < intervals {
      hrule(
        prof,
        x + 28pt,
        x + width,
        ty + slot / 2,
        color: "faint",
        width: p-pt(prof.strokes_pt.hairline),
        dash: (1.2pt, 2.2pt),
      )
    }
  }
}

// Numbered priority list (e.g., Top 3)
#let priorities-block(prof, x, y, width, label-text: "Top 3", count: 3, spacing: 24pt) = {
  place(top + left, dx: x, dy: y, section-label(prof, label-text))
  for i in range(count) {
    let ty = y + 18pt + i * spacing
    place(top + left, dx: x, dy: ty - 5pt,
      box(width: 11pt, align(center,
        sans(prof, size: 12.5pt, weight: "light", color: "line")[#(i + 1)]
      ))
    )
    hrule(prof, x + 15pt, x + width, ty + 8pt, color: "line", width: p-pt(prof.strokes_pt.hairline))
  }
}

// Checkbox task list
#let task-list-block(prof, x, y, width, label-text: "Tasks", count: 7, spacing: 19pt) = {
  place(top + left, dx: x, dy: y, section-label(prof, label-text))
  let cb = 8.5pt
  for i in range(count) {
    let ty = y + 15pt + i * spacing
    place(top + left, dx: x + 1pt, dy: ty,
      rect(width: cb, height: cb, radius: 2pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"), fill: none)
    )
    hrule(prof, x + 15pt, x + width, ty + cb, color: "faint", width: p-pt(prof.strokes_pt.hairline))
  }
}

// Simple lined block (e.g., Intentions, Weekend Plans, Goal & Outcome)
#let lined-block(prof, x, y, width, label-text: "Notes", lines: 3, spacing: 19pt, color: "line") = {
  place(top + left, dx: x, dy: y, section-label(prof, label-text))
  for i in range(lines) {
    let ty = y + 20pt + i * spacing
    hrule(prof, x, x + width, ty, color: color, width: p-pt(prof.strokes_pt.hairline))
  }
}

// Labeled (or unlabeled when label-text is none/"") dotted notes area filling [y .. y + height]
#let dot-notes-block(prof, x, y, width, height, label-text: "Notes") = {
  let has-label = label-text != none and label-text != ""
  if has-label {
    place(top + left, dx: x, dy: y, section-label(prof, label-text))
  }
  let top-pad = if has-label { 13pt } else { 0pt }
  if height > top-pad + 10pt {
    place(top + left, dx: x, dy: y + top-pad, dot-grid-box(prof, width, height - top-pad))
  }
}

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

// Habit tracker (rows x 7 days of circles + label lines)
#let habit-tracker-block(prof, x, y, width, rows: 4, days: 7, week-start: "monday") = {
  let letters = weekday-letters(week-start: week-start)
  place(top + left, dx: x, dy: y, section-label(prof, "Habits"))
  let col-step = 12.5pt
  let grid-w = days * col-step
  let gx = x + width - grid-w

  for i in range(days) {
    place(top + left, dx: gx + i * col-step, dy: y,
      box(width: col-step, align(center, mono(prof, size: 5.5pt, color: "line")[#letters.at(i)]))
    )
  }

  for r in range(rows) {
    let ry = y + 13pt + r * 14pt
    hrule(prof, x, gx - 5pt, ry + 8pt, color: "faint", width: p-pt(prof.strokes_pt.hairline))
    for i in range(days) {
      let cx = gx + i * col-step + col-step / 2
      place(top + left, dx: cx - 3.4pt, dy: ry + 1.5pt,
        circle(radius: 3.4pt, stroke: p-pt(prof.strokes_pt.rule) + p-col(prof, "line"), fill: none)
      )
    }
  }
}
