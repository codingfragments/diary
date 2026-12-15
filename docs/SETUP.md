# Setup

Page geometry, page templates, toolbar restrictions and the navigation structure. This is the spec the renderer implements. Values marked "verify" come from expectation or partial sources and must be confirmed with the calibration page (PLAN.md, phase 2).

## 1. Page geometry

| Item | Value |
|---|---|
| Page size | 460.8 x 614.4 pt = 162.6 x 216.8 mm, portrait, 3:4 |
| Scale | 1 pt on page = 1 pt on device for both devices (same aspect, full width) |
| Base margin | 24 pt (8.5 mm), overridden per profile on the toolbar side |
| Min tap target | 20 pt = 7 mm in both dimensions |
| Grid unit | 5 mm (14.17 pt) for dot grids |

Same geometry on both profiles. Only margins, grays, line weights and accent differ.

## 2. Page zones

Measured from the top edge, in pt.

| Zone | Top to bottom | Content |
|---|---|---|
| Nav bar | 14 to 34 | Tab bar, 20 pt tall, faint rule at 40 |
| Header | 50 to 130 | Big numeral, titles, local navigator (week strip or mini month), heavy rule at 130 |
| Body | 140 to 582 | Page type content |
| Footer | 590 to 604 | Breadcrumbs left, position counter right |

Corners: keep the top-left and top-right 15 x 15 mm free of tap targets until toolbar buttons are measured (see section 4). The v0 sample violates this: the `2027` tab sits top left.

## 3. Page templates needed

| Page type | Count | Content (v0 proposal) | Links out |
|---|---|---|---|
| Year index | 1 | 12 mini months, every date and week number tappable, list of projects and areas | months, weeks, days, indexes |
| Month | 12 | Month grid with room per day, month goals, notes | weeks, days, prev/next month |
| Week | 53 | Big week no., mini month, intentions, habits, 7 day cards, next week | days, month, prev/next week |
| Day | 365 | Big date, week strip, schedule 07 to 21, Top 3, tasks, notes | week, month, prev/next day, projects |
| Projects index | 1 | List of projects with status column | each project |
| Project | N + spares | Goal, outcome, next actions, log, notes | projects index, area, linked weeks |
| Areas index | 1 | List of areas | each area |
| Area | M + spares | Purpose, standards, active projects, notes | areas index, projects |
| Notes | pool | Dot grid, blank, lined variants | back to the owning page |
| Calibration | 1, build only | Rulers, grid, tap sizes, gray and line steps | none, not in the final PDF |

Week count: 53 because 1 to 3 Jan 2027 fall in ISO week 2026-W53. 2027 itself has ISO weeks 01 to 52, with W52 ending Sun 2 Jan 2028. Option: one 2026-W53 page at the start that covers 1 to 3 Jan.

Estimated total: 1 + 12 + 53 + 365 + indexes + projects, areas and notes, so 450 to 550 pages.

Page order (proposed):

```
year index
projects index, project pages (incl. spares)
areas index, area pages (incl. spares)
for each month:
  month page
  for each week starting in that month: week page, then its day pages
notes pool
```

Weeks follow their Monday. Day pages always sit after their week page, so prev/next turning reads naturally.

## 4. Toolbars and gesture zones

### reMarkable Paper Pro

- Toolbar is a vertical bar on the left edge in right-handed mode. Left-handed mode moves it to the right. The handedness setting exists since software 3.9 (reMarkable blog). The 3.9 notes mention the toolbar open on the right side of the display.
- The toolbar can be collapsed. A toggle button stays visible in a top corner when collapsed. Verify which corner and its size.
- Open toolbar overlays or shifts the page. Verify.
- Rule until verified: no tap targets in a 12 mm strip on the toolbar side and in the 15 x 15 mm toggle corner. Writing areas may extend into the strip, since users can collapse the toolbar to write.

### Supernote Manta

- Supernote devices have a side slider gesture on the right sidebar that opens the sidebar menu (Supernote support, documented for A5 X, A6 X, Nomad). Whether and where the Manta has the same zone: verify.
- In-document toolbar position, whether it floats or docks, and whether it can be hidden: unknown, verify on device.
- Rule until verified: no tap targets in a 10 mm strip on the right edge, and nothing critical in the top-right corner.

### Consequences for the layout

- Navigation lives in a horizontal bar at the top, away from both vertical toolbars. Keep it there.
- Margins are asymmetric per profile: wider on the toolbar side.
- Tap targets never sit closer than 3 mm to each other, so a pen tap does not hit the neighbor.

## 5. Navigation structure

### Hierarchy

```
Year 2027
 |-- Month (12)
 |    |-- Week (ISO, by Monday)
 |         |-- Day (7)
 |-- Projects index -- Project pages -- notes pages
 |-- Areas index ----- Area pages ---- notes pages
```

### Label scheme

All link targets use stable, date- or slug-based labels. Never page numbers.

| Target | Label |
|---|---|
| Year | `year-2027` |
| Month | `month-2027-01` |
| Week | `week-2027-W02`, `week-2026-W53` |
| Day | `day-2027-01-15` |
| Projects index | `projects` |
| Project | `project-<slug>`, spares `project-spare-01` |
| Areas index | `areas` |
| Area | `area-<slug>`, spares `area-spare-01` |
| Notes | `notes-<owner-label>-<n>` |

The build writes `manifest.json` mapping label to page number. The freeze check compares manifests (PLAN.md, phase 6).

### Link map (every page)

| Element | Position | Targets |
|---|---|---|
| Tab bar | top | `year-2027`, 12 months, current week, `projects`, `areas`. The active tab is filled with the accent. |
| Local navigator | header right | Day: week strip, each date to its day. Week: mini month, each row to its week. |
| Prev / next | header or footer | Same-level neighbor: day to day, week to week, month to month |
| Breadcrumbs | footer left | Year / Month / Week / Day, each to its page |
| Content links | body | Day: project chips to project pages. Week cards to days. Project: links to area. |

Every page reaches the year index in one tap and any day in at most three taps: Year > Month or Week > Day.

## 6. Profiles

| Key | Manta | Paper Pro |
|---|---|---|
| `color` | false | true |
| `ink` | #111111 | #1f2330 |
| `mid` | #6b6b6b | #6c6f85 |
| `line` | #9a9a9a | #9ca0b0 |
| `faint` | #c8c8c8, likely darker after calibration | #ccd0da |
| `accent` | #111111 | #1e66f5 (Catppuccin Latte blue) |
| `line_weight` | 0.4 pt | 0.5 to 0.6 pt, verify |
| `margin_left` / `margin_right` | 24 / wider, verify | wider / 24, verify (right-handed) |

Fonts for both: Poppins Light, Regular, Medium; Noto Sans Mono Regular and Bold. Avoid Inter, Roboto and Arial.
