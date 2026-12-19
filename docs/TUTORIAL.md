# Diary 2027 Studio - Hands-On Tutorial

Walk through every major workflow in `cf-diary` from first install to a custom-built 2027 e-paper PDF, standalone templates, custom device profiles, and embedded LLM page crafting.

---

## Lesson 1: Install, Verify, and Launch Studio

1. Install via Homebrew:

```fish
brew tap codingfragments/tap
brew install cf-diary
```

2. Initialize your User Data Home (`~/.local/cf-diary/`) and verify dependencies:

```fish
cf-diary init
cf-diary doctor
```

You should see `[OK]` for `typst`, `pdftoppm`, `Poppins`, `Noto Sans Mono`, and your seeded `configs/2027.yaml`.

3. Start Diary Studio:

```fish
cf-diary studio
```

Open `http://127.0.0.1:4270` in your browser. It redirects cleanly to `/pages` and renders a live Typst preview of Friday 15 January on the right.

---

## Lesson 2: Personalize Your 2027 Diary in 5 Minutes

All edits update the live preview automatically and recalculate the total page count in the top bar.

1. **Pick your week start**: In **1. Calendar**, switch `Mon start` / `Sun start` and watch the preview update.
2. **Choose your daily layouts**:
   - In **2. Daily Workday**, click through `Classic Schedule`, `Deep Work Blocks`, `Cornell Notes`, and `Schedule + Reflection`. Watch the preview switch immediately.
   - Optionally enable **Notes page after each weekday** (+261p) and pick `Dotted (5 mm)`, `Lined`, or `Nude (Blank)`.
   - In **3. Daily Weekend**, choose `Plans & Diary`, `Open Journal`, or `Same as Workday`.
3. **Customize Projects, Areas, Working Hours, and Holidays**:
   - Switch to the **Projects, Areas & Config** tab (`/content`).
   - Rename your Areas and Projects and link each Project to an Area.
   - Under **Notes Pool & Page Blocks**, set your schedule start/end hours (for example `07` to `22`) and add a **Working Hours** window (for example `08:30` to `18:00`) so non-working hours render with subtle exclusion shading.
   - Under **Holidays & Personal Fixed Dates**, toggle `Germany (NRW)` and/or `US Federal` and add a birthday or deadline for 2027.
4. **Compare devices in Live Preview**:
   - Return to **Pages & Preview** (`/pages`).
   - Click `Paper Pro`, `Manta`, and `Nomad` in the preview toolbar to compare grayscale vs color accent rendering.
   - Click the preview image itself to open the **Zoomable Lightbox**, toggle `1:1` to inspect crisp hairline spacing, and press `Esc` to close.
5. **Save your configuration**: Click **Save Config** in the top bar. Your settings are saved to `~/.local/cf-diary/configs/2027.yaml`.

---

## Lesson 3: Enable and Export Standalone Templates

1. Scroll to **6. Templates Section** on `/pages`.
2. Check a few templates you want inside your diary (for example `Meeting Notes`, `Kanban / Sprint Board`, and `Isometric`), and click **View** on any row to preview it.
3. Toggle **Preview headerless** to see how templates look with zero top navigation or footer for standalone note-taking notebooks.
4. Click **Build & Download PDFs** in the top bar, choose:
   - `Enabled Templates Only (No Header PDF + ZIP)` to export only your checked templates, or
   - `All 18 Templates (No Header PDF + ZIP)` to export every template (plus any crafted templates) regardless of diary selection.
5. Click **Create PDFs** and download the combined PDF or the ZIP of individual single-page template PDFs.

---

## Lesson 4: Build and Test Your First PDF on Your Tablet

1. Click **Build & Download PDFs** (`?modal=build`).
2. Start with a fast **Sampler** build (`mode: Sampler`, select `Supernote Manta` and `reMarkable Paper Pro`) and click **Create PDFs**.
   - Watch live SSE progress compile both devices, check `manta == rmpro` parity, and generate PNG contact sheets.
   - Inspect the contact sheet or download the 12-to-20 page sampler PDF to test tap targets on your tablet first.
3. When satisfied, switch **Build mode** to `Individual Full Diary` and click **Create PDFs** to build your complete 2027 planner (~524 to 840+ pages depending on options).
4. Copy the PDF to your tablet:
   - **Supernote**: Copy `*-manta.pdf` into the `Document` folder.
   - **reMarkable Paper Pro**: Upload `*-rmpro.pdf` via the reMarkable app or USB web UI.

You can also run headless builds from your terminal at any time:

```fish
cf-diary build --config 2027 --profile manta,rmpro --mode full --out ~/Desktop/diary-2027
```

---

## Lesson 5: Multiple Named Configs and Custom Device Profiles

### Maintain Separate Personal and Work Diaries

1. In the top bar, click **`+ Config`** and enter `work-2027`.
2. Diary Studio duplicates your current saved config into `~/.local/cf-diary/configs/work-2027.yaml` and switches to it.
3. Customize `work-2027` (for example `Cornell Notes` workday, work projects only, `Meeting Notes` and `1:1` templates enabled) and click **Save Config**.
4. Switch between `2027` and `work-2027` anytime from the top-bar dropdown.

### Add a Custom E-Paper Device Profile

