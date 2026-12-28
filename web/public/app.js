// Diary 2027 Studio frontend (vanilla ES module, zero build step, DOM-safe rendering).
import {
  DEFAULT_ANN_COLOR,
  DEFAULT_ANN_TOOL,
  DEFAULT_BUILD_MODE,
  DEFAULT_CONFIG,
  DEFAULT_FB_STATUS,
  DEFAULT_PAGE,
  DEFAULT_PROFILE,
  DEFAULT_REQ_KIND,
  DEFAULT_TAB,
  STUDIO_TABS,
  buildStudioUrl,
  parseStudioUrl,
} from "./url-state.js";
import {
  deleteAllHostedBuilds,
  deleteHostedBuild,
  deleteOlderHostedBuilds,
  deleteOrResetHostedProfile,
  getHostedArtifactBlob,
  listHostedBuilds,
  loadHostedConfigs,
  loadHostedProfiles,
  saveHostedArtifactBlob,
  saveHostedBuild,
  saveHostedConfig,
  saveHostedProfile,
  setHostedActiveConfig,
} from "./hosted-store.js";

const WEEK_VARIANTS = [
  { id: "classic", title: "Classic Week", desc: "Intentions + Habits top · 2×4 day cards + Next Week" },
  { id: "compact-schedule", title: "Compact Schedule", desc: "Mon–Fri cards · combined Sat/Sun header · full-width Next Week" },
];

const TOC_VARIANTS = [
  { id: "compact-24", title: "Compact (up to 24 links)" },
  { id: "notes-12", title: "25% Blank + 12 links + Dotted" },
  { id: "brainstorm-shortlist", title: "Brainstorm (12 Shortlist + Ideas)" },
];

const MONTH_VARIANTS = [
  { id: "classic", title: "Classic Month", desc: "Calendar grid + Month Goals + dotted notes" },
  { id: "simple-vertical-month", title: "Simple Vertical Month", desc: "Vertical day list left · Motto box, 5 tasks & dotted notes right" },
];

const WORKDAY_VARIANTS = [
  { id: "classic", title: "Classic Schedule", desc: "07–21 timeline · Top 3 · 7 tasks · dotted notes" },
  { id: "deep-work", title: "Deep Work Blocks", desc: "Top outcomes banner · 3 focus timeblocks · scratchpad" },
  { id: "cornell", title: "Cornell Notes", desc: "Actions & cues left · wide meeting notes · summary" },
  { id: "reflection", title: "Schedule + Reflection", desc: "07–20 timeline · Top 3 · 5 tasks · evening reflection" },
];

const WEEKEND_VARIANTS = [
  { id: "plans-diary", title: "Plans & Diary", desc: "Plans + 5 tasks top · dotted diary" },
  { id: "open-journal", title: "Open Journal", desc: "Highlights strip · 80% dotted journal" },
  { id: "same-as-workday", title: "Same as Workday", desc: "Matches active workday layout" },
];

const DAILY_NOTES_STYLES = [
  { id: "dotted", title: "Dotted (5 mm)", desc: "5 mm calibrated dot grid" },
  { id: "lined", title: "Lined", desc: "Clean horizontal ruled lines" },
  { id: "blank", title: "Nude (Blank)", desc: "Open blank canvas, header only" },
];

const state = {
  activeConfig: "2027",
  configNames: ["2027"],
  config: null,
  profiles: {},
  profileList: [],
  templateOverrides: [],
  templateVersions: [],
  crafted: [],
  pageCatalog: [],
  templateCatalog: [],
  tplPreviewBare: false,
  previewDeviceUi: false,
  builds: [],
  requests: [],
  feedback: [],
  selectedPage: DEFAULT_PAGE,
  previewProfile: DEFAULT_PROFILE,
  activeTab: DEFAULT_TAB,
  focusedReqId: null,
  focusedProfile: null,
  buildModalOpen: false,
  buildMode: DEFAULT_BUILD_MODE,
  buildOrientation: "both",
  buildProfiles: null,
  craftModalOpen: false,
  craftRefiningSlug: null,
  craftBusy: false,
  diffModalOpen: false,
  diffCtx: null, // { reqId?, iter?, craftedSlug?, version?, title, subtitle, diffStat, files, beforePreviewUrl, afterPreviewUrl }
  bundleModalOpen: false,
  bundleTab: "export", // "export" | "import"
  bundleImportBase64: null,
  bundleInspectData: null,
  pageChangeModalOpen: false,
  urlReady: false,
  applyingUrlDepth: 0,
  lastSyncedUrl: null,
  dirty: false,
  editRev: 0,
  profileDirty: {},
  profileRev: {},
  previewObjectUrl: null,
  previewTimer: null,
  previewSeq: 0,
  previewLoaded: false,
  previewPageType: null,
  previewProfileUsed: null,
  previewOrientation: "portrait",
  previewOrientationUsed: null,
  previewAbort: null,
  stashedProjects: [],
  stashedAreas: [],
  detachedAreaLinks: {}, // projectSlug -> areaSlug remembered whenever an area is temporarily removed
  studio: {
    hosted: false,
    llmEnabled: false,
    inboxDir: "~/.local/cf-diary/requests",
    llmConfig: null,
    apiKeyPresent: false,
    availableModels: [],
  },
  builtinProfileList: [],
  hostedConfigsMap: {},
  llmRunActive: false,
  batchCancelled: false,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) node.setAttribute(k, v === true ? "" : String(v));
  }
  for (const ch of Array.isArray(children) ? children : [children]) {
    if (ch === null || ch === undefined) continue;
    node.appendChild(typeof ch === "string" ? document.createTextNode(ch) : ch);
  }
  return node;
}

function showToast(msg, isError = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = isError ? "toast error" : "toast";
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => t.classList.add("hidden"), 3200);
}

function hideActionToast() {
  const t = $("#action-toast");
  if (!t) return;
  clearTimeout(showActionToast._timer);
  t.classList.add("hidden");
  t.innerHTML = "";
}

function showActionToast(title, detail, actions = [], timeoutMs = 15000) {
  const t = $("#action-toast");
  if (!t) {
    showToast(`${title}: ${detail}`);
    return;
  }
  clearTimeout(showActionToast._timer);
  t.innerHTML = "";
  const dismissBtn = el("button", {
    class: "btn ghost small",
    style: "padding:0 6px;line-height:1.4",
    title: "Dismiss",
    text: "×",
    onclick: hideActionToast,
  });
  t.appendChild(
    el("div", { class: "action-toast-head" }, [
      el("div", {}, [
        el("strong", { text: title }),
        el("div", { class: "muted small", style: "margin-top:2px", text: detail }),
      ]),
      dismissBtn,
    ]),
  );
  if (actions.length > 0) {
    const row = el("div", { class: "action-toast-actions" });
    for (const act of actions) {
      row.appendChild(
        el("button", {
          class: act.className || "btn secondary small",
          text: act.label,
          onclick: async () => {
            hideActionToast();
            await act.onClick();
          },
        }),
      );
    }
    t.appendChild(row);
  }
  t.classList.remove("hidden");
  if (timeoutMs > 0) {
    showActionToast._timer = setTimeout(hideActionToast, timeoutMs);
  }
}

