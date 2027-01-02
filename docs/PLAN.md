# Plan

Target: a frozen, hyperlinked 2027 planner on both devices before 1 Jan 2027. Fallback: if iteration runs late, ship January in full plus a stable year, month and week skeleton. Structure must be frozen; visual polish can follow as long as page order does not change.

Tick boxes as work lands. Keep dates current.

## Phase 0: Project setup (by 13 Dec)

- [x] Repo skeleton, docs, prototype sample
- [x] `git init`, first commit
- [x] Install Typst (`brew install typst`) and a PDF viewer that auto-reloads (Skim), plus Poppins and Noto Sans Mono fonts
- [x] Decide week start (ISO Monday) and the 2026-W53 handling for 1 to 3 Jan (dedicated `2026-W53` page)

## Phase 1: Content definition (by 15 Dec, my input)

- [x] Write down what each page type must hold, from current habits (see `SETUP.md`, page templates, and `config/2027.yaml`)
- [x] List projects and areas for 2027, plus spare slots for each (6 projects + 6 spares, 5 areas + 3 spares, 2 linked notes pages each, editable placeholders in `config/2027.yaml`; plus 30-page back Notes pool)
- [x] Holidays and fixed dates to print (US federal + Germany NRW 2027 in `config/2027.yaml`, plus `fixed_dates` hook)

## Phase 2: Calibration (by 16 Dec)

- [x] Build a calibration page: mm rulers on all four edges, a 10 mm grid, labeled tap targets of 5, 7 and 9 mm, gray steps from #000 to #eee, line weights 0.3 to 0.8 pt (`pages/calibration.typ`, `calibration.typ`, `out/calibration.pdf`)
- [x] Load it on both devices, open and close toolbars, note occluded areas and gesture zones (verified links work on all devices, 7 mm tap floor comfortable even on Nomad, 10 mm hour height comfortable)
- [x] Record results in SETUP.md (toolbars section) and set per-profile margins (`profiles/manta.yaml`, `profiles/rmpro.yaml`)

## Phase 3: Port to Typst and data model (by 18 Dec)

- [x] Target layout:

```
config/2027.yaml       year, week start, holidays, projects, areas, spares
profiles/manta.yaml    page size, margins, line weights, grays, accent off
profiles/rmpro.yaml
pages/*.typ            one file per page type
lib/calendar.typ       pure date, ISO week, and holiday helpers
lib/components.typ     nav, breadcrumbs, lines, dots, checkbox, schedule, mini month
lib/nav.typ            label scheme, safe links, and manifest anchors
planner.typ            entry point, page order
justfile               renders all profiles, sampler, manifest parity, PNG previews
```

- [x] Port day (weekday + lighter weekend) and week pages from `prototype/planner_sample.py`
- [x] Page types read their block list from YAML (`config/2027.yaml`)

## Phase 4: Page types (by 22 Dec)

- [x] Year index, month, week, day (weekday + weekend), projects index, project, areas index, area, notes index, notes (dotted/lined/blank), calibration
- [x] Sampler build: 12-page sampler PDF (one page per type) with working links (`just sampler`) plus full 524-page dual-profile build (`just build`, 16,136 links, 1:1 manifest parity)
- [x] Contact sheet PNG for both profiles (`out/contact-sheet-manta.png`, `out/contact-sheet-rmpro.png`)

## Phase 5: Device iteration (by 28 Dec, 3 to 5 rounds)

- [x] Pre-freeze full-year audit on both profiles: `scripts/verify_pdf.py` audited all 577 pages and 18,036 link rects across Manta and Paper Pro (zero toolbar, corner, bottom-bar, or out-of-bounds violations; 1:1 manifest parity)
- [x] Tune per profile: grays, line weights, working-hours exclusion shading (`07:00` to `24:00`), margins, and 2027 areas/projects (`config/2027.yaml`, `profiles/manta.yaml`, `profiles/rmpro.yaml`)
- [ ] Final on-device pen & speed pass: load `out/planner-2027-manta.pdf` and `out/planner-2027-rmpro.pdf` on both devices and confirm page-turn speed and link tap reliability before tagging `v2027.0`

