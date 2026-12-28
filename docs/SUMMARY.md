# Summary

What we discussed and decided so far. Facts carry their source or are marked as unverified. Update this file when a decision changes.

## Goal

A custom, hyperlinked 2027 planner and diary for e-paper devices plus one color tablet (iPad Pro running GoodNotes):

- Templates built for my own workflow, not a generic store planner.
- Full year coverage.
- Navigation: year > month > week > day, plus projects and areas of interest.
- One source, rendered per device, tuned for each device's screen.

Target devices: Supernote Manta, reMarkable Paper Pro, and iPad Pro running GoodNotes.

## Feasibility

Yes, as a hyperlinked PDF opened as a document.

- Both devices follow internal links inside PDFs. Verified directly on Manta, reMarkable Paper Pro, and Supernote Nomad with `out/calibration.pdf`.
- Native template slots (the background chosen for a new notebook) are static images. They cannot carry links. Navigation therefore requires the PDF route.
- Trade-off: Supernote keyword and heading recognition works in native notes, not in annotated PDFs.

## Device facts

| | Supernote Manta | reMarkable Paper Pro | iPad Pro (GoodNotes) |
|---|---|---|---|
| Screen | 10.7", 1920 x 2560, 300 PPI, mono | 11.8", 1620 x 2160, 229 PPI, color | 12.9" (2048 x 2732) or 13" M4 (2064 x 2752), 264 PPI, sRGB color |
| Aspect | 3:4 | 3:4 | 3:4 |
| Source | supernote.com | from memory, not checked this session | apple.com spec sheets, not verified on device |

All are 3:4, so one page geometry serves all. Page size: 460.8 x 614.4 pt (162.6 x 216.8 mm). The iPad Pro screens are exactly 3:4, so the same page fills them edge-to-edge with no letterboxing. GoodNotes follows internal PDF links, and its toolbars are translucent overlays that hide in full-screen mode, so the rmpro clearances are safe there.

## Tooling decision

- Harness: a coding agent in a terminal (Claude Code or pi). Reason: real repo, git history, fast render loop, scripted device sync. Cowork works but is weaker for a multi-week project.
- Renderer: Typst is the target. Native internal links via labels, custom page sizes, date loops, sub-second `typst watch`.
- Prototype: `prototype/planner_sample.py` uses Python + ReportLab, because Typst could not be installed in the sandbox where the sample was made. The design ports 1:1 since all measurements are explicit.

## Definition model

Four layers:

1. Profile: device physics (page size, margins, line weights, fonts, tap size, color).
2. Components: reusable code blocks (nav bar, breadcrumbs, lines, dots, checkboxes, schedule, mini calendar).
3. Page types: YAML lists of components with parameters. Edited most often.
4. Content: year, holidays, projects, areas, reserved spare pages.

Preview at three levels: live PDF on screen, contact sheet of one page per type, a short sampler PDF on both devices.

## Design decisions (sample v0)

Sample: Friday 15 January 2027 (ISO week 02) and week 02 (11 to 17 Jan). Files in `samples/`.

- Style: modern diary, lots of white space, large light date numerals.
- Fonts: Poppins (Light, Regular, Medium) for display and text, Noto Sans Mono for labels and numbers.
- Day page: header with big date and week strip, schedule 07 to 21 at ~10 mm per hour with half-hour dotted ticks, Top 3, 7 tasks, dotted notes area.
- Week page: big week number, mini month with the week highlighted, intentions, 4-row habit tracker, 7 day cards plus a Next week card.
- Chrome: top tab bar (year, 12 months, week, Projects, Areas) at 20 pt = 7 mm tap height, footer breadcrumbs.
- Profiles: in v0 only colors differ. Manta uses neutral grays with a black accent. Paper Pro uses Catppuccin Latte grays with Latte blue accent.
- Calendar: ISO Monday week start; 1 to 3 Jan 2027 get a dedicated `2026-W53` week page at the start (53 week pages total).
- Content (Phase 1, `config/2027.yaml`): weekday Day keeps v0 layout; Sat/Sun use a lighter Weekend Day page (Plans + 5 tasks + large dotted diary); Week, Month, and Year keep the `SETUP.md` proposals; 6 editable starter projects + 6 spares and 5 starter areas + 3 spares, each with 1 overview + 2 linked dotted notes pages; 30-page back Notes pool (20 dotted, 5 lined, 5 blank) + Notes index; US federal (with observed dates) + Germany NRW public holidays. Exact total: 524 pages.