function slugify(s) {
  return (
    s
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "item"
  );
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

// Typst-compatible defaults: omitted include flags default to true; week_start supports monday | sunday.
function computeClientBreakdown(cfg) {
  const inc = cfg.options?.include || {};
  const incYear = inc.year ?? true;
  const incYearGoals = inc.year_goals ?? true;
  const incReadingLog = inc.reading_log ?? true;
  const incTvLog = inc.tv_log ?? true;
  const incQuarters = inc.quarters ?? true;
  const incMonths = inc.months ?? true;
  const incMonthHabits = inc.month_habits ?? true;
  const incMonthFitness = inc.month_fitness ?? true;
  const incMonthGratitude = inc.month_gratitude ?? true;
  const incMonthReview = inc.month_review ?? true;
  const incWeeks = inc.weeks ?? true;
  const incDays = inc.days ?? true;

  const year = cfg.year || 2027;
  const ws = cfg.week_start === "sunday" ? "sunday" : "monday";
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const totalDays = leap ? 366 : 365;
  let weekdays = 0;
  let weekends = 0;
  for (let i = 0; i < totalDays; i++) {
    const wd = new Date(Date.UTC(year, 0, 1 + i)).getUTCDay();
    if (wd === 0 || wd === 6) weekends++;
    else weekdays++;
  }
  const jan1 = new Date(Date.UTC(year, 0, 1));
  const jan1Offset = ws === "sunday" ? jan1.getUTCDay() : (jan1.getUTCDay() + 6) % 7;
  const firstStart = Date.UTC(year, 0, 1 - jan1Offset);
  const dec31 = Date.UTC(year, 11, 31);
  let weeks = 0;
  for (let cur = firstStart; cur <= dec31; cur += 7 * 86400 * 1000) weeks++;

  const yearP = incYear ? 1 : 0;
  const yearGoalsP = incYearGoals ? 1 : 0;
  const readingP = incReadingLog ? 1 : 0;
  const tvP = incTvLog ? 1 : 0;
  const quartersP = incQuarters ? 4 : 0;
  const monthP = incMonths ? 12 : 0;
  const mHabitsP = incMonthHabits ? 12 : 0;
  const mFitnessP = incMonthFitness ? 12 : 0;
  const mGratitudeP = incMonthGratitude ? 12 : 0;
  const mReviewP = incMonthReview ? 12 : 0;
  const weekP = incWeeks ? weeks : 0;
  const wdDaysP = incDays ? weekdays : 0;
  const weDaysP = incDays ? weekends : 0;
  const wdNotesP = incDays && cfg.options?.weekday_notes_page ? weekdays : 0;

  const tocCap = (v) => (v === "notes-12" || v === "brainstorm-shortlist" ? 12 : 24);
  const tocPagesFor = (cnt, v) => Math.max(1, Math.ceil(Math.max(1, cnt) / tocCap(v)));
  const enabledSecs = (cfg.sections || []).filter(
    (s) => s.enabled !== false && (s.copies || 0) > 0 && Array.isArray(s.pages) && s.pages.length > 0,
  );
  const pinnedSecs = enabledSecs.filter((s) => s.show_in_header !== false);
  const unpinnedSecs = enabledSecs.filter((s) => s.show_in_header === false);
  const maxPinned = unpinnedSecs.length > 0 || pinnedSecs.length > 6 ? 5 : 6;
  const othersSecs = [...pinnedSecs.slice(maxPinned), ...unpinnedSecs];
  const othersTocP = othersSecs.length > 0 ? tocPagesFor(othersSecs.length, cfg.sections_nav?.others_toc_variant || "compact-24") : 0;
  let sectionsP = 0;
  for (const sec of enabledSecs) {
    const copies = Math.max(1, sec.copies || 1);
    const perCopy = (sec.pages || []).reduce((acc, p) => acc + Math.max(1, p.copies || 1), 0);
    sectionsP += tocPagesFor(copies, sec.toc_variant || "compact-24") + copies * perCopy;
  }

  const enabledTpls = (cfg.options?.enabled_templates || []).length;
  const tplIdxP = enabledTpls <= 0 ? 0 : enabledTpls <= 30 ? 1 : Math.ceil(enabledTpls / 24);
  const tplsP = enabledTpls > 0 ? tplIdxP + enabledTpls : 0;

  let craftedPagesP = 0;
  const enabledCrafted = new Set(cfg.options?.enabled_crafted_pages || []);
  for (const it of state.crafted || []) {
    if (it.kind !== "page" || it.cadence === "template" || !enabledCrafted.has(it.slug)) continue;
    if (it.cadence === "yearly" || it.cadence === "diary") craftedPagesP += 1;
    else if (it.cadence === "quarterly" && incQuarters) craftedPagesP += 4;
    else if (it.cadence === "monthly") craftedPagesP += 12;
    else if (it.cadence === "weekly") craftedPagesP += weeks;
  }
  const hubP = craftedPagesP > 0 ? 1 : 0;

  return {
    year: yearP,
    year_goals: yearGoalsP,
    reading_log: readingP,
    tv_log: tvP,
    quarters: quartersP,
    months: monthP,
    month_habits: mHabitsP,
    month_fitness: mFitnessP,
    month_gratitude: mGratitudeP,
    month_review: mReviewP,
    weeks: weekP,
    days_weekday: wdDaysP,
    days_weekend: weDaysP,
    weekday_notes: wdNotesP,
    others_toc: othersTocP,
    sections: sectionsP,
    crafted_pages: craftedPagesP,
    hub: hubP,
    templates_section: tplsP,
    enabled_tpl_count: enabledTpls,
    total:
      yearP + hubP + yearGoalsP + readingP + tvP + quartersP +
      monthP + mHabitsP + mFitnessP + mGratitudeP + mReviewP +
      weekP + wdDaysP + weDaysP + wdNotesP + othersTocP + sectionsP + craftedPagesP + tplsP,
  };
}

const TAB_TITLES = {
  pages: "Pages & Preview",
  content: "Projects, Areas & Config",
  profiles: "Device Profiles",
  studio: "LLM Page Studio",
  feedback: "Feedback",
};

function craftedAlternativesFor(slot) {
  const builtinIds = new Set(
    (
      {
        week: WEEK_VARIANTS,
        month: MONTH_VARIANTS,
        workday: WORKDAY_VARIANTS,
        weekend: WEEKEND_VARIANTS,
        notes: DAILY_NOTES_STYLES,
        toc: TOC_VARIANTS,
      }[slot] || []
    ).map((v) => v.id),
  );
  return (state.crafted || [])
    .filter((it) => it.kind === "alternative" && it.slot === slot && !builtinIds.has(it.slug))
    .map((it) => ({
      id: it.slug,
      title: it.title,
      desc: it.description || `LLM-crafted ${slot} alternative (v${it.activeVersion})`,
      crafted: true,
    }));
}

function craftedPagesByCadences(cadences) {
  const set = new Set(cadences);
  return (state.crafted || []).filter((it) => it.kind === "page" && set.has(it.cadence));
}

function craftedPreviewIdForItem(item) {
  if (item.kind === "alternative") {
    if (item.slot === "week") return `week-alt:${item.slug}`;
    if (item.slot === "month") return `month-alt:${item.slug}`;
    if (item.slot === "workday") return `workday-alt:${item.slug}`;
    if (item.slot === "weekend") return `weekend-alt:${item.slug}`;
    if (item.slot === "toc") return `toc-alt:${item.slug}`;
    return `notes-alt:${item.slug}`;
  }
  if (item.cadence === "template") return `${state.tplPreviewBare ? "tpl-bare:" : "tpl:"}${item.slug}`;
  return `crafted:${item.slug}`;
}

function isValidClientPageId(pageId) {
  if (!pageId || typeof pageId !== "string") return false;
  if (pageId === "hub" || pageId === "sections-others") return true;
  if ((state.pageCatalog || []).some((p) => p.id === pageId)) return true;
  if (pageId.startsWith("tpl:")) {
    const slug = pageId.slice(4);
    return (state.templateCatalog || []).some((t) => t.slug === slug);
  }
  if (pageId.startsWith("tpl-bare:")) {
    const slug = pageId.slice(9);
    return (state.templateCatalog || []).some((t) => t.slug === slug);
  }
  if (pageId.startsWith("sections-others:")) {
    const n = Number(pageId.slice(16));
    return Number.isInteger(n) && n >= 1 && n <= 20;
  }
  if (pageId.startsWith("sec-toc:")) {
    const slug = pageId.slice(8).split(":")[0] || "";
    return (state.config?.sections || []).some((s) => s.slug === slug && s.enabled !== false);
  }
  if (pageId.startsWith("sec-page:")) {
    const parts = pageId.slice(9).split(":");
    const slug = parts[0] || "";
    const sec = (state.config?.sections || []).find((s) => s.slug === slug && s.enabled !== false);
    if (!sec) return false;
    if (parts.length > 1) {
      const idx = Number(parts[1]);
      const maxP = (sec.pages || []).reduce((a, p) => a + Math.max(0, p.copies || 0), 0);
      return Number.isInteger(idx) && idx >= 1 && idx <= Math.max(1, maxP);
    }
    return true;
  }
  if (pageId.startsWith("toc-alt:")) {
    const id = pageId.slice(8);
    return TOC_VARIANTS.some((v) => v.id === id) || craftedAlternativesFor("toc").some((a) => a.id === id);
  }
  if (pageId.startsWith("week-alt:")) {
    const id = pageId.slice(9);
    return WEEK_VARIANTS.some((v) => v.id === id) || craftedAlternativesFor("week").some((a) => a.id === id);
  }
  if (pageId.startsWith("month-alt:")) {
    const id = pageId.slice(10);
    return id === "classic" || craftedAlternativesFor("month").some((a) => a.id === id);
  }
  if (pageId.startsWith("workday-alt:")) {
    const id = pageId.slice(12);
    return WORKDAY_VARIANTS.some((v) => v.id === id) || craftedAlternativesFor("workday").some((a) => a.id === id);
  }
  if (pageId.startsWith("weekend-alt:")) {
    const id = pageId.slice(12);
    return WEEKEND_VARIANTS.some((v) => v.id === id) || craftedAlternativesFor("weekend").some((a) => a.id === id);
  }
  if (pageId.startsWith("notes-alt:") || pageId.startsWith("day-notes-alt:")) {
    const id = pageId.startsWith("day-notes-alt:") ? pageId.slice(14) : pageId.slice(10);
    return DAILY_NOTES_STYLES.some((s) => s.id === id) || craftedAlternativesFor("notes").some((a) => a.id === id);
  }
  if (pageId.startsWith("crafted:")) {
    const slug = pageId.slice(8);
    return (state.crafted || []).some((it) => it.kind === "page" && it.cadence !== "template" && it.slug === slug);
  }
  return false;
}

function resolvePageLabel(pageId) {
  if (pageId === "hub") return "Adaptive Index Hub";
  if (pageId === "sections-others" || pageId.startsWith("sections-others:")) return "Others (<...>) TOC";
  const cat = (state.pageCatalog || []).find((p) => p.id === pageId);
  if (cat) return cat.label;
  if (pageId.startsWith("tpl-bare:")) {
    const slug = pageId.slice(9);
    const meta = (state.templateCatalog || []).find((t) => t.slug === slug);
    return `${meta ? meta.title : slug} (No Header)`;
  }
  if (pageId.startsWith("tpl:")) {
    const slug = pageId.slice(4);
    const meta = (state.templateCatalog || []).find((t) => t.slug === slug);
    return meta ? meta.title : slug;
  }
  if (pageId.startsWith("sec-toc:")) {
    const slug = pageId.slice(8).split(":")[0] || "";
    const sec = (state.config?.sections || []).find((s) => s.slug === slug);
    return sec ? `${sec.title} · TOC` : pageId;
  }
  if (pageId.startsWith("sec-page:")) {
    const parts = pageId.slice(9).split(":");
    const slug = parts[0] || "";
    const sec = (state.config?.sections || []).find((s) => s.slug === slug);
    const pIdx = parts[1] ? ` · p${parts[1]}` : "";
    return sec ? `${sec.title}${pIdx}` : pageId;
  }
  if (pageId.startsWith("crafted:")) {
    const slug = pageId.slice(8);
    const it = (state.crafted || []).find((x) => x.slug === slug);
    return it ? it.title : slug;
  }
  const altMatch = pageId.match(/^(week|month|workday|weekend|notes|day-notes|toc)-alt:(.+)$/);
  if (altMatch) {
    const [, slotRaw, id] = altMatch;
    const slot = slotRaw === "day-notes" ? "notes" : slotRaw;
    if (slot === "toc") {
      const built = TOC_VARIANTS.find((v) => v.id === id);
      if (built) return `TOC · ${built.title}`;
    }
    const it = (state.crafted || []).find((x) => x.kind === "alternative" && x.slot === slot && x.slug === id);
    return it ? `${slotRaw} · ${it.title}` : pageId;
  }
  return pageId || "Workday (Active Variant)";
}

function getDefaultProfileName() {
  const list = state.profileList || [];
  if (list.some((p) => p.name === DEFAULT_PROFILE)) return DEFAULT_PROFILE;
  return list[0]?.name || DEFAULT_PROFILE;
}

function getDefaultBuildProfiles() {
  const names = (state.profileList || []).map((p) => p.name);
  const std = ["manta", "rmpro"].filter((n) => names.includes(n));
  if (std.length > 0) return std;
  return names.length > 0 ? [names[0]] : ["manta", "rmpro"];
}

function getSelectedBuildProfilesFromDom() {
  const box = $("#build-profiles-list");
  if (!box) return getDefaultBuildProfiles();
  const inputs = Array.from(box.querySelectorAll("input[data-build-prof]"));
  if (inputs.length === 0) return getDefaultBuildProfiles();
  return inputs.filter((inp) => inp.checked).map((inp) => inp.dataset.buildProf);
}

function applyBuildProfilesToDom(profilesList) {
  const box = $("#build-profiles-list");
  if (!box) return;
  const target = Array.isArray(profilesList) ? new Set(profilesList) : new Set(getDefaultBuildProfiles());
  for (const inp of box.querySelectorAll("input[data-build-prof]")) {
    inp.checked = target.has(inp.dataset.buildProf);
  }
}

function getCurrentActiveModal() {
  if (LIGHTBOX.open) return "lightbox";
  if (ANN.open) return "annotator";
  if (state.diffModalOpen) return "diff";
  if (state.pageChangeModalOpen) return "request";
  if (state.bundleModalOpen) return "bundle";
  if (state.craftModalOpen) return "craft";
  if (state.buildModalOpen) return "build";
  return null;
}

function getCurrentUiStateForUrl() {
  const modal = getCurrentActiveModal();
  const reqTargetEl = $("#req-target");
  const reqProfileEl = $("#req-profile");
  const reqKindEl = $("#req-kind");
  const fbFilterEl = $("#fb-filter");
  const buildModeEl = $("#build-mode");
  const gridEl = $("#ann-grid");
  const activeLbItem = LIGHTBOX.open ? LIGHTBOX.items[LIGHTBOX.activeIndex] : null;

  return {
    tab: state.activeTab,
    config: state.activeConfig,
    page: state.selectedPage,
    profile: state.previewProfile,
    bare: Boolean(state.tplPreviewBare),
    deviceUi: Boolean(state.previewDeviceUi),
    orientation: state.previewOrientation || "portrait",
    focusProfile: state.focusedProfile,
    reqKind: reqKindEl?.value || DEFAULT_REQ_KIND,
    reqTarget: reqTargetEl?.value || null,
    reqProfile: reqProfileEl?.value || getDefaultProfileName(),
    req: state.focusedReqId,
    fbStatus: fbFilterEl?.value || DEFAULT_FB_STATUS,
    modal,
    buildMode: buildModeEl?.value || state.buildMode || DEFAULT_BUILD_MODE,
    buildOrientation: $("#build-orientation")?.value || state.buildOrientation || "both",
    buildProfiles: state.buildModalOpen ? getSelectedBuildProfilesFromDom() : state.buildProfiles,
    annTool: ANN.tool,
    annColor: ANN.color,
    annGrid: Boolean(gridEl?.checked),
    annZoom: ANN.zoom,
    lightboxReq: LIGHTBOX.open ? LIGHTBOX.reqId : null,
    lightboxView: LIGHTBOX.open && LIGHTBOX.reqId ? activeLbItem?.view || null : null,
    lightboxZoomMode: LIGHTBOX.open ? LIGHTBOX.mode : "fit",
    lightboxZoom: LIGHTBOX.open ? LIGHTBOX.zoom : 1,
    craftKind: $("#craft-kind")?.value || "alternative",
    craftSlot: $("#craft-slot")?.value || "week",
    craftCadence: $("#craft-cadence")?.value || "template",
    craftSlug: state.craftRefiningSlug || null,
    diffReq: state.diffModalOpen ? state.diffCtx?.reqId || null : null,
    diffIter: state.diffModalOpen ? state.diffCtx?.iter || null : null,
    diffCrafted: state.diffModalOpen ? state.diffCtx?.craftedSlug || null : null,
    diffVer: state.diffModalOpen ? state.diffCtx?.version || null : null,
    bundleTab: state.bundleModalOpen ? state.bundleTab : "export",
  };
}

function updateDocumentTitle() {
  const tabTitle = TAB_TITLES[state.activeTab] || "Diary 2027 Studio";
  const modal = getCurrentActiveModal();
  let prefix = tabTitle;
  if (modal === "annotator") {
    prefix = `Annotate ${resolvePageLabel(state.selectedPage)}`;
  } else if (modal === "lightbox") {
    prefix = LIGHTBOX.title ? `Preview: ${LIGHTBOX.title}` : `Preview: ${resolvePageLabel(state.selectedPage)}`;
  } else if (modal === "diff") {
    prefix = state.diffCtx?.title ? `Change: ${state.diffCtx.title}` : "Change — Typst Diff";
  } else if (modal === "bundle") {
    prefix = state.bundleTab === "import" ? "Import Customizations" : "Export Customizations";
  } else if (modal === "request") {
    prefix = `Request Change: ${resolvePageLabel(state.selectedPage)}`;
  } else if (modal === "craft") {
    prefix = state.craftRefiningSlug ? `Refine ${state.craftRefiningSlug}` : "Craft with LLM";
  } else if (modal === "build") {
    prefix = "Build & Download PDFs";
  } else if (state.activeTab === "pages" && state.selectedPage) {
    prefix = `${resolvePageLabel(state.selectedPage)} (${state.previewProfile})`;
  }
  document.title = `${prefix} · Diary 2027 Studio`;
}

function syncUrlFromState(mode = "replace") {
  if (!state.urlReady || state.applyingUrlDepth > 0) return;
  const ui = getCurrentUiStateForUrl();
  const defaultReqTarget = state.pageCatalog?.[0]?.id || null;
  const nextUrl = buildStudioUrl(ui, {
    defaultProfile: getDefaultProfileName(),
    defaultPage: DEFAULT_PAGE,
    defaultReqTarget,
    defaultBuildProfiles: getDefaultBuildProfiles(),
    multiConfig: (state.configNames || []).length > 1,
  });
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  state.lastSyncedUrl = nextUrl;
  updateDocumentTitle();
  if (nextUrl === currentUrl) return;
  try {
    if (mode === "push") {
      window.history.pushState({ studioUrl: nextUrl }, "", nextUrl);
    } else {
      window.history.replaceState({ studioUrl: nextUrl }, "", nextUrl);
    }
  } catch {
    // Ignore history API restrictions in opaque origins
  }
}

function setActiveTab(tabName, { historyMode = "push" } = {}) {
  const next = STUDIO_TABS.includes(tabName) ? tabName : DEFAULT_TAB;
  state.activeTab = next;
  $$(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === next));
  $$(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${next}`));
  if (historyMode) syncUrlFromState(historyMode);
}

function openBuildModal({ historyMode = "push" } = {}) {
  updatePageCountBadges();
  renderBuildsHistory();
  if (state.buildMode && $("#build-mode")) {
    $("#build-mode").value = state.buildMode;
  }
  if ($("#build-orientation")) {
    $("#build-orientation").value = state.buildOrientation || "both";
  }
  updateBuildEstimate();
  updateBuildOrientationVisibility();
  if (Array.isArray(state.buildProfiles)) {
    applyBuildProfilesToDom(state.buildProfiles);
  }
  state.buildModalOpen = true;
  $("#build-modal").classList.remove("hidden");
  if (historyMode) syncUrlFromState(historyMode);
}

function closeBuildModal({ historyMode = "push" } = {}) {
  if (!state.buildModalOpen && $("#build-modal").classList.contains("hidden")) return;
  state.buildModalOpen = false;
  $("#build-modal").classList.add("hidden");
  if (historyMode) syncUrlFromState(historyMode);
}

async function switchConfigByName(targetName, { skipConfirm = false, historyMode = "push", renderPreviewAfter = true } = {}) {
  const switcher = $("#config-switcher");
  if (!targetName || targetName === state.activeConfig) return true;
  if (
    !skipConfirm &&
    state.dirty &&
    !window.confirm(`Switch to '${targetName}.yaml' and discard unsaved edits in '${state.activeConfig}.yaml'?`)
  ) {
    if (switcher) switcher.value = state.activeConfig;
    return false;
  }

  if (state.studio.hosted) {
    const nextCfg = state.hostedConfigsMap?.[targetName];
    if (!nextCfg) {
      showToast(`Config '${targetName}' not found`, true);
      if (switcher) switcher.value = state.activeConfig;
      return false;
    }
    setHostedActiveConfig(targetName);
    state.activeConfig = targetName;
    state.config = structuredClone(nextCfg);
    state.dirty = false;
    state.editRev += 1;
    $("#dirty-badge").classList.add("hidden");
    clearConfigLocalState();
    renderConfigSwitcher();
    renderAllConfigEditors();
    if (!isValidClientPageId(state.selectedPage)) {
      state.selectedPage = DEFAULT_PAGE;
      $("#preview-title").textContent = resolvePageLabel(DEFAULT_PAGE);
    }
    if (historyMode) syncUrlFromState(historyMode);
    if (renderPreviewAfter) await renderPreview();
    return true;
  }

  const res = await fetch(`/api/configs/${encodeURIComponent(targetName)}/select`, { method: "PUT" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    showToast(data.error || "Could not switch config", true);
    if (switcher) switcher.value = state.activeConfig;
    return false;
  }
  state.activeConfig = data.activeConfig;
  state.config = data.config;
  state.dirty = false;
  state.editRev += 1;
  $("#dirty-badge").classList.add("hidden");
  clearConfigLocalState();
  renderConfigSwitcher();
  renderAllConfigEditors();
  if (!isValidClientPageId(state.selectedPage)) {
    state.selectedPage = DEFAULT_PAGE;
    $("#preview-title").textContent = resolvePageLabel(DEFAULT_PAGE);
  }
  if (historyMode) syncUrlFromState(historyMode);
  if (renderPreviewAfter) await renderPreview();
  return true;
}

function selectPreviewPage(pageId, label, { immediate = true, historyMode = "push" } = {}) {
  const nextLabel = label || resolvePageLabel(pageId);
  const changed = state.selectedPage !== pageId;
  state.selectedPage = pageId;
  $("#preview-title").textContent = nextLabel;
  if (changed && historyMode) syncUrlFromState(historyMode);
  if (immediate) renderPreview();
}

function resetPreviewSelectionFallback() {
  selectPreviewPage(DEFAULT_PAGE, resolvePageLabel(DEFAULT_PAGE), { historyMode: "replace" });
}

function markDirty() {
  state.dirty = true;
  state.editRev += 1;
  $("#dirty-badge").classList.remove("hidden");
  updatePageCountBadges();
  schedulePreview();
}

function updateBuildOrientationVisibility() {
  const mode = $("#build-mode")?.value || state.buildMode || DEFAULT_BUILD_MODE;
  const sel = $("#build-orientation");
  if (sel) {
    const tplProducing = mode === "templates" || mode === "templates-all" || mode === "all";
    sel.disabled = !tplProducing;
    sel.parentElement?.classList.toggle("muted", !tplProducing);
    sel.title = tplProducing
      ? "Orientation of the template exports. The kit diary stays portrait."
      : "Portrait only until the landscape diary layouts land (L5)";
  }
}

function updateBuildEstimate() {
  if (!state.config) return;
  updateBuildOrientationVisibility();
  const bd = computeClientBreakdown(state.config);
  const mode = $("#build-mode")?.value || state.buildMode || DEFAULT_BUILD_MODE;
  const orientSel = $("#build-orientation")?.value || state.buildOrientation || "both";
  const orientText =
    mode === "templates" || mode === "templates-all" || mode === "all"
      ? orientSel === "both"
        ? " in portrait + landscape"
        : orientSel === "landscape"
          ? " in landscape"
          : " in portrait"
      : "";
  const tplTotal = (state.templateCatalog || []).length || 22;
  const enabledTpl = bd.enabled_tpl_count || 0;
  const est = $("#build-estimate");
  const btn = $("#btn-run-build");
  if (est) {
    if (mode === "all") {
      est.textContent = `Complete Kit: ${bd.total} diary pages + ${tplTotal} templates${orientText} (combined PDF, individual PDF & native PNG ZIPs + Complete Bundle ZIP)`;
    } else if (mode === "templates-all") {
      est.textContent = `All ${tplTotal} templates${orientText}: combined headerless PDF + individual PDFs ZIP + native-resolution PNGs ZIP`;
    } else if (mode === "templates") {
      est.textContent = `${enabledTpl} enabled template(s)${orientText}: combined headerless PDF + individual PDFs ZIP + native-resolution PNGs ZIP`;
    } else if (mode === "sampler") {
      est.textContent = `Sampler: 1 page per active type + contact sheets`;
    } else {
      est.textContent = `Full build: ${bd.total} pages (${state.config.week_start} start · weekday notes: ${state.config.options?.weekday_notes_page ? "ON" : "OFF"})`;
    }
  }
  if (btn && !btn.disabled) {
    btn.textContent =
      mode === "all"
        ? "Create Complete Kit"
        : mode === "templates" || mode === "templates-all"
          ? "Create Templates (PDF + ZIPs)"
          : "Create PDFs";
  }
}

function updatePageCountBadges() {
  if (!state.config) return;
  const bd = computeClientBreakdown(state.config);
  $("#page-count-pill").textContent = `${bd.total} pages`;
  updateBuildEstimate();
  $("#workday-count-badge").textContent = bd.weekday_notes ? `${bd.days_weekday}p + ${bd.weekday_notes}p notes` : `${bd.days_weekday}p`;
  $("#weekend-count-badge").textContent = `${bd.days_weekend}p`;
  const secBadge = $("#sections-count-badge");
  if (secBadge) secBadge.textContent = `${bd.sections + bd.others_toc}p`;
  const tplBadge = $("#templates-count-badge");
  if (tplBadge) {
    tplBadge.textContent = bd.enabled_tpl_count > 0 ? `${bd.enabled_tpl_count} selected (${bd.templates_section}p)` : "0 selected (hidden)";
  }
  renderCalendarAndDaysToggles(bd);
}

function schedulePreview() {
  clearTimeout(state.previewTimer);
  // Invalidate immediately AND advance the sequence so any in-flight render's
  // late success can never mark the stale preview as loaded
  state.previewLoaded = false;
  state.previewPageType = null;
  state.previewSeq += 1;
  if (state.previewAbort) state.previewAbort.abort();
  const pageType = state.selectedPage;
  const profile = state.previewProfile;
  state.previewTimer = setTimeout(() => renderPreview(pageType, profile), 200);
}

function renderPreviewDeviceOverlay() {
  const svg = $("#preview-device-overlay");
  if (!svg) return;
  const isLandscape = (state.previewOrientationUsed || state.previewOrientation) === "landscape";
  const show = Boolean(state.previewDeviceUi && state.previewLoaded && !isLandscape);
  svg.classList.toggle("hidden", !show);
  if (!show) {
    svg.innerHTML = "";
    return;
  }

  const profName = state.previewProfileUsed || state.previewProfile || "rmpro";
  const prof = state.profiles?.[profName];
  const pw = Number(prof?.page?.width_pt || 460.8);
  const ph = Number(prof?.page?.height_pt || 614.4);
  const ml = Number(prof?.margins_pt?.left ?? 40);
  const mr = Number(prof?.margins_pt?.right ?? 24);
  const mb = Number(prof?.margins_pt?.bottom ?? 30);
  const nx1 = Number(prof?.nav_inset_pt?.left ?? ml);
  const nx2 = Number(prof?.nav_inset_pt?.right ?? mr);
  svg.setAttribute("viewBox", `0 0 ${pw} ${ph}`);
  svg.innerHTML = "";

  const add = (tag, attrs = {}, text = null) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    if (text !== null) node.textContent = text;
    svg.appendChild(node);
    return node;
  };

  if (profName === "rmpro") {
    // reMarkable Paper Pro: top-left 15x15mm collapse toggle, 12mm left docked toolbar, top-right 15x15mm close (x) button
    // Left toolbar bar (0..34pt = 12mm)
    add("rect", { x: 0, y: 0, width: 34, height: ph, fill: "rgba(30, 41, 59, 0.13)", stroke: "rgba(30, 41, 59, 0.28)", "stroke-width": 0.7 });
    // Safe-zone boundary at ml (42.5pt)
    add("line", { x1: ml, y1: 0, x2: ml, y2: ph, stroke: "rgba(37, 99, 235, 0.45)", "stroke-width": 0.8, "stroke-dasharray": "3 3" });
    // Top-left toolbar collapse circle (15x15mm = 42.5x42.5pt zone)
    add("rect", { x: 0, y: 0, width: 42.5, height: 42.5, fill: "rgba(37, 99, 235, 0.08)", stroke: "rgba(37, 99, 235, 0.35)", "stroke-width": 0.7, "stroke-dasharray": "2 2" });
    add("circle", { cx: 17, cy: 20, r: 10, fill: "rgba(255, 255, 255, 0.9)", stroke: "rgba(15, 23, 42, 0.6)", "stroke-width": 1.1 });
    add("circle", { cx: 17, cy: 20, r: 3.5, fill: "rgba(15, 23, 42, 0.65)" });

    // Toolbar icons along left strip
    const rmIcons = ["✎", "🖍", "⌫", "⬚", "T", "↶", "↷", "☰"];
    rmIcons.forEach((glyph, idx) => {
      const cy = 62 + idx * 34;
      add("rect", { x: 6, y: cy - 11, width: 22, height: 22, rx: 4, fill: "rgba(255, 255, 255, 0.82)", stroke: "rgba(15, 23, 42, 0.28)", "stroke-width": 0.7 });
      add("text", { x: 17, y: cy + 3.5, "text-anchor": "middle", fill: "rgba(15, 23, 42, 0.75)", "font-size": 10, "font-family": "sans-serif" }, glyph);
    });

    // Top-right 15x15mm (42.5x42.5pt) Paper Pro Close (x) button zone
    add("rect", { x: pw - nx2, y: 0, width: nx2, height: 42.5, fill: "rgba(220, 38, 38, 0.09)", stroke: "rgba(220, 38, 38, 0.48)", "stroke-width": 0.8, "stroke-dasharray": "2.5 2" });
    add("circle", { cx: pw - 19, cy: 20, r: 10, fill: "rgba(255, 255, 255, 0.92)", stroke: "rgba(15, 23, 42, 0.65)", "stroke-width": 1.1 });
    add("text", { x: pw - 19, y: 24, "text-anchor": "middle", fill: "rgba(15, 23, 42, 0.85)", "font-size": 13, "font-family": "sans-serif" }, "×");
    add("text", { x: pw - nx2 / 2, y: 39.5, "text-anchor": "middle", fill: "rgba(185, 28, 28, 0.8)", "font-size": 5.2, "font-family": "monospace" }, "rM Close");

    // Subtle bottom gesture zone
    add("rect", { x: 0, y: ph - mb, width: pw, height: mb, fill: "rgba(30, 41, 59, 0.06)", stroke: "rgba(30, 41, 59, 0.22)", "stroke-width": 0.6, "stroke-dasharray": "3 3" });
    add("text", { x: pw / 2, y: ph - 11, "text-anchor": "middle", fill: "rgba(30, 41, 59, 0.55)", "font-size": 6, "font-family": "monospace" }, "Paper Pro bottom safe zone (30 pt)");
  } else if (profName === "manta" || profName === "nomad") {
    // Supernote Manta / Nomad: 11mm (31pt) docked left toolbar + 10mm (30pt) bottom page bar; NO top-right close button
    const label = profName === "nomad" ? "Supernote Nomad" : "Supernote Manta";
    add("rect", { x: 0, y: 0, width: 31, height: ph - mb, fill: "rgba(30, 41, 59, 0.14)", stroke: "rgba(30, 41, 59, 0.3)", "stroke-width": 0.7 });
    add("line", { x1: ml, y1: 0, x2: ml, y2: ph - mb, stroke: "rgba(37, 99, 235, 0.45)", "stroke-width": 0.8, "stroke-dasharray": "3 3" });
    const snIcons = ["✎", "🖋", "🖍", "⌫", "⬚", "★", "↶", "↷", "⋯"];
    snIcons.forEach((glyph, idx) => {
      const cy = 26 + idx * 33;
      add("rect", { x: 5, y: cy - 10, width: 21, height: 21, rx: 3.5, fill: "rgba(255, 255, 255, 0.86)", stroke: "rgba(15, 23, 42, 0.32)", "stroke-width": 0.7 });
      add("text", { x: 15.5, y: cy + 3.5, "text-anchor": "middle", fill: "rgba(15, 23, 42, 0.78)", "font-size": 10, "font-family": "sans-serif" }, glyph);
    });

    // Bottom Supernote page bar (y = ph - 30 .. ph)
    add("rect", { x: 0, y: ph - mb, width: pw, height: mb, fill: "rgba(30, 41, 59, 0.16)", stroke: "rgba(30, 41, 59, 0.38)", "stroke-width": 0.8 });
    add("text", { x: 16, y: ph - 12, fill: "rgba(15, 23, 42, 0.78)", "font-size": 7, "font-family": "monospace" }, `${label} · Diary-2027.pdf`);
    add("text", { x: pw / 2 + 24, y: ph - 12, "text-anchor": "middle", fill: "rgba(15, 23, 42, 0.85)", "font-size": 7.5, "font-family": "monospace" }, "‹   15 / 569   ›");
    add("text", { x: pw - 14, y: ph - 12, "text-anchor": "end", fill: "rgba(15, 23, 42, 0.7)", "font-size": 8, "font-family": "sans-serif" }, "↶  ↷  ☰");
  } else {
    // Custom device profile: show configured safe-zone margins & nav insets
    add("rect", { x: 0, y: 0, width: ml, height: ph, fill: "rgba(37, 99, 235, 0.08)" });
    add("rect", { x: pw - mr, y: 0, width: mr, height: ph, fill: "rgba(37, 99, 235, 0.08)" });
    add("rect", { x: 0, y: ph - mb, width: pw, height: mb, fill: "rgba(37, 99, 235, 0.08)" });
    add("rect", { x: nx1, y: 14, width: pw - nx1 - nx2, height: 20, fill: "none", stroke: "rgba(37, 99, 235, 0.55)", "stroke-width": 0.8, "stroke-dasharray": "3 2" });
    add("text", { x: pw / 2, y: ph - 11, "text-anchor": "middle", fill: "rgba(37, 99, 235, 0.8)", "font-size": 6.5, "font-family": "monospace" }, `${prof?.device || profName} safe zones (L:${ml} R:${mr} B:${mb} pt)`);
  }
}

// Portrait-only Studio features (SETUP.md section 7): the Device UI overlay derives
// from portrait profile dimensions, and the annotator + general LLM page-change
// flows use portrait coordinate contracts. Disable their controls in landscape.
function updatePortraitOnlyControls() {
  // L7 (SETUP.md section 7): the annotator is orientation-scoped and works in
  // landscape. Orientation-scoped LLM page changes require the per-orientation
  // crafted modules and the portrait pixel-identity guard (L7 part 2), so the
  // request button stays portrait-only until then.
  const isLandscape = (state.previewOrientationUsed || state.previewOrientation) === "landscape";
  const annBtn = $("#btn-annotate-page");
  const reqBtn = $("#btn-request-this-page");
  if (annBtn) {
    annBtn.disabled = false;
    annBtn.title = "";
  }
  if (reqBtn) {
    reqBtn.disabled = isLandscape;
    reqBtn.title = isLandscape
      ? "Orientation-scoped LLM page changes land with the per-orientation modules (L7 part 2); switch to portrait for now"
      : "";
  }
}

async function renderPreview(reqPageType, reqProfile) {
  if (!state.config) return;
  // Cancel any pending debounce so an older scheduled render can never supersede this newer one
  clearTimeout(state.previewTimer);
  const seq = ++state.previewSeq;
  const pageType = reqPageType ?? state.selectedPage;
  const profile = reqProfile ?? state.previewProfile;
  if (state.previewAbort) state.previewAbort.abort();
  const controller = new AbortController();
  state.previewAbort = controller;

  const loading = $("#preview-loading");
  const errBox = $("#preview-error");
  const img = $("#preview-img");

  loading.classList.remove("hidden");
  errBox.classList.add("hidden");
  state.previewLoaded = false; // mark stale while a new render is in flight

  try {
    const previewBody = {
      profile,
      pageType,
      orientation: state.previewOrientation,
      config: state.config,
    };
    if (state.studio.hosted) {
      const pMeta = (state.profileList || []).find((p) => p.name === profile);
      if (pMeta && pMeta.source !== "builtin" && state.profiles[profile]) {
        previewBody.profileData = state.profiles[profile];
      }
    }
    const res = await fetch("/api/preview", {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(previewBody),
    });
    if (seq !== state.previewSeq) return;
    if (!res.ok) {
      const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
      throw new Error((data.errors && data.errors.join("\n")) || data.error || "Preview failed");
    }
    const blob = await res.blob();
    if (seq !== state.previewSeq) return;
    if (state.previewObjectUrl) URL.revokeObjectURL(state.previewObjectUrl);
    state.previewObjectUrl = URL.createObjectURL(blob);
    state.previewPageType = pageType;
    state.previewProfileUsed = profile;
    state.previewOrientationUsed = state.previewOrientation;
    state.previewLoaded = true;
    img.src = state.previewObjectUrl;
    img.classList.remove("hidden");
    renderPreviewDeviceOverlay();
  } catch (err) {
    if (err?.name === "AbortError" || seq !== state.previewSeq) return;
    img.classList.add("hidden");
    errBox.textContent = String(err.message || err);
    errBox.classList.remove("hidden");
    state.previewLoaded = false;
  } finally {
    if (seq === state.previewSeq) loading.classList.add("hidden");
  }
}

function makeInlineViewBtn(pageId, label, text = "View") {
  return el("button", {
    type: "button",
    class: "cat-btn inline-view-btn",
    text,
    onclick: (e) => {
      e.preventDefault();
      e.stopPropagation();
      selectPreviewPage(pageId, label);
    },
  });
}

function renderCalendarAndDaysToggles(bd) {
  const inc = state.config.options.include;

  // Week start toggle highlight
  const ws = state.config.week_start === "sunday" ? "sunday" : "monday";
  $$("#week-start-switch .seg").forEach((b) => {
    b.classList.toggle("active", b.dataset.weekStart === ws);
  });

  // Group 1: Calendar, Yearly, Quarterly & Monthly Reviews toggles (each with inline View button)
  const calBox = $("#group-calendar-toggles");
  calBox.innerHTML = "";
  const calRows = [
    { key: "year", label: "Year Index", count: bd.year, previewId: "year" },
    { key: "year_goals", label: "Annual Goals (Yearly)", count: bd.year_goals, previewId: "year-goals" },
    { key: "reading_log", label: "Reading Log (Yearly)", count: bd.reading_log, previewId: "reading-log" },
    { key: "tv_log", label: "TV & Film Log (Yearly)", count: bd.tv_log, previewId: "tv-log" },
    { key: "quarters", label: "Quarters Q1–Q4 (Quarterly)", count: bd.quarters, previewId: "quarter-1" },
    { key: "months", label: "Months (12)", count: bd.months, previewId: "month-jan" },
    { key: "month_habits", label: "Habit Grid (Monthly)", count: bd.month_habits, previewId: "month-habits" },
    { key: "month_fitness", label: "Fitness Log (Monthly)", count: bd.month_fitness, previewId: "month-fitness" },
    { key: "month_gratitude", label: "Gratitude Line-a-Day (Mo)", count: bd.month_gratitude, previewId: "month-gratitude" },
    { key: "month_review", label: "Monthly Review (Monthly)", count: bd.month_review, previewId: "month-review" },
    { key: "weeks", label: `Weeks (${ws === "sunday" ? "Sun" : "ISO Mon"})`, count: bd.weeks, previewId: "week" },
  ];
  for (const r of calRows) {
    const cb = el("input", {
      type: "checkbox",
      checked: inc[r.key] ?? true,
      onchange: (e) => {
        state.config.options.include[r.key] = e.target.checked;
        if (e.target.checked) selectPreviewPage(r.previewId, r.label, { immediate: false });
        markDirty();
      },
    });
    calBox.appendChild(
      el("div", { class: "section-item" }, [
        el("label", {}, [cb, el("span", { text: r.label })]),
        el("div", { class: "section-item-right" }, [
          el("span", { class: "mono muted small", text: `${r.count}p` }),
          makeInlineViewBtn(r.previewId, r.label),
        ]),
      ]),
    );
  }

  // Group 2: Days include toggle (with inline View button)
  const daysBox = $("#group-days-toggle");
  daysBox.innerHTML = "";
  const daysCb = el("input", {
    type: "checkbox",
    checked: inc.days ?? true,
    onchange: (e) => {
      state.config.options.include.days = e.target.checked;
      if (e.target.checked) selectPreviewPage("day-weekday", "Workday (Active Variant)", { immediate: false });
      markDirty();
    },
  });
  daysBox.appendChild(
    el("div", { class: "section-item" }, [
      el("label", {}, [daysCb, el("span", { text: "Include Daily Pages (365 days)" })]),
      el("div", { class: "section-item-right" }, [
        el("span", { class: "mono muted small", text: `${bd.days_weekday + bd.days_weekend}p` }),
        makeInlineViewBtn("day-weekday", "Workday (Active Variant)"),
      ]),
    ]),
  );
}

function renderCraftedPagesToggleList(containerId, wrapId, items) {
  const wrap = $(wrapId);
  const box = $(containerId);
  if (!wrap || !box) return;
  box.innerHTML = "";
  if (items.length === 0) {
    wrap.classList.add("hidden");
    return;
  }
  wrap.classList.remove("hidden");
  const enabledSet = new Set(state.config.options.enabled_crafted_pages || []);
  const cadenceBadge = (cad) =>
    cad === "weekly" ? "52p" : cad === "monthly" ? "12p" : cad === "quarterly" ? "4p" : "1p";
  for (const it of items) {
    const cb = el("input", {
      type: "checkbox",
      checked: enabledSet.has(it.slug),
      onchange: (e) => {
        const cur = new Set(state.config.options.enabled_crafted_pages || []);
        if (e.target.checked) {
          cur.add(it.slug);
          selectPreviewPage(`crafted:${it.slug}`, it.title, { immediate: false });
        } else {
          cur.delete(it.slug);
        }
        state.config.options.enabled_crafted_pages = Array.from(cur);
        renderGroupedSections();
        markDirty();
      },
    });
    const prevBtn = el("button", {
      class: "cat-btn",
      style: "padding:2px 6px;font-size:11px",
      text: "View",
      onclick: () => selectPreviewPage(`crafted:${it.slug}`, it.title),
    });
    box.appendChild(
      el("div", { class: "section-item" }, [
        el("label", {}, [
          cb,
          el("span", { class: "small" }, [
            it.title,
            el("span", { class: "crafted-badge", text: `${it.cadence} · ${cadenceBadge(it.cadence)}` }),
          ]),
        ]),
        prevBtn,
      ]),
    );
  }
}

function renderGroupedSections() {
  if (!state.config) return;
  const cfg = state.config;
  const inc = cfg.options.include;

  // Group 1: Week & Month layout variant pickers (Classic + LLM-crafted alternatives)
  const wkPicker = $("#week-variant-picker");
  if (wkPicker) {
    wkPicker.innerHTML = "";
    const curWk = cfg.options.week_variant || "classic";
    for (const v of [...WEEK_VARIANTS, ...craftedAlternativesFor("week")]) {
      wkPicker.appendChild(
        el(
          "button",
          {
            class: `variant-card${curWk === v.id ? " active" : ""}`,
            onclick: () => {
              state.config.options.week_variant = v.id;
              selectPreviewPage("week", `Week · ${v.title}`, { immediate: false });
              renderGroupedSections();
              markDirty();
            },
          },
          [
            el("strong", {}, [v.title, v.crafted ? el("span", { class: "crafted-badge", text: "CRAFTED" }) : null]),
            el("span", { text: v.desc }),
          ],
        ),
      );
    }
  }

  const moPicker = $("#month-variant-picker");
  if (moPicker) {
    moPicker.innerHTML = "";
    const curMo = cfg.options.month_variant || "classic";
    for (const v of [...MONTH_VARIANTS, ...craftedAlternativesFor("month")]) {
      moPicker.appendChild(
        el(
          "button",
          {
            class: `variant-card${curMo === v.id ? " active" : ""}`,
            onclick: () => {
              state.config.options.month_variant = v.id;
              selectPreviewPage("month-jan", `Month · ${v.title}`, { immediate: false });
              renderGroupedSections();
              markDirty();
            },
          },
          [
            el("strong", {}, [v.title, v.crafted ? el("span", { class: "crafted-badge", text: "CRAFTED" }) : null]),
            el("span", { text: v.desc }),
          ],
        ),
      );
    }
  }

  const calCrafted = craftedPagesByCadences(["yearly", "quarterly", "monthly", "weekly"]);
  renderCraftedPagesToggleList("#crafted-calendar-pages-list", "#crafted-calendar-pages-wrap", calCrafted);

  // Group 2: Workday variant switcher (4 built-in + LLM-crafted alternatives)
  const wdPicker = $("#workday-variant-picker");
  wdPicker.innerHTML = "";
  const curWd = cfg.options.workday_variant || "classic";
  for (const v of [...WORKDAY_VARIANTS, ...craftedAlternativesFor("workday")]) {
    wdPicker.appendChild(
      el(
        "button",
        {
          class: `variant-card${curWd === v.id ? " active" : ""}`,
          onclick: () => {
            state.config.options.workday_variant = v.id;
            selectPreviewPage("day-weekday", `Workday · ${v.title}`, { immediate: false });
            renderGroupedSections();
            markDirty();
          },
        },
        [
          el("strong", {}, [v.title, v.crafted ? el("span", { class: "crafted-badge", text: "CRAFTED" }) : null]),
          el("span", { text: v.desc }),
        ],
      ),
    );
  }
  // Group 2b: Daily Notes style switcher (3 built-in + LLM-crafted notes styles)
  const dnPicker = $("#weekday-notes-style-picker");
  if (dnPicker) {
    dnPicker.innerHTML = "";
    const curStyle = cfg.options.weekday_notes_style || "dotted";
    for (const s of [...DAILY_NOTES_STYLES, ...craftedAlternativesFor("notes")]) {
      dnPicker.appendChild(
        el(
          "button",
          {
            class: `variant-card${curStyle === s.id ? " active" : ""}`,
            onclick: () => {
              state.config.options.weekday_notes_style = s.id;
              selectPreviewPage("day-notes", `Weekday Notes · ${s.title}`, { immediate: false });
              renderGroupedSections();
              markDirty();
            },
          },
          [
            el("strong", {}, [s.title, s.crafted ? el("span", { class: "crafted-badge", text: "CRAFTED" }) : null]),
            el("span", { text: s.desc }),
          ],
        ),
      );
    }
  }

  // Group 3: Weekend variant switcher (3 built-in + LLM-crafted alternatives)
  const wePicker = $("#weekend-variant-picker");
  wePicker.innerHTML = "";
  const curWe = cfg.options.weekend_variant || "plans-diary";
  for (const v of [...WEEKEND_VARIANTS, ...craftedAlternativesFor("weekend")]) {
    wePicker.appendChild(
      el(
        "button",
        {
          class: `variant-card${curWe === v.id ? " active" : ""}`,
          onclick: () => {
            state.config.options.weekend_variant = v.id;
            state.config.options.weekend_lighter = v.id !== "same-as-workday";
            selectPreviewPage("day-weekend", `Weekend · ${v.title}`, { immediate: false });
            renderGroupedSections();
            markDirty();
          },
        },
        [
          el("strong", {}, [v.title, v.crafted ? el("span", { class: "crafted-badge", text: "CRAFTED" }) : null]),
          el("span", { text: v.desc }),
        ],
      ),
    );
  }

  // Group 4: Crafted Diary Pages (unified sections[] rendered via renderSectionsBuilder)
  const diaryCrafted = craftedPagesByCadences(["diary"]);
  renderCraftedPagesToggleList("#crafted-diary-pages-list", "#crafted-diary-pages-wrap", diaryCrafted);

  // Group 6: Dedicated Templates Section (11 Structured + 7 Simple Paper, all disabled by default)
  const enabledSet = new Set(cfg.options.enabled_templates || []);
  const sGrid = $("#templates-structured-grid");
  const pGrid = $("#templates-paper-grid");
  if (sGrid && pGrid) {
    sGrid.innerHTML = "";
    pGrid.innerHTML = "";
    const prefix = state.tplPreviewBare ? "tpl-bare:" : "tpl:";
    for (const t of state.templateCatalog || []) {
      const targetId = `${prefix}${t.slug}`;
      const cb = el("input", {
        type: "checkbox",
        checked: enabledSet.has(t.slug),
        onchange: (e) => {
          const cur = new Set(state.config.options.enabled_templates || []);
          if (e.target.checked) {
            cur.add(t.slug);
            selectPreviewPage(targetId, `${t.title}${state.tplPreviewBare ? " (No Header)" : ""}`, { immediate: false });
          } else {
            cur.delete(t.slug);
          }
          // Preserve canonical catalog order
          state.config.options.enabled_templates = (state.templateCatalog || [])
            .map((x) => x.slug)
            .filter((s) => cur.has(s));
          renderGroupedSections();
          markDirty();
        },
      });
      const prevBtn = makeInlineViewBtn(targetId, `${t.title}${state.tplPreviewBare ? " (No Header)" : ""}`);
      const row = el("div", { class: "section-item" }, [
        el("label", {}, [
          cb,
          el("span", { class: "small" }, [
            t.title,
            t.crafted ? el("span", { class: "crafted-badge", text: "CRAFTED" }) : null,
          ]),
        ]),
        prevBtn,
      ]);
      if (t.group === "Paper") pGrid.appendChild(row);
      else sGrid.appendChild(row);
    }
  }

  syncRequestTargetDropdown();
}

function syncRequestTargetDropdown() {
  const reqTarget = $("#req-target");
  if (!reqTarget) return;
  const prevTarget = reqTarget.value;
  reqTarget.innerHTML = "";
  for (const it of state.pageCatalog) {
    reqTarget.appendChild(el("option", { value: it.id, text: `${it.group}: ${it.label}` }));
  }
  for (const sec of (state.config?.sections || []).filter((s) => s.enabled !== false)) {
    reqTarget.appendChild(el("option", { value: `sec-toc:${sec.slug}`, text: `Section TOC: ${sec.title}` }));
  }
  if (prevTarget && Array.from(reqTarget.options).some((o) => o.value === prevTarget)) {
    reqTarget.value = prevTarget;
  }
}

function populateTocVariantSelect(sel, selectedValue) {
  sel.innerHTML = "";
  const opts = [
    ...TOC_VARIANTS.map((v) => ({ value: v.id, text: v.title })),
    ...craftedAlternativesFor("toc").map((a) => ({ value: a.id, text: `${a.title} (Crafted)` })),
  ];
  for (const o of opts) {
    sel.appendChild(el("option", { value: o.value, text: o.text, selected: selectedValue === o.value }));
  }
  if (selectedValue && opts.some((o) => o.value === selectedValue)) sel.value = selectedValue;
}

function populateNoteOrTemplateSelect(sel, selectedValue) {
  sel.innerHTML = "";
  const simpleGroup = el("optgroup", { label: "Simple Notes" });
  const simpleOpts = [
    ...DAILY_NOTES_STYLES.map((s) => ({ value: s.id, text: s.title })),
    ...craftedAlternativesFor("notes").map((a) => ({ value: a.id, text: `${a.title} (Crafted)` })),
  ];
  for (const o of simpleOpts) {
    simpleGroup.appendChild(el("option", { value: o.value, text: o.text, selected: selectedValue === o.value }));
  }
  sel.appendChild(simpleGroup);

  const structuredGroup = el("optgroup", { label: "Structured Templates" });
  const paperGroup = el("optgroup", { label: "Paper Templates" });
  for (const t of state.templateCatalog || []) {
    const opt = el("option", {
      value: t.slug,
      text: t.crafted ? `${t.title} (Crafted)` : t.title,
      selected: selectedValue === t.slug,
    });
    if (t.group === "Paper") paperGroup.appendChild(opt);
    else structuredGroup.appendChild(opt);
  }
  if (structuredGroup.children.length > 0) sel.appendChild(structuredGroup);
  if (paperGroup.children.length > 0) sel.appendChild(paperGroup);
  if (selectedValue && Array.from(sel.options).some((o) => o.value === selectedValue)) {
    sel.value = selectedValue;
  }
}

function computeHeaderPreviewHint(cfg) {
  const enabled = (cfg.sections || []).filter((s) => s.enabled !== false && (s.copies || 0) > 0 && (s.pages || []).length > 0);
  const pinned = enabled.filter((s) => s.show_in_header !== false);
  const unpinned = enabled.filter((s) => s.show_in_header === false);
  const hasOverflow = unpinned.length > 0 || pinned.length > 6;
  const maxPinned = hasOverflow ? 5 : 6;
  const shown = pinned.slice(0, maxPinned);
  const others = [...pinned.slice(maxPinned), ...unpinned];
  const ovLbl = (cfg.sections_nav?.overflow_label || "...").trim() || "...";

  const estW = (t) => Math.max(20.5, [...t].length * 4.5 + 9.5);
  const buildTier = (mode) => {
    const out = shown.map((s) => {
      const custom = (s.short_label || "").trim();
      const base = custom || s.title.trim();
      const txt =
        mode === "full"
          ? base
          : mode === "short3"
            ? custom && [...custom].length <= 3 ? custom : [...base].slice(0, 3).join("")
            : [...base].slice(0, 1).join("");
      return { txt, w: mode === "short1" ? 20.5 : estW(txt) };
    });
    if (others.length > 0) {
      const ot = mode === "short1" ? [...ovLbl].slice(0, 3).join("") : ovLbl;
      out.push({ txt: ot, w: mode === "short1" ? 20.5 : estW(ot) });
    }
    return out;
  };
  const sum = (arr) => arr.reduce((a, b) => a + b.w, 0);
  let chosen = buildTier("full");
  if (sum(chosen) > 137.8) chosen = buildTier("short3");
  if (sum(chosen) > 137.8) chosen = buildTier("short1");
  return {
    text: chosen.length > 0 ? `Header: ${chosen.map((x) => x.txt).join(" · ")}` : "Header: (no sections)",
    othersCount: others.length,
  };
}

function renderSectionsBuilder() {
  const container = $("#sections-list");
  if (!container || !state.config) return;
  container.innerHTML = "";
  if (!Array.isArray(state.config.sections)) state.config.sections = [];
  if (!state.config.sections_nav) state.config.sections_nav = { overflow_label: "...", others_toc_variant: "compact-24" };

  const ovIn = $("#sec-nav-overflow-label");
  if (ovIn) ovIn.value = state.config.sections_nav.overflow_label || "...";
  const ovToc = $("#sec-nav-others-toc");
  if (ovToc) populateTocVariantSelect(ovToc, state.config.sections_nav.others_toc_variant || "compact-24");

  const hint = computeHeaderPreviewHint(state.config);
  const hintEl = $("#header-nav-preview-hint");
  if (hintEl) {
    hintEl.textContent = hint.othersCount > 0 ? `${hint.text} (+${hint.othersCount} in Others)` : hint.text;
  }

  const sections = state.config.sections;
  if (sections.length === 0) {
    container.appendChild(
      el("div", {
        class: "muted small",
        text: "No sections configured yet. Add a section below or click a preset (Projects, Areas, Simple Notes, Sprint, Slidedeck).",
      }),
    );
    return;
  }

  sections.forEach((sec, sIdx) => {
    const pagesPerCopy = (sec.pages || []).reduce((acc, p) => acc + Math.max(1, Number(p.copies || 1)), 0);
    const copies = Math.max(1, Number(sec.copies || 1));
    const tocCap = sec.toc_variant === "notes-12" || sec.toc_variant === "brainstorm-shortlist" ? 12 : 24;
    const tocP = Math.max(1, Math.ceil(copies / tocCap));
    const totalP = sec.enabled === false ? 0 : tocP + copies * pagesPerCopy;

    const enabledCb = el("input", {
      type: "checkbox",
      checked: sec.enabled !== false,
      title: "Include section in diary",
      onchange: (e) => {
        sec.enabled = e.target.checked;
        if (sec.enabled) selectPreviewPage(`sec-toc:${sec.slug}`, `${sec.title} · TOC`, { immediate: false });
        else if (state.selectedPage.startsWith(`sec-toc:${sec.slug}`) || state.selectedPage.startsWith(`sec-page:${sec.slug}`)) {
          resetPreviewSelectionFallback();
        }
        renderSectionsBuilder();
        renderSectionsTitlesEditor();
        markDirty();
      },
    });

    const titleIn = el("input", {
      type: "text",
      value: sec.title,
      onchange: (e) => {
        sec.title = e.target.value.trim() || sec.title;
        renderSectionsBuilder();
        renderSectionsTitlesEditor();
        markDirty();
      },
    });

    const shortIn = el("input", {
      type: "text",
      value: sec.short_label || "",
      maxlength: "12",
      style: "width:70px",
      placeholder: "Auto",
      title: "Optional short title used in the top header bar and section template page headers (blank = auto)",
      onchange: (e) => {
        sec.short_label = e.target.value.trim().slice(0, 12);
        renderSectionsBuilder();
        markDirty();
      },
    });

    const headerCb = el("input", {
      type: "checkbox",
      checked: sec.show_in_header !== false,
      onchange: (e) => {
        sec.show_in_header = e.target.checked;
        renderSectionsBuilder();
        markDirty();
      },
    });

    const tocSel = el("select", {
      class: "compact-select",
      title: "Section TOC layout variant",
      onchange: (e) => {
        sec.toc_variant = e.target.value;
        selectPreviewPage(`sec-toc:${sec.slug}`, `${sec.title} · TOC`, { immediate: false });
        renderSectionsBuilder();
        markDirty();
      },
    });
    populateTocVariantSelect(tocSel, sec.toc_variant || "compact-24");

    const copiesIn = el("input", {
      type: "number",
      min: "1",
      max: "30",
      value: copies,
      style: "width:52px",
      title: "Number of copies of this section",
      onchange: (e) => {
        const v = Math.min(30, Math.max(1, parseInt(e.target.value || "1", 10)));
        sec.copies = v;
        e.target.value = String(v);
        renderSectionsBuilder();
        renderSectionsTitlesEditor();
        markDirty();
      },
    });

    const secUpBtn = el("button", {
      type: "button",
      class: "cat-btn inline-view-btn",
      text: "↑",
      disabled: sIdx === 0,
      title: "Move section earlier",
      onclick: () => {
        if (sIdx <= 0) return;
        const [m] = sections.splice(sIdx, 1);
        sections.splice(sIdx - 1, 0, m);
        renderSectionsBuilder();
        renderSectionsTitlesEditor();
        markDirty();
      },
    });

    const secDownBtn = el("button", {
      type: "button",
      class: "cat-btn inline-view-btn",
      text: "↓",
      disabled: sIdx === sections.length - 1,
      title: "Move section later",
      onclick: () => {
        if (sIdx >= sections.length - 1) return;
        const [m] = sections.splice(sIdx, 1);
        sections.splice(sIdx + 1, 0, m);
        renderSectionsBuilder();
        renderSectionsTitlesEditor();
        markDirty();
      },
    });

    const badge = el("span", {
      class: "mono muted small",
      text: `${copies}×${pagesPerCopy}p + ${tocP} TOC = ${totalP}p`,
    });

    const viewTocBtn = makeInlineViewBtn(`sec-toc:${sec.slug}`, `${sec.title} · TOC`, "View TOC");

    const delSecBtn = el("button", {
      type: "button",
      class: "btn danger small",
      text: "×",
      title: "Delete section",
      onclick: () => {
        const removed = sections.splice(sIdx, 1)[0];
        if (removed && (state.selectedPage.startsWith(`sec-toc:${removed.slug}`) || state.selectedPage.startsWith(`sec-page:${removed.slug}`))) {
          resetPreviewSelectionFallback();
        }
        renderSectionsBuilder();
        renderSectionsTitlesEditor();
        markDirty();
      },
    });

    // Ordered template steps inside this section
    const stepsBox = el("div", { class: "nsec-steps" });
    let cumulativePageIdx = 1;
    (sec.pages || []).forEach((step, pIdx) => {
      const startPageIdx = cumulativePageIdx;
      cumulativePageIdx += Math.max(1, Number(step.copies || 1));

      const tplSel = el("select", {
        onchange: (e) => {
          step.template = e.target.value;
          selectPreviewPage(`sec-page:${sec.slug}:${startPageIdx}`, `${sec.title} · p${startPageIdx}`, { immediate: false });
          markDirty();
        },
      });
      populateNoteOrTemplateSelect(tplSel, step.template || "paper-dotted");

      const pCopiesIn = el("input", {
        type: "number",
        min: "1",
        max: "20",
        value: step.copies ?? 1,
        title: "Copies of this template inside each section copy",
        onchange: (e) => {
          const v = Math.min(20, Math.max(1, parseInt(e.target.value || "1", 10)));
          step.copies = v;
          e.target.value = String(v);
          renderSectionsBuilder();
          markDirty();
        },
      });

      const upBtn = el("button", {
        type: "button",
        class: "cat-btn inline-view-btn",
        text: "↑",
        disabled: pIdx === 0,
        onclick: () => {
          if (pIdx <= 0) return;
          const [moved] = sec.pages.splice(pIdx, 1);
          sec.pages.splice(pIdx - 1, 0, moved);
          renderSectionsBuilder();
          markDirty();
        },
      });

      const downBtn = el("button", {
        type: "button",
        class: "cat-btn inline-view-btn",
        text: "↓",
        disabled: pIdx === sec.pages.length - 1,
        onclick: () => {
          if (pIdx >= sec.pages.length - 1) return;
          const [moved] = sec.pages.splice(pIdx, 1);
          sec.pages.splice(pIdx + 1, 0, moved);
          renderSectionsBuilder();
          markDirty();
        },
      });

      const viewStepBtn = makeInlineViewBtn(`sec-page:${sec.slug}:${startPageIdx}`, `${sec.title} · p${startPageIdx}`);

      const delStepBtn = el("button", {
        type: "button",
        class: "btn danger small",
        style: "padding:2px 6px",
        text: "×",
        disabled: sec.pages.length <= 1,
        onclick: () => {
          if (sec.pages.length <= 1) return;
          sec.pages.splice(pIdx, 1);
          renderSectionsBuilder();
          markDirty();
        },
      });

      stepsBox.appendChild(
        el("div", { class: "nsec-step-row" }, [
          el("span", { class: "mono muted small", text: `#${pIdx + 1}` }),
          tplSel,
          el("span", { class: "mono muted small", text: "×" }),
          pCopiesIn,
          upBtn,
          downBtn,
          viewStepBtn,
          delStepBtn,
        ]),
      );
    });

    stepsBox.appendChild(
      el("button", {
        type: "button",
        class: "cat-btn inline-view-btn",
        style: "align-self:flex-start",
        text: "+ Add Template Page",
        onclick: () => {
          sec.pages.push({ template: "paper-dotted", copies: 1 });
          renderSectionsBuilder();
          markDirty();
        },
      }),
    );

    container.appendChild(
      el("div", { class: "nsec-card" }, [
        el("div", { class: "nsec-head" }, [
          enabledCb,
          titleIn,
          el("label", { class: "mini-field" }, ["Copies", copiesIn]),
          badge,
          secUpBtn,
          secDownBtn,
          viewTocBtn,
          delSecBtn,
        ]),
        el("div", { class: "nsec-head" }, [
          el("label", { class: "check-inline small" }, [headerCb, "Header tab"]),
          el("label", { class: "mini-field" }, ["Short", shortIn]),
          el("label", { class: "mini-field" }, ["TOC", tocSel]),
        ]),
        stepsBox,
      ]),
    );
  });
}