## Studio Web App & Configurable LLM Runner

- [x] Local Diary 2027 Studio web app (`web/`): grouped section picker, 4 workday + 3 weekend layout variants, Mon/Sun week start, direct counts, live Typst preview, PDF downloads, feedback log
- [x] CLI switches (`--enable-llm`, `--llm-mode pi|gateway`, `--llm-model`, `--llm-thinking`, `--llm-gateway`, `--llm-api-key-env`, `--inbox-dir`) with LLM disabled by default
- [x] Offline request inbox (`~/.local/cf-diary/requests/`) saving structured Markdown and JSON when LLM execution is disabled (and as an audit copy when enabled)
- [x] Dual LLM runner: bare `pi` headless (`--no-extensions --no-mcp --no-skills --no-session --mode json`) using AI Gateway by default, plus configurable Direct OpenAI-compatible AI Gateway HTTP tool-calling runner
- [x] Real-time SSE progress bar (0 to 100 percent), elapsed timer, live streaming log console, and Cancel button for both LLM runs and PDF builds

## Phase 6: Freeze (by 30 Dec)

- [x] Build writes `manifest.json` (page label to page number) and stores `manifest.frozen.json` (`just freeze`)
- [x] `just build` / `just freeze-check` fails if a new manifest reorders, shifts, or removes any frozen page (`scripts/freeze_check.py`)
- [x] Backup script (`just backup`) copies final PDFs, frozen manifest, config, profiles, and `SHA256SUMS.txt`
- [ ] Tag `v2027.0` once final on-device check is confirmed, load final PDFs on both devices, and run `just backup`

## After freeze

- Visual changes allowed if the manifest check passes.
- New projects go into reserved spare pages, never inserted.
- Re-render, verify manifest, replace the PDF on the device only if the device keeps annotations by page index. Test this once with a throwaway copy first.

## Phase 7: Landscape mode (L0 to L6, stacked PRs)

One PR per sub-phase, each stacked on the previous, none merged until the stack is accepted. CI only triggers on PRs targeting `main`, so every stacked PR runs its acceptance checks locally before the next one starts. Never run `just freeze` inside this stack (it would rewrite the frozen manifest).

### L0: Docs (this is the spec, see SETUP.md section 7)

- [x] Landscape section in `docs/SETUP.md`: orientation input, geometry, provisional zones, profile override block, logical pagination invariance, canonical export naming, adaptive layout contract, LLM dual-orientation craft contract, acceptance split
- [x] Decisions and triage findings recorded in `docs/SUMMARY.md`

### L1: Orientation plumbing

- [ ] `lib/orientation.typ` with `prof-landscape(prof)`: swap page dims, deep-merge nested `landscape:` overrides, fallbacks for absent and partial blocks, bottom zones translated to preserve bottom clearance
- [ ] `planner.typ`: read and assert `orientation=portrait|landscape`, resolve the effective profile exactly once; portrait default byte-identical to today
- [ ] Fix `tpl-geom()` embedded frame to derive from zones (`nav_bottom + 14` top, `footer_bottom - 2` bottom), preserving the current portrait 48/582 values
- [ ] `landscape:` blocks in all four built-in profiles, provisional values, verify markers
- [ ] `validateProfile()` landscape validation in `web/config-utils.ts` plus tests (absent, partial, valid, malformed)
- [ ] Structural parity: landscape sampler and full compiles on all profiles, ordered `(id, page)` manifest equality vs portrait, separate `manifest-<profile>-landscape.json`, cross-profile parity diffs, physical PDF page count check
- Acceptance: `just check`, `just build`, freeze check pass unchanged; portrait default equals explicit portrait; landscape geometry smoke tests; absent and partial override tests green

### L2: Templates adaptive re-layout

