# Diary 2027 - Generation Pipeline and Typst Architecture

Technical deep dive into how `cf-diary` compiles a YAML configuration into verified, hyperlinked e-paper PDFs, why Typst was chosen over alternatives, how the Typst module graph is structured, and what automated invariants protect every release.

For exact millimeter/point specifications and page templates see [`docs/SETUP.md`](SETUP.md). For user-facing instructions see [`docs/MANUAL.md`](MANUAL.md).

---

## 1. Why Typst Was Chosen

The earliest prototype (`prototype/planner_sample.py`) was written in Python with ReportLab to prove visual proportions and internal link ergonomics. For the real 500+ page generator, **Typst** was selected as the production renderer over ReportLab, LaTeX, and HTML-to-PDF (Playwright/WeasyPrint).

| Criterion | Typst (chosen) | Python + ReportLab | LaTeX (`xelatex` / `lualatex`) | HTML + Headless Chromium |
|---|---|---|---|---|
| **Compile speed (577 pages)** | Seconds; single-page previews in ~150-300 ms | Slow pure-Python loops for 500+ pages | Very slow (2-3 passes for `.aux` refs) | Slow & heavy browser launch |
| **Internal hyperlinks** | Native semantic `label(...)` + `link(label(...))` resolved in one pass; strict compile error on broken links | Manual bookmark & rect math (`linkRect` coordinates by hand) | Fragile multi-pass `.aux` convergence | Inconsistent PDF annotation rects across Chromium versions |
| **Queryable page manifest** | Built-in `typst query` / `typst eval` exports exact `label -> page#` JSON directly from the document | Must track page numbers manually in Python | Requires custom `.aux` scraping | Not native; requires post-processing PDF |
| **Config & data ingestion** | First-class `yaml("config/2027.yaml")` and real programming loops (`for`, `datetime`, `duration`) | Good (Python) | Painful macro expansion & TeX escaping | Requires separate templating build step |
| **Precise geometry** | Exact `pt` and `mm` units with `place(top + left, dx, dy)` for fixed-canvas e-paper grids | Exact `pt` (verbose imperative canvas calls) | Good (`tikz`), very verbose | CSS pagination is notoriously imprecise for strict 1-page e-paper grids |
| **Distribution & runtime** | Single native binary + bundled `--font-path assets/fonts` (OFL fonts) | Python runtime + venv + ReportLab wheels | Multi-GB TeX Live installation | 300+ MB Chromium binary + flaky font rendering |
| **LLM editability** | Compact, readable functional syntax; fast compile-error feedback loop | Verbose coordinate boilerplate | Cryptic macro errors | Split HTML/CSS harder to enforce exact pt bounds |

Summary: Typst gives us **exact e-paper point geometry**, **compile-time verified semantic hyperlink graphs**, **sub-second live previews**, **native manifest queries for parity checks**, and a **self-contained distributable footprint** (via Homebrew and Mise) with zero TeX Live or headless browser dependencies.

---

## 2. End-to-End Generation Pipeline

Every preview, sampler, template export, and full diary build flows through the same deterministic pipeline:

```text
  [1. Inputs]
   Built-in appRoot (pkgshare)         User Data Home (~/.local/cf-diary/)
   - planner.typ                       - configs/<name>.yaml
   - lib/*.typ                         - profiles/<custom-or-override>.yaml
   - pages/*.typ                       - templates/{pages,lib}/*.typ (private overrides)
   - profiles/{manta,rmpro,nomad}.yaml - crafted/manifest.json + crafted/items/*.typ
   - assets/fonts/ (Poppins, Noto)
                  \                       /
                   v                     v
  [2. Ephemeral Typst Overlay Sandbox] (web/data-home.ts -> withTypstOverlay)
   - Copies immutable built-in .typ/.yaml sources to <dataDir>/tmp/ovl-<id>/
   - Symlinks bundled assets/fonts/
   - Overlays user configs, custom profiles, and private template overrides
   - Generates crafted/registry.typ dynamically from crafted/manifest.json
   - Never mutates installed appRoot or repo git files; cleaned up in finally {}
                  |
                  v
  [3. Typst Compilation] (typst compile --font-path assets/fonts ...)
   - Inputs: profile=<name>, config=config/<name>.yaml, mode=<mode>, [page_type=<id>]
   - Modes:
     * page          -> 1-page live PNG preview (rendered via pdftoppm -r 140)
     * sampler       -> 1 page per active type with working cross-links + contact sheet
     * full          -> complete 2027 diary (524-840+ pages) with strict label checks
     * templates     -> standalone headerless enabled templates (combined PDF + ZIP)
     * templates-all -> standalone headerless all templates (built-in + crafted)
                  |
                  v
  [4. Manifest Extraction & Parity Verification]
   - typst eval 'query(<planner-page>).map(...)' -> manifest-<profile>.json
   - Verifies:
     * Exact 1..N contiguous page numbering (no page overflow or blank spill pages!)
     * 100% unique semantic labels (no duplicate label collisions)
     * Exact byte-for-byte manifest parity across profiles (manta == rmpro)
     * Exact page-count match against TypeScript computePageBreakdown()
                  |
                  v
  [5. Rendering, Contact Sheets & PDF Geometry Audit]
   - pdftoppm -r 140 -png -> page preview PNGs
   - pages/contact-sheet.typ (web/contact-sheet.ts) -> native Typst contact sheets
     (zero ImageMagick dependency)
   - scripts/verify_pdf.py -> audits every PDF page size (460.8 x 614.4 pt) and
     every /Subtype /Link annotation rectangle against >= 7 mm tap targets and
     Supernote/reMarkable toolbar, corner, and bottom-bar safe zones
   - scripts/freeze_check.py -> enforces manifest.frozen.json immutability on
     default builds (no removed, inserted, or reordered frozen pages)
```

---

## 3. Typst Module Architecture

Every `.typ` file has a single, clear responsibility:

### Entry Point

- **`planner.typ`**:
  - Parses `--input` parameters (`profile`, `config`, `mode`, `page_type`) and loads YAML config + device profile.
  - Validates capacities eagerly (max 20 Projects, max 20 Areas, max 4 notes/item, max 54 Notes Pool pages, valid variants/styles/template slugs).
  - Computes `full-labels` up front and asserts label uniqueness (`_check-unique`) before emitting a single page.
  - Dispatches the 5 build modes (`page`, `sampler`, `full`, `templates`, `templates-all`) and joins pages cleanly with `pagebreak()`.

### Shared Libraries (`lib/`)

- **`lib/calendar.typ`**: Date arithmetic, ISO Monday vs Sunday week calculations (`year-weeks`, `week-info`, `month-calendar-rows`), leap-year handling, and holiday/fixed-date merging (`holidays-map`, `enabled-holidays`).
- **`lib/nav.typ`**: Core semantic label constructors (`lbl-year`, `lbl-month`, `lbl-week`, `lbl-day`, `lbl-day-notes`, `lbl-project`, `lbl-area`, `lbl-notes-index`, `lbl-template`, etc.), `page-anchor(id)` (which stamps BOTH the linkable `#label(id)` and the queryable `<planner-page>` metadata marker), and `safe-link(dest, available, body)`.
- **`lib/components.typ`**: Reusable typography and layout primitives (`p-pt`, `p-mm`, `p-col`, `sans`, `mono`, `hrule`, `vrule`, `section-label`, `top-nav`, `page-footer`, `mini-month`, `week-strip`, `dot-grid-box`, `schedule-block`, `priorities-block`, `task-list-block`, `lined-block`, `dot-notes-block`, `habit-tracker-block`).
- **`lib/adaptive.typ`**: Isolated adaptive navigation and crafted-page helpers (`adaptive-pill-bar`, `pills-fit-split`, `pill-est-width`, `lbl-hub`, `lbl-templates-index-page`, `templates-index-page-count`, `lbl-crafted-*`). Kept in its own dedicated module so upgrades remain 100% compatible even if a user has older private overrides of `lib/components.typ` or `lib/nav.typ` in `~/.local/cf-diary/templates/`.

### Crafted Plugin Glue (`crafted/`)