function renderSectionsTitlesEditor() {
  const container = $("#sections-titles-editor");
  if (!container || !state.config) return;
  container.innerHTML = "";
  const sections = state.config.sections || [];
  if (sections.length === 0) {
    container.appendChild(el("div", { class: "muted small", text: "Add sections in Pages & Preview to pre-fill copy titles here." }));
    return;
  }
  for (const sec of sections) {
    if (!Array.isArray(sec.titles)) sec.titles = [];
    const copies = Math.max(1, Number(sec.copies || 1));
    const rows = [];
    for (let i = 0; i < copies; i++) {
      const inp = el("input", {
        type: "text",
        value: sec.titles[i] || "",
        placeholder: `(blank — hand-write copy ${pad2(i + 1)} on tablet)`,
        onchange: (e) => {
          while (sec.titles.length <= i) sec.titles.push("");
          sec.titles[i] = e.target.value.trim();
          // Trim trailing empty strings to keep YAML tidy
          while (sec.titles.length > 0 && !sec.titles[sec.titles.length - 1]) sec.titles.pop();
          markDirty();
        },
      });
      rows.push(
        el("div", { class: "item-row" }, [
          el("span", { class: "mono muted small", style: "width:24px", text: pad2(i + 1) }),
          inp,
        ]),
      );
    }
    container.appendChild(
      el("div", { class: "nsec-card" }, [
        el("div", { class: "sub-group-head" }, [
          el("strong", { text: sec.title }),
          el("span", { class: "mono muted small", text: `${copies} copies · ${sec.show_in_header !== false ? "Header" : "Others"}` }),
        ]),
        el("div", { class: "stack-sm" }, rows),
      ]),
    );
  }
}

function renderAllConfigEditors() {
  $("#opt-weekday-notes").checked = !!state.config.options?.weekday_notes_page;
  updatePageCountBadges();
  renderGroupedSections();
  renderSectionsBuilder();
  renderSectionsTitlesEditor();
  renderNotesAndTemplateFields();
}

function makeUniqueSlug(rawTitle, existingSet, prefixIfSpare) {
  let base = slugify(rawTitle);
  if (base.startsWith("spare-")) base = `${prefixIfSpare}-${base}`;
  base = base.slice(0, 44).replace(/-+$/, "") || prefixIfSpare;
  if (!existingSet.has(base)) return base;
  let n = 2;
  while (existingSet.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`.slice(0, 48);
}

function renderNotesAndTemplateFields() {
  const cfg = state.config;

  const sched = (cfg.templates?.day_weekday?.left || []).find((b) => b.type === "schedule") || {};
  const top3 = (cfg.templates?.day_weekday?.right || []).find((b) => b.type === "top_priorities") || {};
  const dayTasks = (cfg.templates?.day_weekday?.right || []).find((b) => b.type === "task_list") || {};
  const weTasks = (cfg.templates?.day_weekend?.top || []).find((b) => b.type === "task_list") || {};
  const habits = (cfg.templates?.week?.blocks || []).find((b) => b.type === "habit_tracker") || {};
  const mGoals = (cfg.templates?.month?.blocks || []).find((b) => b.type === "month_goals") || {};

  $("#tmpl-sched-start").value = sched.start_hour ?? 7;
  $("#tmpl-sched-end").value = sched.end_hour ?? 24;
  $("#tmpl-half-hour").checked = sched.half_hour_ticks !== false;
  $("#tmpl-top-count").value = top3.count ?? 3;
  $("#tmpl-day-tasks").value = dayTasks.count ?? 7;
  $("#tmpl-we-tasks").value = weTasks.count ?? 5;
  $("#tmpl-habit-rows").value = habits.rows ?? 4;
  $("#tmpl-month-goals").value = mGoals.lines ?? 4;

  renderWorkingHoursEditor();

  const regions = cfg.options.holiday_regions || [];
  $("#hol-de-nrw").checked = regions.includes("DE-NRW");
  $("#hol-us").checked = regions.includes("US");
  renderFixedDates();
}

function renderWorkingHoursEditor() {
  const container = $("#working-hours-list");
  if (!container) return;
  container.innerHTML = "";
  const sched = (state.config?.templates?.day_weekday?.left || []).find((b) => b.type === "schedule");
  if (!sched) return;
  if (!Array.isArray(sched.working_hours)) sched.working_hours = [];
  if (sched.working_hours.length === 0) {
    container.appendChild(el("div", { class: "muted small", text: "No working-hour windows set (all daily hours unshaded)." }));
    return;
  }
  const hhmmRe = /^(?:([01]\d|2[0-3]):([0-5]\d)|24:00)$/;
  sched.working_hours.forEach((wh, idx) => {
    const startIn = el("input", {
      type: "text",
      class: "slug-input",
      value: wh.start,
      onchange: (e) => {
        const v = e.target.value.trim();
        if (!hhmmRe.test(v)) {
          showToast("Use HH:MM format (00:00 to 24:00)", true);
          e.target.value = sched.working_hours[idx].start;
          return;
        }
        sched.working_hours[idx].start = v;
        markDirty();
      },
    });
    const endIn = el("input", {
      type: "text",
      class: "slug-input",
      value: wh.end,
      onchange: (e) => {
        const v = e.target.value.trim();
        if (!hhmmRe.test(v)) {
          showToast("Use HH:MM format (00:00 to 24:00)", true);
          e.target.value = sched.working_hours[idx].end;
          return;
        }
        sched.working_hours[idx].end = v;
        markDirty();
      },
    });
    const delBtn = el("button", {
      class: "btn danger small",
      text: "×",
      onclick: () => {
        sched.working_hours.splice(idx, 1);
        renderWorkingHoursEditor();
        markDirty();
      },
    });
    container.appendChild(
      el("div", { class: "item-row" }, [
        el("span", { class: "mono small muted", text: `W${idx + 1}` }),
        startIn,
        el("span", { class: "mono small muted", text: "to" }),
        endIn,
        delBtn,
      ]),
    );
  });
}

function renderFixedDates() {
  const container = $("#fixed-dates-list");
  container.innerHTML = "";
  const list = state.config.fixed_dates || [];
  if (list.length === 0) {
    container.appendChild(el("div", { class: "muted small", text: "No personal fixed dates added yet." }));
    return;
  }
  list.forEach((fd, idx) => {
    container.appendChild(
      el("div", { class: "item-row" }, [
        el("span", { class: "mono small", text: fd.date }),
        el("span", { style: "flex:1", text: fd.name }),
        el("button", {
          class: "btn danger small",
          text: "×",
          onclick: () => {
            state.config.fixed_dates.splice(idx, 1);
            renderFixedDates();
            markDirty();
          },
        }),
      ]),
    );
  });
}

function renderConfigSwitcher() {
  const sel = $("#config-switcher");
  if (!sel) return;
  sel.innerHTML = "";
  for (const name of state.configNames || ["2027"]) {
    sel.appendChild(el("option", { value: name, selected: name === state.activeConfig, text: `${name}.yaml` }));
  }
}

function renderDynamicProfileSelectors() {
  const list = state.profileList || [];
  // 1. Live Preview profile segmented switcher
  const seg = $("#preview-profile-seg");
  if (seg) {
    seg.innerHTML = "";
    if (!list.some((p) => p.name === state.previewProfile) && list.length > 0) {
      state.previewProfile = list[0].name;
    }
    for (const p of list) {
      const shortLbl = p.name === "rmpro" ? "Paper Pro" : p.name === "manta" ? "Manta" : p.name === "nomad" ? "Nomad" : p.device;
      seg.appendChild(
        el("button", {
          class: `seg${state.previewProfile === p.name ? " active" : ""}`,
          "data-profile": p.name,
          text: shortLbl,
          onclick: () => {
            if (state.previewProfile === p.name) return;
            state.previewProfile = p.name;
            renderDynamicProfileSelectors();
            syncUrlFromState("push");
            renderPreview();
          },
        }),
      );
    }
  }

  // 2. Build Modal target device checkboxes
  const buildBox = $("#build-profiles-list");
  if (buildBox) {
    const prevChecked = Array.isArray(state.buildProfiles)
      ? new Set(state.buildProfiles)
      : new Set(
          Array.from(buildBox.querySelectorAll("input[data-build-prof]:checked")).map((el) => el.dataset.buildProf),
        );
    const hasPrev = Array.isArray(state.buildProfiles) || buildBox.querySelectorAll("input[data-build-prof]").length > 0;
    buildBox.innerHTML = "";
    for (const p of list) {
      const checked = hasPrev ? prevChecked.has(p.name) : (p.name === "manta" || p.name === "rmpro");
      const cb = el("input", {
        type: "checkbox",
        "data-build-prof": p.name,
        checked,
        onchange: () => {
          state.buildProfiles = getSelectedBuildProfilesFromDom();
          if (state.buildModalOpen) syncUrlFromState("replace");
        },
      });
      buildBox.appendChild(
        el("label", { class: "check-chip" }, [cb, p.device]),
      );
    }
  }

  // 3. LLM Request preview profile select, New Profile clone-from select, & Craft modal profile select
  for (const selId of ["#req-profile", "#new-prof-from", "#craft-profile"]) {
    const sel = $(selId);
    if (!sel) continue;
    const prev = sel.value;
    sel.innerHTML = "";
    for (const p of list) {
      sel.appendChild(el("option", { value: p.name, text: `${p.device} (${p.name})` }));
    }
    if (prev && list.some((p) => p.name === prev)) sel.value = prev;
  }
}

function renderTemplateVersions() {
  const box = $("#template-versions-list");
  if (!box) return;
  box.innerHTML = "";
  const versions = state.templateVersions || [];
  if (versions.length === 0) {
    box.appendChild(
      el("div", { class: "muted small", text: "No versioned templates yet. Use Annotate & Adjust + Run LLM to create v1, v2, v3 revisions." }),
    );
    return;
  }
  for (const meta of versions) {
    const children = [
      el("div", { class: "req-head" }, [
        el("div", {}, [
          el("strong", { text: meta.templatePath }),
          el("div", { class: "mono muted small", text: `${meta.versions.length} version${meta.versions.length === 1 ? "" : "s"} · active: ${meta.activeVersion === 0 ? "default" : `v${meta.activeVersion}`}` }),
        ]),
      ]),
    ];

    const switcher = el("div", { class: "inline-form" }, [
      el("span", { class: "mono muted small", text: "Active:" }),
    ]);
    for (const v of [0, ...meta.versions.map((ver) => ver.version)]) {
      const isOn = meta.activeVersion === v;
      const btn = el("button", {
        class: `btn small ${isOn ? "primary" : "secondary"}`,
        text: v === 0 ? "Default" : `v${v}`,
        onclick: async () => {
          if (isOn) return;
          const res = await fetch("/api/template-versions/switch", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ templatePath: meta.templatePath, version: v }),
          });
          const data = await res.json();
          if (!res.ok) showToast(data.error || "Version switch failed", true);
          else {
            showToast(`Switched ${meta.templatePath} to ${v === 0 ? "default" : `v${v}`}`);
            state.templateVersions = (await (await fetch("/api/template-versions")).json()).templates || [];
            renderTemplateVersions();
            renderPreview();
          }
        },
      });
      switcher.appendChild(btn);
    }
    children.push(switcher);

    for (const ver of meta.versions) {
      const row = el("div", { class: "ann-comment-item" });
      row.appendChild(
        el("div", { class: "ann-comment-head" }, [
          el("span", { class: "pin-chip", style: `background:var(--accent)`, text: `v${ver.version}` }),
          el("span", { class: "mono muted small", text: new Date(ver.createdAt).toLocaleString() }),
          el("button", {
            class: "btn secondary small",
            style: "font-size:10px",
            text: "View Content",
            onclick: async () => {
              const res = await fetch("/api/template-versions/content", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ templatePath: meta.templatePath, version: ver.version }),
              });
              const data = await res.json();
              if (!res.ok) {
                showToast(data.error || "Could not read version", true);
                return;
              }
              window.alert(`${meta.templatePath} v${ver.version}:\n\n${data.content.slice(0, 3000)}`);
            },
          }),
        ]),
      );
      if (ver.summary) {
        row.appendChild(el("div", { class: "small muted", text: ver.summary }));
      }
      children.push(row);
    }

    box.appendChild(el("div", { class: "req-card stack-sm" }, children));
  }
}

function renderAllProfilesTab() {
  const dataEl = $("#data-home-display");
  if (dataEl) {
    dataEl.textContent = state.studio?.hosted
      ? "Browser-only storage (Chrome localStorage + IndexedDB)"
      : state.studio?.dataDir || "~/.local/cf-diary";
  }

  const grid = $("#profiles-grid");
  if (!grid) return;
  grid.innerHTML = "";

  for (const meta of state.profileList || []) {
    const name = meta.name;
    const prof = state.profiles[name];
    if (!prof) continue;

    const badgeText = meta.source === "custom" ? "CUSTOM" : meta.source === "override" ? "OVERRIDDEN" : "BUILT-IN";
    const headActions = [
      el("span", { class: `status-chip${meta.source !== "builtin" ? " preview_ready" : ""}`, text: badgeText }),
      el("button", {
        class: "btn primary small",
        text: "Save",
        onclick: async () => {
          if (state.studio.hosted) {
            saveHostedProfile(name, state.profiles[name]);
            const reloaded = loadHostedProfiles(state.builtinProfileList);
            state.profileList = reloaded.profileList;
            state.profiles = reloaded.profilesMap;
            state.profileDirty[name] = false;
            renderDynamicProfileSelectors();
            renderAllProfilesTab();
            showToast(`Saved profile '${name}' in browser storage`);
            renderPreview();
            return;
          }
          const revAtSend = state.profileRev[name] || 0;
          const res = await fetch(`/api/profiles/${name}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(state.profiles[name]),
          });
          const data = await res.json();
          if (!res.ok) showToast((data.errors && data.errors.join("; ")) || data.error || "Profile save failed", true);
          else {
            if ((state.profileRev[name] || 0) === revAtSend) {
              state.profiles[name] = data.profile;
              state.profileDirty[name] = false;
            }
            if (data.profileList) {
              state.profileList = data.profileList;
              for (const item of data.profileList) {
                if (!state.profileDirty[item.name]) state.profiles[item.name] = item.profile;
              }
            }
            renderDynamicProfileSelectors();
            renderAllProfilesTab();
            showToast(`Saved profile '${name}'`);
            renderPreview();
          }
        },
      }),
    ];

    if (meta.source === "custom" || meta.source === "override") {
      headActions.push(
        el("button", {
          class: "btn danger small",
          text: meta.source === "custom" ? "Delete" : "Reset Default",
          onclick: async () => {
            const label = meta.source === "custom" ? `Delete custom profile '${name}'?` : `Reset '${name}' back to built-in defaults?`;
            if (!window.confirm(label)) return;
            if (state.studio.hosted) {
              deleteOrResetHostedProfile(name);
              const reloaded = loadHostedProfiles(state.builtinProfileList);
              state.profileList = reloaded.profileList;
              state.profiles = reloaded.profilesMap;
              delete state.profileDirty[name];
              renderDynamicProfileSelectors();
              renderAllProfilesTab();
              renderPreview();
              showToast(meta.source === "custom" ? `Deleted '${name}'` : `Reset '${name}' to default`);
              return;
            }
            const res = await fetch(`/api/profiles/${name}`, { method: "DELETE" });
            const data = await res.json();
            if (!res.ok) showToast(data.error || "Failed", true);
            else {
              state.profileList = data.profileList || [];
              const nextMap = {};
              for (const item of state.profileList) {
                // Preserve unsaved drafts on other profiles!
                if (item.name !== name && state.profileDirty[item.name] && state.profiles[item.name]) {
                  nextMap[item.name] = state.profiles[item.name];
                } else {
                  nextMap[item.name] = item.profile;
                }
              }
              state.profiles = nextMap;
              delete state.profileDirty[name];
              renderDynamicProfileSelectors();
              renderAllProfilesTab();
              renderPreview();
              showToast(data.action === "deleted" ? `Deleted '${name}'` : `Reset '${name}' to default`);
            }
          },
        }),
      );
    }

    const body = el("div", { class: "stack-md" });
    // Device display name + color toggle
    const devIn = el("input", {
      type: "text",
      value: prof.device || name,
      onchange: (e) => {
        state.profiles[name].device = e.target.value.trim() || name;
        state.profileDirty[name] = true;
        state.profileRev[name] = (state.profileRev[name] || 0) + 1;
      },
    });
    const colCb = el("input", {
      type: "checkbox",
      checked: !!prof.color,
      onchange: (e) => {
        state.profiles[name].color = e.target.checked;
        state.profileDirty[name] = true;
        state.profileRev[name] = (state.profileRev[name] || 0) + 1;
      },
    });
    body.appendChild(
      el("div", { class: "form-grid" }, [
        el("label", { class: "field" }, ["Device name", devIn]),
        el("label", { class: "field checkbox-field" }, [colCb, "Color display"]),
      ]),
    );

    const colorSection = el("div", { class: "stack-sm" }, [el("div", { class: "catalog-group-title", text: "Colors" })]);
    for (const key of ["ink", "mid", "line", "faint", "accent", "dot"]) {
      const hexIn = el("input", {
        type: "text",
        class: "mono",
        value: prof.colors[key],
        onchange: (e) => {
          const val = e.target.value.trim();
          state.profiles[name].colors[key] = val;
          state.profileDirty[name] = true;
          state.profileRev[name] = (state.profileRev[name] || 0) + 1;
          if (/^#[0-9a-fA-F]{6}$/.test(val)) picker.value = val;
        },
      });
      const picker = el("input", {
        type: "color",
        value: prof.colors[key],
        oninput: (e) => {
          state.profiles[name].colors[key] = e.target.value;
          hexIn.value = e.target.value;
          state.profileDirty[name] = true;
          state.profileRev[name] = (state.profileRev[name] || 0) + 1;
        },
      });
      colorSection.appendChild(el("div", { class: "color-row" }, [el("span", { class: "mono small", text: key }), picker, hexIn]));
    }
    body.appendChild(colorSection);

    const strokesGrid = el("div", { class: "form-grid" });
    for (const key of ["hairline", "rule", "heavy", "dot_radius"]) {
      const inp = el("input", {
        type: "number",
        step: "0.05",
        min: "0.1",
        max: "4",
        value: prof.strokes_pt[key],
        onchange: (e) => {
          state.profiles[name].strokes_pt[key] = Number(e.target.value);
          state.profileDirty[name] = true;
          state.profileRev[name] = (state.profileRev[name] || 0) + 1;
        },
      });
      strokesGrid.appendChild(el("label", { class: "field" }, [`${key} (pt)`, inp]));
    }
    body.appendChild(el("div", { class: "catalog-group-title", text: "Line Weights & Dot Radius" }));
    body.appendChild(strokesGrid);

    const marginsGrid = el("div", { class: "form-grid" });
    for (const key of ["left", "right", "top", "bottom"]) {
      const inp = el("input", {
        type: "number",
        step: "0.5",
        min: "0",
        max: "80",
        value: prof.margins_pt[key],
        onchange: (e) => {
          state.profiles[name].margins_pt[key] = Number(e.target.value);
          state.profileDirty[name] = true;
          state.profileRev[name] = (state.profileRev[name] || 0) + 1;
        },
      });
      marginsGrid.appendChild(el("label", { class: "field" }, [`margin ${key} (pt)`, inp]));
    }
    body.appendChild(el("div", { class: "catalog-group-title", text: "Margins (Calibrated)" }));
    body.appendChild(marginsGrid);

    const isFocused = state.focusedProfile === name;
    grid.appendChild(
      el("div", { class: `card${isFocused ? " focused-card" : ""}`, "data-profile-card": name }, [
        el("div", { class: "card-head" }, [
          el("h2", {
            class: "card-focus-trigger",
            title: "Click to focus & update deep URL",
            text: `${prof.device || name} (${name})`,
            onclick: () => {
              state.focusedProfile = state.focusedProfile === name ? null : name;
              renderAllProfilesTab();
              syncUrlFromState("push");
            },
          }),
          el("div", { class: "inline-meta" }, headActions),
        ]),
        body,
      ]),
    );
  }

  // Private template overrides list
  const ovBox = $("#template-overrides-list");
  if (ovBox) {
    ovBox.innerHTML = "";
    const ovs = state.templateOverrides || [];
    if (ovs.length === 0) {
      ovBox.appendChild(el("div", { class: "muted small", text: "Using built-in Typst templates (no private overrides yet)." }));
    } else {
      for (const rel of ovs) {
        ovBox.appendChild(
          el("div", { class: "item-row" }, [
            el("span", { class: "mono small", style: "flex:1", text: rel }),
            el("button", {
              class: "btn danger small",
              text: "Reset to Built-in",
              onclick: async () => {
                if (!window.confirm(`Reset '${rel}' back to the built-in template?`)) return;
                const res = await fetch(`/api/templates-overrides?path=${encodeURIComponent(rel)}`, { method: "DELETE" });
                const data = await res.json();
                if (!res.ok) showToast(data.error || "Reset failed", true);
                else {
                  state.templateOverrides = data.overrides || [];
                  renderAllProfilesTab();
                  renderPreview();
                  showToast(`Reset ${rel} to built-in default`);
                }
              },
            }),
          ]),
        );
      }
    }
  }
}