- [x] All 22 built-in templates adapt via frame (`f.w > f.h`), including both Slides variants (shared `slide-grid` helper, 3 x 2 landscape); Kanban widens to 6 lanes in landscape (accent follows DOING by name); Future Log 3 x 2 in landscape
- [x] Landscape re-layout for the overflow renderers: meeting-notes (60/40 split), one-on-one (30/40/30 columns), brain-dump (capture + 3 triage columns), finance (36/64 split, derived rows at 18 pt+ pitch), mood-sleep (70/30 split, derived graph height), travel (34/38/28 columns), decision-journal (context + 3 x 2 grid), project-overview and area-overview (stack left, full-height notes right); counts derive from the frame via `tpl-fit-lines` / `tpl-fit-tasks`
- [x] Verified in all three host frames: `tpl-bare:` standalone, `tpl:` diary section, `notes-alt:` section item pages
- [x] Portrait regression: 48 rasters (22 bare pages + 26 diary and section single pages) pixel-identical against the pre-L2 baseline
- Acceptance: landscape matrix of 180 renders (22 templates x 3 hosts x 4 profiles) compiles with correct page counts and sizes; automated text-bounds audit passes (no word outside page, below footer zone, or into right margin); contact sheet at `out/l2-landscape/contact-tpl-rmpro-landscape.png` for human review

### L3: LLM Studio dual-orientation craft

- [x] `buildCraftLlmPrompt` states both frame sizes and the branch-on-frame rule for both signatures (`render(prof, f)` branches on `f.w > f.h`, `render(prof, cfg, ctx)` on `ctx.pw > ctx.ph`); self-verification commands cover both orientations and the mandatory profiles with the active configuration; runner-aware wording (sampler-only tools must not claim orientation verification)
- [x] Craft flow verification: mandatory matrix of (manta, rmpro, selected profile) x (portrait, landscape) compiles inside the overlay; failure blocks save; Before/After snapshots and live preview render in the selected orientation with `-landscape` suffixed snapshot names and orientation-aware historical diff resolution
- [x] Orientation-aware preview requests and cache keys, preserving semantic page IDs: `/api/preview` and `renderSinglePagePng` accept `orientation` (default portrait, invalid values rejected with 400), `computePreviewCacheKey` includes orientation, Studio gets a Landscape toggle (state, URL round-trip, Back/Forward correctness) and craft/refine payloads carry the selected orientation
- [x] Annotator popup, general revision prompt and coordinate overlays stay portrait-only, now with explicit UI guards: annotator and Request-LLM-Change buttons disable in landscape (including URL-driven entry), Device UI overlay hidden in landscape
- Acceptance: prompt contract unit tests, cache key orientation tests, preview API tests (invalid orientation 400, landscape IHDR 1195 x 896 at 140 dpi) pass; live studio check: portrait 896 x 1195, landscape 1195 x 896; the 2 pre-existing fixture integration failures are unchanged

### L4: Exports and orientation packaging

- [x] `--orientation both|portrait|landscape` (default both) in CLI and Studio for templates, templates-all and all modes, following SETUP.md section 7 naming; explicit landscape/both rejected with 400 for full and sampler until L5; kit diary stays portrait exactly once per profile
- [x] Temporary directories, archive members, artifact records, manifests and link counts keyed by orientation (portrait keys unchanged; landscape keys suffixed, template families in kit builds namespaced `templates-<profile>-landscape`)
- [x] Full diary landscape PDFs deferred to L5 as planned; full exports stay portrait-only
- [x] Native PPI landscape PNGs (Manta 2560 x 1920, Paper Pro 2160 x 1620, Nomad 1872 x 1404, iPad 2560 x 1920 at the shared 300 PPI canvas; SETUP.md corrected: iPad exports are canvas-native, not screen-native, same as portrait today)
- [x] Studio build modal gains a Template orientation select (Both / Portrait / Landscape, disabled for full and sampler); selection travels via URL (`buildOrientation`), build request payload, and the estimate copy; `justfile` passes `--orientation` through `build-all`, `templates`, `templates-all`
- Acceptance: CLI end-to-end both-orientation build verified (names, 22 members per ZIP, IHDR dims, no leftover scratch files, full+landscape rejected); web tests cover kit landscape membership, landscape IHDR, portrait-only selection (no landscape artifacts, no landscape link-count keys), and 400s for invalid or unsupported orientations; the 2 pre-existing fixture failures unchanged

### L5: Full landscape diary

Done in this pass (P0 families plus chrome, all verified):