## Planned profile differences

Updated from Phase 2 calibration photos (`out/calibration.pdf` on both devices):

| Setting | Manta | Paper Pro | iPad (GoodNotes) | Why |
|---|---|---|---|---|
| Faint gray | #b4b4b4 | #b8bcc8 | #b8bcc8 (rmpro baseline) | On both e-paper panels #ddd/#eee hairlines wash out; #ccc is borderline on Paper Pro. Backlit sRGB renders hairlines more crisply; revisit after on-device calibration |
| Dot grid | #b0b0b0, r=0.65 pt | #a8aebd, r=0.65 pt | #a8aebd, r=0.65 pt (rmpro baseline) | #c8c8c8 at 0.55 pt nearly disappears on Paper Pro and is too faint on Manta |
| Line weight | 0.4 pt | 0.5 pt | 0.5 pt (rmpro baseline) | 300 PPI Manta resolves 0.4 pt crisply; 229 PPI Paper Pro needs 0.5 pt for gray rules |
| Left margin | 40 pt (14 mm) | 42.5 pt (15 mm) | 42.5 pt (mirrors rmpro) | Both e-paper devices open their vertical toolbar on the left (11 mm Manta, 12 mm Paper Pro), overlaying the page. GoodNotes tool rail is a translucent overlay, so rmpro clearance is safe |
| Top-right & bottom | Bottom 30 pt clear | Top-right 15 x 15 mm clear | Mirrors rmpro | Manta has a ~10 mm bottom page bar; Paper Pro has a top-right close (`x`) button. GoodNotes bars are translucent overlays that hide in full-screen mode |
| Accent | none (#111111) | #1e66f5 (Latte blue) | #1e66f5 (Latte blue) | Confirmed clean and legible on Paper Pro color panel; same accent keeps cross-device consistency |
| Hour height | 10 mm | 10 mm | 10 mm | Verified comfortable for writing on all devices |

Page order and page count stay identical across profiles.

## Risks

- Page order shift after writing starts moves handwriting onto the wrong page. Mitigation: freeze plus manifest check, reserved spare pages.
- Large link-heavy PDFs may turn pages slowly, mainly on reMarkable (expectation, not verified; test with full-year build in phase 5).
- Time: three weeks to 1 Jan 2027.

## Open questions

- Replace editable starter names in `config/2027.yaml` (6 projects, 5 areas) and add any personal fixed dates before `v2027.0` freeze.
- Whether Manta's bottom page bar is normally kept visible (currently assumed visible, with footer at y = 570 to 584 pt).

## Orientation-scoped adjustments (Dec 2026, PLAN.md phase 7 L7)

Decisions (confirmed by the user):

1. Portrait and landscape are separate coordinate systems and, for crafted items, separate module files: `<slug>.typ` and `<slug>.landscape.typ`. Crafting keeps the orientations in sync (both files from one design, dual verification); refinement edits and versions only the requested orientation's module.
2. Built-in pages keep their single adaptive file; landscape LLM changes edit only the landscape branch, enforced by a portrait pixel-identity guard (portrait before/after renders must be raster-identical) verified before persistence.
3. The annotator is orientation-scoped: sessions carry their own page dimensions and coordinates in that orientation's page space.

Status: part 1 landed (orientation-scoped annotator, orientation recorded on requests with a run-time gate, P0 URL-init bug fixed); part 2 (per-orientation modules, hash guards, portrait pixel-identity guard, bundles) is fully specified in the astra L7 triage artifacts.

## Landscape mode (Dec 2026, PLAN.md phase 7)

Decisions (all confirmed by the user):

1. Scope: landscape template variants ship as standalone exports (no-header PDFs, individual PDF ZIPs, native PPI PNG ZIPs) with a `-landscape` suffix, plus one complete full diary landscape PDF per profile as a separate deliverable. The frozen portrait 569-page manifest is never touched.
2. Built-in templates use adaptive re-layout: each renderer branches on the frame (`f.w > f.h`), no rotated-canvas shortcut. Most structured templates need real re-layout work.
3. LLM Studio gets a dual-orientation contract: one crafted `render()` that must look intentional in portrait AND landscape; verification compiles (manta, rmpro) x (portrait, landscape).
4. Packaging: `--orientation both|portrait|landscape`, default both, `-landscape` suffix naming per SETUP.md section 7.

Triage findings folded into the plan (astra review of phases 0 and 1):

- `tpl-geom()` embedded frame hardcodes 582 pt bottom; must derive from zones in L1 (portrait values preserved).
- Landscape zones are absolute y coordinates with translated bottom zones, never rotated or scaled portrait values (table in SETUP.md section 7).
- Manifest identity means ordered `(id, page)` record equality plus physical PDF page count, not just label lists; `freeze_check.py` permits appends so it is not an equality checker.
- A clean compile and identical manifest do not prove landscape usability: page families keep absolute `place()` positions that can overflow invisibly. Acceptance is split into structural parity (L1) and layout acceptance (L5).
- Templates must work in three host frames: standalone, diary Templates section, and section item pages (shortest frame).
- Logical pagination is invariant: landscape never changes page count, index capacities or header partitioning.
- `prof-landscape()` lives in a new `lib/orientation.typ`; orientation is an input, not a build mode.
- CI only triggers on PRs targeting main, so each stacked PR runs its checks locally; never run `just freeze` in this stack.

Open questions:

- Landscape toolbar and corner geometry on every device is unverified; a landscape calibration pass on device is needed before removing verify markers in SETUP.md section 7.
- Whether Manta's bottom page bar keeps its position and height in landscape is unknown.

## Long-term architecture decisions

- **Single local user home (`~/.local/cf-diary/`):** stores personal `configs/`, `profiles/`, private `templates/`, `annotations/`, `requests/`, `builds/`, and `feedback.json`, overriding read-only bundled defaults via an ephemeral Typst overlay so `brew`/`mise` upgrades never overwrite user data.
- **Distribution:** GitHub Actions builds compiled multi-arch `cf-diary` binaries + bundled fonts/templates into GitHub Releases, feeding both Mise (`github:codingfragments/diary`) and Homebrew (`codingfragments/homebrew-tap`).
- **Graphical page annotator:** interactive popup canvas (boxes, arrows, freehand sketches, numbered comment pins) exports composite `annotated.png` + exact `460.8 x 614.4 pt` coordinates into Vision LLM runners to create explicit versioned private templates (`v1`, `v2`, `v3`).

## Sources

- [Supernote: help me choose](https://supernote.com/pages/help-me-choose-supernote)
- [Templacity: Supernote templates](https://templacity.com/supernote/supernote-templates/)
- [Templacity: reMarkable planner](https://templacity.com/de/remarkable/remarkable-planner/)
- [onplanners: Supernote Manta templates](https://onplanners.com/digital-planners/supernote/manta)
- [Best Buy Q&A: reMarkable Paper Pro links](https://www.bestbuy.com/site/questions/remarkable-paper-pro-11-8-paper-tablet-with-marker-plus-and-premium-leather-book-folio-black/6598706/question/0112ced8-2a45-3c03-9e5d-d7ff94ae4edf)
- [reMarkable Paper Pro features](https://remarkable.com/products/remarkable-paper/pro/details/features)
- [reMarkable 3.9: handedness](https://blog.remarkable.com/blog/release-3-9-handedness-and-headlines)
- [reMarkable support: navigating](https://support.remarkable.com/articles/Knowledge/Navigating-on-your-reMarkable)
- [Supernote support: sidebar](https://support.supernote.com/en_US/using-the-new-sidebar)
