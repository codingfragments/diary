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
| Nav bar | 14 to 34 | Tab bar, 20 pt tall, faint rule at 40. Stays inside x = 42.5 to 418 pt (15 mm clear left and top-right). |
| Header | 50 to 130 | Big numeral, titles, local navigator (week strip or mini month), heavy rule at 130 |
| Body | 140 to 564 | Page type content |
| Footer | 570 to 584 | Breadcrumbs left, position counter right (sits above Manta's 10 mm bottom bar) |

Corners: measured on device. Paper Pro places its toolbar toggle in the top-left 15 x 15 mm corner and its document close (`x`) button in the top-right 15 x 15 mm corner. Both devices place their open vertical toolbar along the left edge (11 to 12 mm). Keep all tap targets clear of the left 15 mm strip and top-right 15 x 15 mm corner. The v0 sample violates this: the `2027` tab sits top left.

## 3. Page templates needed

| Page type | Count | Content (Phase 1 spec, in `config/2027.yaml`) | Links out |
|---|---|---|---|
| Year index | 1 | 12 mini months (dates and week numbers tappable), links to projects, areas, notes | months, weeks, days, indexes |
| Month | 12 | Month grid with room per day and holidays, month goals (4 lines), dotted notes | weeks, days, prev/next month |
| Week | 53 | Big week no., mini month, intentions (3 lines), 4-row habit tracker, 7 day cards, next week | days, month, prev/next week |
| Day (Mon to Fri) | 261 | Big date, week strip, selectable layout (`classic`, `deep-work`, `cornell`, `reflection`), optional paired dotted notes page (`notes-day-YYYY-MM-DD`) | week, month, prev/next day, optional day notes |
| Day (Sat, Sun) | 104 | Big date, week strip, selectable layout (`plans-diary`, `open-journal`, `same-as-workday`) | week, month, prev/next day |
| Projects index | 1 | Table of 6 starter projects + 6 spares with area, status, and notes links | each project and its notes |
| Project + notes | 36 | 12 slots (6 + 6 spares), each: 1 overview (Goal/Outcome, Next Actions, Log, Notes) + 2 dotted notes pages | projects index, area, own notes |
| Areas index | 1 | Table of 5 starter areas + 3 spares with focus and notes links | each area and its notes |
| Area + notes | 24 | 8 slots (5 + 3 spares), each: 1 overview (Purpose/Standards, Active Projects, Notes) + 2 dotted notes pages | areas index, projects, own notes |
| Notes index + pool | 31 | 1 tappable Notes index + 30 back-of-book pages (20 dotted, 5 lined, 5 blank) | notes index, each pool page |
| Calibration | 1, build only | Rulers, grid, tap sizes, gray and line steps (`pages/calibration.typ`) | none, not in the final PDF |

Week count: 53. `week_start` is configurable (`monday` default, or `sunday`). Under ISO Monday start, 1 to 3 Jan 2027 fall in ISO week 2026-W53 (`week-2026-W53`), followed by 2027 ISO weeks 01 to 52 (W52 ending Sun 2 Jan 2028). Under Sunday start, weeks run Sunday to Saturday anchored to Jan 1 (`week-2027-W01` starting Sun 27 Dec 2026 through `week-2027-W53` starting Sun 26 Dec 2027), owned by the month of their start Sunday (with week 1 owned by January).

Exact total: 1 + 1 + 36 + 1 + 24 + 12 + 53 + 365 + 1 + 30 = **524 pages** (Phase 1 spec).

The shipped architecture (unified `sections[]`, extras, optional Templates section, crafted pages) superseded this Phase 1 table. The canonical frozen full build is **569 pages** (`manifest.frozen.json`, see PLAN.md phase 6). Treat this table as history, not as the current page list.

Page order (frozen at `v2027.0`):

```
year index
projects index, then for each project (and spare): project page, notes 1, notes 2
areas index, then for each area (and spare): area page, notes 1, notes 2
for each month (01 to 12):
  month page
  for each week starting in that month: week page, then its day pages
notes index, then notes pool (20 dotted, 5 lined, 5 blank)
```

Weeks follow their Monday. Day pages always sit after their week page, so prev/next turning reads naturally.

## 4. Toolbars and gesture zones

Measured from `out/calibration.pdf` photos on both devices.

### reMarkable Paper Pro

- Open toolbar: vertical bar on the **left** edge (right-handed mode), **overlays** the page (no scaling or shift). Covers 0 to 12 mm from the left edge (`L6` at 6 to 13 mm is occluded except its 1 mm right edge; `L16` is clear).
- Top-left corner: circular collapse toggle fits inside 15 x 15 mm (roughly 11 x 11 mm).
- Top-right corner: circular document close (`x`) button sits inside 15 x 15 mm (roughly 12 x 12 mm from the top-right corner).
- Right edge (below top-right corner) and bottom edge: completely unobstructed (`R6` and `R16` fully visible).
- Rule: no tap targets in the left 15 mm (42.5 pt) strip or in the top-right 15 x 15 mm corner. Writing areas may extend closer to the left edge if desired, since the toolbar can be collapsed.

### Supernote Manta

- Open toolbar: vertical bar docked on the **left** edge, **overlays** the page (no scaling or shift). Covers 0 to 11 mm from the left edge (`L6` at 6 to 13 mm is mostly covered; `12 mm` dashed line runs along its outer edge; `L16` is clear).
- Bottom page bar: overlays roughly 9 to 10 mm (26 to 28 pt) along the bottom edge (undo/redo and `< 1/2 >` on the left, filename on the right). Keep footer text and tap targets at least 11 mm (30 pt) above the bottom edge (y <= 584 pt). Verify whether you normally keep this bottom bar open or hidden.
- Top edge (right of the left toolbar) and right edge: visually unobstructed (`R6` and `R16` fully visible, no top-right button). Keep an 8.5 mm (24 pt) right margin for comfortable pen handling near the bezel and sidebar slider.
- Rule: no tap targets in the left 14 to 15 mm (40 to 42.5 pt) strip or the bottom 11 mm (30 pt) strip.

### Consequences for the layout

- Navigation lives in a horizontal bar at the top, inset 15 mm from the left edge and 15 mm from the top-right corner so it clears both left toolbars and Paper Pro's top-right `x` button.
- Footer sits at y = 570 to 584 pt (11 mm clear of the bottom edge) so Manta's bottom page bar never covers breadcrumbs or page counters.
- Margins are asymmetric per profile: wider on the left (toolbar side) than on the right.
- Tap targets never sit closer than 3 mm to each other, so a pen tap does not hit the neighbor. Verified on device: internal PDF links work on all devices; 5 mm works across devices (tight on Nomad) and 7 mm is comfortable even on Nomad, so 7 mm (20 pt) remains the spec minimum.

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
| Day notes (optional, Mon to Fri) | `notes-day-2027-01-15` |
| Projects index | `projects` |
| Project | `project-<slug>`, spares `project-spare-01` |
| Project notes | `notes-project-<slug>-01`, `notes-project-<slug>-02` |
| Areas index | `areas` |
| Area | `area-<slug>`, spares `area-spare-01` |
| Area notes | `notes-area-<slug>-01`, `notes-area-<slug>-02` |
| Notes index | `notes-index` |
| Notes pool | `notes-pool-01` to `notes-pool-30` |
| Custom optional page | `custom-<slug>` |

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

Baseline values tuned from calibration photos on the e-paper devices (stored in `profiles/manta.yaml` and `profiles/rmpro.yaml`). The iPad profile (`profiles/ipad.yaml`, iPad Pro running GoodNotes) mirrors the Paper Pro values: its screen is exactly 3:4 at 264 PPI, so the shared 460.8 x 614.4 pt page fills it edge-to-edge, GoodNotes toolbars are translucent overlays that hide in full-screen mode, and it is a color panel. Not yet calibrated with on-device photos.

| Key | Manta | Paper Pro | iPad (GoodNotes) |
|---|---|---|---|
| `color` | false | true | true |
| `ink` | #111111 | #1f2330 | #1f2330 |
| `mid` | #666666 | #6c6f85 | #6c6f85 |
| `line` | #909090 | #8c90a4 | #8c90a4 |
| `faint` | #b4b4b4 (visible on 300 PPI mono; #ddd/#eee wash out) | #b8bcc8 (#ccc hairline barely visible; #ddd/#eee wash out) | #b8bcc8 (rmpro baseline; backlit sRGB renders hairlines more crisply) |
| `accent` | #111111 | #1e66f5 (Catppuccin Latte blue, verified crisp) | #1e66f5 (same as Paper Pro for consistency) |
| `line_weight` | 0.4 pt | 0.5 pt (0.3 to 0.4 pt look faint in gray) | 0.5 pt (rmpro baseline) |
| `dot_color` / `dot_radius` | #b0b0b0 / 0.65 pt | #a8aebd / 0.65 pt (#c8c8c8 0.55 pt nearly invisible) | #a8aebd / 0.65 pt (rmpro baseline) |
| `margin_left` / `margin_right` | 40 pt (14 mm) / 24 pt (8.5 mm) | 42.5 pt (15 mm) / 24 pt (8.5 mm), top nav inset 42.5 pt right | 42.5 pt / 24 pt, nav insets mirror rmpro (GoodNotes tool rail is a translucent overlay) |
| `margin_bottom` | 30 pt (10.6 mm, clears bottom bar) | 30 pt (unified footer zone) | 30 pt (unified footer zone) |
| `hour_height_mm` | 10 (verified comfortable) | 10 (verified comfortable) | 10 (rmpro baseline) |

Fonts for all: Poppins Light, Regular, Medium; Noto Sans Mono Regular and Bold. Avoid Inter, Roboto and Arial.

## 7. Landscape orientation

Landscape is a second rendering of the same source: same page types, same labels, same page order, only geometry and layout adapt. It is delivered as standalone template exports (Templates modes) plus one complete full diary PDF per profile. The frozen portrait build and its manifest are never touched.

### Orientation input

`--input orientation=portrait|landscape` for `planner.typ`, default `portrait`. It is independent of `mode` and orthogonal to profile and config. `both` exists only at the CLI and Studio layer, where it expands to two separate compilations; it never reaches Typst.

### Geometry

Landscape page size: 614.4 x 460.8 pt (216.8 x 162.6 mm), 4:3. Dimensions are produced by swapping the loaded profile's `width_pt` and `height_pt`; renderers never hardcode either page size. 1 pt on page = 1 pt on device, same as portrait.

### Zones (absolute coordinates, provisional)

Landscape zones are absolute y coordinates measured from the landscape page top edge. They are NOT rotated or scaled portrait values: the top zones keep their positions and the bottom zones translate by the change in page height, preserving the 30.4 pt bottom clearance and the 20 pt footer tap targets. Navigation stays a horizontal bar at the top.

| Zone | Portrait | Landscape |
|---|---:|---:|
| nav_top | 14 | 14 |
| nav_bottom | 34 | 34 |
| header_top | 50 | 50 |
| header_bottom | 130 | 130 |
| body_top | 140 | 140 |
| body_bottom | 564 | 410.4 |
| footer_top | 570 | 416.4 |
| footer_bottom | 584 | 430.4 |

No device has been calibrated in landscape yet. All landscape toolbar, corner and edge assumptions are unverified; a landscape calibration pass on device is required before any "verify" marker is removed here (same rule as section 1).

### Profile override block

Profiles may carry a `landscape:` block. Each nested dictionary (`margins_pt`, `nav_inset_pt`, `zones_pt`) merges field by field into the portrait values; a partial block never erases sibling fields. A profile without the block (or with a partial one) falls back to: swapped page dimensions, portrait margins and nav insets kept, and bottom zones translated to preserve their distance from the bottom edge.

Initial provisional values: rmpro and ipad keep margins and nav insets 42.5/24 with nav insets 42.5/42.5; manta and nomad keep 40/24 with nav insets 40/24. Validation (in Studio `validateProfile` and as Typst asserts, since raw `just build` bypasses Studio): positive dimensions, ordered zones, nav height at least 20 pt, footer clearance, and a positive body height.

### Logical pagination invariance

Landscape changes visual arrangement only: columns, rows, spacing, label widths. It never changes page count, page membership or label order. Index capacities stay fixed (Templates index: one page up to 30 entries, then 24 per page; section TOC: 12 or 24 per page; header partitioning: 6 pinned or 5 plus Others). Landscape may render these pages in more columns, never in fewer pages.

The landscape manifest must equal the portrait manifest as an ordered list of `(id, page)` records for the same config and crafted registry, and the physical PDF page count must equal the manifest length. Landscape manifests are separate files (`manifest-<profile>-landscape.json`). The portrait `manifest.frozen.json` and freeze guard are untouched.

### Export naming (canonical)

| Artifact | Portrait | Landscape |
|---|---|---|
| Full diary (just) | `planner-2027-rmpro.pdf` | `planner-2027-rmpro-landscape.pdf` |
| Full diary (Studio/CLI) | `diary-2027-full-rmpro.pdf` | `diary-2027-full-rmpro-landscape.pdf` |
| Templates no-header PDF | `templates-2027-all-rmpro-no-header.pdf` | `templates-2027-all-rmpro-no-header-landscape.pdf` |
| Individual PDFs ZIP | `templates-2027-all-rmpro-individual.zip` (`kanban-rmpro.pdf`) | `templates-2027-all-rmpro-individual-landscape.zip` (`kanban-rmpro-landscape.pdf`) |
| Individual PNGs ZIP | `templates-2027-all-rmpro-individual-png.zip` (`kanban-rmpro.png`) | `templates-2027-all-rmpro-individual-png-landscape.zip` (`kanban-rmpro-landscape.png`) |
| Manifest | `manifest-rmpro.json` | `manifest-rmpro-landscape.json` |

Temporary build directories, Studio artifact records, link counts and cache keys are keyed by orientation as well, so one orientation never overwrites the other's records. Landscape PNGs use the same export PPI per profile with swapped pixel dimensions (Manta 2560 x 1920, Paper Pro 2160 x 1620, Nomad 1872 x 1404, iPad 2560 x 1920 at the shared 300 PPI canvas; the iPad panel itself is 264 PPI, so its exports are canvas-native, not screen-native, same as portrait today).

### Landscape interaction exceptions (verify on device)

Two portrait interaction requirements cannot hold in landscape and are explicitly excepted:

1. Year index: 365 individual day targets plus 53 week targets at the 20 pt minimum cannot fit the landscape body area (about 167,200 pt squared of targets against about 148,600 pt squared of body). In landscape the Year index renders 12 readable mini months whose dates are visible but not individually tappable; the month cards, year and section destinations stay tappable at 20 pt minimum. Days remain reachable in the documented three taps: Year, then Month, then day. Portrait keeps the full day and week link set.
2. Tab row separation: the shipped portrait tab row uses compact 1.5 pt inter-tab gaps (below the 3 mm tap separation guidance in section 4). Landscape keeps parity with the shipped portrait behavior rather than a stricter standard: tab boxes widen to at least 20 pt, gaps stay 1.5 pt. Both orientations carry this exception; confirm on device whether the compact gap causes mis-taps before changing either.

### Adaptive layout contract

Every page and template renderer works from its frame dict (`f` for templates: `pw, ph, ml, mr, w, top, bot, h`; `ctx` for pages and alternatives: body bounds plus `pw` and `ph`). The rule: `f.w > f.h` selects the landscape arrangement, while row counts, spacing and detail levels must respect `f.h` and `f.bot`. Renderers never assume portrait heights or fixed y offsets from the portrait page.

Templates must work in all three host frames: standalone export (`tpl-bare:`, inset 20 pt), diary Templates section (`tpl:`, nav at top, footer zone bottom), and section item pages (reduced height under the section header). Known baselines: Kanban is 4 columns in portrait; both Slides variants (plain and dotted) need landscape arrangements; the paper grids derive from the frame and adapt freely.

### LLM dual-orientation craft contract

The two existing crafted signatures stay: templates use `render(prof, f)`, alternatives and diary pages use `render(prof, cfg, ctx)`. `ctx` already carries `pw`, `ph` and body bounds. Every newly crafted item must look intentional in BOTH orientations and branch on the frame dimensions; the craft prompt states both frame sizes and forbids hardcoded portrait-only coordinates.

Studio verification for a craft run compiles the preview page 4 times: (manta, rmpro) x (portrait, landscape), plus the selected profile when it is neither. Crafted items crafted before this contract are grandfathered portrait-only; their landscape export is best effort until refined.

### Orientation-scoped adjustments (L7, in progress)

Adjustments are scoped to the orientation they are asked for: portrait and landscape are separate coordinate systems and, for crafted items, separate module files.

- Crafted items get per-orientation modules: `crafted/items/<slug>.typ` (portrait) and `crafted/items/<slug>.landscape.typ` (landscape). Initial craft writes both from one design with dual verification (each compile exercises its own module); refinement edits and versions only the requested orientation's module, with the sibling hash-guarded byte-identical; the first landscape refinement of a grandfathered item seeds the landscape module from the portrait source as design reference. Grandfathered single-file items keep rendering both orientations from the portrait module. Versions are logical whole-item designs: each version records per-orientation source references (a landscape refine inherits the portrait reference), and switching to any version restores both modules. The registry dispatches by FULL page dimensions (`f.pw > f.ph` / `ctx.pw > ctx.ph`), never by body aspect.
- Built-in pages keep their single adaptive file. A landscape LLM change edits only the landscape branch of the target renderer, and the flow enforces portrait pixel-identity before/after so a landscape-only request can never alter the portrait diary. (Landing in L7 part 2.)
- The annotator is orientation-scoped (part 1, done): sessions carry their own orientation and page dimensions, coordinates live in the annotated orientation's page space, and the exported `annotations.json` + prompt state that space explicitly. The Device UI overlay stays portrait-only (it derives from portrait profile dimensions).
- Requests record their orientation. Landscape change requests are orientation-scoped end to end: built-in targets are verified by the portrait pixel-identity guard (target page + full portrait sampler rasters byte-identical before persistence, both storage modes, repo mode restores on violation) and crafted targets persist only through the touched orientation module (sibling hash-guarded). Landscape new-page requests stay rejected until orientation-scoped creation gets a design decision.
- Customization bundles carry both orientation modules (active and versioned history) with their lineage metadata; `/api/crafted/<slug>/source?orientation=landscape` serves the landscape module (with a fallback indicator for grandfathered items), and version history labels which orientation each version authored.

### Acceptance split

Structural parity (required from the plumbing phase on): clean compiles on all profiles, landscape manifest ordered-equal to portrait manifest, cross-profile parity, physical page count matches manifest.

Layout acceptance (required before the landscape full diary is called done): rendered PNG review per page family in landscape, link and safe-zone geometry audit. Until then, landscape full-diary output is experimental and full exports do not default to both orientations; the Templates exports may ship both once their layouts pass review.