- [x] Nav chrome: top-nav tab advances widen in landscape (20 pt+ boxes; compact gap parity with shipped portrait documented as a landscape interaction exception in SETUP.md section 7)
- [x] Day pages: classic and reflection split the schedule into two side-by-side columns (full hour coverage, shared pitch), planning rail and writing column separate; deep-work rail + focus cards + scratchpad; cornell full-height rail with summary under the notes column; weekend plans-diary rail + full-height diary; open-journal highlights rail + full-height journal; same-as-workday and day notes inherit
- [x] Week: classic day cards 4 x 2 in landscape; compact-schedule cards 3 x 2 with a full-height NEXT WEEK rail; weekend card days selected by weekday (also fixes the Sunday-start Fri/Sat selection in portrait)
- [x] Month: classic full-height calendar left + Goals/Notes right rail (rules bounded to the calendar edge); simple-vertical-month splits dates into three parallel lists of up to 11 days with a Motto/Tasks/Notes rail
- [x] Year: 4 x 3 mini months in landscape with month-level links (documented landscape interaction exception: 365 day targets at 20 pt minimum cannot fit; days stay three taps away via Month pages)
- [x] Extras P0s: year-goals left/right split, quarter rail + month cards + review/notes, month-habits staggered 20 pt day headers with 16 pt matrix rows, month-review three parallel columns
- Acceptance (this pass): portrait sampler pixel-identical on manta + rmpro (80 pages, 0 rasters differ) after fixing a landscape test that wrongly fired in portrait (week grid height vs body width); landscape full diary builds 569 pages at 614.4 x 460.8 with manifest parity and ordered identity vs the frozen manifest; 44,500 words per profile audited in-bounds (no word outside the page, below the footer zone, or into the right margin)

Remaining L5 follow-up (P1/P2 polish, none block structural parity):

- [ ] month-fitness (disabled by default): goals/metrics side rail + full-height log
- [ ] month-gratitude: four columns x eight days for comfortable 20 pt+ day targets
- [ ] reading-log and tv-log: rebalance column widths for landscape (current 19-row tables fit but stay compact)
- [ ] Section TOC grids: optional 3 x 8 for full 24-entry pages and notes-12 companion reflow (current 2 x 12 fits at 22.5 pt pitch)
- [ ] Hub packing guard for many crafted categories (column packing with explicit capacity instead of clip)
- [ ] Visual human review of the landscape contact sheets (out/contact-sheet-landscape-*.png, out/l5-after-contact.png) before calling landscape layout acceptance final

### L6: Checks and final verification

- [x] `scripts/verify_pdf.py` parameterized by orientation (`verify_pdf.py <out> [portrait|landscape]`): swapped page bounds per orientation, Nomad coverage in both, extraction-parity guard (link declarations vs extracted rects), and a minimum tap-dimension audit (20 x 20 pt) against the measured shipped portrait baseline (19 families, counts enforced for the 569-page shipped config); landscape fails on unknown families and month-tab regressions and reports the 522 shared-chrome rects as explicitly inherited debt; the provisional-geometry caveat prints on landscape runs
- [x] Landscape P0 tap fixes found by the audit: month-habits staggered day headers now true 20 x 20 pt boxes (previously 14.5 x 20) with the header band corrected to 42 pt; month-gratitude landscape reflows to four columns x eight days (day links 28 x 33.8 pt instead of 28 x 16.9)
- [x] `just check` extended: all four portrait sampler profiles (Nomad added), `landscape-sampler-verify` (4 profiles: compile, identity vs portrait sampler, links, page counts), `landscape-templates-check` (4 profiles: 22 pages at 614.4 x 460.8), `parity-fixtures`; sampler cleanup globs narrowed so portrait runs no longer delete landscape previews
- [x] `just build` covers Nomad; `just build-landscape` covers all four profiles, checks identity against a freshly evaluated same-config portrait reference (frozen-manifest check retained for the shipped config only) and runs the landscape verifier; new `just verify-landscape`; CI runs `just build-landscape` after `just build`
- [x] Parity fixtures (`scripts/parity-fixtures.ts` + `just parity-fixtures`): ten boundary fixtures through the Typst overlay (six/seven pinned, unpinned, 24/25 section entries, 30/31 templates via crafted overlay, weekday notes Monday, Sunday start, crafted cadence coverage with hub), each asserting ordered portrait == landscape identity, uniqueness, 1..N, expected counts, header partitioning and structural placement; all 10 pass
- [x] Minimum link dimension audit recorded separately from pre-existing portrait exceptions: portrait baseline families documented in the verifier with sources; landscape passes with only the 522 shared-chrome debt reported (down from 1,252)
- Acceptance: full profile x orientation matrix renders clean (4 profiles x 2 orientations, 569 pages each, ordered identity + parity + physical page counts); frozen portrait guard untouched; the 2 pre-existing web fixture test failures on this machine remain unchanged and unrelated

