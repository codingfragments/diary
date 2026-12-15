# Summary

What we discussed and decided so far. Facts carry their source or are marked as unverified. Update this file when a decision changes.

## Goal

A custom, hyperlinked 2027 planner and diary for e-paper devices:

- Templates built for my own workflow, not a generic store planner.
- Full year coverage.
- Navigation: year > month > week > day, plus projects and areas of interest.
- One source, rendered per device, tuned for each device's screen.

Target devices: Supernote Manta and reMarkable Paper Pro.

## Feasibility

Yes, as a hyperlinked PDF opened as a document.

- Both devices follow internal links inside PDFs. Third-party planner sellers ship hyperlinked PDFs for both. reMarkable's own docs did not confirm link behavior, so test on device.
- Native template slots (the background chosen for a new notebook) are static images. They cannot carry links. Navigation therefore requires the PDF route.
- Trade-off: Supernote keyword and heading recognition works in native notes, not in annotated PDFs.

## Device facts

| | Supernote Manta | reMarkable Paper Pro |
|---|---|---|
| Screen | 10.7", 1920 x 2560, 300 PPI, mono | 11.8", 1620 x 2160, 229 PPI, color |
| Aspect | 3:4 | 3:4 |
| Source | supernote.com | from memory, not checked this session |

Both are 3:4, so one page geometry serves both. Page size: 460.8 x 614.4 pt (162.6 x 216.8 mm).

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

## Planned profile differences

| Setting | Manta | Paper Pro | Why |
|---|---|---|---|
| Faint gray | darker, about #b0b0b0 | as now | Mono panel may drop very light grays (expectation, not tested) |
| Line weight | 0.4 pt | 0.5 to 0.6 pt | Lower PPI renders thin lines with fewer pixels |
| Side margins | asymmetric, toolbar side | asymmetric, toolbar side | Measure on device |
| Accent | none | tabs, current day, area colors | Color only pays off on Paper Pro |
| Hour height | 10 mm | 10 mm or more | Pen feel, test on device |

Page order and page count stay identical across profiles.

## Risks

- Page order shift after writing starts moves handwriting onto the wrong page. Mitigation: freeze plus manifest check, reserved spare pages.
- Large link-heavy PDFs may turn pages slowly, mainly on reMarkable (expectation, not verified).
- Link survival on reMarkable is only partly confirmed.
- Toolbar occlusion of nav targets. See SETUP.md.
- Time: three weeks to 1 Jan 2027.

## Open questions

- Exact content per page type (my input).
- Project and area list for 2027.
- Week start: ISO Monday assumed.
- How to handle 1 to 3 Jan 2027, which fall in ISO week 2026-W53.
- Toolbar positions and gesture zones on both devices, to be measured.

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