// ---------- GRAPHICAL ANNOTATOR (M3) ----------
const ANN = {
  open: false,
  saving: false,
  tool: "box",
  color: "#d0021b",
  zoom: 1,
  marks: [],      // committed annotation objects in pt space (final shape: rect_pt/from_pt/to_pt/points_pt)
  history: [],    // stack of marks snapshots for undo
  redoStack: [],   // stack of marks snapshots for redo
  svgEl: null,
  baseImgEl: null,
  drawing: false,
  draft: null,    // { tool, color, a: Pt, b: Pt } | { tool: freehand, color, pts: Pt[] }
  pinCounter: 0,
  previewUrl: null,   // URL of the successfully rendered preview (only annotate when set)
  annPageType: null,  // metadata bound at open time to the successfully rendered preview
  annProfile: null,
};

const ANN_NS = "http://www.w3.org/2000/svg";
const PT_W = 460.8;
const PT_H = 614.4;
const ANN_ZOOM_MIN = 0.5;
const ANN_ZOOM_MAX = 4.0;
const ANN_ZOOM_STEP = 0.25;

function annSvgEl(tag, attrs) {
  const node = document.createElementNS(ANN_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function annComputeBaseFitWidth() {
  const stage = $("#annotator-stage");
  if (!stage) return 420;
  const availW = Math.max(200, stage.clientWidth - 28);
  const availH = Math.max(240, stage.clientHeight - 28);
  const annW = (ANN.pageW_pt || PT_W);
  const annH = (ANN.pageH_pt || PT_H);
  return Math.max(180, Math.min(availW, availH * (annW / annH)));
}

function setAnnTool(tool, { syncUrl = true } = {}) {
  ANN.tool = tool || DEFAULT_ANN_TOOL;
  $$(".ann-tool").forEach((b) => b.classList.toggle("active", b.dataset.annTool === ANN.tool));
  if (syncUrl && ANN.open) syncUrlFromState("replace");
}

function setAnnColor(color, { syncUrl = true } = {}) {
  ANN.color = color || DEFAULT_ANN_COLOR;
  const sel = $("#ann-color");
  if (sel) sel.value = ANN.color;
  if (syncUrl && ANN.open) syncUrlFromState("replace");
}

function annApplyZoom(nextZoom, keepScrollCenter = true, { syncUrl = true } = {}) {
  const stage = $("#annotator-stage");
  const clamped = Math.min(ANN_ZOOM_MAX, Math.max(ANN_ZOOM_MIN, Math.round(nextZoom * 100) / 100));
  let ratioX = 0.5;
  let ratioY = 0.5;
  if (keepScrollCenter && stage && stage.scrollWidth > 0 && stage.scrollHeight > 0) {
    ratioX = (stage.scrollLeft + stage.clientWidth / 2) / stage.scrollWidth;
    ratioY = (stage.scrollTop + stage.clientHeight / 2) / stage.scrollHeight;
  }
  ANN.zoom = clamped;
  if (ANN.baseImgEl) {
    const baseW = annComputeBaseFitWidth();
    ANN.baseImgEl.style.width = `${Math.round(baseW * ANN.zoom)}px`;
    ANN.baseImgEl.style.height = "auto";
  }
  const resetBtn = $("#btn-ann-zoom-reset");
  if (resetBtn) resetBtn.textContent = `${Math.round(ANN.zoom * 100)}%`;
  annSizeOverlayToImage();
  renderAnnAll();
  updateAnnGridOverlay();
  if (keepScrollCenter && stage) {
    stage.scrollLeft = Math.max(0, ratioX * stage.scrollWidth - stage.clientWidth / 2);
    stage.scrollTop = Math.max(0, ratioY * stage.scrollHeight - stage.clientHeight / 2);
  }
  if (syncUrl && ANN.open) syncUrlFromState("replace");
}

// Overlay sits inside .annotator-zoom-inner directly over #ann-base-img at 0,0.
function annSizeOverlayToImage() {
  if (!ANN.baseImgEl || !ANN.svgEl) return;
  const ir = ANN.baseImgEl.getBoundingClientRect();
  if (ir.width < 1 || ir.height < 1) return;
  for (const ov of [ANN.svgEl, $("#ann-grid-overlay"), $("#ann-freehand-canvas")]) {
    if (!ov) continue;
    ov.style.position = "absolute";
    ov.style.inset = "0";
    ov.style.width = `${ir.width}px`;
    ov.style.height = `${ir.height}px`;
  }
  ANN.svgEl.setAttribute("viewBox", `0 0 ${ir.width} ${ir.height}`);
  const canvas = $("#ann-freehand-canvas");
  canvas.width = Math.round(ir.width);
  canvas.height = Math.round(ir.height);
  $("#ann-grid-overlay").setAttribute("viewBox", `0 0 ${ir.width} ${ir.height}`);
}

function annCssToPt(cssX, cssY) {
  const r = ANN.baseImgEl.getBoundingClientRect();
  const x = Math.min(Math.max(cssX / r.width, 0), 1) * (ANN.pageW_pt || PT_W);
  const y = Math.min(Math.max(cssY / r.height, 0), 1) * (ANN.pageH_pt || PT_H);
  return { x, y };
}

function annPtToCss(p) {
  const r = ANN.baseImgEl.getBoundingClientRect();
  return { x: (p.x / (ANN.pageW_pt || PT_W)) * r.width, y: (p.y / (ANN.pageH_pt || PT_H)) * r.height };
}

function annPushHistory() {
  ANN.history.push(ANN.marks.map((m) => structuredClone(m)));
  ANN.redoStack = []; // new action invalidates redo
  if (ANN.history.length > 60) ANN.history.shift();
}

function annUndo() {
  if (ANN.history.length === 0) return;
  ANN.redoStack.push(ANN.marks.map((m) => structuredClone(m)));
  ANN.marks = ANN.history.pop();
  renderAnnAll();
  renderAnnComments();
}

function annRedo() {
  if (ANN.redoStack.length === 0) return;
  ANN.history.push(ANN.marks.map((m) => structuredClone(m)));
  ANN.marks = ANN.redoStack.pop();
  renderAnnAll();
  renderAnnComments();
}

function openAnnotator(opts = {}) {
  const {
    tool,
    color,
    grid,
    zoom,
    historyMode = "push",
  } = opts && !(opts instanceof Event) ? opts : {};
  // Only annotate a successfully rendered preview; metadata binds to the rendered URL
  if (!state.previewObjectUrl || !state.previewLoaded) {
    showToast("Wait for the live preview to render first", true);
    return false;
  }
  // L7 (SETUP.md section 7): coordinates are orientation-scoped; the annotator
  // binds to the page dimensions of the orientation that was actually rendered.
  ANN.annOrientation = (state.previewOrientationUsed || state.previewOrientation) === "landscape" ? "landscape" : "portrait";
  ANN.pageW_pt = ANN.annOrientation === "landscape" ? 614.4 : 460.8;
  ANN.pageH_pt = ANN.annOrientation === "landscape" ? 460.8 : 614.4;
  ANN.previewUrl = state.previewObjectUrl;
  ANN.annPageType = state.previewPageType || state.selectedPage;
  ANN.annProfile = state.previewProfileUsed || state.previewProfile;
  ANN.marks = [];
  ANN.history = [];
  ANN.redoStack = [];
  ANN.pinCounter = 0;
  ANN.draft = null;
  ANN.drawing = false;
  ANN.saving = false;
  const initialZoom = typeof zoom === "number" && Number.isFinite(zoom) ? zoom : 1;
  ANN.zoom = initialZoom;
  if (tool) setAnnTool(tool, { syncUrl: false });
  if (color) setAnnColor(color, { syncUrl: false });
  if (typeof grid === "boolean" && $("#ann-grid")) {
    $("#ann-grid").checked = grid;
  }
  $("#annotator-modal").classList.remove("hidden");
  ANN.open = true;

  // Update sidebar buttons & hint based on whether live LLM execution is enabled
  const saveRunBtn = $("#btn-ann-save-run");
  const hintEl = $("#ann-save-hint");
  if (saveRunBtn) {
    saveRunBtn.classList.toggle("hidden", !state.studio.llmEnabled);
    saveRunBtn.disabled = !!state.llmRunActive;
  }
  if (hintEl) {
    hintEl.textContent = state.studio.llmEnabled
      ? "Saves only when clicked, then closes. Track runs & Before/After screenshots in LLM Page Studio, and versions under Device Profiles."
      : "Saves only when clicked, then closes. View or copy the prompt later in the LLM Page Studio tab.";
  }

  ANN.baseImgEl = $("#ann-base-img");
  ANN.svgEl = $("#ann-svg");
  const onImgLoad = () => {
    annApplyZoom(initialZoom, false, { syncUrl: false });
    renderAnnComments();
  };
  if (ANN.baseImgEl.complete && ANN.baseImgEl.src === ANN.previewUrl) {
    onImgLoad();
  } else {
    ANN.baseImgEl.addEventListener("load", onImgLoad, { once: true });
    ANN.baseImgEl.src = ANN.previewUrl;
  }
  if (historyMode) syncUrlFromState(historyMode);
  $("#btn-close-annotator").focus();
  return true;
}

function forceCloseAnnotator({ historyMode = "push" } = {}) {
  const wasOpen = ANN.open || !$("#annotator-modal").classList.contains("hidden");
  ANN.open = false;
  ANN.saving = false;
  ANN.draft = null;
  ANN.drawing = false;
  ANN.marks = [];
  ANN.history = [];
  ANN.redoStack = [];
  ANN.pinCounter = 0;
  $("#annotator-modal").classList.add("hidden");
  if (wasOpen && historyMode) syncUrlFromState(historyMode);
}

function closeAnnotator() {
  if (ANN.saving) return;
  if (ANN.marks.length > 0 && !window.confirm("Discard unsaved annotations?")) return;
  forceCloseAnnotator({ historyMode: "push" });
}

function updateAnnGridOverlay() {
  const grid = $("#ann-grid-overlay");
  if (!grid) return;
  if (!$("#ann-grid").checked) {
    grid.classList.add("hidden");
    grid.innerHTML = "";
    return;
  }
  grid.classList.remove("hidden");
  annSizeOverlayToImage();
  const r = ANN.baseImgEl.getBoundingClientRect();
  const w = r.width;
  const h = r.height;
  const mmPx = (w / (ANN.pageW_pt || PT_W)) * 28.3465; // 10 mm in pt = 28.3465
  let inner = "";
  // 10 mm grid
  for (let x = mmPx; x < w; x += mmPx) {
    inner += `<line x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="${h}" stroke="#9bb8fa" stroke-width="0.5" stroke-dasharray="3,4" opacity="0.5"/>`;
  }
  for (let y = mmPx; y < h; y += mmPx) {
    inner += `<line x1="0" y1="${y.toFixed(1)}" x2="${w}" y2="${y.toFixed(1)}" stroke="#9bb8fa" stroke-width="0.5" stroke-dasharray="3,4" opacity="0.5"/>`;
  }
  // pt ruler: iterate integer 10-pt tick indices; every 5th (50 pt) is major with a label
  const ptPx = w / (ANN.pageW_pt || PT_W);
  const rulerCol = "#7d94d0";
  const nMinorX = Math.floor(PT_W / 10);
  const nMinorY = Math.floor(PT_H / 10);
  for (let i = 1; i <= nMinorX; i++) {
    const x = i * 10 * ptPx;
    const isMajor = i % 5 === 0;
    const len = isMajor ? 8 : 4;
    inner += `<line x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="${len}" stroke="${rulerCol}" stroke-width="${isMajor ? 1 : 0.6}" opacity="0.8"/>`;
    inner += `<line x1="${x.toFixed(1)}" y1="${h}" x2="${x.toFixed(1)}" y2="${(h - len).toFixed(1)}" stroke="${rulerCol}" stroke-width="${isMajor ? 1 : 0.6}" opacity="0.8"/>`;
    if (isMajor) {
      inner += `<text x="${(x + 2).toFixed(1)}" y="11" fill="${rulerCol}" font-size="7" font-family="monospace">${i * 10}</text>`;
    }
  }
  for (let i = 1; i <= nMinorY; i++) {
    const y = i * 10 * ptPx;
    const isMajor = i % 5 === 0;
    const len = isMajor ? 8 : 4;
    inner += `<line x1="0" y1="${y.toFixed(1)}" x2="${len}" y2="${y.toFixed(1)}" stroke="${rulerCol}" stroke-width="${isMajor ? 1 : 0.6}" opacity="0.8"/>`;
    inner += `<line x1="${w}" y1="${y.toFixed(1)}" x2="${(w - len).toFixed(1)}" y2="${y.toFixed(1)}" stroke="${rulerCol}" stroke-width="${isMajor ? 1 : 0.6}" opacity="0.8"/>`;
    if (isMajor) {
      inner += `<text x="11" y="${(y - 2).toFixed(1)}" fill="${rulerCol}" font-size="7" font-family="monospace">${i * 10}</text>`;
    }
  }
  grid.innerHTML = inner;
}

// Convert a draft ({tool,a,b} or {tool,pts}) into a FINAL-shape mark (rect_pt/from_pt/to_pt/points_pt)
function annDraftToFinal(draft) {
  if (!draft) return null;
  if (draft.tool === "freehand") {
    if (!draft.pts || draft.pts.length < 2) return null;
    return { tool: "freehand", points_pt: draft.pts, color: draft.color, comment: "" };
  }
  if (!draft.a || !draft.b) return null;
  if (draft.tool === "box") {
    const x = Math.min(draft.a.x, draft.b.x);
    const y = Math.min(draft.a.y, draft.b.y);
    const w = Math.abs(draft.b.x - draft.a.x);
    const h = Math.abs(draft.b.y - draft.a.y);
    if (w < 1 || h < 1) return null;
    return { tool: "box", rect_pt: { x, y, w, h }, color: draft.color, comment: "" };
  }
  if (draft.tool === "arrow") {
    if (Math.hypot(draft.b.x - draft.a.x, draft.b.y - draft.a.y) < 1) return null;
    return { tool: "arrow", from_pt: draft.a, to_pt: draft.b, color: draft.color, comment: "" };
  }
  return null;
}

function annShapeNode(mark, isDraft = false) {
  const opacity = isDraft ? 0.55 : 1;
  const common = { stroke: mark.color, "stroke-width": isDraft ? 1.6 : 2, fill: "none", opacity };
  if (mark.tool === "box") {
    const r = mark.rect_pt;
    const p1 = annPtToCss({ x: r.x, y: r.y });
    const p2 = annPtToCss({ x: r.x + r.w, y: r.y + r.h });
    return annSvgEl("rect", {
      ...common,
      x: Math.min(p1.x, p2.x),
      y: Math.min(p1.y, p2.y),
      width: Math.abs(p2.x - p1.x),
      height: Math.abs(p2.y - p1.y),
      rx: 3,
      fill: mark.color,
      "fill-opacity": isDraft ? 0.04 : 0.07,
    });
  }
  if (mark.tool === "arrow") {
    const p1 = annPtToCss(mark.from_pt);
    const p2 = annPtToCss(mark.to_pt);
    const g = annSvgEl("g", {});
    g.appendChild(annSvgEl("line", { ...common, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y }));
    const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    const hl = 9;
    g.appendChild(
      annSvgEl("polyline", {
        points: `${p2.x},${p2.y} ${p2.x - hl * Math.cos(ang - 0.45)},${p2.y - hl * Math.sin(ang - 0.45)} ${p2.x - hl * Math.cos(ang + 0.45)},${p2.y - hl * Math.sin(ang + 0.45)}`,
        ...common,
        fill: mark.color,
      }),
    );
    return g;
  }
  if (mark.tool === "freehand") {
    const pts = mark.points_pt.map((p) => annPtToCss(p));
    const d = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    return annSvgEl("path", { ...common, d, "stroke-linejoin": "round", "stroke-linecap": "round" });
  }
  if (mark.tool === "pin") {
    const p = annPtToCss(mark.at_pt);
    const g = annSvgEl("g", {});
    g.appendChild(annSvgEl("circle", { cx: p.x, cy: p.y, r: 11, fill: mark.color, opacity }));
    const t = annSvgEl("text", {
      x: p.x,
      y: p.y + 3.5,
      "text-anchor": "middle",
      fill: "#fff",
      "font-size": "10",
      "font-weight": "700",
      "font-family": "monospace",
      opacity,
    });
    t.textContent = mark.pinNum;
    g.appendChild(t);
    return g;
  }
  return null;
}

function renderAnnAll() {
  if (!ANN.svgEl) return;
  ANN.svgEl.innerHTML = "";
  for (const mark of ANN.marks) {
    const node = annShapeNode(mark);
    if (node) ANN.svgEl.appendChild(node);
  }
  if (ANN.draft) {
    const final = annDraftToFinal(ANN.draft);
    if (final) {
      const node = annShapeNode(final, true);
      if (node) ANN.svgEl.appendChild(node);
    } else if (ANN.draft.tool === "freehand" && ANN.draft.pts && ANN.draft.pts.length >= 1) {
      // Still show partial pen path
      const partial = { tool: "freehand", points_pt: ANN.draft.pts, color: ANN.draft.color };
      const node = annShapeNode(partial, true);
      if (node) ANN.svgEl.appendChild(node);
    }
  }
  const count = $("#ann-count");
  if (count) count.textContent = `${ANN.marks.length} mark${ANN.marks.length === 1 ? "" : "s"}`;
}

function renderAnnComments() {
  const list = $("#ann-comments-list");
  if (!list) return;
  list.innerHTML = "";
  if (ANN.marks.length === 0) {
    list.appendChild(el("div", { class: "muted small", text: "Draw a box, arrow, pen sketch, or pin; then describe each mark here." }));
    return;
  }
  for (const mark of ANN.marks) {
    const item = el("div", { class: "ann-comment-item" });
    const head = el("div", { class: "ann-comment-head" });
    const chipText =
      mark.tool === "pin" ? `#${mark.pinNum}` :
      mark.tool === "box" ? "BOX" :
      mark.tool === "arrow" ? "ARROW" : "PEN";
    head.appendChild(el("span", { class: "pin-chip", style: `background:${mark.color}`, text: chipText }));
    head.appendChild(
      el("span", {
        class: "mono muted small",
        text: mark.tool === "box"
          ? `${mark.rect_pt.x.toFixed(0)},${mark.rect_pt.y.toFixed(0)} ${mark.rect_pt.w.toFixed(0)}x${mark.rect_pt.h.toFixed(0)}pt`
          : "pt coords",
      }),
    );
    const del = el("button", {
      class: "btn danger small",
      style: "padding:0 6px;font-size:10px",
      text: "×",
      onclick: () => {
        annPushHistory();
        ANN.marks = ANN.marks.filter((m) => m !== mark);
        renderAnnAll();
        renderAnnComments();
      },
    });
    head.appendChild(del);
    item.appendChild(head);
    const ta = el("textarea", {
      rows: 2,
      maxlength: 300,
      placeholder: "What should change here? (max 300 chars)",
    });
    ta.value = mark.comment || "";
    ta.addEventListener("input", () => {
      mark.comment = ta.value;
    });
    item.appendChild(ta);
    list.appendChild(item);
  }
}

function openStudioTabAndFocusRequests(reqId = null) {
  if (reqId) state.focusedReqId = reqId;
  setActiveTab("studio", { historyMode: "push" });
  renderRequests();
  const target = reqId ? document.querySelector(`[data-req-id="${CSS.escape(reqId)}"]`) : $("#requests-list");
  target?.scrollIntoView({ behavior: "smooth", block: reqId ? "center" : "start" });
}

async function startLlmForRequest(reqId, title) {
  openStudioTabAndFocusRequests(reqId);
  if (!state.studio.llmEnabled) {
    showToast("LLM runner is disabled (start cf-diary studio --enable-llm to run automatically)", true);
    return;
  }
  if (state.llmRunActive) {
    showToast("Another LLM run is already in progress — start this request from LLM Page Studio when ready", true);
    return;
  }
  state.llmRunActive = true;
  renderRequests();
  try {
    const res = await runSingleRequestAndAwait(reqId, "", { prefixLabel: title });
    if (res.error) showToast(res.error, true);
    else {
      showToast(`LLM run complete (${res.status}) — inspect Change diff or Before/After`);
      const lastIt = res.request?.iterations?.[res.request.iterations.length - 1];
      if (shouldAutoOpenChangeDiff() && res.request && lastIt) {
        openChangeDiffForRequest(res.request.id, lastIt.iter);
      }
    }
  } finally {
    state.llmRunActive = false;
    await refreshRequests();
    if (!state.dirty) await loadInitialState();
    else renderPreview();
  }
}

async function saveAnnotations(opts = {}) {
  const { runLlmNow = false } = opts;
  if (ANN.saving) return;
  if (ANN.marks.length === 0) {
    showToast("Draw at least one annotation first", true);
    return;
  }
  if (ANN.marks.length > 50) {
    showToast("Too many marks (max 50); delete some first", true);
    return;
  }
  const withComment = ANN.marks.some((m) => (m.comment || "").trim().length > 0);
  if (!withComment && !window.confirm("No comments written. Save the visual markup without any textual hints?")) {
    return;
  }

  ANN.saving = true;
  const saveBtn = $("#btn-ann-save");
  const saveRunBtn = $("#btn-ann-save-run");
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving...";
  }
  if (saveRunBtn) saveRunBtn.disabled = true;

  try {
    // Composite annotated.png = base preview + marks rendered onto full-res natural canvas
    // Use Typst pt -> canvas px scaling directly so zoom level never alters exported line weights
    let annotatedBase64 = null;
    let compositeFailed = false;
    try {
      const img = ANN.baseImgEl;
      const c = document.createElement("canvas");
      c.width = img.naturalWidth || Math.round(img.getBoundingClientRect().width);
      c.height = img.naturalHeight || Math.round(img.getBoundingClientRect().height);
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const pxPerPtX = c.width / PT_W;
      const pxPerPtY = c.height / PT_H;
      const pxPerPt = pxPerPtX;
      const ptX = (x) => x * pxPerPtX;
      const ptY = (y) => y * pxPerPtY;
      const hlPx = 9 * pxPerPt;
      for (const mark of ANN.marks) {
        ctx.save();
        ctx.strokeStyle = mark.color;
        ctx.fillStyle = mark.color;
        ctx.lineWidth = Math.max(1.5, 1.8 * pxPerPt);
        if (mark.tool === "box") {
          const x = ptX(mark.rect_pt.x);
          const y = ptY(mark.rect_pt.y);
          const w = ptX(mark.rect_pt.w);
          const h = ptY(mark.rect_pt.h);
          ctx.globalAlpha = 0.12;
          ctx.fillRect(x, y, w, h);
          ctx.globalAlpha = 1;
          ctx.strokeRect(x, y, w, h);
        } else if (mark.tool === "arrow") {
          const x1 = ptX(mark.from_pt.x);
          const y1 = ptY(mark.from_pt.y);
          const x2 = ptX(mark.to_pt.x);
          const y2 = ptY(mark.to_pt.y);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          const ang = Math.atan2(y2 - y1, x2 - x1);
          ctx.beginPath();
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - hlPx * Math.cos(ang - 0.45), y2 - hlPx * Math.sin(ang - 0.45));
          ctx.lineTo(x2 - hlPx * Math.cos(ang + 0.45), y2 - hlPx * Math.sin(ang + 0.45));
          ctx.closePath();
          ctx.fill();
        } else if (mark.tool === "freehand") {
          ctx.beginPath();
          mark.points_pt.forEach((p, i) => {
            if (i === 0) ctx.moveTo(ptX(p.x), ptY(p.y));
            else ctx.lineTo(ptX(p.x), ptY(p.y));
          });
          ctx.stroke();
        } else if (mark.tool === "pin") {
          const cx = ptX(mark.at_pt.x);
          const cy = ptY(mark.at_pt.y);
          const rad = 10 * pxPerPt;
          ctx.beginPath();
          ctx.arc(cx, cy, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#fff";
          ctx.font = `bold ${Math.round(9.5 * pxPerPt)}px monospace`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(mark.pinNum), cx, cy);
        }
        ctx.restore();
      }
      annotatedBase64 = c.toDataURL("image/png");
    } catch {
      compositeFailed = true;
      annotatedBase64 = null;
    }

    const session = {
      version: 1,
      pageType: ANN.annPageType,
      profile: ANN.annProfile,
      orientation: ANN.annOrientation || "portrait",
      pageW_pt: ANN.pageW_pt || PT_W,
      pageH_pt: ANN.pageH_pt || PT_H,
      annotations: ANN.marks.map((m, i) => ({
        id: m.tool === "pin" ? `pin-${m.pinNum}` : `${m.tool}-${i + 1}`,
        tool: m.tool,
        ...(m.tool === "box"
          ? { rect_pt: m.rect_pt }
          : m.tool === "arrow"
            ? { from_pt: m.from_pt, to_pt: m.to_pt }
            : m.tool === "freehand"
              ? { points_pt: m.points_pt }
              : { at_pt: m.at_pt }),
        color: m.color,
        comment: (m.comment || "").trim().slice(0, 300),
      })),
    };

    const res = await fetch("/api/annotations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session, annotatedPngBase64: annotatedBase64 }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast((data.errors && data.errors.join("\n")) || data.error || "Could not save annotations", true);
      return;
    }

    // Close the annotator popup cleanly right after saving
    forceCloseAnnotator();
    await refreshRequests();

    const savedReq = data.request;
    if (runLlmNow && savedReq?.id && state.studio.llmEnabled) {
      showToast("Markup saved — starting LLM in LLM Page Studio...");
      startLlmForRequest(savedReq.id, savedReq.title);
      return;
    }

    // Show non-blocking hint with optional "Start LLM Now" + link to LLM Page Studio
    const title = compositeFailed
      ? "Saved coordinates (PNG composite failed)"
      : "Markup saved";
    const detail = state.studio.llmEnabled
      ? "Find this request and its Before/After previews in the LLM Page Studio tab (saved versions appear under Device Profiles)."
      : "Saved to the offline inbox. Open the LLM Page Studio tab to review or copy the exact pt-coordinate prompt.";
    const actions = [];
    if (state.studio.llmEnabled && savedReq?.id && !state.llmRunActive) {
      actions.push({
        label: "Start LLM Now",
        className: "btn primary small",
        onClick: () => startLlmForRequest(savedReq.id, savedReq.title),
      });
    }
    actions.push({
      label: "Open LLM Page Studio",
      className: "btn secondary small",
      onClick: () => openStudioTabAndFocusRequests(savedReq?.id || null),
    });
    showActionToast(title, detail, actions);
  } finally {
    ANN.saving = false;
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = "Save Markup";
    }
    if (saveRunBtn) saveRunBtn.disabled = !!state.llmRunActive;
  }
}

function wireAnnotator() {
  $("#btn-annotate-page").addEventListener("click", () => openAnnotator());
  $("#btn-close-annotator").addEventListener("click", closeAnnotator);
  $("#annotator-backdrop").addEventListener("click", closeAnnotator);

  $$(".ann-tool").forEach((btn) => {
    btn.addEventListener("click", () => setAnnTool(btn.dataset.annTool));
  });

  $("#ann-color").addEventListener("change", (e) => setAnnColor(e.target.value));

  $("#ann-grid").addEventListener("change", () => {
    updateAnnGridOverlay();
    if (ANN.open) syncUrlFromState("replace");
  });

  $("#btn-ann-zoom-in").addEventListener("click", () => annApplyZoom(ANN.zoom + ANN_ZOOM_STEP));
  $("#btn-ann-zoom-out").addEventListener("click", () => annApplyZoom(ANN.zoom - ANN_ZOOM_STEP));
  $("#btn-ann-zoom-reset").addEventListener("click", () => annApplyZoom(1, false));

  $("#annotator-stage").addEventListener(
    "wheel",
    (e) => {
      if (!ANN.open || (!e.ctrlKey && !e.metaKey)) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? ANN_ZOOM_STEP : -ANN_ZOOM_STEP;
      annApplyZoom(ANN.zoom + delta);
    },
    { passive: false },
  );

  $("#btn-ann-undo").addEventListener("click", annUndo);
  $("#btn-ann-redo").addEventListener("click", annRedo);
  $("#btn-ann-clear").addEventListener("click", () => {
    if (ANN.marks.length === 0) return;
    if (!window.confirm(`Remove all ${ANN.marks.length} marks? (undoable via Undo)`)) return;
    annPushHistory(); // Clear is undoable via Undo (not pushed to redo)
    ANN.marks = [];
    renderAnnAll();
    renderAnnComments();
  });
  $("#btn-ann-save").addEventListener("click", () => saveAnnotations({ runLlmNow: false }));
  $("#btn-ann-save-run").addEventListener("click", () => saveAnnotations({ runLlmNow: true }));

  // Resize observer keeps overlay aligned with the zoomed image
  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => {
      if (ANN.open) {
        annApplyZoom(ANN.zoom, false, { syncUrl: false });
      }
    });
    ro.observe($("#annotator-stage"));
  }
  window.addEventListener("resize", () => {
    if (ANN.open) {
      annApplyZoom(ANN.zoom, false, { syncUrl: false });
    }
  });

  // Drawing interactions on the SVG layer
  const svg = $("#ann-svg");
  const getPt = (e) => {
    const r = ANN.baseImgEl.getBoundingClientRect();
    return annCssToPt(e.clientX - r.left, e.clientY - r.top);
  };

  svg.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (ANN.marks.length >= 50) {
      showToast("Max 50 marks reached", true);
      return;
    }
    e.preventDefault();
    svg.setPointerCapture(e.pointerId);
    const p = getPt(e);
    ANN.drawing = true;
    if (ANN.tool === "box" || ANN.tool === "arrow") {
      ANN.draft = { tool: ANN.tool, color: ANN.color, a: p, b: p };
    } else if (ANN.tool === "freehand") {
      ANN.draft = { tool: "freehand", color: ANN.color, pts: [p] };
    } else if (ANN.tool === "pin") {
      annPushHistory();
      ANN.pinCounter += 1;
      ANN.marks.push({ tool: "pin", at_pt: p, color: ANN.color, comment: "", pinNum: ANN.pinCounter });
      ANN.draft = null;
      renderAnnAll();
      renderAnnComments();
      const items = document.querySelectorAll("#ann-comments-list textarea");
      items[items.length - 1]?.focus();
    }
  });

  svg.addEventListener("pointermove", (e) => {
    if (!ANN.drawing || !ANN.draft) return;
    const p = getPt(e);
    if (ANN.draft.tool === "freehand") {
      // Sample: skip point if < 1.5 pt from last (caps ~500 points naturally)
      const last = ANN.draft.pts[ANN.draft.pts.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1.5) {
        if (ANN.draft.pts.length < 500) ANN.draft.pts.push(p);
      }
    } else {
      ANN.draft.b = p;
    }
    renderAnnAll();
  });

  const finishDraw = () => {
    if (!ANN.drawing || !ANN.draft) return;
    ANN.drawing = false;
    const final = annDraftToFinal(ANN.draft);
    ANN.draft = null;
    if (final) {
      annPushHistory();
      ANN.marks.push(final);
    }
    renderAnnAll();
    renderAnnComments();
  };

  svg.addEventListener("pointerup", finishDraw);
  svg.addEventListener("pointercancel", () => {
    ANN.drawing = false;
    ANN.draft = null;
    renderAnnAll();
  });

  // Keyboard shortcuts: R/A/P for tools, # for pin, +/-/0 for zoom, ⌘Z undo, ⇧⌘Z redo, Esc close
  document.addEventListener("keydown", (e) => {
    if (!ANN.open) return;
    if (e.key === "Escape") {
      closeAnnotator();
      return;
    }
    if (e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
    const keyMap = { r: "box", a: "arrow", p: "freehand" };
    const k = e.key.toLowerCase();
    if (keyMap[k]) {
      setAnnTool(keyMap[k]);
    } else if (k === "#") {
      setAnnTool("pin");
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      annApplyZoom(ANN.zoom + ANN_ZOOM_STEP);
    } else if (e.key === "-") {
      e.preventDefault();
      annApplyZoom(ANN.zoom - ANN_ZOOM_STEP);
    } else if (e.key === "0") {
      e.preventDefault();
      annApplyZoom(1, false);
    } else if ((e.metaKey || e.ctrlKey) && k === "z") {
      e.preventDefault();
      if (e.shiftKey) annRedo();
      else annUndo();
    }
  });
}

