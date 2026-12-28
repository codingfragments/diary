// Pure URL state codec for Diary 2027 Studio deep navigation.
// Shared by the browser frontend (web/public/app.js) and Bun unit tests (web/server.test.ts).

export const STUDIO_TABS = ["pages", "content", "profiles", "studio", "feedback"];
export const DEFAULT_TAB = "pages";
export const DEFAULT_PAGE = "day-weekday";
export const DEFAULT_PROFILE = "rmpro";
export const DEFAULT_CONFIG = "2027";
export const DEFAULT_BUILD_MODE = "full";
export const DEFAULT_FB_STATUS = "all";
export const DEFAULT_REQ_KIND = "change";
export const DEFAULT_ANN_TOOL = "box";
export const DEFAULT_ANN_COLOR = "#d0021b";

export const VALID_MODALS = new Set(["build", "annotator", "lightbox", "craft", "diff", "bundle", "request"]);
export const VALID_BUNDLE_TABS = new Set(["export", "import"]);
export const VALID_CRAFT_KINDS = new Set(["alternative", "page"]);
export const VALID_CRAFT_SLOTS = new Set(["week", "month", "notes", "workday", "weekend", "toc"]);
export const VALID_CRAFT_CADENCES = new Set(["template", "diary", "yearly", "quarterly", "monthly", "weekly"]);
export const VALID_BUILD_MODES = new Set(["all", "full", "sampler", "templates", "templates-all"]);
export const VALID_FB_STATUSES = new Set(["all", "open", "resolved"]);
export const VALID_REQ_KINDS = new Set(["change", "new_page"]);
export const VALID_ANN_TOOLS = new Set(["box", "arrow", "freehand", "pin"]);
export const VALID_LIGHTBOX_VIEWS = new Set(["before", "after"]);

export const ANN_COLOR_TO_TOKEN = {
  "#d0021b": "red",
  "#1259d6": "blue",
  "#0f8a3d": "green",
};

export const ANN_TOKEN_TO_COLOR = {
  red: "#d0021b",
  blue: "#1259d6",
  green: "#0f8a3d",
  "#d0021b": "#d0021b",
  "#1259d6": "#1259d6",
  "#0f8a3d": "#0f8a3d",
};

const SAFE_TOKEN_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,80}$/;

function sanitizeToken(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || !SAFE_TOKEN_RE.test(trimmed)) return null;
  return trimmed;
}

export function clampZoom(raw, min, max, fallback = 1) {
  const n = typeof raw === "number" ? raw : Number.parseFloat(String(raw ?? ""));
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.min(max, Math.max(min, n));
  return Math.round(clamped * 100) / 100;
}

export function formatZoomParam(z) {
  const rounded = Math.round(z * 100) / 100;
  return String(Number(rounded.toFixed(2)));
}

export function parseTabFromPath(pathname) {
  const clean = String(pathname || "/")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "")
    .split("/")[0]
    .toLowerCase();
  if (STUDIO_TABS.includes(clean)) return clean;
  return DEFAULT_TAB;
}