1. Open the **Device Profiles** tab (`/profiles`).
2. Enter a slug (for example `boox-air`), a display name (`Boox Note Air`), and pick a base profile to clone (`manta` for grayscale or `rmpro` for color).
3. Click **Create Profile**.
4. Adjust left/right/top/bottom margins (in pt) to match your tablet's toolbar zones, tune colors, and click **Save**. Your new profile appears immediately in Live Preview and the Build modal.

---

## Lesson 6: Bookmark and Share Deep URLs

Diary Studio syncs every view, selection, filter, and modal into clean URLs:

- Bookmark `/pages?page=week&profile=manta` to jump straight to Manta Week preview.
- Bookmark `/feedback?status=open` to review only unresolved feedback items.
- Open `/pages?page=day-weekday&modal=lightbox&zoom=1:1` to land directly in 1:1 zoomed inspection.
- Use your browser's **Back** and **Forward** buttons to step cleanly across tabs, pages, configs, and modals without losing work (leaving unsaved annotations or unsaved config edits prompts for confirmation first).

---

## Lesson 7 (LLM Mode): Visually Edit a Page with Annotate & Adjust

Requires starting Diary Studio with `--enable-llm` (see [`docs/LLM_MODE.md`](LLM_MODE.md) for `pi` vs Direct AI Gateway setup, model access dependencies, and all LLM options):

```fish
cf-diary studio --enable-llm
```

1. On `/pages`, select the page you want to tweak (for example `Workday · Classic Schedule`).
2. Click **Annotate & Adjust** below the preview.
3. Use the toolbar (or keyboard shortcuts):
   - Press `R` (`Box`) and drag around a section you want resized or changed.
   - Press `A` (`Arrow`) to point where an element should move.
   - Press `#` (`Pin`) to drop a numbered pin.
   - Toggle `10 mm grid` and zoom (`+` / `-` / `Ctrl`+wheel) for precise placement.
4. Write a short instruction next to each mark in the right sidebar (for example "Make Top 3 lines 2 pt taller and move Tasks down slightly").
5. Click **Save & Start LLM** (or **Save Markup** to review in Tab 4 first).
6. Diary Studio converts your marks into exact Typst pt coordinates, runs the Vision LLM in an isolated overlay sandbox, verifies Typst compilation, and saves a versioned private template (`v1`, `v2`, ...).
7. Open **LLM Page Studio** (`/studio`) to click the **Before** and **After** previews side-by-side in the zoomable Lightbox.
8. To undo or compare revisions at any time, open **Device Profiles -> Versioned Templates** and switch between `Default`, `v1`, `v2`, etc.

---

## Lesson 8 (LLM Mode): Craft Brand-New Pages and Layout Alternatives

Still running `cf-diary studio --enable-llm`:

### Part A: Craft a Custom Week Layout Alternative

1. On `/pages`, scroll to **1. Calendar -> WEEK LAYOUT** and click **`+ Craft Week Alt`**.
2. Fill in the Craft modal:
   - **Title**: `Timeblock Week` (slug auto-fills as `timeblock-week`)
   - **Design instructions**: "Create 5 vertical Mon-Fri timeblock columns from 08:00 to 18:00 on the top 70%, and a compact Sat/Sun + Weekly Goals strip across the bottom 30%."
   - Keep **Use built-in layout as visual/code reference** and **Auto-activate in current config** checked.
3. Click **Design with Embedded LLM**.
   - Watch the live SSE progress bar as the LLM writes `~/.local/cf-diary/crafted/items/timeblock-week.typ`, compiles and verifies it on both **Manta** and **Paper Pro**, saves `v1`, activates `week_variant: timeblock-week`, and opens the live preview.
4. Want tweaks? Open **LLM Page Studio -> Crafted Pages & Layout Alternatives**, click **Refine with LLM**, describe the tweak, and inspect the Before/After Lightbox (`v1 -> v2`).

### Part B: Craft a Monthly Companion Page and Watch Adaptive Navigation

1. In **1. Calendar**, click **`+ Craft Calendar Page`**.
2. Choose **Category & Cadence**: `Monthly Companion Page (12/yr, Month nav)`.
3. Enter:
   - **Title**: `Budget Pulse`
   - **Short nav pill**: `Budget` (kept <= 12 chars for clean header pills)
   - **Design instructions**: "Three clean blocks: Monthly Income & Fixed Costs table on top left, Variable Spend categories on top right, and a 5 mm dotted Cashflow Notes area across the bottom half."
4. Click **Design with Embedded LLM**.
5. Once complete:
   - Preview **`Jan`** (`month-jan`): Notice the Month header automatically adds a `Budget` companion pill (or spills cleanly into `+N Hub` if you add several companions so every tap target stays >= 7 mm).
   - Preview **`Index Hub`** (`hub`): Notice the auto-generated Adaptive Index Hub lists all 12 months (`Jan`..`Dec`) under **Budget Pulse (Monthly)** alongside your Yearly, Diary, Quarterly, and Weekly crafted pages.
   - Preview **`Budget Pulse`** (`crafted:budget-pulse`): Notice the host automatically adds top navigation, `<- Jan` back-link, `Prev`/`Next` month arrows, and breadcrumbs.
6. Click **Save Config**, then build your PDF - all 12 monthly companion pages, reciprocal links, and the Adaptive Index Hub are compiled and parity-verified automatically.