// ---------- ZOOMABLE SCREENSHOT LIGHTBOX POPUP ----------
const LIGHTBOX = {
  open: false,
  zoom: 1,
  mode: "fit", // "fit" | "custom" | "native"
  items: [],   // [{ label, src, view? }]
  activeIndex: 0,
  title: "",
  reqId: null, // null for live preview, or request id for Studio Before/After lightbox
  panning: false,
  panStartX: 0,
  panStartY: 0,
  scrollStartX: 0,
  scrollStartY: 0,
};

function lightboxFitWidth() {
  const stage = $("#lightbox-stage");
  const img = $("#lightbox-img");
  if (!stage) return 520;
  const availW = Math.max(220, stage.clientWidth - 32);
  const availH = Math.max(240, stage.clientHeight - 32);
  const aspect = img && img.naturalWidth && img.naturalHeight
    ? img.naturalWidth / img.naturalHeight
    : PT_W / PT_H;
  return Math.max(180, Math.min(availW, availH * aspect));
}

function lightboxApplyZoom(nextZoom, mode = "custom", keepScrollCenter = true, { syncUrl = true } = {}) {
  const stage = $("#lightbox-stage");
  const img = $("#lightbox-img");
  if (!stage || !img) return;
  let ratioX = 0.5;
  let ratioY = 0.5;
  if (keepScrollCenter && stage.scrollWidth > 0 && stage.scrollHeight > 0) {
    ratioX = (stage.scrollLeft + stage.clientWidth / 2) / stage.scrollWidth;
    ratioY = (stage.scrollTop + stage.clientHeight / 2) / stage.scrollHeight;
  }

  const fitW = lightboxFitWidth();
  let targetW;
  if (mode === "native" && img.naturalWidth > 0) {
    LIGHTBOX.mode = "native";
    targetW = img.naturalWidth;
    LIGHTBOX.zoom = Math.round((targetW / fitW) * 100) / 100;
  } else if (mode === "fit") {
    LIGHTBOX.mode = "fit";
    LIGHTBOX.zoom = 1;
    targetW = fitW;
  } else {
    LIGHTBOX.mode = "custom";
    LIGHTBOX.zoom = Math.min(5, Math.max(0.5, Math.round(nextZoom * 100) / 100));
    targetW = fitW * LIGHTBOX.zoom;
  }

  img.style.width = `${Math.round(targetW)}px`;
  img.style.height = "auto";

  const resetBtn = $("#btn-lightbox-zoom-reset");
  if (resetBtn) {
    resetBtn.textContent = LIGHTBOX.mode === "fit" ? "Fit" : `${Math.round(LIGHTBOX.zoom * 100)}%`;
  }

  const canPan = stage.scrollWidth > stage.clientWidth + 2 || stage.scrollHeight > stage.clientHeight + 2;
  stage.classList.toggle("can-pan", canPan);

  if (keepScrollCenter) {
    stage.scrollLeft = Math.max(0, ratioX * stage.scrollWidth - stage.clientWidth / 2);
    stage.scrollTop = Math.max(0, ratioY * stage.scrollHeight - stage.clientHeight / 2);
  }
  if (syncUrl && LIGHTBOX.open) syncUrlFromState("replace");
}

function lightboxShowItem(index, preserveZoom = false, { syncUrl = true } = {}) {
  const item = LIGHTBOX.items[index];
  if (!item) return;
  const changed = LIGHTBOX.activeIndex !== index;
  LIGHTBOX.activeIndex = index;
  const img = $("#lightbox-img");
  const titleEl = $("#lightbox-title");
  if (titleEl) {
    titleEl.textContent = LIGHTBOX.title ? `${item.label} — ${LIGHTBOX.title}` : item.label;
  }
  const cmp = $("#lightbox-compare-toggle");
  const btnBefore = $("#btn-lightbox-before");
  const btnAfter = $("#btn-lightbox-after");
  if (cmp && btnBefore && btnAfter) {
    const hasPair = LIGHTBOX.items.length > 1;
    cmp.classList.toggle("hidden", !hasPair);
    if (hasPair) {
      btnBefore.textContent = LIGHTBOX.items[0].label;
      btnAfter.textContent = LIGHTBOX.items[1].label;
      btnBefore.classList.toggle("active", index === 0);
      btnAfter.classList.toggle("active", index === 1);
    }
  }
  const onLoad = () => {
    if (preserveZoom) lightboxApplyZoom(LIGHTBOX.zoom, LIGHTBOX.mode, false, { syncUrl: false });
    else lightboxApplyZoom(1, "fit", false, { syncUrl: false });
  };
  if (img.complete && img.src === item.src) {
    onLoad();
  } else {
    img.addEventListener("load", onLoad, { once: true });
    img.src = item.src;
  }
  if (syncUrl && changed && LIGHTBOX.open) syncUrlFromState("push");
}

function openLightbox({
  title = "",
  items = [],
  activeIndex = 0,
  reqId = null,
  initialZoomMode = "fit",
  initialZoom = 1,
  historyMode = "push",
}) {
  if (!items || items.length === 0) return false;
  LIGHTBOX.title = title;
  LIGHTBOX.items = items;
  LIGHTBOX.activeIndex = Math.min(Math.max(activeIndex, 0), items.length - 1);
  LIGHTBOX.reqId = reqId;
  LIGHTBOX.open = true;
  LIGHTBOX.mode = initialZoomMode === "native" || initialZoomMode === "custom" ? initialZoomMode : "fit";
  LIGHTBOX.zoom = LIGHTBOX.mode === "custom" ? initialZoom : 1;
  $("#img-lightbox-modal").classList.remove("hidden");
  lightboxShowItem(LIGHTBOX.activeIndex, LIGHTBOX.mode !== "fit", { syncUrl: false });
  if (historyMode) syncUrlFromState(historyMode);
  $("#btn-close-lightbox").focus();
  return true;
}

function openLivePreviewLightbox({ initialZoomMode = "fit", initialZoom = 1, historyMode = "push" } = {}) {
  if (!state.previewObjectUrl || !state.previewLoaded) return false;
  const pageLabel = state.previewPageType || state.selectedPage || "Page";
  const profLabel = state.previewProfileUsed || state.previewProfile || "";
  return openLightbox({
    title: `${pageLabel} (${profLabel})`,
    items: [{ label: "Live Preview", src: state.previewObjectUrl }],
    activeIndex: 0,
    reqId: null,
    initialZoomMode,
    initialZoom,
    historyMode,
  });
}

function openRequestLightbox(req, view = "before", { initialZoomMode = "fit", initialZoom = 1, historyMode = "push" } = {}) {
  if (!req) return false;
  const lastIter = req.iterations?.[req.iterations.length - 1];
  const ts = Date.now();
  const beforeSrc = req.beforePreviewUrl ? `${req.beforePreviewUrl}?t=${ts}` : null;
  const afterSrc = lastIter?.afterPreviewUrl ? `${lastIter.afterPreviewUrl}?t=${ts}` : null;
  const afterLabel = `After (iter ${lastIter?.iter ?? 0})`;
  const lbItems = [];
  if (beforeSrc) lbItems.push({ label: "Before", src: beforeSrc, view: "before" });
  if (afterSrc) lbItems.push({ label: afterLabel, src: afterSrc, view: "after" });
  if (lbItems.length === 0) return false;
  const idx = lbItems.findIndex((it) => it.view === view);
  state.focusedReqId = req.id;
  renderRequests();
  return openLightbox({
    title: req.title,
    items: lbItems,
    activeIndex: idx >= 0 ? idx : 0,
    reqId: req.id,
    initialZoomMode,
    initialZoom,
    historyMode,
  });
}

function closeLightbox({ historyMode = "push" } = {}) {
  const wasOpen = LIGHTBOX.open || !$("#img-lightbox-modal").classList.contains("hidden");
  LIGHTBOX.open = false;
  LIGHTBOX.panning = false;
  LIGHTBOX.reqId = null;
  $("#lightbox-stage")?.classList.remove("panning");
  $("#img-lightbox-modal").classList.add("hidden");
  if (wasOpen && historyMode) syncUrlFromState(historyMode);
}

function wireLightbox() {
  $("#btn-close-lightbox").addEventListener("click", () => closeLightbox());
  $("#lightbox-backdrop").addEventListener("click", () => closeLightbox());
  $("#btn-lightbox-before").addEventListener("click", () => lightboxShowItem(0, true));
  $("#btn-lightbox-after").addEventListener("click", () => lightboxShowItem(1, true));
  $("#btn-lightbox-zoom-in").addEventListener("click", () => lightboxApplyZoom(LIGHTBOX.zoom + 0.35, "custom"));
  $("#btn-lightbox-zoom-out").addEventListener("click", () => lightboxApplyZoom(LIGHTBOX.zoom - 0.35, "custom"));
  $("#btn-lightbox-zoom-reset").addEventListener("click", () => lightboxApplyZoom(1, "fit", false));
  $("#btn-lightbox-zoom-100").addEventListener("click", () => lightboxApplyZoom(1, "native"));

  const stage = $("#lightbox-stage");
  stage.addEventListener(
    "wheel",
    (e) => {
      if (!LIGHTBOX.open) return;
      // Zoom directly on Ctrl/Cmd+wheel, or plain wheel when zoomed at/below fit
      if (e.ctrlKey || e.metaKey || LIGHTBOX.mode === "fit") {
        e.preventDefault();
        const step = e.deltaY < 0 ? 0.25 : -0.25;
        lightboxApplyZoom(LIGHTBOX.zoom + step, "custom");
      }
    },
    { passive: false },
  );

  // Drag-to-pan when zoomed in
  stage.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !stage.classList.contains("can-pan")) return;
    LIGHTBOX.panning = true;
    LIGHTBOX.panStartX = e.clientX;
    LIGHTBOX.panStartY = e.clientY;
    LIGHTBOX.scrollStartX = stage.scrollLeft;
    LIGHTBOX.scrollStartY = stage.scrollTop;
    stage.classList.add("panning");
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener("pointermove", (e) => {
    if (!LIGHTBOX.panning) return;
    stage.scrollLeft = LIGHTBOX.scrollStartX - (e.clientX - LIGHTBOX.panStartX);
    stage.scrollTop = LIGHTBOX.scrollStartY - (e.clientY - LIGHTBOX.panStartY);
  });
  const stopPan = () => {
    if (!LIGHTBOX.panning) return;
    LIGHTBOX.panning = false;
    stage.classList.remove("panning");
  };
  stage.addEventListener("pointerup", stopPan);
  stage.addEventListener("pointercancel", stopPan);

  window.addEventListener("resize", () => {
    if (LIGHTBOX.open) lightboxApplyZoom(LIGHTBOX.zoom, LIGHTBOX.mode, false, { syncUrl: false });
  });

  document.addEventListener("keydown", (e) => {
    if (!LIGHTBOX.open) return;
    if (e.key === "Escape") {
      closeLightbox();
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      lightboxApplyZoom(LIGHTBOX.zoom + 0.35, "custom");
    } else if (e.key === "-") {
      e.preventDefault();
      lightboxApplyZoom(LIGHTBOX.zoom - 0.35, "custom");
    } else if (e.key === "0") {
      e.preventDefault();
      lightboxApplyZoom(1, "fit", false);
    } else if (e.key === "ArrowLeft" && LIGHTBOX.items.length > 1) {
      lightboxShowItem(0, true);
    } else if (e.key === "ArrowRight" && LIGHTBOX.items.length > 1) {
      lightboxShowItem(1, true);
    }
  });

  // Live preview image also opens in the zoomable lightbox when clicked
  $("#preview-img").addEventListener("click", () => {
    openLivePreviewLightbox();
  });
}

function streamRunEvents(runId, ui, onFinished, opts = {}) {
  const { panel, stageEl, timerEl, pctEl, barEl, logEl, cancelBtn, queueBannerEl = null } = ui;
  const { prefixLabel = "", onCancelRequested = null, appendLog = false, token = null } = opts;
  panel.classList.remove("hidden");
  if (queueBannerEl) queueBannerEl.classList.add("hidden");
  barEl.className = "progress-fill";
  barEl.style.width = "4%";
  pctEl.textContent = "4%";
  stageEl.textContent = prefixLabel ? `${prefixLabel} — Connecting...` : "Connecting...";
  if (!appendLog) logEl.textContent = "";
  cancelBtn.disabled = false;
  cancelBtn.classList.remove("hidden");

  const startedAt = Date.now();
  const ticker = setInterval(() => {
    timerEl.textContent = `${((Date.now() - startedAt) / 1000).toFixed(1)}s`;
  }, 150);

  const tokQs = token ? `?token=${encodeURIComponent(token)}` : "";
  const es = new EventSource(`/api/runs/${runId}/events${tokQs}`);
  let finished = false;
  const cleanup = () => {
    clearInterval(ticker);
    es.close();
    cancelBtn.disabled = true;
    cancelBtn.classList.add("hidden");
    if (queueBannerEl) queueBannerEl.classList.add("hidden");
  };

  cancelBtn.onclick = async () => {
    cancelBtn.disabled = true;
    stageEl.textContent = prefixLabel ? `${prefixLabel} — Cancelling...` : "Cancelling...";
    if (onCancelRequested) onCancelRequested();
    await fetch(`/api/runs/${runId}/cancel${tokQs}`, { method: "POST" }).catch(() => undefined);
  };

  es.onmessage = (msg) => {
    let ev;
    try {
      ev = JSON.parse(msg.data);
    } catch {
      return;
    }
    if (ev.type === "queue" && queueBannerEl) {
      const q = ev.payload || {};
      if (q.position > 0) {
        queueBannerEl.textContent = `Waitlist: Position #${q.position} of ${q.queueLength} · ${q.activeWorkers}/${q.maxWorkers} workers active · Est. ~${q.estimatedWaitSec}s`;
        queueBannerEl.classList.remove("hidden");
      } else {
        queueBannerEl.classList.add("hidden");
      }
    }
    if (typeof ev.pct === "number") {
      barEl.style.width = `${ev.pct}%`;
      pctEl.textContent = `${ev.pct}%`;
    }
    if (ev.stage) stageEl.textContent = prefixLabel ? `${prefixLabel} — ${ev.stage}` : ev.stage;
    if (ev.line) {
      const ts = ev.ts ? ev.ts.slice(11, 19) : "";
      logEl.textContent += `[${ts}] ${ev.line}\n`;
      logEl.scrollTop = logEl.scrollHeight;
    }
    if (ev.type === "done") {
      finished = true;
      barEl.style.width = "100%";
      pctEl.textContent = "100%";
      barEl.className = "progress-fill done";
      cleanup();
      onFinished(null, ev.payload);
    } else if (ev.type === "error") {
      finished = true;
      barEl.className = "progress-fill error";
      stageEl.textContent = ev.error || "Run failed";
      if (ev.error) {
        logEl.textContent += `ERROR: ${ev.error}\n`;
        logEl.scrollTop = logEl.scrollHeight;
      }
      cleanup();
      onFinished(new Error(ev.error || "Run failed"), null);
    }
  };

  es.onerror = () => {
    if (finished) return;
    // Allow EventSource to auto-reconnect on transient network glitches and keep Cancel available
    if (es.readyState === EventSource.CLOSED) {
      finished = true;
      barEl.className = "progress-fill error";
      cleanup();
      onFinished(new Error("Live event stream closed unexpectedly"), null);
    } else {
      stageEl.textContent = prefixLabel ? `${prefixLabel} — Reconnecting live stream...` : "Reconnecting live stream...";
    }
  };
}

function getPendingRequests() {
  const runnable = new Set(["draft", "saved", "failed", "cancelled"]);
  return [...state.requests]
    .filter((r) => runnable.has(r.status))
    .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
}

function updateRunAllButton() {
  const btn = $("#btn-run-all-llm");
  if (!btn) return;
  if (!state.studio.llmEnabled) {
    btn.classList.add("hidden");
    return;
  }
  btn.classList.remove("hidden");
  const pending = getPendingRequests();
  if (state.llmRunActive) {
    btn.disabled = true;
    btn.textContent = "Running Queue...";
  } else {
    btn.disabled = pending.length === 0;
    btn.textContent = pending.length > 0 ? `Run All Pending (${pending.length})` : "Run All Pending (0)";
  }
}

function runSingleRequestAndAwait(reqId, followupPrompt, streamOpts = {}) {
  return new Promise(async (resolve) => {
    try {
      const res = await fetch(`/api/requests/${reqId}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ followupPrompt: followupPrompt || "" }),
      });
      const data = await res.json();
      if (!res.ok) {
        resolve({ ok: false, error: data.error || "LLM run failed", status: "failed" });
        return;
      }
      streamRunEvents(
        data.runId,
        {
          panel: $("#llm-live-panel"),
          stageEl: $("#llm-live-stage"),
          timerEl: $("#llm-live-timer"),
          pctEl: $("#llm-live-pct"),
          barEl: $("#llm-live-bar"),
          logEl: $("#llm-live-log"),
          cancelBtn: $("#btn-cancel-llm"),
        },
        (err, payload) => {
          if (err) {
            resolve({ ok: false, error: String(err.message || err), status: "failed" });
            return;
          }
          const st = payload?.request?.status ?? "done";
          resolve({ ok: st === "preview_ready", status: st, request: payload?.request });
        },
        streamOpts,
      );
    } catch (err) {
      resolve({ ok: false, error: String(err?.message || err), status: "failed" });
    }
  });
}

function syncLlmOnlyVisibility() {
  const on = Boolean(state.studio.llmEnabled);
  $$(".llm-only").forEach((node) => node.classList.toggle("hidden", !on));
}

function renderStudioMode() {
  const s = state.studio;
  const pill = $("#llm-mode-pill");
  const banner = $("#llm-disabled-banner");
  const cfgCard = $("#llm-config-card");
  const formHint = $("#studio-form-hint");
  const createBtn = $("#btn-create-request");

  document.body.classList.toggle("hosted-mode", Boolean(s.hosted));
  if (s.hosted) {
    pill.textContent = "Hosted · Browser Storage";
    pill.className = "pill-muted active mono";
    syncLlmOnlyVisibility();
    return;
  }

  $("#inbox-dir-display").textContent = s.inboxDir || "~/.local/cf-diary/requests";
  syncLlmOnlyVisibility();

  if (!s.llmEnabled) {
    pill.textContent = "LLM: Off (Inbox)";
    pill.className = "pill-muted mono";
    banner.classList.remove("hidden");
    cfgCard.classList.add("hidden");
    formHint.textContent = `Saves to ${s.inboxDir || "~/.local/cf-diary/requests"}`;
    createBtn.textContent = "Save Request to Inbox";
    updateRunAllButton();
    renderCraftedStudioList();
    return;
  }

  const cfg = s.llmConfig || { mode: "pi", model: "", thinking: "low", gatewayUrl: "", apiKeyEnv: "OPENAI_API_KEY", timeoutMs: 300000 };
  pill.textContent = cfg.mode === "gateway" ? `LLM: gateway (${cfg.model || "unset"})` : `LLM: pi (${cfg.thinking})`;
  pill.className = "pill-muted active mono";
  banner.classList.add("hidden");
  cfgCard.classList.remove("hidden");
  formHint.textContent = `Runner: ${cfg.mode === "gateway" ? "Direct AI Gateway HTTP" : "Bare pi headless"}`;
  createBtn.textContent = "Create Request";

  $("#llm-cfg-mode").value = cfg.mode;
  $("#llm-cfg-model").value = cfg.model || "";
  $("#llm-cfg-thinking").value = cfg.thinking || "low";
  $("#llm-cfg-gateway").value = cfg.gatewayUrl || "";
  $("#llm-cfg-key-env").value = cfg.apiKeyEnv || "OPENAI_API_KEY";
  $("#llm-cfg-timeout").value = Math.round((cfg.timeoutMs || 300000) / 1000);
  $("#llm-key-badge").textContent = cfg.mode === "gateway"
    ? `${cfg.apiKeyEnv}: ${s.apiKeyPresent ? "set" : "unset"}`
    : "Auth: pi AI Gateway";
  renderCraftedStudioList();

  const dl = $("#llm-model-options");
  dl.innerHTML = "";
  for (const m of s.availableModels || []) {
    dl.appendChild(el("option", { value: m }));
  }
  updateRunAllButton();
}

async function fetchLlmModelsIfEnabled() {
  if (!state.studio.llmEnabled) return;
  const res = await fetch("/api/llm-config");
  if (res.ok) {
    const data = await res.json();
    state.studio.availableModels = data.availableModels || [];
    state.studio.llmConfig = data.llmConfig;
    state.studio.apiKeyPresent = !!data.apiKeyPresent;
    renderStudioMode();
  }
}

async function refreshCrafted() {
  const res = await fetch("/api/crafted");
  if (res.ok) {
    const data = await res.json();
    state.crafted = data.items || [];
    renderGroupedSections();
    renderSectionsBuilder();
    renderSectionsTitlesEditor();
    renderCraftedStudioList();
    updatePageCountBadges();
  }
}

function syncCraftFormFields() {
  const kind = $("#craft-kind")?.value || "alternative";
  const isPage = kind === "page";
  const cadence = $("#craft-cadence")?.value || "template";
  $("#craft-slot-wrap")?.classList.toggle("hidden", isPage);
  $("#craft-cadence-wrap")?.classList.toggle("hidden", !isPage);
  $("#craft-tpl-group-wrap")?.classList.toggle("hidden", !(isPage && cadence === "template"));
  $("#craft-pill-wrap")?.classList.toggle("hidden", !isPage || cadence === "template");
}

function openCraftModal(opts = {}) {
  const {
    kind = "alternative",
    slot = "week",
    cadence = "template",
    refineSlug = null,
    historyMode = "push",
  } = opts;
  if (!state.studio.llmEnabled) {
    showToast("Crafting new pages & alternatives is only available in LLM mode (--enable-llm)", true);
    return false;
  }

  const existing = refineSlug ? (state.crafted || []).find((it) => it.slug === refineSlug) : null;
  state.craftRefiningSlug = existing ? existing.slug : null;
  state.craftModalOpen = true;

  const titleEl = $("#craft-modal-title");
  const subEl = $("#craft-modal-subtitle");
  const runBtn = $("#btn-run-craft");
  const typeRow = $("#craft-type-row");
  const autoEnableWrap = $("#craft-auto-enable-wrap");
  const livePanel = $("#craft-live-panel");
  if (livePanel) livePanel.classList.add("hidden");

  if (existing) {
    titleEl.textContent = `Refine '${existing.title}' (v${existing.activeVersion} → v${existing.activeVersion + 1})`;
    subEl.textContent = "Embedded LLM updates this isolated Typst module, verifies Manta + Paper Pro in portrait and landscape, and saves a new version.";
    runBtn.textContent = "Refine with Embedded LLM";
    $("#craft-kind").value = existing.kind;
    if (existing.slot) $("#craft-slot").value = existing.slot;
    if (existing.cadence) $("#craft-cadence").value = existing.cadence;
    if (existing.templateGroup) $("#craft-tpl-group").value = existing.templateGroup;
    $("#craft-title").value = existing.title;
    $("#craft-slug").value = existing.slug;
    $("#craft-slug").readOnly = true;
    $("#craft-pill").value = existing.pillLabel || "";
    $("#craft-desc").value = existing.description || "";
    $("#craft-prompt").value = "";
    $("#craft-prompt").placeholder = "Describe what to adjust, refine, or redesign in the next version...";
    typeRow?.classList.add("hidden");
    autoEnableWrap?.classList.add("hidden");
  } else {
    titleEl.textContent = "Craft New Page or Alternative with Embedded LLM";
    subEl.textContent = "Designs an isolated Typst module in your User Data Home, verifies Manta + Paper Pro in portrait and landscape, and wires adaptive index/nav links automatically.";
    runBtn.textContent = "Design with Embedded LLM";
    $("#craft-kind").value = kind;
    $("#craft-slot").value = slot;
    $("#craft-cadence").value = cadence;
    $("#craft-title").value = "";
    $("#craft-slug").value = "";
    $("#craft-slug").readOnly = false;
    $("#craft-pill").value = "";
    $("#craft-desc").value = "";
    $("#craft-prompt").value = "";
    $("#craft-prompt").placeholder = "Describe sections, grids, columns, trackers, line spacing, and e-paper aesthetic you want...";
    typeRow?.classList.remove("hidden");
    autoEnableWrap?.classList.remove("hidden");
  }

  if ($("#craft-profile")) {
    $("#craft-profile").value = state.previewProfile || getDefaultProfileName();
  }
  syncCraftFormFields();
  $("#craft-modal").classList.remove("hidden");
  if (historyMode) syncUrlFromState(historyMode);
  (existing ? $("#craft-prompt") : $("#craft-title"))?.focus();
  return true;
}

function closeCraftModal({ historyMode = "push" } = {}) {
  if (state.craftBusy) return;
  if (!state.craftModalOpen && $("#craft-modal")?.classList.contains("hidden")) return;
  state.craftModalOpen = false;
  state.craftRefiningSlug = null;
  $("#craft-modal")?.classList.add("hidden");
  if (historyMode) syncUrlFromState(historyMode);
}

function renderCraftedStudioList() {
  const container = $("#crafted-items-list");
  if (!container) return;
  container.innerHTML = "";
  const items = state.crafted || [];
  if (items.length === 0) {
    container.appendChild(
      el("div", {
        class: "muted small",
        text: state.studio.llmEnabled
          ? "No crafted pages or alternatives yet. Use + Craft Alternative / + Craft New Page above or directly on any group in Pages & Preview."
          : "No crafted pages yet. Start Diary Studio with --enable-llm (just studio-llm) to design custom Week/Month/Notes alternatives, templates, and recurring diary pages.",
      }),
    );
    return;
  }

  for (const it of items) {
    const tagText =
      it.kind === "alternative"
        ? `ALT · ${it.slot}`
        : it.cadence === "template"
          ? `TEMPLATE · ${it.templateGroup || "Structured"}`
          : `PAGE · ${it.cadence}`;

    const verButtons = (it.versions || []).map((v) =>
      el("button", {
        class: `btn small ${it.activeVersion === v.version ? "primary" : "secondary"}`,
        style: "padding:2px 7px;font-size:11px",
        text: `v${v.version}`,
        onclick: async () => {
          if (it.activeVersion === v.version) return;
          const res = await fetch(`/api/crafted/${encodeURIComponent(it.slug)}/version`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ version: v.version }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) showToast(data.error || "Version switch failed", true);
          else {
            state.crafted = data.items || [];
            renderCraftedStudioList();
            renderPreview();
            showToast(`Switched '${it.title}' to v${v.version}`);
          }
        },
      }),
    );

    const previewBtn = el("button", {
      class: "btn secondary small",
      text: "Preview",
      onclick: () => {
        const pid = craftedPreviewIdForItem(it);
        setActiveTab("pages", { historyMode: null });
        selectPreviewPage(pid, it.title, { immediate: true, historyMode: "push" });
      },
    });

    const changeBtn = el("button", {
      class: "btn secondary small",
      text: "Change",
      title: "Open unified .typ diff popup",
      onclick: () => openChangeDiffForCrafted(it.slug, it.activeVersion),
    });

    const sourceBtn = el("button", {
      class: "btn secondary small",
      text: "View Typst",
      onclick: async () => {
        const res = await fetch(`/api/crafted/${encodeURIComponent(it.slug)}/source?version=${it.activeVersion}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) showToast(data.error || "Could not load source", true);
        else window.alert(`${it.slug}.typ (v${it.activeVersion}):\n\n${String(data.content || "").slice(0, 3500)}`);
      },
    });

    const refineBtn = state.studio.llmEnabled
      ? el("button", {
          class: "btn primary small",
          text: "Refine with LLM",
          disabled: state.llmRunActive || state.craftBusy,
          onclick: () => openCraftModal({ refineSlug: it.slug }),
        })
      : null;

    const delBtn = el("button", {
      class: "btn danger small",
      text: "Delete",
      onclick: async () => {
        if (!window.confirm(`Delete crafted item '${it.title}' (${it.slug}) and all its versions?`)) return;
        const res = await fetch(`/api/crafted/${encodeURIComponent(it.slug)}`, { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) showToast(data.error || "Delete failed", true);
        else {
          state.crafted = data.items || [];
          if (data.templateCatalog) state.templateCatalog = data.templateCatalog;
          if (data.config && !state.dirty) state.config = data.config;
          renderAllConfigEditors();
          renderCraftedStudioList();
          if (!isValidClientPageId(state.selectedPage)) resetPreviewSelectionFallback();
          else renderPreview();
          showToast(`Deleted '${it.title}'`);
        }
      },
    });

    container.appendChild(
      el("div", { class: "crafted-row" }, [
        el("div", {}, [
          el("strong", { text: it.title }),
          el("span", { class: "crafted-badge", text: tagText }),
          el("div", {
            class: "mono muted small",
            text: `slug: ${it.slug}${it.kind === "page" && it.cadence !== "template" ? ` · pill: ${it.pillLabel}` : ""} · active: v${it.activeVersion}`,
          }),
          it.description ? el("div", { class: "small muted", text: it.description }) : null,
        ]),
        el("div", { class: "inline-meta", style: "flex-wrap:wrap" }, [
          ...verButtons,
          previewBtn,
          changeBtn,
          refineBtn,
          sourceBtn,
          delBtn,
        ]),
      ]),
    );
  }
}