export function parseStudioUrl(pathname, search = "") {
  const tab = parseTabFromPath(pathname);
  const qs = search instanceof URLSearchParams ? search : new URLSearchParams(String(search || ""));

  const config = sanitizeToken(qs.get("config"));
  const page = sanitizeToken(qs.get("page"));
  const profile = sanitizeToken(qs.get("profile"));
  const bareParam = qs.get("bare");
  const bare = bareParam === "1" || bareParam === "true" || Boolean(page && page.startsWith("tpl-bare:"));
  const devUiParam = qs.get("deviceUi");
  const deviceUi = devUiParam === "1" || devUiParam === "true";
  const orientationParam = qs.get("orientation");
  const orientation = orientationParam === "landscape" ? "landscape" : "portrait";

  const focusProfile = sanitizeToken(qs.get("focus"));

  const rawReqKind = qs.get("reqKind");
  const reqKind = rawReqKind && VALID_REQ_KINDS.has(rawReqKind) ? rawReqKind : DEFAULT_REQ_KIND;
  const reqTarget = sanitizeToken(qs.get("reqTarget"));
  const reqProfile = sanitizeToken(qs.get("reqProfile"));
  const req = sanitizeToken(qs.get("req"));

  const rawStatus = qs.get("status");
  const fbStatus = rawStatus && VALID_FB_STATUSES.has(rawStatus) ? rawStatus : DEFAULT_FB_STATUS;

  const rawModal = qs.get("modal");
  const modal = rawModal && VALID_MODALS.has(rawModal) ? rawModal : null;

  const rawBuildMode = qs.get("buildMode");
  const buildMode = rawBuildMode && VALID_BUILD_MODES.has(rawBuildMode) ? rawBuildMode : DEFAULT_BUILD_MODE;
  const rawBuildOrientation = qs.get("buildOrientation");
  const buildOrientation =
    rawBuildOrientation === "portrait" || rawBuildOrientation === "landscape" || rawBuildOrientation === "both"
      ? rawBuildOrientation
      : "both";

  let buildProfiles = null;
  if (qs.has("buildProfiles")) {
    const rawBp = (qs.get("buildProfiles") || "").trim();
    if (rawBp === "none" || rawBp === "") {
      buildProfiles = [];
    } else {
      const seen = new Set();
      const parsed = [];
      for (const part of rawBp.split(",")) {
        const tok = sanitizeToken(part);
        if (tok && !seen.has(tok)) {
          seen.add(tok);
          parsed.push(tok);
        }
      }
      buildProfiles = parsed;
    }
  }

  const rawTool = qs.get("tool");
  const annTool = rawTool && VALID_ANN_TOOLS.has(rawTool) ? rawTool : DEFAULT_ANN_TOOL;

  const rawColor = (qs.get("color") || "").trim().toLowerCase();
  const annColor = ANN_TOKEN_TO_COLOR[rawColor] || DEFAULT_ANN_COLOR;

  const gridParam = qs.get("grid");
  const annGrid = gridParam === "1" || gridParam === "true";
  const annZoom = modal === "annotator" ? clampZoom(qs.get("zoom"), 0.5, 4.0, 1) : 1;

  const rawView = qs.get("view");
  const lightboxView = rawView && VALID_LIGHTBOX_VIEWS.has(rawView) ? rawView : null;

  let lightboxZoomMode = "fit";
  let lightboxZoom = 1;
  if (modal === "lightbox" && qs.has("zoom")) {
    const rawZoom = (qs.get("zoom") || "").trim().toLowerCase();
    if (rawZoom === "1:1" || rawZoom === "native") {
      lightboxZoomMode = "native";
      lightboxZoom = 1;
    } else if (rawZoom === "fit" || rawZoom === "") {
      lightboxZoomMode = "fit";
      lightboxZoom = 1;
    } else {
      const parsedZoom = Number.parseFloat(rawZoom);
      if (Number.isFinite(parsedZoom)) {
        lightboxZoomMode = "custom";
        lightboxZoom = clampZoom(parsedZoom, 0.5, 5.0, 1);
      }
    }
  }

  const rawCraftKind = qs.get("craftKind");
  const craftKind = rawCraftKind && VALID_CRAFT_KINDS.has(rawCraftKind) ? rawCraftKind : "alternative";
  const rawCraftSlot = qs.get("craftSlot");
  const craftSlot = rawCraftSlot && VALID_CRAFT_SLOTS.has(rawCraftSlot) ? rawCraftSlot : "week";
  const rawCraftCadence = qs.get("craftCadence");
  const craftCadence = rawCraftCadence && VALID_CRAFT_CADENCES.has(rawCraftCadence) ? rawCraftCadence : "template";
  const craftSlug = sanitizeToken(qs.get("craftSlug"));
  const diffCrafted = sanitizeToken(qs.get("crafted"));
  const rawIter = Number.parseInt(qs.get("iter") || "", 10);
  const diffIter = Number.isInteger(rawIter) && rawIter >= 1 ? rawIter : null;
  const rawVer = Number.parseInt(qs.get("ver") || "", 10);
  const diffVer = Number.isInteger(rawVer) && rawVer >= 1 ? rawVer : null;
  const rawBundleTab = qs.get("bundleTab");
  const bundleTab = rawBundleTab && VALID_BUNDLE_TABS.has(rawBundleTab) ? rawBundleTab : "export";

  return {
    tab,
    config,
    page,
    profile,
    bare,
    deviceUi,
    orientation,
    focusProfile,
    reqKind,
    reqTarget,
    reqProfile,
    req,
    fbStatus,
    modal,
    buildMode,
    buildOrientation,
    buildProfiles,
    annTool,
    annColor,
    annGrid,
    annZoom,
    lightboxView,
    lightboxZoomMode,
    lightboxZoom,
    craftKind,
    craftSlot,
    craftCadence,
    craftSlug,
    diffCrafted,
    diffIter,
    diffVer,
    bundleTab,
  };
}