### L7: Orientation-scoped adjustments

Part 1 (done):

- [x] Annotator orientation-scoped: `web/annotations.ts` resolves per-orientation page dimensions, sessions carry `orientation` (omitted legacy normalizes to portrait), validation and prompt text use the session's own coordinate space; app.js binds the annotator to the rendered orientation (canvas aspect, coordinate conversion, grid and ruler scales, session export)
- [x] Fixed the P0 URL-init bug from L3 (temporal dead zone on `prevOrientation` in `applyUrlState`: read before its declaration on every browser navigation)
- [x] Requests record orientation on every creation path (manual, annotation-driven); inbox markdown and persisted JSON include it; landscape requests are rejected at run time with a clear "L7 part 2" message until orientation-scoped execution exists
- [x] Annotate & Adjust enabled in landscape; Request-LLM-Change button stays portrait-only with an explanatory tooltip until part 2

Part 2 (specified by the astra L7 triage, artifacts saved):

- [x] Crafted per-orientation modules: `crafted/items/<slug>.typ` + `<slug>.landscape.typ`, orientation-specific version snapshots with logical whole-item versions (sources references, baseVersion, orientation field), registry dispatch by full page dimensions (`f.pw > f.ph` / `ctx.pw > ctx.ph`, landscape alias prefix `ls_` to avoid slug collisions), presence-based overlay imports, first-landscape-refine seeding from the portrait source, sibling hash guards
- [x] Craft endpoint: initial craft writes both files with dual verification (each compile exercises its own module); refine targets one module with prompt contracts for all four modes (initial both, refine-landscape, refine-portrait with grandfathered no-sibling-creation rule, first-landscape with rework-required check); per-orientation diffs (initial shows both added modules, refine shows only the touched one)
- [x] Built-in landscape edits with the portrait pixel-identity guard: the run captures a portrait baseline (target page + full portrait sampler) before the LLM runs, then verifies the CANDIDATE workspace before any persistence (target page + sampler rasters must be byte-identical); separated-home mode verified end-to-end (comment-only landscape edit passes and persists; portrait-affecting edit is blocked with nothing kept), repo mode restores every touched file from the pre-run snapshot on violation; landscape requests carry orientation-scoped prompts (page size, landscape zones, edit-only-the-landscape-branch instruction)
- [x] Revision-flow routing of crafted targets to orientation modules: changed `crafted/items/<slug>.landscape.typ` persists as a landscape-only operation (baseVersion inherited, sibling hash-guarded); a landscape request modifying a portrait module fails the run in both storage modes; landscape new-page requests still rejected at the run gate (needs a design decision)
- [x] Customization bundles carry landscape active/history files: export includes `<slug>.landscape.typ` + per-orientation version snapshots (`v<n>.typ` / `v<n>.landscape.typ`) and orientation/baseVersion/sources/previewOrientation metadata; import persists both modules (orientation "both") and clears stale landscape siblings on legacy overwrite; dual-module round-trip tested
- [x] Historical diffs resolve per-orientation parents (each orientation's source reference walks back to the previous differing snapshot, not ver-1) and prefer the recorded preview orientation for snapshot resolution; "both" versions diff both modules; response carries the operation orientation
- [x] Studio UI: version buttons label the authored orientation (v2 L / v3 P / v1 Both) with explanatory titles
- [x] `same-as-workday` weekend targets resolve to the active workday body in the target resolver; per-orientation `/source` endpoint (orientation param, landscapeModule + fallback indicators)
- [ ] Acceptance tests: version lineage (v1 both, v2 landscape, v3 portrait, rollback, v4), legacy migration, registry dispatch per host frame, craft SSE failure modes, annotation round-trips, built-in guard (landscape edit passes with identical portrait pixels, portrait-touching edit fails durably)

## Long-Term Roadmap (M1 to M4)

Agreed architectural decisions:
- Single local user home: `~/.local/cf-diary/` (overrideable via `CF_DIARY_HOME` or `--data-dir`) for configs, profiles, private templates, graphical annotations, requests, builds, and feedback.
- Distribution: publish GitHub Release tarballs via GitHub Actions feeding both Homebrew (`codingfragments/homebrew-tap`) and Mise (`github:codingfragments/diary`).
- Graphical revisions: explicit versioned private templates (`v1`, `v2`, `v3`) stored in `~/.local/cf-diary/templates/` shadowing read-only built-ins.

### M1: User Data Home & Template Overlay

- [x] Decouple read-only bundled defaults from writable `~/.local/cf-diary/` (`configs/`, `profiles/`, `templates/`, `annotations/`, `requests/`, `builds/`, `feedback.json`, `studio.json`)
- [x] Add ephemeral Typst build overlay so `~/.local/cf-diary/templates/` shadows built-in templates cleanly without touching installed assets
- [x] Support named config switching in Studio (e.g. `2027.yaml`, `work-2027.yaml`), custom device profiles (Supernote Nomad preset + add/duplicate/delete profiles for Scribe, Boox, etc. in `~/.local/cf-diary/profiles/`), and 1-click reset of any private template back to built-in default
- [x] Add unified `cf-diary` CLI entry point (`cf-diary studio`, `cf-diary build`, `cf-diary init`, `cf-diary doctor`)

### M2: CI, GitHub Actions Releases, Homebrew & Mise

- [x] Bundle Poppins and Noto Sans Mono fonts in release artifacts (`assets/fonts/`) and pass `--font-path` to `typst compile`
- [x] Replace ImageMagick `montage` contact sheets with a native Typst contact-sheet page (`pages/contact-sheet.typ`, `web/contact-sheet.ts`) so runtime dependencies shrink to `typst` and `poppler`
- [x] Add `.github/workflows/ci.yml` running `just check` and `just build` on every PR and push to `main`
- [x] Add `.github/workflows/release.yml` on `v*` tags: `bun build --compile` multi-arch binaries (`darwin-arm64`, `linux-x64`, `linux-arm64`), `.tar.gz` archives + `SHA256SUMS.txt` on GitHub Releases (Mise compatible), and automated formula bump PR to `codingfragments/homebrew-tap` (when `HOMEBREW_TAP_TOKEN` is set)

### M3: Graphical Page Annotator Popup

- [x] Add an "Annotate & Adjust" popup modal on any live page preview with optional 10 mm grid and `pt` ruler overlay
- [x] Implement HTML5 Canvas / SVG marking tools: Rectangle/Region box, Arrow, Freehand pen, and Numbered comment pins (`#1`, `#2`, `#3`) paired with a sidebar comment list (plus Undo, Redo, color picker, Clear)
- [x] Map all canvas drawings 1:1 into exact `460.8 x 614.4 pt` Typst coordinates and export `annotated.png` + `annotations.json` to `~/.local/cf-diary/annotations/<id>/` (and to `~/.local/cf-diary/requests/` when LLM is disabled)

### M4: Vision LLM Loop & Explicit Template Versioning

- [ ] Attach `annotated.png` as multimodal vision input to Direct AI Gateway HTTP (`image_url` content parts) - deferred: `pi -p` CLI does not support image inputs; the precise `pt`-coordinate text from `annotationsToPromptText` serves as the primary LLM input, with `annotated.png` saved alongside for human review
- [x] Save each generated revision as an explicit versioned private template (`v1`, `v2`, `v3`) in `~/.local/cf-diary/templates/` with version metadata, side-by-side comparison, active version switcher, and rollback to earlier versions or built-in default