function wireCraftModal() {
  $("#btn-close-craft")?.addEventListener("click", () => closeCraftModal());
  $("#craft-backdrop")?.addEventListener("click", () => closeCraftModal());

  $$("[data-craft-open]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const spec = btn.dataset.craftOpen || "";
      const [prefix, target] = spec.split(":");
      if (prefix === "alt") {
        openCraftModal({ kind: "alternative", slot: target || "week" });
      } else {
        openCraftModal({ kind: "page", cadence: target || "template" });
      }
    });
  });

  $("#craft-kind")?.addEventListener("change", () => {
    syncCraftFormFields();
    if (state.craftModalOpen) syncUrlFromState("replace");
  });
  $("#craft-slot")?.addEventListener("change", () => {
    if (state.craftModalOpen) syncUrlFromState("replace");
  });
  $("#craft-cadence")?.addEventListener("change", () => {
    syncCraftFormFields();
    if (state.craftModalOpen) syncUrlFromState("replace");
  });

  // Auto-derive slug & short nav pill while typing title in Create mode
  $("#craft-title")?.addEventListener("input", (e) => {
    if (state.craftRefiningSlug) return;
    const raw = e.target.value;
    const slugEl = $("#craft-slug");
    const pillEl = $("#craft-pill");
    if (slugEl && (!slugEl.dataset.manual || !slugEl.value.trim())) {
      slugEl.value = raw.trim() ? slugify(raw) : "";
    }
    if (pillEl && (!pillEl.dataset.manual || !pillEl.value.trim())) {
      pillEl.value = raw.trim().slice(0, 10).trim();
    }
  });
  $("#craft-slug")?.addEventListener("input", (e) => {
    e.target.dataset.manual = e.target.value.trim() ? "1" : "";
  });
  $("#craft-pill")?.addEventListener("input", (e) => {
    e.target.dataset.manual = e.target.value.trim() ? "1" : "";
  });

  $("#form-craft")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.craftBusy || state.llmRunActive) return;

    const isRefine = Boolean(state.craftRefiningSlug);
    const slug = isRefine ? state.craftRefiningSlug : slugify($("#craft-slug").value || $("#craft-title").value);
    const payload = isRefine
      ? {
          title: $("#craft-title").value.trim(),
          pillLabel: $("#craft-pill").value.trim(),
          description: $("#craft-desc").value.trim(),
          prompt: $("#craft-prompt").value.trim(),
          profile: $("#craft-profile").value,
          orientation: state.previewOrientation,
        }
      : {
          kind: $("#craft-kind").value,
          slot: $("#craft-slot").value,
          cadence: $("#craft-cadence").value,
          templateGroup: $("#craft-tpl-group").value,
          title: $("#craft-title").value.trim(),
          slug,
          pillLabel: $("#craft-pill").value.trim(),
          description: $("#craft-desc").value.trim(),
          prompt: $("#craft-prompt").value.trim(),
          profile: $("#craft-profile").value,
          orientation: state.previewOrientation,
          useReferenceLayout: $("#craft-use-ref").checked,
          autoEnable: $("#craft-auto-enable").checked,
        };

    const btn = $("#btn-run-craft");
    state.craftBusy = true;
    btn.disabled = true;
    btn.textContent = isRefine ? "Refining..." : "Designing...";

    try {
      const endpoint = isRefine
        ? `/api/crafted/${encodeURIComponent(slug)}/refine`
        : "/api/crafted/craft";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = (data.errors && data.errors.join("; ")) || data.error || "Craft request failed";
        showToast(msg, true);
        state.craftBusy = false;
        btn.disabled = false;
        btn.textContent = isRefine ? "Refine with Embedded LLM" : "Design with Embedded LLM";
        return;
      }

      streamRunEvents(
        data.runId,
        {
          panel: $("#craft-live-panel"),
          stageEl: $("#craft-live-stage"),
          timerEl: $("#craft-live-timer"),
          pctEl: $("#craft-live-pct"),
          barEl: $("#craft-live-bar"),
          logEl: $("#craft-live-log"),
          cancelBtn: $("#btn-cancel-craft"),
        },
        async (err, donePayload) => {
          state.craftBusy = false;
          btn.disabled = false;
          btn.textContent = isRefine ? "Refine with Embedded LLM" : "Design with Embedded LLM";
          if (err) {
            showToast(String(err.message || err), true);
            return;
          }
          if (donePayload?.items) state.crafted = donePayload.items;
          if (donePayload?.templateCatalog) state.templateCatalog = donePayload.templateCatalog;
          if (donePayload?.config && !state.dirty) state.config = donePayload.config;
          renderAllConfigEditors();
          renderCraftedStudioList();
          closeCraftModal({ historyMode: null });

          const item = donePayload?.item;
          const pid = (item ? craftedPreviewIdForItem(item) : null) || donePayload?.previewPageId;
          if (pid && item) {
            setActiveTab("pages", { historyMode: null });
            selectPreviewPage(pid, item.title, { immediate: true, historyMode: "push" });
          }

          if (item && shouldAutoOpenChangeDiff() && Array.isArray(donePayload?.diffFiles) && donePayload.diffFiles.length > 0) {
            renderChangeDiffModal({
              craftedSlug: item.slug,
              version: item.activeVersion,
              title: `${item.title} (v${item.activeVersion})`,
              subtitle: isRefine
                ? `Crafted ${item.kind} diff: v${item.activeVersion - 1} -> v${item.activeVersion}`
                : `Crafted ${item.kind}: initial v1`,
              diffStat: donePayload.diffStat || "",
              files: donePayload.diffFiles,
              beforePreviewUrl: donePayload.beforePreviewUrl || null,
              afterPreviewUrl: donePayload.afterPreviewUrl || null,
            });
          } else if (donePayload?.beforePreviewUrl && donePayload?.afterPreviewUrl && item) {
            showActionToast(
              `Refined '${item.title}' (v${item.activeVersion})`,
              "Verified on Manta + Paper Pro in portrait and landscape. Inspect the .typ Change diff or Before/After comparison.",
              [
                {
                  label: "View Change (.typ)",
                  className: "btn primary small",
                  onClick: () => openChangeDiffForCrafted(item.slug, item.activeVersion),
                },
                {
                  label: "Before / After",
                  className: "btn secondary small",
                  onClick: () =>
                    openLightbox({
                      title: `${item.title} (v${item.activeVersion})`,
                      items: [
                        { label: "Before", src: `${donePayload.beforePreviewUrl}?t=${Date.now()}`, view: "before" },
                        { label: `After (v${item.activeVersion})`, src: `${donePayload.afterPreviewUrl}?t=${Date.now()}`, view: "after" },
                      ],
                      activeIndex: 1,
                    }),
                },
              ],
            );
          } else if (item) {
            showToast(`Crafted '${item.title}' (v${item.activeVersion}) — verified on Manta & Paper Pro in portrait and landscape!`);
          }
        },
      );
    } catch (err) {
      state.craftBusy = false;
      btn.disabled = false;
      btn.textContent = isRefine ? "Refine with Embedded LLM" : "Design with Embedded LLM";
      showToast(String(err?.message || err), true);
    }
  });
}

function shouldAutoOpenChangeDiff() {
  const cb = $("#opt-auto-open-change-diff");
  return Boolean(cb && cb.checked);
}

function renderChangeDiffModal(ctx, { historyMode = "push" } = {}) {
  state.diffCtx = ctx;
  state.diffModalOpen = true;
  $("#diff-modal-title").textContent = ctx.title ? `Change — ${ctx.title}` : "Change — Typst Diff";
  $("#diff-modal-subtitle").textContent = ctx.subtitle || "Exact unified .typ diff applied by the LLM.";
  $("#diff-modal-stat").textContent = ctx.diffStat || "(no file changes)";

  const previewBtn = $("#btn-diff-preview");
  if (previewBtn) {
    const hasPreview = Boolean(ctx.beforePreviewUrl || ctx.afterPreviewUrl);
    previewBtn.classList.toggle("hidden", !hasPreview);
  }

  const box = $("#diff-modal-files");
  box.innerHTML = "";
  const files = Array.isArray(ctx.files) ? ctx.files : [];
  if (files.length === 0) {
    box.appendChild(
      el("div", {
        class: "muted small",
        text: "No .typ file changes were recorded for this run. If you expected an edit, check the LLM output log or refine with more explicit instructions.",
      }),
    );
  } else {
    for (const f of files) {
      const codeEl = el("pre", { class: "diff-code" });
      for (const line of String(f.unifiedDiff || "").split("\n")) {
        let cls = "diff-line";
        if (line.startsWith("+++") || line.startsWith("---")) cls += " meta";
        else if (line.startsWith("@@")) cls += " hunk";
        else if (line.startsWith("+")) cls += " add";
        else if (line.startsWith("-")) cls += " del";
        codeEl.appendChild(el("span", { class: cls, text: line }));
      }
      box.appendChild(
        el("div", { class: "diff-file" }, [
          el("div", { class: "diff-file-head" }, [
            el("strong", { text: f.path }),
            el("span", { class: "diff-counts" }, [
              el("span", { class: "add", text: `+${f.added}` }),
              el("span", { class: "del", text: `-${f.removed}` }),
            ]),
          ]),
          codeEl,
        ]),
      );
    }
  }

  $("#diff-modal").classList.remove("hidden");
  if (historyMode) syncUrlFromState(historyMode);
  $("#btn-close-diff")?.focus();
}

async function openChangeDiffForRequest(reqId, iter = null, { historyMode = "push" } = {}) {
  const qs = iter ? `?iter=${encodeURIComponent(String(iter))}` : "";
  const res = await fetch(`/api/requests/${encodeURIComponent(reqId)}/diff${qs}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    showToast(data.error || "Could not load .typ diff", true);
    return false;
  }
  state.focusedReqId = reqId;
  renderChangeDiffModal(
    {
      reqId,
      iter: data.iter || iter || null,
      title: data.title,
      subtitle: data.subtitle,
      diffStat: data.diffStat,
      files: data.files || [],
      beforePreviewUrl: data.beforePreviewUrl || null,
      afterPreviewUrl: data.afterPreviewUrl || null,
    },
    { historyMode },
  );
  return true;
}

async function openChangeDiffForCrafted(slug, version = null, { historyMode = "push" } = {}) {
  const qs = version ? `?version=${encodeURIComponent(String(version))}` : "";
  const res = await fetch(`/api/crafted/${encodeURIComponent(slug)}/diff${qs}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    showToast(data.error || "Could not load crafted .typ diff", true);
    return false;
  }
  renderChangeDiffModal(
    {
      craftedSlug: slug,
      version: data.version || version || null,
      title: data.title,
      subtitle: data.subtitle,
      diffStat: data.diffStat,
      files: data.files || [],
      beforePreviewUrl: data.beforePreviewUrl || null,
      afterPreviewUrl: data.afterPreviewUrl || null,
    },
    { historyMode },
  );
  return true;
}

function closeChangeDiffModal({ historyMode = "push" } = {}) {
  if (!state.diffModalOpen && $("#diff-modal")?.classList.contains("hidden")) return;
  state.diffModalOpen = false;
  state.diffCtx = null;
  $("#diff-modal")?.classList.add("hidden");
  if (historyMode) syncUrlFromState(historyMode);
}

function wireDiffModal() {
  const autoCb = $("#opt-auto-open-change-diff");
  if (autoCb) {
    try {
      const saved = window.localStorage.getItem("diary-auto-open-change-diff");
      autoCb.checked = saved === "1";
    } catch {
      // ignore storage errors
    }
    autoCb.addEventListener("change", () => {
      try {
        window.localStorage.setItem("diary-auto-open-change-diff", autoCb.checked ? "1" : "0");
      } catch {
        // ignore
      }
    });
  }
  $("#btn-close-diff")?.addEventListener("click", () => closeChangeDiffModal());
  $("#diff-backdrop")?.addEventListener("click", () => closeChangeDiffModal());
  $("#btn-diff-copy")?.addEventListener("click", async () => {
    const files = state.diffCtx?.files || [];
    const txt = files.map((f) => f.unifiedDiff).join("\n\n");
    if (!txt) {
      showToast("No diff to copy", true);
      return;
    }
    try {
      await navigator.clipboard.writeText(txt);
      showToast("Typst diff copied to clipboard");
    } catch {
      showToast("Clipboard unavailable", true);
    }
  });
  $("#btn-diff-preview")?.addEventListener("click", () => {
    const ctx = state.diffCtx;
    if (!ctx) return;
    const ts = Date.now();
    const items = [];
    if (ctx.beforePreviewUrl) items.push({ label: "Before", src: `${ctx.beforePreviewUrl}?t=${ts}`, view: "before" });
    if (ctx.afterPreviewUrl) items.push({ label: "After", src: `${ctx.afterPreviewUrl}?t=${ts}`, view: "after" });
    if (items.length === 0) return;
    closeChangeDiffModal({ historyMode: null });
    openLightbox({
      title: ctx.title || "Change Preview",
      items,
      activeIndex: items.length - 1,
      reqId: ctx.reqId || null,
    });
  });
}

function setBundleTab(tabName, { historyMode = "replace" } = {}) {
  state.bundleTab = tabName === "import" ? "import" : "export";
  $$("#bundle-tab-switch .seg").forEach((b) => b.classList.toggle("active", b.dataset.bundleTab === state.bundleTab));
  $("#bundle-pane-export")?.classList.toggle("hidden", state.bundleTab !== "export");
  $("#bundle-pane-import")?.classList.toggle("hidden", state.bundleTab !== "import");
  if (state.bundleTab === "export") renderBundleExportLists();
  if (historyMode && state.bundleModalOpen) syncUrlFromState(historyMode);
}

function updateBundleExportSummary() {
  const box = $("#bundle-export-lists");
  if (!box) return;
  const cCount = box.querySelectorAll('input[data-bexp="crafted"]:checked').length;
  const tCount = box.querySelectorAll('input[data-bexp="template"]:checked').length;
  const pCount = box.querySelectorAll('input[data-bexp="profile"]:checked').length;
  const cfgCount = box.querySelectorAll('input[data-bexp="config"]:checked').length;
  const total = cCount + tCount + pCount + cfgCount;
  const sumEl = $("#bundle-export-summary");
  if (sumEl) {
    sumEl.textContent = `${total} selected (${cCount} crafted · ${tCount} overrides · ${pCount} profiles · ${cfgCount} configs)`;
  }
  const btn = $("#btn-bundle-download");
  if (btn) btn.disabled = total === 0;
}

function renderBundleExportLists() {
  const box = $("#bundle-export-lists");
  if (!box) return;
  box.innerHTML = "";

  const makeGroup = (title, emptyText, rows) => {
    const grp = el("div", { class: "bundle-group stack-sm" }, [
      el("div", { class: "sub-group-head" }, [
        el("strong", { class: "small", text: title }),
        el("span", { class: "mono muted small", text: `${rows.length} available` }),
      ]),
    ]);
    if (rows.length === 0) {
      grp.appendChild(el("div", { class: "muted small", text: emptyText }));
    } else {
      const list = el("div", {});
      for (const r of rows) list.appendChild(r);
      grp.appendChild(list);
    }
    return grp;
  };

  // 1. Crafted pages & alternatives
  const craftedRows = (state.crafted || []).map((it) => {
    const cb = el("input", {
      type: "checkbox",
      "data-bexp": "crafted",
      value: it.slug,
      checked: true,
      onchange: updateBundleExportSummary,
    });
    const badge = it.kind === "alternative" ? `ALT · ${it.slot}` : `PAGE · ${it.cadence}`;
    return el("div", { class: "bundle-item-row" }, [
      el("label", { class: "check-inline small" }, [
        cb,
        el("strong", { text: it.title }),
        el("span", { class: "crafted-badge", text: badge }),
      ]),
      el("span", { class: "mono muted small", text: `${it.slug} · v${it.activeVersion}` }),
    ]);
  });
  box.appendChild(makeGroup("Crafted Pages & Layout Alternatives", "No crafted pages or alternatives yet.", craftedRows));

  // 2. Private template overrides
  const tplRows = (state.templateOverrides || []).map((rel) => {
    const cb = el("input", {
      type: "checkbox",
      "data-bexp": "template",
      value: rel,
      checked: true,
      onchange: updateBundleExportSummary,
    });
    return el("div", { class: "bundle-item-row" }, [
      el("label", { class: "check-inline small mono" }, [cb, rel]),
      el("span", { class: "mono muted small", text: "override" }),
    ]);
  });
  box.appendChild(makeGroup("Private Template Overrides", "No private template overrides (using built-ins).", tplRows));

  // 3. Custom / overridden device profiles
  const customProfs = (state.profileList || []).filter((p) => p.source !== "builtin");
  const profRows = customProfs.map((p) => {
    const cb = el("input", {
      type: "checkbox",
      "data-bexp": "profile",
      value: p.name,
      checked: true,
      onchange: updateBundleExportSummary,
    });
    return el("div", { class: "bundle-item-row" }, [
      el("label", { class: "check-inline small" }, [cb, el("strong", { text: p.device }), el("span", { class: "mono muted small", text: `(${p.name})` })]),
      el("span", { class: "mono muted small", text: p.source }),
    ]);
  });
  box.appendChild(makeGroup("Custom & Overridden Device Profiles", "No custom or overridden profiles.", profRows));

  // 4. Named YAML configurations (opt-in: unchecked by default so export works with or without current config)
  const cfgRows = (state.configNames || []).map((cname) => {
    const isActive = cname === state.activeConfig;
    const cb = el("input", {
      type: "checkbox",
      "data-bexp": "config",
      value: cname,
      checked: false,
      onchange: updateBundleExportSummary,
    });
    return el("div", { class: "bundle-item-row" }, [
      el("label", { class: "check-inline small" }, [
        cb,
        el("span", { class: "mono", text: `${cname}.yaml` }),
        isActive ? el("span", { class: "crafted-badge", text: "ACTIVE" }) : null,
      ]),
      el("span", { class: "muted small", text: isActive ? "Current config (optional)" : "Named config" }),
    ]);
  });
  box.appendChild(makeGroup("Named YAML Configurations (Optional)", "No saved configs.", cfgRows));

  updateBundleExportSummary();
}

function updateBundleImportSummary() {
  const box = $("#bundle-import-preview");
  if (!box) return;
  const total = box.querySelectorAll("input[data-bimp]:checked").length;
  const sumEl = $("#bundle-import-summary");
  if (sumEl) sumEl.textContent = `${total} item${total === 1 ? "" : "s"} selected to import`;
  const btn = $("#btn-bundle-apply");
  if (btn) btn.disabled = total === 0;
}

function renderBundleImportPreview(data) {
  const box = $("#bundle-import-preview");
  const actions = $("#bundle-import-actions");
  if (!box) return;
  box.innerHTML = "";
  const items = data?.items;
  if (!items) {
    actions?.classList.add("hidden");
    return;
  }

  if (Array.isArray(data.warnings) && data.warnings.length > 0) {
    box.appendChild(el("div", { class: "build-status error", text: `Warnings: ${data.warnings.join("; ")}` }));
  }

  const badgeFor = (conflict, detail) =>
    el("span", {
      class: conflict ? "bundle-badge-conflict" : "bundle-badge-new",
      text: conflict ? `CONFLICT${detail ? ` (${detail})` : ""}` : "NEW",
    });

  const addSection = (title, rows) => {
    if (rows.length === 0) return;
    const grp = el("div", { class: "bundle-group stack-sm" }, [
      el("strong", { class: "small", text: `${title} (${rows.length})` }),
    ]);
    const list = el("div", {});
    for (const r of rows) list.appendChild(r);
    grp.appendChild(list);
    box.appendChild(grp);
  };

  addSection(
    "Crafted Pages & Alternatives",
    (items.crafted || []).map((c) => {
      const cb = el("input", { type: "checkbox", "data-bimp": "crafted", value: c.slug, checked: true, onchange: updateBundleImportSummary });
      return el("div", { class: "bundle-item-row" }, [
        el("label", { class: "check-inline small" }, [
          cb,
          el("strong", { text: c.title }),
          el("span", { class: "mono muted small", text: `(${c.slug} · ${c.kind === "alternative" ? c.slot : c.cadence})` }),
        ]),
        badgeFor(c.conflict, c.localVersion ? `local v${c.localVersion}` : ""),
      ]);
    }),
  );

  addSection(
    "Private Template Overrides",
    (items.templates || []).map((t) => {
      const cb = el("input", { type: "checkbox", "data-bimp": "template", value: t.relPath, checked: true, onchange: updateBundleImportSummary });
      return el("div", { class: "bundle-item-row" }, [
        el("label", { class: "check-inline small mono" }, [cb, t.relPath]),
        badgeFor(t.conflict, t.localActiveVersion ? `local v${t.localActiveVersion}` : ""),
      ]);
    }),
  );

  addSection(
    "Custom & Overridden Device Profiles",
    (items.profiles || []).map((p) => {
      const cb = el("input", { type: "checkbox", "data-bimp": "profile", value: p.name, checked: true, onchange: updateBundleImportSummary });
      return el("div", { class: "bundle-item-row" }, [
        el("label", { class: "check-inline small" }, [cb, el("strong", { text: p.device }), el("span", { class: "mono muted small", text: `(${p.name})` })]),
        badgeFor(p.conflict, p.localSource || ""),
      ]);
    }),
  );

  addSection(
    "Named YAML Configurations",
    (items.configs || []).map((cfg) => {
      const cb = el("input", { type: "checkbox", "data-bimp": "config", value: cfg.name, checked: true, onchange: updateBundleImportSummary });
      const renameIn = el("input", {
        type: "text",
        class: "mono",
        style: "width:150px;padding:3px 6px;font-size:11px",
        "data-bimp-rename": cfg.name,
        value: cfg.suggestedName || cfg.name,
        title: "Target config name on import",
      });
      return el("div", { class: "bundle-item-row" }, [
        el("label", { class: "check-inline small" }, [cb, el("span", { class: "mono", text: `${cfg.name}.yaml` })]),
        el("div", { class: "inline-meta" }, [
          el("span", { class: "muted small", text: "Import as:" }),
          renameIn,
          badgeFor(cfg.conflict, cfg.conflict ? "exists locally" : ""),
        ]),
      ]);
    }),
  );

  if ((items.configs || []).length > 0) {
    if (state.dirty) {
      box.appendChild(
        el("div", {
          class: "build-status error",
          text: `Warning: '${state.activeConfig}.yaml' has unsaved edits. Importing and activating a bundled config will discard those unsaved edits unless you save first.`,
        }),
      );
    }
    box.appendChild(
      el("label", { class: "check-inline small muted" }, [
        el("input", { type: "checkbox", id: "bundle-imp-activate", checked: true }),
        "Make imported config active after import",
      ]),
    );
  }

  const anyItems =
    (items.crafted?.length || 0) +
    (items.templates?.length || 0) +
    (items.profiles?.length || 0) +
    (items.configs?.length || 0);
  if (anyItems === 0) {
    box.appendChild(el("div", { class: "muted small", text: "This bundle contains no importable items." }));
    actions?.classList.add("hidden");
  } else {
    actions?.classList.remove("hidden");
    updateBundleImportSummary();
  }
}

function openBundleModal({ tab = "export", historyMode = "push" } = {}) {
  state.bundleModalOpen = true;
  $("#bundle-modal")?.classList.remove("hidden");
  setBundleTab(tab, { historyMode: null });
  if (historyMode) syncUrlFromState(historyMode);
  $("#btn-close-bundle")?.focus();
}

function closeBundleModal({ historyMode = "push" } = {}) {
  if (!state.bundleModalOpen && $("#bundle-modal")?.classList.contains("hidden")) return;
  state.bundleModalOpen = false;
  $("#bundle-modal")?.classList.add("hidden");
  if (historyMode) syncUrlFromState(historyMode);
}

function wireBundleModal() {
  $("#btn-open-bundle")?.addEventListener("click", () => openBundleModal({ tab: "export", historyMode: "push" }));
  $("#btn-close-bundle")?.addEventListener("click", () => closeBundleModal({ historyMode: "push" }));
  $("#bundle-backdrop")?.addEventListener("click", () => closeBundleModal({ historyMode: "push" }));

  $$("#bundle-tab-switch .seg").forEach((btn) => {
    btn.addEventListener("click", () => setBundleTab(btn.dataset.bundleTab, { historyMode: "replace" }));
  });

  $("#btn-bundle-exp-all")?.addEventListener("click", () => {
    $$("#bundle-export-lists input[data-bexp]").forEach((cb) => {
      cb.checked = cb.dataset.bexp !== "config";
    });
    updateBundleExportSummary();
  });
  $("#btn-bundle-exp-none")?.addEventListener("click", () => {
    $$("#bundle-export-lists input[data-bexp]").forEach((cb) => {
      cb.checked = false;
    });
    updateBundleExportSummary();
  });

  $("#btn-bundle-download")?.addEventListener("click", async () => {
    const box = $("#bundle-export-lists");
    const getVals = (kind) => Array.from(box.querySelectorAll(`input[data-bexp="${kind}"]:checked`)).map((i) => i.value);
    const payload = {
      craftedSlugs: getVals("crafted"),
      templatePaths: getVals("template"),
      profileNames: getVals("profile"),
      configNames: getVals("config"),
      includeVersions: Boolean($("#bundle-exp-versions")?.checked),
    };
    const btn = $("#btn-bundle-download");
    btn.disabled = true;
    btn.textContent = "Building .zip...";
    try {
      const res = await fetch("/api/bundle/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        showToast(d.error || "Export failed", true);
        return;
      }
      const disp = res.headers.get("content-disposition") || "";
      const fnMatch = disp.match(/filename="([^"]+)"/);
      const filename = fnMatch ? fnMatch[1] : "cf-diary-bundle.zip";
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast(`Exported ${filename}`);
    } finally {
      btn.disabled = false;
      btn.textContent = "Download Bundle (.zip)";
      updateBundleExportSummary();
    }
  });

  $("#bundle-import-file")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    const base64 = btoa(bin);
    state.bundleImportBase64 = base64;

    const previewBox = $("#bundle-import-preview");
    previewBox.innerHTML = "";
    previewBox.appendChild(el("div", { class: "muted small", text: "Inspecting bundle..." }));

    const res = await fetch("/api/bundle/inspect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ zipBase64: base64 }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      state.bundleInspectData = null;
      previewBox.innerHTML = "";
      previewBox.appendChild(el("div", { class: "build-status error", text: data.error || "Invalid bundle file" }));
      $("#bundle-import-actions")?.classList.add("hidden");
      return;
    }
    state.bundleInspectData = data;
    renderBundleImportPreview(data);
  });

  $("#btn-bundle-apply")?.addEventListener("click", async () => {
    if (!state.bundleImportBase64) return;
    const box = $("#bundle-import-preview");
    const getVals = (kind) => Array.from(box.querySelectorAll(`input[data-bimp="${kind}"]:checked`)).map((i) => i.value);
    const configRename = {};
    for (const inp of box.querySelectorAll("input[data-bimp-rename]")) {
      const orig = inp.dataset.bimpRename;
      const val = inp.value.trim();
      if (orig && val) configRename[orig] = val;
    }
    const selectedCfgs = getVals("config");
    const activateChecked = Boolean($("#bundle-imp-activate")?.checked);
    const inspectedCfgs = state.bundleInspectData?.items?.configs || [];
    const preferredOrig =
      selectedCfgs.find((name) => inspectedCfgs.some((c) => c.name === name && c.isActiveAtExport)) || selectedCfgs[0];
    const activateTarget =
      activateChecked && preferredOrig ? configRename[preferredOrig] || preferredOrig : null;

    if (activateTarget && state.dirty) {
      const ok = window.confirm(
        `You have unsaved edits in '${state.activeConfig}.yaml'.\n\nImport and switch active config to '${activateTarget}.yaml', discarding your unsaved edits?`,
      );
      if (!ok) return;
    }

    const btn = $("#btn-bundle-apply");
    btn.disabled = true;
    btn.textContent = "Importing...";
    try {
      const res = await fetch("/api/bundle/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          zipBase64: state.bundleImportBase64,
          craftedSlugs: getVals("crafted"),
          templatePaths: getVals("template"),
          profileNames: getVals("profile"),
          configNames: selectedCfgs,
          conflictPolicy: $("#bundle-import-policy")?.value || "version",
          configRename,
          activateConfig: activateChecked ? activateTarget : null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || "Import failed", true);
        return;
      }

      if (data.crafted) state.crafted = data.crafted;
      if (data.templateCatalog) state.templateCatalog = data.templateCatalog;
      if (data.templateOverrides) state.templateOverrides = data.templateOverrides;
      if (data.templateVersions) state.templateVersions = data.templateVersions;
      if (data.profileList) {
        state.profileList = data.profileList;
        for (const p of data.profileList) state.profiles[p.name] = p.profile;
      }
      if (data.configNames) state.configNames = data.configNames;
      if (data.summary?.activatedConfig && data.activeConfig && data.config) {
        state.activeConfig = data.activeConfig;
        state.config = data.config;
        state.dirty = false;
        state.editRev += 1;
        $("#dirty-badge").classList.add("hidden");
        clearConfigLocalState();
      } else if (data.activeConfig && data.config && !state.dirty) {
        state.activeConfig = data.activeConfig;
        state.config = data.config;
      }
      renderConfigSwitcher();
      renderDynamicProfileSelectors();
      renderAllConfigEditors();
      renderAllProfilesTab();
      renderTemplateVersions();
      renderCraftedStudioList();
      renderPreview();
      closeBundleModal({ historyMode: "push" });

      const s = data.summary || {};
      const parts = [];
      if (s.imported?.length) parts.push(`${s.imported.length} imported`);
      if (s.versioned?.length) parts.push(`${s.versioned.length} versioned`);
      if (s.skipped?.length) parts.push(`${s.skipped.length} skipped`);
      if (s.activatedConfig) parts.push(`active: ${s.activatedConfig}.yaml`);
      showToast(`Bundle import complete: ${parts.join(", ") || "no changes"}`);
    } finally {
      btn.disabled = false;
      btn.textContent = "Import Selected";
      updateBundleImportSummary();
    }
  });
}