function sameProfileSelection(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((x) => setA.has(x));
}

export function buildStudioUrl(ui, opts = {}) {
  const tab = STUDIO_TABS.includes(ui.tab) ? ui.tab : DEFAULT_TAB;
  const defaultProfile = opts.defaultProfile || DEFAULT_PROFILE;
  const defaultPage = opts.defaultPage || DEFAULT_PAGE;
  const defaultReqTarget = opts.defaultReqTarget || null;
  const defaultBuildProfiles = opts.defaultBuildProfiles || ["manta", "rmpro"];
  const multiConfig = Boolean(opts.multiConfig);

  const modal = ui.modal && VALID_MODALS.has(ui.modal) ? ui.modal : null;
  const qs = new URLSearchParams();

  // 1. Global active configuration
  if (ui.config && (multiConfig || ui.config !== DEFAULT_CONFIG)) {
    qs.set("config", ui.config);
  }

  // 2. Preview page / profile / bare (when on Pages tab, or annotator/request/live-preview lightbox is open)
  const needsPreviewParams =
    tab === "pages" ||
    modal === "annotator" ||
    modal === "request" ||
    (modal === "lightbox" && !ui.lightboxReq);

  if (needsPreviewParams) {
    if (ui.page && ui.page !== defaultPage) {
      qs.set("page", ui.page);
    }
    if (ui.profile && ui.profile !== defaultProfile) {
      qs.set("profile", ui.profile);
    }
    if (ui.bare) {
      qs.set("bare", "1");
    }
    if (ui.deviceUi) {
      qs.set("deviceUi", "1");
    }
    if (ui.orientation === "landscape") {
      qs.set("orientation", "landscape");
    }
  }

  // 3. Tab-specific UI state
  if (tab === "profiles") {
    if (ui.focusProfile) {
      qs.set("focus", ui.focusProfile);
    }
  } else if (tab === "studio") {
    if (ui.reqKind && ui.reqKind !== DEFAULT_REQ_KIND && VALID_REQ_KINDS.has(ui.reqKind)) {
      qs.set("reqKind", ui.reqKind);
    }
    if (ui.reqKind !== "new_page" && ui.reqTarget && ui.reqTarget !== defaultReqTarget) {
      qs.set("reqTarget", ui.reqTarget);
    }
    if (ui.reqProfile && ui.reqProfile !== defaultProfile) {
      qs.set("reqProfile", ui.reqProfile);
    }
    // Single unified `req` param (lightboxReq / diffReq takes precedence if open on a request)
    const activeReq =
      modal === "lightbox" && ui.lightboxReq
        ? ui.lightboxReq
        : modal === "diff" && ui.diffReq
          ? ui.diffReq
          : ui.req;
    if (activeReq) {
      qs.set("req", activeReq);
    }
  } else if (tab === "feedback") {
    if (ui.fbStatus && ui.fbStatus !== DEFAULT_FB_STATUS && VALID_FB_STATUSES.has(ui.fbStatus)) {
      qs.set("status", ui.fbStatus);
    }
  }

  // 4. Active modal + modal-specific controls
  if (modal) {
    qs.set("modal", modal);
    if (modal === "build") {
      if (ui.buildMode && ui.buildMode !== DEFAULT_BUILD_MODE && VALID_BUILD_MODES.has(ui.buildMode)) {
        qs.set("buildMode", ui.buildMode);
      }
      if (ui.buildOrientation && ui.buildOrientation !== "both") {
        qs.set("buildOrientation", ui.buildOrientation);
      }
      if (Array.isArray(ui.buildProfiles) && !sameProfileSelection(ui.buildProfiles, defaultBuildProfiles)) {
        qs.set("buildProfiles", ui.buildProfiles.length > 0 ? ui.buildProfiles.join(",") : "none");
      }
    } else if (modal === "annotator") {
      if (ui.annTool && ui.annTool !== DEFAULT_ANN_TOOL && VALID_ANN_TOOLS.has(ui.annTool)) {
        qs.set("tool", ui.annTool);
      }
      const colorTok = ANN_COLOR_TO_TOKEN[(ui.annColor || "").toLowerCase()];
      if (colorTok && ui.annColor.toLowerCase() !== DEFAULT_ANN_COLOR) {
        qs.set("color", colorTok);
      }
      if (ui.annGrid) {
        qs.set("grid", "1");
      }
      const z = clampZoom(ui.annZoom, 0.5, 4.0, 1);
      if (Math.abs(z - 1) > 0.005) {
        qs.set("zoom", formatZoomParam(z));
      }
    } else if (modal === "lightbox") {
      if (ui.lightboxReq && tab !== "studio") {
        qs.set("req", ui.lightboxReq);
      }
      if (ui.lightboxReq && ui.lightboxView && VALID_LIGHTBOX_VIEWS.has(ui.lightboxView)) {
        qs.set("view", ui.lightboxView);
      }
      if (ui.lightboxZoomMode === "native") {
        qs.set("zoom", "1:1");
      } else if (ui.lightboxZoomMode === "custom") {
        const z = clampZoom(ui.lightboxZoom, 0.5, 5.0, 1);
        qs.set("zoom", formatZoomParam(z));
      }
    } else if (modal === "craft") {
      if (ui.craftSlug) {
        qs.set("craftSlug", ui.craftSlug);
      } else {
        if (ui.craftKind && VALID_CRAFT_KINDS.has(ui.craftKind)) {
          qs.set("craftKind", ui.craftKind);
        }
        if (ui.craftKind === "page") {
          if (ui.craftCadence && VALID_CRAFT_CADENCES.has(ui.craftCadence)) {
            qs.set("craftCadence", ui.craftCadence);
          }
        } else if (ui.craftSlot && VALID_CRAFT_SLOTS.has(ui.craftSlot)) {
          qs.set("craftSlot", ui.craftSlot);
        }
      }
    } else if (modal === "diff") {
      if (ui.diffCrafted) {
        qs.set("crafted", ui.diffCrafted);
        if (ui.diffVer && ui.diffVer >= 1) qs.set("ver", String(ui.diffVer));
      } else if (ui.diffReq) {
        if (tab !== "studio") qs.set("req", ui.diffReq);
        if (ui.diffIter && ui.diffIter >= 1) qs.set("iter", String(ui.diffIter));
      }
    } else if (modal === "bundle") {
      if (ui.bundleTab && ui.bundleTab !== "export" && VALID_BUNDLE_TABS.has(ui.bundleTab)) {
        qs.set("bundleTab", ui.bundleTab);
      }
    }
  }

  const query = qs.toString();
  return query ? `/${tab}?${query}` : `/${tab}`;
}