- **`crafted/registry.typ`**:
  - In the repository, this is a zero-overhead empty stub exporting empty `CRAFTED_ALTERNATIVES`, `CRAFTED_TEMPLATES`, and `CRAFTED_PAGES` tables so built-in builds match `manifest.frozen.json` 1:1.
  - Inside `withTypstOverlay`, `web/crafted.ts` (`generateCraftedRegistryTyp`) dynamically replaces `crafted/registry.typ` with static `#import "items/<slug>.typ"` statements and dispatchers for all user-crafted items in `~/.local/cf-diary/crafted/`.
  - Because Typst `#import` paths must be compile-time string literals, generating this glue file inside the overlay gives us full plugin extensibility while keeping each LLM-authored `.typ` file completely isolated.

### Page Templates (`pages/`)

| File | Renders |
|---|---|
| `pages/year.typ` | Year Overview (3x4 mini months + adaptive quick-jump pill bar) |
| `pages/month.typ` | Month Calendar Grid + Goals/Notes + adaptive companion pill bar + `month_variant` hook |
| `pages/week.typ` | Week Overview (Intentions, Habits, 2x4 day cards) + optional weekly companion strip + `week_variant` hook |
| `pages/day.typ` | 4 Workday variants, 3 Weekend variants, paired Weekday Notes page + crafted alternative hooks |
| `pages/projects.typ` | Projects Index (up to 20 slots) + Project Overview pages |
| `pages/areas.typ` | Areas Index (up to 20 slots) + Area Overview pages |
| `pages/notes.typ` | Notes Pool Index (with Custom & Crafted Diary band) + Dotted/Lined/Blank/Crafted Notes pages |
| `pages/extras.typ` | Annual Goals, Reading Log, TV & Film Log, Quarterly (Q1-Q4), Monthly Habits/Fitness/Gratitude/Review |
| `pages/templates.typ` | 18 built-in Structured & Paper templates + crafted templates + adaptive 2-to-3 col auto-paginating index + headerless export mode |
| `pages/hub.typ` | Adaptive Index Hub directory page (`lbl-hub()`) + `crafted-host-page` chrome wrapper |
| `pages/calibration.typ` | On-device toolbar safe-zone and 7 mm tap-target ruler calibration sheets |
| `pages/contact-sheet.typ` | Pure Typst contact-sheet composer used by `web/contact-sheet.ts` (zero ImageMagick) |

---

## 4. Compile-Time and Post-Build Invariants

The pipeline enforces five structural guarantees automatically:

1. **Zero Broken Links (`safe-link`)**:
   - In partial builds (`mode=page`, `mode=sampler`), `available` lists emitted labels so links to omitted pages render cleanly as unlinked text.
   - In full builds (`mode=full` with all standard sections enabled), `available: none` forces Typst to emit strict `link(label(dest))` calls so **any missing or misspelled label fails compilation immediately**.
2. **Exact 1-Page-Per-Template Geometry**:
   - Page templates position content via explicit `place(top + left, ...)` coordinates inside `[body_top .. body_bot]`. If any block accidentally overflows onto an extra page, the manifest check (`[x.page for x in m] == 1..N`) immediately catches the page-count discrepancy.
3. **Profile Parity (`manta == rmpro`)**:
   - Profiles (`profiles/*.yaml`) may only change margins, stroke weights, colors, and font sizes, never page count or order. Every multi-profile build diffs `manifest-manta.json` against `manifest-rmpro.json` and fails if a single label or page number differs.
4. **Hardware Safe Zones & 7 mm Tap Targets (`scripts/verify_pdf.py`)**:
   - Audits every `/Subtype /Link` rectangle across the entire compiled PDF (over 18,000 link rectangles in the default 577-page build) to guarantee every link is `>= 7 mm` on its short/minimum navigable dimension and stays outside Supernote Manta and reMarkable Paper Pro toolbar, gesture, and corner exclusion zones.
5. **Post-Freeze Page-Order Protection (`scripts/freeze_check.py`)**:
   - Compares `out/manifest.json` against `manifest.frozen.json` so once a diary year is frozen (`v2027.0`), no built-in page can ever be accidentally removed, inserted, or reordered (which would shift pen annotations on e-paper tablets).