function openPageChangeModal({ historyMode = "push" } = {}) {
  if ((state.previewOrientationUsed || state.previewOrientation) === "landscape") {
    showToast("Orientation-scoped LLM page changes land with the per-orientation modules (L7 part 2); switch to portrait for now", true);
    return;
  }
  const pageId = state.previewPageType || state.selectedPage || DEFAULT_PAGE;
  const profileId = state.previewProfileUsed || state.previewProfile || getDefaultProfileName();
  const profObj = (state.profileList || []).find((p) => p.name === profileId);

  let extraVariant = "";
  const opts = state.config?.options || {};
  if (pageId === "week" && opts.week_variant && opts.week_variant !== "classic") {
    extraVariant = ` · variant: ${opts.week_variant}`;
  } else if ((pageId === "month-jan" || pageId === "month-may") && opts.month_variant && opts.month_variant !== "classic") {
    extraVariant = ` · variant: ${opts.month_variant}`;
  } else if (pageId === "day-weekday" && opts.workday_variant) {
    extraVariant = ` · variant: ${opts.workday_variant}`;
  } else if (pageId === "day-weekend" && opts.weekend_variant) {
    extraVariant = ` · variant: ${opts.weekend_variant}`;
  } else if (pageId === "day-notes" && opts.weekday_notes_style) {
    extraVariant = ` · style: ${opts.weekday_notes_style}`;
  }

  $("#pc-target-id").value = pageId;
  $("#pc-target-display").value = `${resolvePageLabel(pageId)} (${pageId})${extraVariant}`;
  $("#pc-profile-id").value = profileId;
  $("#pc-profile-display").value = profObj ? `${profObj.device} (${profileId})` : profileId;
  $("#pc-title").value = "";
  $("#pc-prompt").value = "";

  const saveBtn = $("#btn-pc-save");
  const saveRunBtn = $("#btn-pc-save-run");
  const hint = $("#pc-hint");
  if (state.studio.llmEnabled) {
    if (saveBtn) {
      saveBtn.textContent = "Save Request";
      saveBtn.className = "btn secondary";
    }
    if (saveRunBtn) {
      saveRunBtn.classList.remove("hidden");
      saveRunBtn.disabled = Boolean(state.llmRunActive || state.craftBusy);
    }
    if (hint) hint.textContent = "Click 'Save & Run LLM' to execute immediately in an isolated overlay, or 'Save Request' to queue it in LLM Page Studio.";
  } else {
    if (saveBtn) {
      saveBtn.textContent = "Save Request to Inbox";
      saveBtn.className = "btn primary";
    }
    if (saveRunBtn) saveRunBtn.classList.add("hidden");
    if (hint) hint.textContent = `Offline mode: saves to ${state.studio.inboxDir || "~/.local/cf-diary/requests"}. Restart with --enable-llm to execute live.`;
  }

  state.pageChangeModalOpen = true;
  $("#page-change-modal")?.classList.remove("hidden");
  if (historyMode) syncUrlFromState(historyMode);
  $("#pc-title")?.focus();
}

function closePageChangeModal({ historyMode = "push" } = {}) {
  if (!state.pageChangeModalOpen && $("#page-change-modal")?.classList.contains("hidden")) return;
  state.pageChangeModalOpen = false;
  $("#page-change-modal")?.classList.add("hidden");
  if (historyMode) syncUrlFromState(historyMode);
}

function wirePageChangeModal() {
  $("#btn-close-page-change")?.addEventListener("click", () => closePageChangeModal({ historyMode: "push" }));
  $("#page-change-backdrop")?.addEventListener("click", () => closePageChangeModal({ historyMode: "push" }));

  const submitPageChange = async (runNow) => {
    const targetPage = $("#pc-target-id").value;
    const profile = $("#pc-profile-id").value;
    const title = $("#pc-title").value.trim();
    const prompt = $("#pc-prompt").value.trim();
    if (!title || !prompt) {
      showToast("Title and instructions are required", true);
      return;
    }

    const saveBtn = $("#btn-pc-save");
    const runBtn = $("#btn-pc-save-run");
    if (saveBtn) saveBtn.disabled = true;
    if (runBtn) runBtn.disabled = true;
    try {
      const res = await fetch("/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "change",
          targetPage,
          profile,
          title,
          prompt,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || "Could not create request", true);
        return;
      }
      await refreshRequests();
      closePageChangeModal({ historyMode: null });

      const created = data.request;
      if (runNow && created?.id && state.studio.llmEnabled) {
        showToast("Request created — starting LLM run...");
        startLlmForRequest(created.id, created.title);
        return;
      }

      const actions = [];
      if (state.studio.llmEnabled && created?.id && !state.llmRunActive) {
        actions.push({
          label: "Start LLM Now",
          className: "btn primary small",
          onClick: () => startLlmForRequest(created.id, created.title),
        });
      }
      actions.push({
        label: "Open LLM Page Studio",
        className: "btn secondary small",
        onClick: () => openStudioTabAndFocusRequests(created?.id || null),
      });
      showActionToast(
        "Change request saved",
        data.llmEnabled
          ? `Target: ${resolvePageLabel(targetPage)} (${profile}). Run it anytime from LLM Page Studio.`
          : `Saved to ${created?.savedPath || "offline inbox"}.`,
        actions,
      );
      syncUrlFromState("push");
    } finally {
      if (saveBtn) saveBtn.disabled = false;
      if (runBtn) runBtn.disabled = Boolean(state.llmRunActive || state.craftBusy);
    }
  };

  $("#form-page-change")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    await submitPageChange(false);
  });
  $("#btn-pc-save-run")?.addEventListener("click", async () => {
    const form = $("#form-page-change");
    if (form && !form.reportValidity()) return;
    await submitPageChange(true);
  });
}

async function refreshBuilds() {
  if (state.studio.hosted) {
    state.builds = await listHostedBuilds();
    renderBuildsHistory();
    return;
  }
  const res = await fetch("/api/builds");
  if (res.ok) {
    state.builds = (await res.json()).builds;
    renderBuildsHistory();
  }
}

async function refreshRequests() {
  const res = await fetch("/api/requests");
  if (res.ok) {
    state.requests = (await res.json()).requests;
    renderRequests();
  }
}

async function refreshFeedback() {
  const res = await fetch("/api/feedback");
  if (res.ok) {
    state.feedback = (await res.json()).feedback;
    renderFeedback();
  }
}

function renderRequests() {
  const container = $("#requests-list");
  container.innerHTML = "";
  updateRunAllButton();
  if (state.requests.length === 0) {
    container.appendChild(el("div", { class: "muted small", text: "No page change or new-page requests yet." }));
    return;
  }

  for (const r of state.requests) {
    const lastIter = r.iterations[r.iterations.length - 1];
    const isFocused = state.focusedReqId === r.id;
    const cardChildren = [
      el("div", { class: "req-head" }, [
        el("div", {
          class: "card-focus-trigger",
          title: "Click to focus & update deep URL",
          onclick: () => {
            state.focusedReqId = state.focusedReqId === r.id ? null : r.id;
            renderRequests();
            syncUrlFromState("push");
          },
        }, [
          el("strong", { text: r.title }),
          el("div", { class: "mono muted small", text: `${r.kind} · target: ${r.targetPage} · ${r.profile}` }),
        ]),
        el("span", { class: `status-chip ${r.status}`, text: r.status }),
      ]),
      el("div", { class: "small", text: r.prompt }),
    ];

    if (r.savedPath) {
      cardChildren.push(el("div", { class: "saved-path", text: `Saved: ${r.savedPath}` }));
    }

    if (r.beforePreviewUrl || lastIter?.afterPreviewUrl) {
      const ts = Date.now();
      const beforeSrc = r.beforePreviewUrl ? `${r.beforePreviewUrl}?t=${ts}` : null;
      const afterSrc = lastIter?.afterPreviewUrl ? `${lastIter.afterPreviewUrl}?t=${ts}` : null;
      const afterLabel = `After (iter ${lastIter?.iter ?? 0})`;

      const ba = el("div", { class: "before-after" }, [
        el("div", {}, [
          el("div", { class: "mono muted small", text: "Before (click to zoom)" }),
          beforeSrc
            ? el("img", {
                src: beforeSrc,
                alt: "Before preview",
                title: "Click to open zoomable popup",
                onclick: () => openRequestLightbox(r, "before"),
              })
            : el("div", { class: "muted small", text: "N/A (new page)" }),
        ]),
        el("div", {}, [
          el("div", { class: "mono muted small", text: `${afterLabel} (click to zoom)` }),
          afterSrc
            ? el("img", {
                src: afterSrc,
                alt: "After preview",
                title: "Click to open zoomable popup",
                onclick: () => openRequestLightbox(r, "after"),
              })
            : el("div", { class: "muted small", text: "Not rendered yet" }),
        ]),
      ]);
      cardChildren.push(ba);
    }

    if (lastIter) {
      cardChildren.push(el("pre", { class: "code-box", text: `${lastIter.diffStat}\n\n${lastIter.output}` }));
    }

    const copyBtn = el("button", {
      class: "btn secondary small",
      text: "Copy Prompt",
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(r.prompt);
          showToast("Prompt copied to clipboard");
        } catch {
          showToast("Copy unavailable in this browser context", true);
        }
      },
    });

    const deleteBtn = el("button", {
      class: "btn danger small",
      text: "Delete",
      onclick: async () => {
        const res = await fetch(`/api/requests/${r.id}`, { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) showToast(data.error || "Could not delete request", true);
        else {
          if (state.focusedReqId === r.id) {
            state.focusedReqId = null;
            syncUrlFromState("replace");
          }
          showToast("Request removed");
          await refreshRequests();
        }
      },
    });

    const changeDiffBtn = el("button", {
      class: "btn secondary small",
      text: "Change",
      title: "Open unified .typ diff popup for this request",
      onclick: () => openChangeDiffForRequest(r.id, lastIter?.iter || null),
    });

    if (!state.studio.llmEnabled) {
      cardChildren.push(
        el("div", { class: "inline-meta" }, [copyBtn, ...(r.iterations.length > 0 ? [changeDiffBtn] : []), deleteBtn]),
      );
    } else {
      const followIn = el("input", { type: "text", placeholder: "Follow-up refinement prompt for next iteration..." });
      const runBtn = el("button", {
        class: "btn primary small",
        text: r.iterations.length === 0 ? "Run LLM Loop" : "Run Next Iteration",
        disabled: state.llmRunActive,
        onclick: async () => {
          if (state.llmRunActive) return;
          state.llmRunActive = true;
          renderRequests();
          try {
            const res = await runSingleRequestAndAwait(r.id, followIn.value, {
              prefixLabel: r.title,
            });
            if (res.error) showToast(res.error, true);
            else {
              showToast(`Iteration complete (${res.status})`);
              const lastIt = res.request?.iterations?.[res.request.iterations.length - 1];
              if (shouldAutoOpenChangeDiff() && res.request && lastIt) {
                openChangeDiffForRequest(res.request.id, lastIt.iter);
              }
            }
          } finally {
            state.llmRunActive = false;
            await refreshRequests();
            if (!state.dirty) await loadInitialState();
            else renderPreview();
          }
        },
      });
      const acceptBtn = el("button", {
        class: "btn secondary small",
        text: "Accept",
        disabled: state.llmRunActive,
        onclick: async () => {
          const ok = window.confirm(
            `Accept "${r.title}" and remove this request from the list?\n\nYour edited Typst files stay in the workspace; the request entry, preview images, and rollback snapshot will be deleted.`,
          );
          if (!ok) return;
          acceptBtn.disabled = true;
          try {
            const acc = await fetch(`/api/requests/${r.id}/accept`, { method: "POST" });
            if (!acc.ok) {
              const d = await acc.json().catch(() => ({}));
              showToast(d.error || "Could not accept request", true);
              return;
            }
            const del = await fetch(`/api/requests/${r.id}`, { method: "DELETE" });
            if (!del.ok) {
              const d = await del.json().catch(() => ({}));
              showToast(d.error || "Accepted, but could not remove request", true);
            } else {
              showToast("Accepted changes and removed request");
            }
            await refreshRequests();
          } finally {
            acceptBtn.disabled = false;
          }
        },
      });
      const revertBtn = el("button", {
        class: "btn danger small",
        text: "Revert Files",
        onclick: async () => {
          const res = await fetch(`/api/requests/${r.id}/revert`, { method: "POST" });
          const data = await res.json();
          if (!res.ok) showToast(data.error || "Revert failed", true);
          else {
            showToast(`Restored ${data.restoredFiles.length} file(s)`);
            await refreshRequests();
            if (!state.dirty) await loadInitialState();
            else renderPreview();
          }
        },
      });

      cardChildren.push(
        el("div", { class: "inline-form" }, [
          followIn,
          runBtn,
          copyBtn,
          ...(r.iterations.length > 0 ? [changeDiffBtn, acceptBtn, revertBtn] : []),
          deleteBtn,
        ]),
      );
    }
    container.appendChild(
      el("div", { class: `req-card stack-sm${isFocused ? " focused-card" : ""}`, "data-req-id": r.id }, cardChildren),
    );
  }
}

