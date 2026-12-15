// Calibration page template for Supernote Manta & reMarkable Paper Pro.
// Exact geometry from docs/SETUP.md: 460.8 x 614.4 pt (162.56 x 216.75 mm), 3:4.

#let PAGE_W = 460.8pt
#let PAGE_H = 614.4pt
#let MM = 1mm

#let INK = rgb("#111111")
#let MID = rgb("#555555")
#let LINE = rgb("#888888")
#let FAINT = rgb("#cccccc")
#let GRID_COL = rgb("#dddddd")
#let SAFE_COL = rgb("#888888")
#let ACCENT = rgb("#1e66f5")

#let mono(size: 6pt, weight: "regular", fill: INK, body) = {
  text(font: "Noto Sans Mono", size: size, weight: weight, fill: fill, body)
}

#let sans(size: 8pt, weight: "regular", fill: INK, body) = {
  text(font: "Poppins", size: size, weight: weight, fill: fill, body)
}

// Draw 10 mm grid + mm rulers on all four edges + toolbar/corner reference markers.
#let draw-grid-and-rulers() = {
  let w_mm = 162
  let h_mm = 216

  // 10 mm background grid
  for x in range(10, w_mm + 1, step: 10) {
    place(top + left, dx: x * MM, dy: 0mm,
      line(start: (0pt, 0pt), end: (0pt, PAGE_H), stroke: 0.35pt + GRID_COL)
    )
  }
  for y in range(10, h_mm + 1, step: 10) {
    place(top + left, dx: 0mm, dy: y * MM,
      line(start: (0pt, 0pt), end: (PAGE_W, 0pt), stroke: 0.35pt + GRID_COL)
    )
  }

  // Toolbar & corner exclusion reference markers (from docs/SETUP.md section 4)
  // Left 12 mm (Paper Pro toolbar), Right 10 mm (Manta sidebar)
  place(top + left, dx: 12mm, dy: 0mm,
    line(start: (0pt, 0pt), end: (0pt, PAGE_H), stroke: (paint: SAFE_COL, thickness: 0.5pt, dash: "dashed"))
  )
  place(top + right, dx: -10mm, dy: 0mm,
    line(start: (0pt, 0pt), end: (0pt, PAGE_H), stroke: (paint: SAFE_COL, thickness: 0.5pt, dash: "dashed"))
  )

  // Top-left and top-right 15 x 15 mm corner reserve boxes
  place(top + left, dx: 0mm, dy: 0mm,
    rect(width: 15mm, height: 15mm, stroke: (paint: MID, thickness: 0.6pt, dash: "dotted"), fill: none)
  )
  place(top + right, dx: 0mm, dy: 0mm,
    rect(width: 15mm, height: 15mm, stroke: (paint: MID, thickness: 0.6pt, dash: "dotted"), fill: none)
  )

  // Planned nav bar band (14 pt to 34 pt from top, per SETUP.md)
  place(top + left, dx: 12mm, dy: 14pt,
    line(start: (0pt, 0pt), end: (PAGE_W - 22mm, 0pt), stroke: (paint: ACCENT, thickness: 0.35pt, dash: "loosely-dotted"))
  )
  place(top + left, dx: 12mm, dy: 34pt,
    line(start: (0pt, 0pt), end: (PAGE_W - 22mm, 0pt), stroke: (paint: ACCENT, thickness: 0.35pt, dash: "loosely-dotted"))
  )

  // Top & Bottom mm rulers (origin = left edge)
  for x in range(1, w_mm + 1) {
    let is10 = calc.rem(x, 10) == 0
    let is5 = calc.rem(x, 5) == 0
    let tick = if is10 { 4.2mm } else if is5 { 2.8mm } else { 1.6mm }
    let sw = if is10 { 0.55pt } else { 0.35pt }
    place(top + left, dx: x * MM, dy: 0mm,
      line(start: (0pt, 0pt), end: (0pt, tick), stroke: sw + INK)
    )
    place(bottom + left, dx: x * MM, dy: 0mm,
      line(start: (0pt, 0pt), end: (0pt, -tick), stroke: sw + INK)
    )
    if is10 and x >= 20 and x <= 140 {
      place(top + left, dx: x * MM - 4mm, dy: 4.6mm,
        box(width: 8mm, align(center, mono(size: 5pt, fill: MID)[#x]))
      )
      place(bottom + left, dx: x * MM - 4mm, dy: -4.6mm,
        box(width: 8mm, align(center, mono(size: 5pt, fill: MID)[#x]))
      )
    }
  }

  // Left & Right mm rulers (origin = top edge)
  for y in range(1, h_mm + 1) {
    let is10 = calc.rem(y, 10) == 0
    let is5 = calc.rem(y, 5) == 0
    let tick = if is10 { 4.2mm } else if is5 { 2.8mm } else { 1.6mm }
    let sw = if is10 { 0.55pt } else { 0.35pt }
    place(top + left, dx: 0mm, dy: y * MM,
      line(start: (0pt, 0pt), end: (tick, 0pt), stroke: sw + INK)
    )
    place(top + right, dx: 0mm, dy: y * MM,
      line(start: (0pt, 0pt), end: (-tick, 0pt), stroke: sw + INK)
    )
    if is10 and y >= 20 and y <= 200 {
      place(top + left, dx: 4.6mm, dy: y * MM - 1.6mm,
        mono(size: 5pt, fill: MID)[#y]
      )
      place(top + right, dx: -4.6mm, dy: y * MM - 1.6mm,
        box(width: 7mm, align(right, mono(size: 5pt, fill: MID)[#y]))
      )
    }
  }

  // Safe-zone callout labels (tucked cleanly inside dashed lines)
  place(top + left, dx: 13mm, dy: 15.6mm,
    box(fill: white, inset: (x: 1.5pt, y: 0.5pt),
      mono(size: 4.8pt, fill: MID)[12mm L / 15x15 corner]
    )
  )
  place(top + right, dx: -11mm, dy: 15.6mm,
    box(fill: white, inset: (x: 1.5pt, y: 0.5pt),
      mono(size: 4.8pt, fill: MID)[15x15 corner / 10mm R]
    )
  )
}

#let tap-box(size-mm, label-text, dest: none, fill-col: white) = {
  let inner = box(
    width: size-mm * MM,
    height: size-mm * MM,
    fill: fill-col,
    stroke: 0.65pt + INK,
    radius: 1.5pt,
    align(center + horizon, mono(size: if size-mm <= 5 { 4.8pt } else { 5.8pt }, weight: "bold")[#label-text])
  )
  if dest != none {
    link(dest, inner)
  } else {
    inner
  }
}

#let section-title(title) = {
  block(below: 3.5pt, mono(size: 6.2pt, weight: "bold", fill: MID)[#upper(title)])
}

#let calibration-sheet(link-target: none) = {
  // Anchor label for page 1
  place(top + left, [#metadata("calibration") <cal-page-1>])
  draw-grid-and-rulers()

  // Central test card inside safe margins (x: 18mm .. 144.6mm, y: 20mm .. 160mm)
  place(top + left, dx: 18mm, dy: 20mm,
    box(width: PAGE_W - 36mm, {
      // Title bar
      block(
        width: 100%,
        fill: white,
        inset: (x: 4pt, y: 3pt),
        stroke: (bottom: 1pt + INK),
        below: 6pt,
        grid(
          columns: (1fr, auto),
          align: (left + bottom, right + bottom),
          sans(size: 13pt, weight: "medium")[Calibration Sheet],
          mono(size: 5.8pt, fill: MID)[460.8 x 614.4 pt · 162.6 x 216.8 mm · 10 mm grid]
        )
      )

      // 1. TAP TARGETS (5, 7, 9 mm with 3 mm gaps)
      block(
        width: 100%,
        fill: white,
        inset: 4.5pt,
        stroke: 0.4pt + FAINT,
        below: 6pt,
        {
          section-title("1. Tap Targets (5 / 7 / 9 mm · 3 mm spacing · tap to test link)")
          grid(
            columns: (auto, auto, auto, 1fr),
            column-gutter: 9pt,
            align: left + top,
            {
              mono(size: 5.2pt, fill: MID)[5 mm]
              v(3pt)
              stack(dir: ltr, spacing: 3mm,
                tap-box(5, "5a", dest: link-target),
                tap-box(5, "5b", dest: link-target),
                tap-box(5, "5c", dest: link-target),
              )
            },
            {
              mono(size: 5.2pt, fill: MID)[7 mm (spec min)]
              v(3pt)
              stack(dir: ltr, spacing: 3mm,
                tap-box(7, "7a", dest: link-target),
                tap-box(7, "7b", dest: link-target),
                tap-box(7, "7c", dest: link-target),
              )
            },
            {
              mono(size: 5.2pt, fill: MID)[9 mm]
              v(3pt)
              stack(dir: ltr, spacing: 3mm,
                tap-box(9, "9a", dest: link-target),
                tap-box(9, "9b", dest: link-target),
              )
            },
            {
              mono(size: 5.2pt, fill: MID)[Accent (7 mm)]
              v(3pt)
              let pill = box(
                width: 16mm, height: 7mm,
                fill: ACCENT, radius: 3pt,
                align(center + horizon, mono(size: 5.8pt, weight: "bold", fill: white)[LINK])
              )
              if link-target != none { link(link-target, pill) } else { pill }
            }
          )
        }
      )

      // 2. GRAY STEPS (#000 to #eee) + Profile Swatches
      block(
        width: 100%,
        fill: white,
        inset: 4.5pt,
        stroke: 0.4pt + FAINT,
        below: 6pt,
        {
          section-title("2. Gray Steps (#000 to #eee: fill, 0.5 pt rule, and label)")
          let grays = (
            "000", "111", "222", "333", "444", "555", "666", "777",
            "888", "999", "aaa", "bbb", "ccc", "ddd", "eee"
          )
          grid(
            columns: (1fr,) * 8,
            column-gutter: 3pt,
            row-gutter: 4pt,
            ..grays.map(g => {
              let c = rgb("#" + g + g)
              let lbl_col = if g in ("000", "111", "222", "333", "444", "555", "666", "777") { white } else { INK }
              stack(spacing: 1.8pt,
                box(width: 100%, height: 11pt, fill: c, stroke: 0.25pt + rgb("#aaaaaa"),
                  align(center + horizon, mono(size: 4.8pt, weight: "bold", fill: lbl_col)[#("#" + g)])
                ),
                line(length: 100%, stroke: 0.5pt + c),
                align(center, mono(size: 4.6pt, fill: c)[Sample])
              )
            }),
            // 16th cell: Paper Pro Latte Blue accent
            stack(spacing: 1.8pt,
              box(width: 100%, height: 11pt, fill: ACCENT, stroke: 0.25pt + rgb("#aaaaaa"),
                align(center + horizon, mono(size: 4.5pt, weight: "bold", fill: white)[#("#1e66f5")])
              ),
              line(length: 100%, stroke: 0.5pt + ACCENT),
              align(center, mono(size: 4.6pt, fill: ACCENT)[Accent])
            )
          )
          v(4pt)
          mono(size: 4.8pt, fill: MID)[
            Profiles: Manta (\#111 / \#6b6b6b / \#9a9a9a / \#c8c8c8) · Paper Pro (\#1f2330 / \#6c6f85 / \#9ca0b0 / \#ccd0da / \#1e66f5)
          ]
        }
      )

      // 3. LINE WEIGHTS (0.3 to 0.8 pt in 3 grays + dotted)
      block(
        width: 100%,
        fill: white,
        inset: 4.5pt,
        stroke: 0.4pt + FAINT,
        below: 6pt,
        {
          section-title("3. Line Weights (0.3 to 0.8 pt · solid ink / #9a9a9a / #c8c8c8 / dotted)")
          let weights = (
            ("0.3 pt", 0.3pt),
            ("0.4 pt", 0.4pt),
            ("0.5 pt", 0.5pt),
            ("0.6 pt", 0.6pt),
            ("0.7 pt", 0.7pt),
            ("0.8 pt", 0.8pt),
          )
          grid(
            columns: (30pt, 1fr, 1fr, 1fr, 1fr),
            column-gutter: 6pt,
            row-gutter: 5pt,
            align: (left + horizon, center + horizon, center + horizon, center + horizon, center + horizon),
            mono(size: 4.8pt, fill: MID)[Weight],
            mono(size: 4.8pt, fill: MID)[#("#111") solid],
            mono(size: 4.8pt, fill: MID)[#("#9a9a9a") line],
            mono(size: 4.8pt, fill: MID)[#("#c8c8c8") faint],
            mono(size: 4.8pt, fill: MID)[#("#9a9a9a") dotted],
            ..weights.map(((lbl, w)) => (
              mono(size: 5.5pt, fill: INK)[#lbl],
              line(length: 100%, stroke: w + INK),
              line(length: 100%, stroke: w + rgb("#9a9a9a")),
              line(length: 100%, stroke: w + rgb("#c8c8c8")),
              line(length: 100%, stroke: (paint: rgb("#9a9a9a"), thickness: w, dash: "dotted")),
            )).flatten()
          )
        }
      )

      // 4. DOT GRID & HOUR HEIGHT FEEL SAMPLE
      block(
        width: 100%,
        fill: white,
        inset: 4.5pt,
        stroke: 0.4pt + FAINT,
        below: 6pt,
        {
          section-title("4. Pen Feel: 5 mm Dot Grids & Schedule Hour Height (10 mm vs 12 mm)")
          grid(
            columns: (1fr, 1fr),
            column-gutter: 10pt,
            align: top,
            // Left: 5 mm dot grid comparison (left half #c8c8c8, right half #b0b0b0)
            {
              mono(size: 4.8pt, fill: MID)[5 mm dots: \#c8c8c8 (0.55) · \#b0b0b0 (0.65)]
              v(3pt)
              box(width: 100%, height: 32mm, stroke: 0.35pt + FAINT, {
                for row in range(1, 6) {
                  for col in range(1, 12) {
                    let dark = col >= 7
                    let r = if dark { 0.65pt } else { 0.55pt }
                    let dc = if dark { rgb("#b0b0b0") } else { rgb("#c8c8c8") }
                    place(top + left, dx: col * 5mm - r, dy: row * 5mm - r,
                      circle(radius: r, fill: dc)
                    )
                  }
                }
                place(top + left, dx: 32.5mm, dy: 1mm,
                  line(start: (0pt, 0pt), end: (0pt, 30mm), stroke: (paint: FAINT, thickness: 0.35pt, dash: "dashed"))
                )
              })
            },
            // Right: 10 mm vs 12 mm hour height writing test
            {
              mono(size: 4.8pt, fill: MID)[Hour row: 10 mm (08–09) vs 12 mm (10–11)]
              v(3pt)
              box(width: 100%, height: 32mm, {
                // 08:00 (10 mm)
                place(top + left, dy: 0mm, line(length: 100%, stroke: 0.45pt + rgb("#9a9a9a")))
                place(top + left, dy: 1.5mm, mono(size: 5.5pt, fill: MID)[08])
                place(top + left, dx: 12pt, dy: 5mm, line(length: 100% - 12pt, stroke: (paint: rgb("#cccccc"), thickness: 0.35pt, dash: "dotted")))
                // 09:00 (10 mm)
                place(top + left, dy: 10mm, line(length: 100%, stroke: 0.45pt + rgb("#9a9a9a")))
                place(top + left, dy: 11.5mm, mono(size: 5.5pt, fill: MID)[09])
                place(top + left, dx: 12pt, dy: 15mm, line(length: 100% - 12pt, stroke: (paint: rgb("#cccccc"), thickness: 0.35pt, dash: "dotted")))
                // 10:00 (12 mm)
                place(top + left, dy: 20mm, line(length: 100%, stroke: 0.55pt + INK))
                place(top + left, dy: 21.5mm, mono(size: 5.5pt, weight: "bold")[10 (12mm)])
                place(top + left, dx: 36pt, dy: 26mm, line(length: 100% - 36pt, stroke: (paint: rgb("#cccccc"), thickness: 0.35pt, dash: "dotted")))
                place(top + left, dy: 32mm, line(length: 100%, stroke: 0.45pt + rgb("#9a9a9a")))
              })
            }
          )
        }
      )

      // 5. FONT CHECK
      block(
        width: 100%,
        fill: white,
        inset: 4pt,
        stroke: 0.4pt + FAINT,
        grid(
          columns: (1fr, auto),
          align: (left + horizon, right + horizon),
          [
            #sans(size: 8.5pt, weight: "light")[Poppins Light 8.5] #h(6pt)
            #sans(size: 8.5pt, weight: "regular")[Regular] #h(6pt)
            #sans(size: 8.5pt, weight: "medium")[Medium] #h(6pt)
            #mono(size: 7pt)[Noto Sans Mono 7] #h(4pt)
            #mono(size: 7pt, weight: "bold")[Bold]
          ],
          mono(size: 5.2pt, fill: MID)[Page 1 / 2]
        )
      )
    })
  )

  // Edge-proximity 7 mm tap probes (centered between 170 and 180 mm, clear of ruler numerals)
  place(top + left, dx: 6mm, dy: 170.8mm,
    stack(dir: ltr, spacing: 3mm,
      tap-box(7, "L6", dest: link-target),
      tap-box(7, "L16", dest: link-target),
    )
  )
  place(top + left, dx: 36mm, dy: 172.8mm,
    box(width: PAGE_W - 72mm, fill: white, inset: (x: 3pt, y: 1.5pt),
      align(center, mono(size: 5pt, fill: MID)[Edge 7 mm tap probes (6 mm & 16 mm from each edge): test with toolbar open and closed])
    )
  )
  place(top + right, dx: -6mm, dy: 170.8mm,
    stack(dir: ltr, spacing: 3mm,
      tap-box(7, "R16", dest: link-target),
      tap-box(7, "R6", dest: link-target),
    )
  )
}

#let calibration-notes-page(back-target: <cal-page-1>) = {
  place(top + left, [#metadata("calibration-confirm") <cal-link-test>])

  pad(x: 24pt, y: 20pt, {
    // Top confirmation banner
    block(
      width: 100%,
      fill: rgb("#f3f5f9"),
      stroke: 0.8pt + ACCENT,
      radius: 4pt,
      inset: 9pt,
      below: 10pt,
      grid(
        columns: (1fr, auto),
        align: (left + horizon, right + horizon),
        {
          sans(size: 12.5pt, weight: "medium", fill: INK)[PDF Link Test Passed]
          linebreak()
          sans(size: 7.8pt, fill: MID)[Internal PDF link from Page 1 worked. Tap a return target to go back.]
        },
        link(back-target,
          box(
            fill: ACCENT, radius: 4pt, inset: (x: 10pt, y: 6.5pt),
            mono(size: 7.5pt, weight: "bold", fill: white)[← Back to Sheet]
          )
        )
      )
    )

    // Small return targets (aligned on bottom baseline)
    block(below: 10pt, {
      mono(size: 5.8pt, weight: "bold", fill: MID)[RETURN TAP TARGETS (5 / 7 / 9 MM)]
      v(3pt)
      grid(
        columns: (auto, auto, auto),
        column-gutter: 5mm,
        align: bottom,
        tap-box(5, "5", dest: back-target),
        tap-box(7, "7", dest: back-target),
        tap-box(9, "9", dest: back-target),
      )
    })

    // Measurement checklist to fill in with the pen on each device
    block(below: 8pt, {
      sans(size: 10.5pt, weight: "medium")[Device Measurement Log]
      v(1.5pt)
      sans(size: 7.5pt, fill: MID)[Write observations here, then record them in docs/SETUP.md (sections 4 and 6).]
    })

    let fields = (
      "Device & handedness (Manta / Paper Pro · R / L)",
      "Open toolbar side & occluded width (mm)",
      "Collapsed toggle corner & size (mm x mm)",
      "Open toolbar behavior (overlays vs shifts page)",
      "Edge / sidebar gesture zone width (mm)",
      "Smallest reliable tap target (5 / 7 / 9 mm) & edge probes (L6/L16/R6/R16)",
      "Faintest visible 0.5 pt rule gray (#aaa .. #eee)",
      "Best hairline weight (0.3 .. 0.8 pt) & preferred dot grid (#c8c8c8 vs #b0b0b0)",
      "Preferred schedule hour height (10 mm vs 12 mm)",
    )

    for f in fields {
      block(below: 7pt, width: 100%, {
        mono(size: 5.8pt, fill: MID)[#f]
        v(11pt)
        line(length: 100%, stroke: 0.45pt + LINE)
      })
    }

    // Extra notes area
    v(2pt)
    grid(
      columns: (1fr, auto),
      align: (left + horizon, right + horizon),
      mono(size: 5.8pt, weight: "bold", fill: MID)[NOTES],
      mono(size: 5.2pt, fill: MID)[Page 2 / 2]
    )
    v(3pt)
    box(width: 100%, height: 92pt, stroke: 0.4pt + FAINT, {
      for row in range(1, 7) {
        for col in range(1, 29) {
          place(top + left, dx: col * 5mm, dy: row * 5mm, circle(radius: 0.5pt, fill: rgb("#b8b8b8")))
        }
      }
    })
  })
}