function renderFeedback() {
  const container = $("#feedback-list");
  container.innerHTML = "";
  const filter = $("#fb-filter").value;
  const list = state.feedback.filter((f) => filter === "all" || f.status === filter);
  if (list.length === 0) {
    container.appendChild(el("div", { class: "muted small", text: "No feedback items matching filter." }));
    return;
  }

  for (const f of list) {
    const toggleBtn = el("button", {
      class: "btn secondary small",
      text: f.status === "open" ? "Mark Resolved" : "Reopen",
      onclick: async () => {
        await fetch(`/api/feedback/${f.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: f.status === "open" ? "resolved" : "open" }),
        });
        await refreshFeedback();
      },
    });
    const delBtn = el("button", {
      class: "btn danger small",
      text: "Delete",
      onclick: async () => {
        await fetch(`/api/feedback/${f.id}`, { method: "DELETE" });
        await refreshFeedback();
      },
    });
    container.appendChild(
      el("div", { class: "fb-card" }, [
        el("div", { class: "fb-head" }, [
          el("div", {}, [
            el("strong", { text: f.title }),
            el("div", {
              class: "mono muted small",
              text: `${f.category} · ${f.device} · ${f.priority}${f.pageRef ? ` · ${f.pageRef}` : ""}`,
            }),
          ]),
          el("span", { class: `status-chip ${f.status}`, text: f.status }),
        ]),
        f.details ? el("p", { class: "small", style: "margin:4px 0 8px", text: f.details }) : null,
        el("div", { class: "inline-meta" }, [toggleBtn, delBtn]),
      ]),
    );
  }
}

function renderBuildsHistory() {
  const container = $("#builds-history");
  container.innerHTML = "";
  const delOlderBtn = $("#btn-delete-older-builds");
  const delAllBtn = $("#btn-delete-all-builds");
  const countLbl = $("#builds-count-label");
  if (countLbl) countLbl.textContent = `BUILD HISTORY (${state.builds.length})`;
  if (delOlderBtn) delOlderBtn.disabled = state.builds.length <= 1;
  if (delAllBtn) delAllBtn.disabled = state.builds.length === 0;

  if (state.builds.length === 0) {
    container.appendChild(el("div", { class: "muted small", text: "No studio builds yet. Click Create PDFs above." }));
    return;
  }
  for (const b of state.builds) {
    const linksSummary = Object.entries(b.linkCounts || {})
      .map(([k, v]) => `${k}: ${v} links`)
      .join(" · ");
    const hasPrebuiltBundle = (b.artifacts || []).some((a) => a.filename.endsWith("-complete-bundle.zip"));
    const tokenQuery = (() => {
      const firstUrl = b.artifacts?.[0]?.url || "";
      const qIdx = firstUrl.indexOf("?token=");
      return qIdx >= 0 ? firstUrl.slice(qIdx) : "";
    })();

    const triggerBlobDownload = (blob, filename) => {
      const objUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 4000);
    };

    const dlLinks = b.artifacts.map((a) => {
      const isBundle = a.filename.endsWith("-complete-bundle.zip");
      const btnText = isBundle
        ? `Download All (.zip) · ${formatBytes(a.sizeBytes)}`
        : `${a.label} (${formatBytes(a.sizeBytes)})`;
      if (state.studio.hosted) {
        return el("button", {
          type: "button",
          class: a.kind === "pdf" || a.kind === "zip" ? "btn primary small" : "btn secondary small",
          text: btnText,
          onclick: async () => {
            try {
              let blob = await getHostedArtifactBlob(b.id, a.filename);
              if (!blob) {
                const res = await fetch(a.url);
                if (!res.ok) {
                  showToast(res.status === 410 ? "Build expired on server — run a fresh build" : "Download failed", true);
                  return;
                }
                blob = await res.blob();
                await saveHostedArtifactBlob(b.id, a.filename, blob);
              }
              triggerBlobDownload(blob, a.filename);
            } catch (err) {
              showToast(`Download error: ${err}`, true);
            }
          },
        });
      }
      return el("a", {
        href: a.url,
        class: a.kind === "pdf" || a.kind === "zip" ? "btn primary small" : "btn secondary small",
        text: btnText,
      });
    });

    if (!hasPrebuiltBundle && (b.artifacts || []).length > 0) {
      const bundleUrl = `/api/builds/${b.id}/bundle.zip${tokenQuery}`;
      const bundleFilename = `${b.id}-all.zip`;
      if (state.studio.hosted) {
        dlLinks.unshift(
          el("button", {
            type: "button",
            class: "btn primary small",
            text: "Download All (.zip)",
            onclick: async () => {
              try {
                let blob = await getHostedArtifactBlob(b.id, bundleFilename);
                if (!blob) {
                  const res = await fetch(bundleUrl);
                  if (!res.ok) {
                    showToast(res.status === 410 ? "Build expired on server — run a fresh build" : "Download All ZIP failed", true);
                    return;
                  }
                  blob = await res.blob();
                  await saveHostedArtifactBlob(b.id, bundleFilename, blob);
                }
                triggerBlobDownload(blob, bundleFilename);
              } catch (err) {
                showToast(`Download error: ${err}`, true);
              }
            },
          }),
        );
      } else {
        dlLinks.unshift(
          el("a", {
            href: bundleUrl,
            class: "btn primary small",
            text: "Download All (.zip)",
          }),
        );
      }
    }
    const delBtn = el("button", {
      class: "btn danger small",
      text: "Delete",
      onclick: async () => {
        if (state.studio.hosted) {
          await deleteHostedBuild(b.id);
          showToast(`Deleted build ${b.id} from browser history`);
          await refreshBuilds();
          return;
        }
        const res = await fetch(`/api/builds/${b.id}`, { method: "DELETE" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) showToast(data.error || "Could not delete build", true);
        else {
          showToast(`Deleted build ${b.id}`);
          await refreshBuilds();
        }
      },
    });
    container.appendChild(
      el("div", { class: "build-card" }, [
        el("div", { class: "build-head" }, [
          el("div", {}, [
            el("strong", {
              text:
                b.mode === "all"
                  ? `COMPLETE KIT · ${b.pageCount} diary pages + all templates`
                  : `${b.mode.toUpperCase()} · ${b.pageCount} pages`,
            }),
            el("div", { class: "mono muted small", text: `${b.id} · ${(b.durationMs / 1000).toFixed(1)}s · ${linksSummary}` }),
          ]),
          el("div", { class: "inline-meta" }, [
            el("span", { class: "status-chip applied", text: b.parityOk ? "Parity OK" : "Mismatch" }),
            delBtn,
          ]),
        ]),
        el("div", { class: "artifact-links" }, dlLinks),
      ]),
    );
  }
}

function clearConfigLocalState() {
  state.stashedProjects = [];
  state.stashedAreas = [];
  state.detachedAreaLinks = {};
  if (state.selectedPage.startsWith("sec-toc:") || state.selectedPage.startsWith("sec-page:")) {
    const slug = state.selectedPage.replace(/^sec-(toc|page):/, "").split(":")[0];
    const exists = (state.config?.sections || []).some((s) => s.slug === slug && s.enabled !== false);
    if (!exists) resetPreviewSelectionFallback();
  }
}

async function saveConfig() {
  const revAtSend = state.editRev;
  const cfgAtSend = state.activeConfig;
  if (state.studio.hosted) {
    const names = saveHostedConfig(cfgAtSend, state.config);
    state.configNames = names;
    state.hostedConfigsMap[cfgAtSend] = structuredClone(state.config);
    state.dirty = false;
    $("#dirty-badge").classList.add("hidden");
    renderConfigSwitcher();
    const bd = computeClientBreakdown(state.config);
    showToast(`Saved ${cfgAtSend}.yaml in browser (${bd.total} pages)`);
    return true;
  }
  const res = await fetch(`/api/config?name=${encodeURIComponent(cfgAtSend)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(state.config),
  });
  const data = await res.json();
  if (!res.ok) {
    showToast((data.errors && data.errors.join("; ")) || data.error || "Save failed", true);
    return false;
  }
  if (state.editRev === revAtSend && state.activeConfig === cfgAtSend) {
    state.config = data.config;
    state.dirty = false;
    $("#dirty-badge").classList.add("hidden");
    renderAllConfigEditors();
  }
  showToast(`Saved ${cfgAtSend}.yaml (${data.breakdown.total} pages)`);
  return true;
}

async function applyUrlState(parsed, { isInitial = false } = {}) {
  // Popstate guards: ask before discarding unsaved annotations or unsaved config edits
  if (!isInitial) {
    const leavingAnnotator =
      ANN.open &&
      (parsed.modal !== "annotator" ||
        (parsed.page && parsed.page !== ANN.annPageType) ||
        (parsed.profile && parsed.profile !== ANN.annProfile));
    if (leavingAnnotator && ANN.marks.length > 0) {
      if (!window.confirm("Discard unsaved annotations?")) {
        if (state.lastSyncedUrl) {
          try {
            window.history.pushState({ studioUrl: state.lastSyncedUrl }, "", state.lastSyncedUrl);
          } catch {
            // ignore
          }
        }
        return;
      }
    }
    if (
      parsed.config &&
      parsed.config !== state.activeConfig &&
      (state.configNames || []).includes(parsed.config) &&
      state.dirty
    ) {
      if (!window.confirm(`Switch to '${parsed.config}.yaml' and discard unsaved edits in '${state.activeConfig}.yaml'?`)) {
        if (state.lastSyncedUrl) {
          try {
            window.history.pushState({ studioUrl: state.lastSyncedUrl }, "", state.lastSyncedUrl);
          } catch {
            // ignore
          }
        }
        return;
      }
    }
  }

  state.applyingUrlDepth += 1;
  try {
    // 1. Named configuration
    let configChanged = false;
    if (parsed.config && parsed.config !== state.activeConfig) {
      if ((state.configNames || []).includes(parsed.config)) {
        const ok = await switchConfigByName(parsed.config, {
          skipConfirm: true,
          historyMode: null,
          renderPreviewAfter: false,
        });
        if (ok) configChanged = true;
      } else if (isInitial) {
        showToast(`Config '${parsed.config}' not found; showing '${state.activeConfig}'`, true);
      }
    }

    // 2. Active tab (block LLM/Feedback tabs in hosted mode)
    const allowedTab =
      state.studio.hosted && (parsed.tab === "studio" || parsed.tab === "feedback")
        ? DEFAULT_TAB
        : parsed.tab;
    setActiveTab(allowedTab, { historyMode: null });

    // 3. Preview page, profile & bare mode
    const prevPage = state.selectedPage;
    const prevProfile = state.previewProfile;
    const prevBare = state.tplPreviewBare;
    const prevOrientation = state.previewOrientation;

    const targetProfile =
      parsed.profile && (state.profileList || []).some((p) => p.name === parsed.profile)
        ? parsed.profile
        : getDefaultProfileName();
    state.previewProfile = targetProfile;

    let targetPage = DEFAULT_PAGE;
    if (parsed.page && isValidClientPageId(parsed.page)) {
      targetPage = parsed.page;
    } else if (parsed.page && isInitial) {
      showToast(`Page '${parsed.page}' not found; showing default preview`, true);
    }

    const targetBare = Boolean(parsed.bare || targetPage.startsWith("tpl-bare:"));
    state.tplPreviewBare = targetBare;
    const bareCb = $("#tpl-preview-bare");
    if (bareCb) bareCb.checked = targetBare;

    state.previewDeviceUi = Boolean(parsed.deviceUi);
    const devUiCb = $("#opt-preview-device-ui");
    if (devUiCb) devUiCb.checked = state.previewDeviceUi;

    state.previewOrientation = parsed.orientation === "landscape" ? "landscape" : "portrait";
    const orientCb = $("#opt-preview-landscape");
    if (orientCb) orientCb.checked = state.previewOrientation === "landscape";
    updatePortraitOnlyControls();
    renderPreviewDeviceOverlay();

    state.selectedPage = targetPage;
    $("#preview-title").textContent = resolvePageLabel(targetPage);

    if (prevProfile !== state.previewProfile) {
      renderDynamicProfileSelectors();
    }
    if (prevBare !== state.tplPreviewBare) {
      renderGroupedSections();
    }

    // 4. Device profiles tab focus
    const validFocusProfile =
      parsed.focusProfile && (state.profileList || []).some((p) => p.name === parsed.focusProfile)
        ? parsed.focusProfile
        : null;
    if (state.focusedProfile !== validFocusProfile) {
      state.focusedProfile = validFocusProfile;
      renderAllProfilesTab();
    }

    // 5. Studio form & focused request
    const reqKindEl = $("#req-kind");
    if (reqKindEl) {
      reqKindEl.value = parsed.reqKind || DEFAULT_REQ_KIND;
      const isNew = reqKindEl.value === "new_page";
      $("#req-target-wrap")?.classList.toggle("hidden", isNew);
      $("#req-new-slug-wrap")?.classList.toggle("hidden", !isNew);
    }
    const reqTargetEl = $("#req-target");
    if (reqTargetEl && parsed.reqTarget && Array.from(reqTargetEl.options).some((o) => o.value === parsed.reqTarget)) {
      reqTargetEl.value = parsed.reqTarget;
    }
    const reqProfileEl = $("#req-profile");
    if (reqProfileEl && parsed.reqProfile && (state.profileList || []).some((p) => p.name === parsed.reqProfile)) {
      reqProfileEl.value = parsed.reqProfile;
    }

    const matchedReq = parsed.req ? (state.requests || []).find((r) => r.id === parsed.req) : null;
    const nextFocusedReq = matchedReq ? matchedReq.id : null;
    if (state.focusedReqId !== nextFocusedReq) {
      state.focusedReqId = nextFocusedReq;
      renderRequests();
    }

    // 6. Feedback filter
    const fbFilterEl = $("#fb-filter");
    if (fbFilterEl && fbFilterEl.value !== parsed.fbStatus) {
      fbFilterEl.value = parsed.fbStatus || DEFAULT_FB_STATUS;
      renderFeedback();
    }

    // 7. Build modal options
    state.buildMode = parsed.buildMode || DEFAULT_BUILD_MODE;
    if ($("#build-mode")) $("#build-mode").value = state.buildMode;
    state.buildOrientation = parsed.buildOrientation || "both";
    if ($("#build-orientation")) $("#build-orientation").value = state.buildOrientation;
    updateBuildEstimate();
    if (Array.isArray(parsed.buildProfiles)) {
      const validNames = new Set((state.profileList || []).map((p) => p.name));
      state.buildProfiles = parsed.buildProfiles.filter((n) => validNames.has(n));
      applyBuildProfilesToDom(state.buildProfiles);
    } else if (parsed.modal === "build") {
      state.buildProfiles = null;
      applyBuildProfilesToDom(getDefaultBuildProfiles());
    }

    // 8. Close any modals not matching parsed.modal
    if (parsed.modal !== "build") {
      closeBuildModal({ historyMode: null });
    }
    if (parsed.modal !== "craft") {
      closeCraftModal({ historyMode: null });
    }
    if (parsed.modal !== "diff") {
      closeChangeDiffModal({ historyMode: null });
    }
    if (parsed.modal !== "bundle") {
      closeBundleModal({ historyMode: null });
    }
    if (parsed.modal !== "request") {
      closePageChangeModal({ historyMode: null });
    }
    if (parsed.modal !== "annotator" && ANN.open) {
      forceCloseAnnotator({ historyMode: null });
    }
    if (parsed.modal !== "lightbox" && LIGHTBOX.open) {
      closeLightbox({ historyMode: null });
    }

    // 9. Render live preview when needed (and await before opening annotator or live-preview lightbox)
    const needsLivePreviewForModal =
      parsed.modal === "annotator" || (parsed.modal === "lightbox" && !parsed.req);
    const orientationChanged = prevOrientation !== state.previewOrientation;
    const previewChanged =
      prevPage !== state.selectedPage || prevProfile !== state.previewProfile || orientationChanged || configChanged;
    const previewMatchesNow =
      state.previewLoaded &&
      state.previewObjectUrl &&
      state.previewPageType === state.selectedPage &&
      state.previewProfileUsed === state.previewProfile &&
      state.previewOrientationUsed === state.previewOrientation;

    if (needsLivePreviewForModal) {
      if (!previewMatchesNow) {
        await renderPreview();
      }
    } else if (isInitial || previewChanged) {
      await renderPreview();
    }

    // 10. Open / update target modal (block LLM/local-only modals in hosted mode)
    const effectiveModal =
      state.studio.hosted && ["annotator", "craft", "diff", "request", "bundle"].includes(parsed.modal)
        ? null
        : parsed.modal;
    if (effectiveModal === "build") {
      openBuildModal({ historyMode: null });
    } else if (effectiveModal === "diff") {
      if (parsed.diffCrafted) {
        await openChangeDiffForCrafted(parsed.diffCrafted, parsed.diffVer, { historyMode: null });
      } else if (parsed.req) {
        await openChangeDiffForRequest(parsed.req, parsed.diffIter, { historyMode: null });
      }
    } else if (effectiveModal === "bundle") {
      openBundleModal({ tab: parsed.bundleTab || "export", historyMode: null });
    } else if (effectiveModal === "request") {
      openPageChangeModal({ historyMode: null });
    } else if (effectiveModal === "craft") {
      openCraftModal({
        kind: parsed.craftKind,
        slot: parsed.craftSlot,
        cadence: parsed.craftCadence,
        refineSlug: parsed.craftSlug,
        historyMode: null,
      });
    } else if (effectiveModal === "annotator") {
      if (ANN.open && ANN.annPageType === state.selectedPage && ANN.annProfile === state.previewProfile) {
        setAnnTool(parsed.annTool, { syncUrl: false });
        setAnnColor(parsed.annColor, { syncUrl: false });
        if ($("#ann-grid")) $("#ann-grid").checked = Boolean(parsed.annGrid);
        annApplyZoom(parsed.annZoom, false, { syncUrl: false });
      } else if (state.previewLoaded && state.previewObjectUrl) {
        openAnnotator({
          tool: parsed.annTool,
          color: parsed.annColor,
          grid: parsed.annGrid,
          zoom: parsed.annZoom,
          historyMode: null,
        });
      }
    } else if (parsed.modal === "lightbox") {
      if (parsed.req && matchedReq) {
        const targetView = parsed.lightboxView || "before";
        if (LIGHTBOX.open && LIGHTBOX.reqId === matchedReq.id) {
          const idx = LIGHTBOX.items.findIndex((it) => it.view === targetView);
          LIGHTBOX.mode = parsed.lightboxZoomMode;
          LIGHTBOX.zoom = parsed.lightboxZoom;
          if (idx >= 0 && idx !== LIGHTBOX.activeIndex) {
            lightboxShowItem(idx, true, { syncUrl: false });
          } else {
            lightboxApplyZoom(parsed.lightboxZoom, parsed.lightboxZoomMode, false, { syncUrl: false });
          }
        } else {
          openRequestLightbox(matchedReq, targetView, {
            initialZoomMode: parsed.lightboxZoomMode,
            initialZoom: parsed.lightboxZoom,
            historyMode: null,
          });
        }
      } else if (!parsed.req && state.previewLoaded && state.previewObjectUrl) {
        if (LIGHTBOX.open && !LIGHTBOX.reqId) {
          lightboxApplyZoom(parsed.lightboxZoom, parsed.lightboxZoomMode, false, { syncUrl: false });
        } else {
          openLivePreviewLightbox({
            initialZoomMode: parsed.lightboxZoomMode,
            initialZoom: parsed.lightboxZoom,
            historyMode: null,
          });
        }
      }
    }

    // 11. Scroll focused card into view on deep links
    if (parsed.tab === "studio" && state.focusedReqId && !parsed.modal) {
      const card = document.querySelector(`[data-req-id="${CSS.escape(state.focusedReqId)}"]`);
      card?.scrollIntoView({ behavior: isInitial ? "auto" : "smooth", block: "center" });
    } else if (parsed.tab === "profiles" && state.focusedProfile && !parsed.modal) {
      const card = document.querySelector(`[data-profile-card="${CSS.escape(state.focusedProfile)}"]`);
      card?.scrollIntoView({ behavior: isInitial ? "auto" : "smooth", block: "center" });
    }
  } finally {
    state.applyingUrlDepth -= 1;
  }

  state.urlReady = true;
  syncUrlFromState("replace");
}

async function loadInitialState({ fromUrl = false } = {}) {
  const revAtFetch = state.editRev;
  const profRevs = { ...state.profileRev };
  const res = await fetch("/api/state");
  const data = await res.json();
  state.configNames = data.configNames || ["2027"];
  state.pageCatalog = data.pageCatalog;
  state.templateCatalog = data.templateCatalog || [];
  state.profileList = data.profileList || [];
  state.templateOverrides = data.templateOverrides || [];
  state.templateVersions = data.templateVersions || [];
  state.crafted = data.crafted || [];
  state.builds = data.builds;
  state.requests = data.requests;
  state.feedback = data.feedback;
  if (data.studio) {
    state.studio = { ...state.studio, ...data.studio };
    renderStudioMode();
  }
  if (state.studio.hosted) {
    state.builtinProfileList = data.profileList || [];
    const hostedCfgs = loadHostedConfigs(data.config);
    state.hostedConfigsMap = hostedCfgs.configsMap;
    state.configNames = hostedCfgs.configNames;
    state.activeConfig = hostedCfgs.activeConfig;
    state.config = structuredClone(hostedCfgs.configsMap[hostedCfgs.activeConfig]);
    state.dirty = false;
    $("#dirty-badge").classList.add("hidden");

    const hostedProfs = loadHostedProfiles(state.builtinProfileList);
    state.profileList = hostedProfs.profileList;
    state.profiles = hostedProfs.profilesMap;
    state.builds = await listHostedBuilds();

    renderConfigSwitcher();
    renderAllConfigEditors();
    renderDynamicProfileSelectors();
    renderAllProfilesTab();
    renderBuildsHistory();
    if (fromUrl) {
      const parsed = parseStudioUrl(window.location.pathname, window.location.search);
      await applyUrlState(parsed, { isInitial: true });
    } else {
      await renderPreview();
    }
    return;
  }
  if (!state.config || (!state.dirty && state.editRev === revAtFetch)) {
    state.activeConfig = data.activeConfig || "2027";
    state.config = data.config;
    state.dirty = false;
    $("#dirty-badge").classList.add("hidden");
    renderConfigSwitcher();
    renderAllConfigEditors();
  } else {
    renderConfigSwitcher();
  }
  for (const item of state.profileList) {
    const pname = item.name;
    if (!state.profiles[pname] || (!state.profileDirty[pname] && (state.profileRev[pname] || 0) === (profRevs[pname] || 0))) {
      state.profiles[pname] = item.profile;
      state.profileDirty[pname] = false;
    }
  }
  renderDynamicProfileSelectors();
  renderAllProfilesTab();
  renderTemplateVersions();
  renderCraftedStudioList();
  renderRequests();
  renderFeedback();
  renderBuildsHistory();
  if (fromUrl) {
    const parsed = parseStudioUrl(window.location.pathname, window.location.search);
    await applyUrlState(parsed, { isInitial: true });
  } else {
    await renderPreview();
  }
}

function wireEvents() {
  $$(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      setActiveTab(btn.dataset.tab, { historyMode: "push" });
    });
  });

  $$("[data-inline-view]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const pageId = btn.dataset.inlineView;
      const label = btn.dataset.inlineLabel || resolvePageLabel(pageId);
      if (pageId) selectPreviewPage(pageId, label);
    });
  });

  // Week start switcher (Mon / Sun)
  $$("#week-start-switch .seg").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.config.week_start = btn.dataset.weekStart;
      // Ensure preview shows a calendar page affected by week start
      if (!["year", "month-jan", "month-may", "week", "day-weekday", "day-weekend", "day-notes"].includes(state.selectedPage)) {
        selectPreviewPage("month-jan", "Month (January)", { immediate: false });
      }
      markDirty();
    });
  });

  $("#btn-refresh-preview").addEventListener("click", () => renderPreview());
  $("#opt-preview-device-ui")?.addEventListener("change", (e) => {
    state.previewDeviceUi = Boolean(e.target.checked);
    renderPreviewDeviceOverlay();
    syncUrlFromState("replace");
  });
  $("#opt-preview-landscape")?.addEventListener("change", (e) => {
    state.previewOrientation = e.target.checked ? "landscape" : "portrait";
    updatePortraitOnlyControls();
    renderPreview();
    syncUrlFromState("replace");
  });
  $("#btn-request-this-page").addEventListener("click", () => {
    openPageChangeModal({ historyMode: "push" });
  });

  $("#req-kind").addEventListener("change", (e) => {
    const isNew = e.target.value === "new_page";
    $("#req-target-wrap").classList.toggle("hidden", isNew);
    $("#req-new-slug-wrap").classList.toggle("hidden", !isNew);
    syncUrlFromState("replace");
  });
  $("#req-target").addEventListener("change", () => syncUrlFromState("replace"));
  $("#req-profile").addEventListener("change", () => syncUrlFromState("replace"));

  $("#opt-weekday-notes").addEventListener("change", (e) => {
    state.config.options.weekday_notes_page = e.target.checked;
    if (e.target.checked) {
      const styleObj = DAILY_NOTES_STYLES.find((s) => s.id === (state.config.options.weekday_notes_style || "dotted"));
      selectPreviewPage("day-notes", `Weekday Notes · ${styleObj ? styleObj.title : "Dotted"}`, { immediate: false });
    } else if (state.selectedPage === "day-notes") {
      selectPreviewPage("day-weekday", "Workday (Active Variant)", { immediate: false });
    }
    markDirty();
  });

  // Group 4: Unified Sections & Header Bar controls
  $("#sec-nav-overflow-label")?.addEventListener("change", (e) => {
    if (!state.config.sections_nav) state.config.sections_nav = { overflow_label: "...", others_toc_variant: "compact-24" };
    state.config.sections_nav.overflow_label = e.target.value.trim().slice(0, 6) || "...";
    e.target.value = state.config.sections_nav.overflow_label;
    renderSectionsBuilder();
    markDirty();
  });
  $("#sec-nav-others-toc")?.addEventListener("change", (e) => {
    if (!state.config.sections_nav) state.config.sections_nav = { overflow_label: "...", others_toc_variant: "compact-24" };
    state.config.sections_nav.others_toc_variant = e.target.value;
    selectPreviewPage("sections-others", "Others (<...>) TOC", { immediate: false });
    markDirty();
  });

  const addUnifiedSection = (title, copies, pages, opts = {}) => {
    if (!Array.isArray(state.config.sections)) state.config.sections = [];
    const existing = new Set(state.config.sections.map((s) => s.slug));
    const slug = makeUniqueSlug(title, existing, "sec");
    const safeCopies = Math.min(30, Math.max(1, parseInt(String(copies || "1"), 10)));
    state.config.sections.push({
      slug,
      title,
      short_label: opts.short_label || "",
      show_in_header: opts.show_in_header !== false,
      toc_variant: opts.toc_variant || "compact-24",
      enabled: true,
      copies: safeCopies,
      titles: opts.titles || [],
      pages,
    });
    selectPreviewPage(`sec-toc:${slug}`, `${title} · TOC`, { immediate: false });
    renderSectionsBuilder();
    renderSectionsTitlesEditor();
    renderGroupedSections();
    markDirty();
  };

  $("#btn-add-sec")?.addEventListener("click", () => {
    const title = $("#new-sec-title").value.trim();
    if (!title) return;
    const copies = $("#new-sec-copies")?.value || "5";
    $("#new-sec-title").value = "";
    addUnifiedSection(title, copies, [{ template: "paper-dotted", copies: 1 }]);
  });

  $$("[data-sec-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const kind = btn.dataset.secPreset;
      if (kind === "projects") {
        addUnifiedSection("Projects", 8, [
          { template: "project-overview", copies: 1 },
          { template: "paper-dotted", copies: 2 },
        ]);
      } else if (kind === "areas") {
        addUnifiedSection("Areas", 6, [
          { template: "area-overview", copies: 1 },
          { template: "paper-dotted", copies: 2 },
        ]);
      } else if (kind === "simple") {
        addUnifiedSection("Simple Notes", 10, [{ template: "paper-dotted", copies: 1 }]);
      } else if (kind === "sprint") {
        addUnifiedSection(
          "Project Sprint",
          4,
          [
            { template: "kanban", copies: 1 },
            { template: "paper-dotted", copies: 2 },
          ],
          { show_in_header: false, toc_variant: "notes-12" },
        );
      } else if (kind === "slidedeck") {
        addUnifiedSection(
          "Slide Deck",
          3,
          [
            { template: "paper-lined", copies: 1 },
            { template: "paper-storybook-dotted", copies: 4 },
          ],
          { show_in_header: false, toc_variant: "notes-12" },
        );
      }
    });
  });

  const syncTemplates = () => {
    const sched = state.config.templates?.day_weekday?.left?.find((b) => b.type === "schedule");
    const top3 = state.config.templates?.day_weekday?.right?.find((b) => b.type === "top_priorities");
    const dayTasks = state.config.templates?.day_weekday?.right?.find((b) => b.type === "task_list");
    const weTasks = state.config.templates?.day_weekend?.top?.find((b) => b.type === "task_list");
    const habits = state.config.templates?.week?.blocks?.find((b) => b.type === "habit_tracker");
    const mGoals = state.config.templates?.month?.blocks?.find((b) => b.type === "month_goals");
    if (sched) {
      sched.start_hour = parseInt($("#tmpl-sched-start").value || "7", 10);
      sched.end_hour = parseInt($("#tmpl-sched-end").value || "24", 10);
      sched.half_hour_ticks = $("#tmpl-half-hour").checked;
    }
    if (top3) top3.count = parseInt($("#tmpl-top-count").value || "3", 10);
    if (dayTasks) dayTasks.count = parseInt($("#tmpl-day-tasks").value || "7", 10);
    if (weTasks) weTasks.count = parseInt($("#tmpl-we-tasks").value || "5", 10);
    if (habits) habits.rows = parseInt($("#tmpl-habit-rows").value || "4", 10);
    if (mGoals) mGoals.lines = parseInt($("#tmpl-month-goals").value || "4", 10);
    markDirty();
  };
  ["#tmpl-sched-start", "#tmpl-sched-end", "#tmpl-half-hour", "#tmpl-top-count", "#tmpl-day-tasks", "#tmpl-we-tasks", "#tmpl-habit-rows", "#tmpl-month-goals"].forEach(
    (s) => $(s).addEventListener("change", syncTemplates),
  );

  $("#btn-add-wh").addEventListener("click", () => {
    const start = $("#new-wh-start").value.trim();
    const end = $("#new-wh-end").value.trim();
    const hhmmRe = /^(?:([01]\d|2[0-3]):([0-5]\d)|24:00)$/;
    if (!hhmmRe.test(start) || !hhmmRe.test(end)) {
      showToast("Enter valid HH:MM times (e.g. 08:00 and 18:30 or 24:00)", true);
      return;
    }
    const sched = state.config.templates?.day_weekday?.left?.find((b) => b.type === "schedule");
    if (!sched) return;
    if (!Array.isArray(sched.working_hours)) sched.working_hours = [];
    sched.working_hours.push({ start, end });
    $("#new-wh-start").value = "";
    $("#new-wh-end").value = "";
    renderWorkingHoursEditor();
    markDirty();
  });

  const syncHolidayRegions = () => {
    const out = [];
    if ($("#hol-de-nrw").checked) out.push("DE-NRW");
    if ($("#hol-us").checked) out.push("US");
    state.config.options.holiday_regions = out;
    markDirty();
  };
  $("#hol-de-nrw").addEventListener("change", syncHolidayRegions);
  $("#hol-us").addEventListener("change", syncHolidayRegions);

  $("#btn-add-fixed").addEventListener("click", () => {
    const date = $("#new-fixed-date").value;
    const name = $("#new-fixed-name").value.trim();
    if (!date || !name) return;
    state.config.fixed_dates.push({ date, name, short: name.slice(0, 14) });
    $("#new-fixed-name").value = "";
    renderFixedDates();
    markDirty();
  });

  // Named config switcher & creation (M1)
  $("#config-switcher").addEventListener("change", async (e) => {
    const targetName = e.target.value;
    const ok = await switchConfigByName(targetName, { historyMode: "push" });
    if (ok) showToast(`Switched to ${state.activeConfig}.yaml`);
  });

  $("#btn-new-config").addEventListener("click", async () => {
    if (state.dirty && !window.confirm(`You have unsaved edits in '${state.activeConfig}.yaml'. Create a new config from the last saved version and discard unsaved edits?`)) {
      return;
    }
    const raw = window.prompt("New configuration name (e.g. work-2027):", "");
    if (!raw || !raw.trim()) return;
    if (state.studio.hosted) {
      const newName = slugify(raw.trim());
      if (state.configNames.includes(newName)) {
        showToast(`Config '${newName}' already exists`, true);
        return;
      }
      const base = state.hostedConfigsMap[state.activeConfig] || state.config;
      const names = saveHostedConfig(newName, base);
      state.hostedConfigsMap[newName] = structuredClone(base);
      state.configNames = names;
      state.activeConfig = newName;
      state.config = structuredClone(base);
      state.dirty = false;
      state.editRev += 1;
      $("#dirty-badge").classList.add("hidden");
      clearConfigLocalState();
      renderConfigSwitcher();
      renderAllConfigEditors();
      syncUrlFromState("push");
      renderPreview();
      showToast(`Created ${newName}.yaml in browser storage`);
      return;
    }
    const res = await fetch("/api/configs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: raw.trim(), fromConfig: state.activeConfig }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Could not create config", true);
      return;
    }
    state.activeConfig = data.activeConfig;
    state.configNames = data.configNames;
    state.config = data.config;
    state.dirty = false;
    state.editRev += 1;
    $("#dirty-badge").classList.add("hidden");
    clearConfigLocalState();
    renderConfigSwitcher();
    renderAllConfigEditors();
    syncUrlFromState("push");
    renderPreview();
    showToast(`Created ${data.activeConfig}.yaml`);
  });

  // Create custom device profile (M1)
  $("#btn-create-profile").addEventListener("click", async () => {
    const slug = $("#new-prof-slug").value.trim();
    const device = $("#new-prof-device").value.trim();
    const fromProfile = $("#new-prof-from").value;
    if (!slug) {
      showToast("Enter a profile slug (e.g. kindle-scribe)", true);
      return;
    }
    if (state.studio.hosted) {
      const cleanSlug = slugify(slug);
      if (state.profileList.some((p) => p.name === cleanSlug)) {
        showToast(`Profile '${cleanSlug}' already exists`, true);
        return;
      }
      const base = state.profiles[fromProfile] || state.profileList[0]?.profile;
      if (!base) return;
      const cloned = structuredClone(base);
      cloned.name = cleanSlug;
      cloned.device = device || cleanSlug;
      saveHostedProfile(cleanSlug, cloned);
      const reloaded = loadHostedProfiles(state.builtinProfileList);
      state.profileList = reloaded.profileList;
      state.profiles = reloaded.profilesMap;
      $("#new-prof-slug").value = "";
      $("#new-prof-device").value = "";
      renderDynamicProfileSelectors();
      renderAllProfilesTab();
      showToast(`Created profile '${cleanSlug}' in browser storage`);
      return;
    }
    const res = await fetch("/api/profiles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: slug, device: device || slug, fromProfile }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast((data.errors && data.errors.join("; ")) || data.error || "Could not create profile", true);
      return;
    }
    $("#new-prof-slug").value = "";
    $("#new-prof-device").value = "";
    state.profileList = data.profileList || [];
    for (const item of state.profileList) {
      if (!state.profileDirty[item.name]) state.profiles[item.name] = item.profile;
    }
    renderDynamicProfileSelectors();
    renderAllProfilesTab();
    showToast(`Created profile '${data.profile.name}'`);
  });

  $("#btn-save-config").addEventListener("click", () => saveConfig());

  $("#btn-save-llm-cfg").addEventListener("click", async () => {
    const payload = {
      mode: $("#llm-cfg-mode").value,
      model: $("#llm-cfg-model").value.trim(),
      thinking: $("#llm-cfg-thinking").value,
      gatewayUrl: $("#llm-cfg-gateway").value.trim(),
      apiKeyEnv: $("#llm-cfg-key-env").value.trim() || "OPENAI_API_KEY",
      timeoutMs: Math.round(Number($("#llm-cfg-timeout").value || "300") * 1000),
    };
    const res = await fetch("/api/llm-config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast((data.errors && data.errors.join("; ")) || data.error || "Could not save LLM config", true);
      return;
    }
    state.studio.llmConfig = data.llmConfig;
    state.studio.apiKeyPresent = !!data.apiKeyPresent;
    renderStudioMode();
    showToast(`LLM runner saved (${data.llmConfig.mode})`);
  });

  $("#btn-run-all-llm").addEventListener("click", async () => {
    if (!state.studio.llmEnabled || state.llmRunActive) return;
    const queue = getPendingRequests();
    if (queue.length === 0) {
      showToast("No pending requests to run");
      return;
    }
    state.llmRunActive = true;
    state.batchCancelled = false;
    renderRequests();

    const logEl = $("#llm-live-log");
    logEl.textContent = "";
    let okCount = 0;
    let failCount = 0;

    try {
      for (let i = 0; i < queue.length; i++) {
        if (state.batchCancelled || !state.studio.llmEnabled) break;
        const item = queue[i];
        logEl.textContent += `\n=== [${i + 1}/${queue.length}] ${item.title} (${item.targetPage}) ===\n`;
        logEl.scrollTop = logEl.scrollHeight;
        const result = await runSingleRequestAndAwait(item.id, "", {
          prefixLabel: `Queue ${i + 1}/${queue.length}: ${item.title}`,
          appendLog: true,
          onCancelRequested: () => {
            state.batchCancelled = true;
          },
        });
        if (result.status === "cancelled" || state.batchCancelled) {
          state.batchCancelled = true;
          break;
        }
        if (result.ok) okCount += 1;
        else {
          failCount += 1;
          if (result.error) {
            logEl.textContent += `ERROR (${item.title}): ${result.error}\n`;
            logEl.scrollTop = logEl.scrollHeight;
          }
        }
        await refreshRequests();
      }
      if (state.batchCancelled) {
        showToast(`Queue cancelled (${okCount} succeeded, ${failCount} failed)`, true);
      } else if (failCount > 0) {
        showToast(`Queue done: ${okCount} succeeded, ${failCount} failed`, true);
      } else {
        showToast(`All ${okCount} pending request(s) completed!`);
      }
    } finally {
      state.llmRunActive = false;
      state.batchCancelled = false;
      await refreshRequests();
      if (!state.dirty) await loadInitialState();
      else renderPreview();
    }
  });

  $("#form-new-request").addEventListener("submit", async (e) => {
    e.preventDefault();
    const kind = $("#req-kind").value;
    const targetPage = kind === "new_page" ? slugify($("#req-new-slug").value || $("#req-title").value) : $("#req-target").value;
    const res = await fetch("/api/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind,
        targetPage,
        profile: $("#req-profile").value,
        title: $("#req-title").value.trim(),
        prompt: $("#req-prompt").value.trim(),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Could not create request", true);
      return;
    }
    $("#req-title").value = "";
    $("#req-prompt").value = "";
    $("#req-new-slug").value = "";
    showToast(
      data.llmEnabled
        ? "Request created — click Run LLM Loop to iterate"
        : `Saved to ${data.request.savedPath}`,
    );
    await refreshRequests();
  });

  $("#form-feedback").addEventListener("submit", async (e) => {
    e.preventDefault();
    const res = await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category: $("#fb-category").value,
        device: $("#fb-device").value,
        priority: $("#fb-priority").value,
        pageRef: $("#fb-page").value.trim(),
        title: $("#fb-title").value.trim(),
        details: $("#fb-details").value.trim(),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Could not save feedback", true);
      return;
    }
    $("#fb-title").value = "";
    $("#fb-details").value = "";
    $("#fb-page").value = "";
    showToast("Feedback logged");
    await refreshFeedback();
  });
  $("#fb-filter").addEventListener("change", () => {
    renderFeedback();
    syncUrlFromState("push");
  });

  $("#btn-open-build").addEventListener("click", () => openBuildModal({ historyMode: "push" }));
  $("#btn-close-build").addEventListener("click", () => closeBuildModal({ historyMode: "push" }));
  $("#build-backdrop").addEventListener("click", () => closeBuildModal({ historyMode: "push" }));
  $("#build-orientation")?.addEventListener("change", (e) => {
    state.buildOrientation = e.target.value || "both";
    updateBuildEstimate();
    syncUrlFromState("replace");
  });
  $("#build-mode").addEventListener("change", (e) => {
    state.buildMode = e.target.value;
    updateBuildEstimate();
    if (state.buildModalOpen) syncUrlFromState("replace");
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.diffModalOpen && !ANN.open && !LIGHTBOX.open) {
      closeChangeDiffModal({ historyMode: "push" });
    } else if (e.key === "Escape" && state.pageChangeModalOpen && !ANN.open && !LIGHTBOX.open) {
      closePageChangeModal({ historyMode: "push" });
    } else if (e.key === "Escape" && state.bundleModalOpen && !ANN.open && !LIGHTBOX.open) {
      closeBundleModal({ historyMode: "push" });
    } else if (e.key === "Escape" && state.craftModalOpen && !ANN.open && !LIGHTBOX.open) {
      closeCraftModal({ historyMode: "push" });
    } else if (e.key === "Escape" && state.buildModalOpen && !ANN.open && !LIGHTBOX.open) {
      closeBuildModal({ historyMode: "push" });
    }
  });
  window.addEventListener("popstate", () => {
    if (!state.urlReady) return;
    const parsed = parseStudioUrl(window.location.pathname, window.location.search);
    applyUrlState(parsed, { isInitial: false }).catch((err) => showToast(`Navigation failed: ${err}`, true));
  });

  $("#btn-tpl-all").addEventListener("click", () => {
    state.config.options.enabled_templates = (state.templateCatalog || []).map((t) => t.slug);
    selectPreviewPage("templates-index", "Templates Index", { immediate: false });
    renderGroupedSections();
    markDirty();
  });
  $("#btn-tpl-none").addEventListener("click", () => {
    state.config.options.enabled_templates = [];
    renderGroupedSections();
    markDirty();
  });
  $("#tpl-preview-bare").addEventListener("change", (e) => {
    state.tplPreviewBare = e.target.checked;
    if (state.selectedPage.startsWith("tpl:") || state.selectedPage.startsWith("tpl-bare:")) {
      const slug = state.selectedPage.replace(/^tpl(-bare)?:/, "");
      const meta = (state.templateCatalog || []).find((t) => t.slug === slug);
      selectPreviewPage(
        `${state.tplPreviewBare ? "tpl-bare:" : "tpl:"}${slug}`,
        `${meta ? meta.title : slug}${state.tplPreviewBare ? " (No Header)" : ""}`,
        { historyMode: "push" },
      );
    } else {
      syncUrlFromState("push");
    }
    renderGroupedSections();
  });

  $("#btn-delete-older-builds").addEventListener("click", async () => {
    if (state.builds.length <= 1) return;
    if (!window.confirm(`Delete ${state.builds.length - 1} older build(s) and keep only the newest build?`)) return;
    if (state.studio.hosted) {
      const count = await deleteOlderHostedBuilds(1);
      showToast(`Deleted ${count} older build(s) from browser history`);
      await refreshBuilds();
      return;
    }
    const res = await fetch("/api/builds?keep=1", { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) showToast(data.error || "Could not delete older builds", true);
    else {
      showToast(`Deleted ${data.deletedCount} older build(s)`);
      await refreshBuilds();
    }
  });

  $("#btn-delete-all-builds").addEventListener("click", async () => {
    if (state.builds.length === 0) return;
    if (!window.confirm(`Delete all ${state.builds.length} build(s) and their generated PDFs?`)) return;
    if (state.studio.hosted) {
      const count = await deleteAllHostedBuilds();
      showToast(`Deleted ${count} build(s) from browser history`);
      await refreshBuilds();
      return;
    }
    const res = await fetch("/api/builds", { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) showToast(data.error || "Could not delete builds", true);
    else {
      showToast(`Deleted ${data.deletedCount} build(s)`);
      await refreshBuilds();
    }
  });

  $("#btn-run-build").addEventListener("click", async () => {
    const profiles = Array.from(document.querySelectorAll("input[data-build-prof]:checked")).map((el) => el.dataset.buildProf);
    if (profiles.length === 0) {
      showToast("Select at least one device profile", true);
      return;
    }
    const mode = $("#build-mode").value;
    const btn = $("#btn-run-build");
    const status = $("#build-status");
    const queueBanner = $("#build-queue-banner");
    btn.disabled = true;
    btn.textContent = "Building PDFs...";
    status.classList.add("hidden");
    queueBanner?.classList.add("hidden");

    try {
      const reqBody = { mode, profiles, config: state.config };
      if (mode === "templates" || mode === "templates-all" || mode === "all") {
        reqBody.orientation = $("#build-orientation")?.value || state.buildOrientation || "both";
      }
      if (state.studio.hosted) {
        const profilesData = {};
        for (const pn of profiles) {
          const meta = (state.profileList || []).find((p) => p.name === pn);
          if (meta && meta.source !== "builtin" && state.profiles[pn]) {
            profilesData[pn] = state.profiles[pn];
          }
        }
        if (Object.keys(profilesData).length > 0) reqBody.profilesData = profilesData;
      }

      const res = await fetch("/api/build/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reqBody),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Build failed");

      if (data.queue && data.queue.position > 0 && queueBanner) {
        queueBanner.textContent = `Waitlist: Position #${data.queue.position} of ${data.queue.queueLength} · ${data.queue.activeWorkers}/${data.queue.maxWorkers} workers active · Est. ~${data.queue.estimatedWaitSec}s`;
        queueBanner.classList.remove("hidden");
      }

      streamRunEvents(
        data.runId,
        {
          panel: $("#build-live-panel"),
          stageEl: $("#build-live-stage"),
          timerEl: $("#build-live-timer"),
          pctEl: $("#build-live-pct"),
          barEl: $("#build-live-bar"),
          logEl: $("#build-live-log"),
          cancelBtn: $("#btn-cancel-build"),
          queueBannerEl: queueBanner,
        },
        async (err, payload) => {
          btn.disabled = false;
          updateBuildEstimate();
          if (err) {
            status.className = "build-status error";
            status.textContent = String(err.message || err);
            return;
          }
          const b = payload?.build;
          if (b) {
            if (state.studio.hosted) {
              await saveHostedBuild(b);
              // Cache primary PDF/ZIP blobs in browser IndexedDB in the background so history survives server TTL
              void Promise.all(
                (b.artifacts || [])
                  .filter((a) => a.kind === "pdf" || a.kind === "zip")
                  .map(async (a) => {
                    const r = await fetch(a.url).catch(() => null);
                    if (r?.ok) await saveHostedArtifactBlob(b.id, a.filename, await r.blob());
                  }),
              );
            }
            status.className = "build-status";
            status.textContent = `Build ${b.id} complete: ${b.pageCount} pages in ${(b.durationMs / 1000).toFixed(1)}s (parity OK).`;
          }
          showToast("PDFs ready for download!");
          await refreshBuilds();
        },
        { token: data.token || null },
      );
    } catch (err) {
      btn.disabled = false;
      btn.textContent = "Create PDFs";
      queueBanner?.classList.add("hidden");
      status.className = "build-status error";
      status.textContent = String(err.message || err);
    }
  });
}

wireAnnotator();
wireLightbox();
wireCraftModal();
wireDiffModal();
wireBundleModal();
wirePageChangeModal();
wireEvents();
loadInitialState({ fromUrl: true })
  .then(() => fetchLlmModelsIfEnabled())
  .catch((err) => showToast(`Failed to load studio: ${err}`, true));
