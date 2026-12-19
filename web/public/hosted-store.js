// Browser-only persistence layer for Hosted Mode (Chrome localStorage + IndexedDB).
// Keeps all user configs, custom device profiles, and PDF build/download history strictly
// inside the visitor's browser with zero server-side user storage.

const LS_CONFIGS_KEY = "cf-diary:hosted:v1:configs";
const LS_ACTIVE_CFG_KEY = "cf-diary:hosted:v1:activeConfig";
const LS_PROFILES_KEY = "cf-diary:hosted:v1:profiles";

const IDB_NAME = "cf-diary-hosted-v1";
const IDB_VERSION = 1;
const STORE_BUILDS = "builds";
const STORE_BLOBS = "blobs";

function safeJsonParse(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

// ---------- NAMED CONFIGS (localStorage) ----------

export function loadHostedConfigs(builtinDefaultConfig) {
  let map = safeJsonParse(window.localStorage.getItem(LS_CONFIGS_KEY), null);
  if (!map || typeof map !== "object" || Object.keys(map).length === 0) {
    map = { "2027": structuredClone(builtinDefaultConfig) };
    try {
      window.localStorage.setItem(LS_CONFIGS_KEY, JSON.stringify(map));
    } catch {
      // ignore quota errors
    }
  }
  const names = Object.keys(map).sort();
  let active = window.localStorage.getItem(LS_ACTIVE_CFG_KEY) || names[0] || "2027";
  if (!map[active]) active = names[0] || "2027";
  return { activeConfig: active, configNames: names, configsMap: map };
}

export function saveHostedConfig(name, cfg) {
  const map = safeJsonParse(window.localStorage.getItem(LS_CONFIGS_KEY), {}) || {};
  map[name] = structuredClone(cfg);
  window.localStorage.setItem(LS_CONFIGS_KEY, JSON.stringify(map));
  window.localStorage.setItem(LS_ACTIVE_CFG_KEY, name);
  return Object.keys(map).sort();
}

export function setHostedActiveConfig(name) {
  window.localStorage.setItem(LS_ACTIVE_CFG_KEY, name);
}

// ---------- DEVICE PROFILES (localStorage) ----------

export function loadHostedProfiles(builtinProfileList) {
  const saved = safeJsonParse(window.localStorage.getItem(LS_PROFILES_KEY), {}) || {};
  const builtinNames = new Set((builtinProfileList || []).map((p) => p.name));
  const mergedList = [];
  const mergedMap = {};

  for (const bp of builtinProfileList || []) {
    if (saved[bp.name]) {
      const p = saved[bp.name];
      mergedMap[bp.name] = p;
      mergedList.push({
        name: bp.name,
        device: String(p.device || bp.device || bp.name),
        color: Boolean(p.color),
        source: "override",
        profile: p,
      });
    } else {
      mergedMap[bp.name] = bp.profile;
      mergedList.push(bp);
    }
  }

  for (const [slug, prof] of Object.entries(saved)) {
    if (builtinNames.has(slug) || !prof || typeof prof !== "object") continue;
    mergedMap[slug] = prof;
    mergedList.push({
      name: slug,
      device: String(prof.device || slug),
      color: Boolean(prof.color),
      source: "custom",
      profile: prof,
    });
  }

  return { profileList: mergedList, profilesMap: mergedMap };
}

export function saveHostedProfile(slug, prof) {
  const saved = safeJsonParse(window.localStorage.getItem(LS_PROFILES_KEY), {}) || {};
  saved[slug] = structuredClone(prof);
  window.localStorage.setItem(LS_PROFILES_KEY, JSON.stringify(saved));
}

export function deleteOrResetHostedProfile(slug) {
  const saved = safeJsonParse(window.localStorage.getItem(LS_PROFILES_KEY), {}) || {};
  delete saved[slug];
  window.localStorage.setItem(LS_PROFILES_KEY, JSON.stringify(saved));
}

// ---------- BUILD & DOWNLOAD HISTORY + PDF BLOBS (IndexedDB) ----------

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_BUILDS)) {
        db.createObjectStore(STORE_BUILDS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Transaction aborted"));
  });
}

export async function listHostedBuilds() {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_BUILDS, "readonly");
    const items = await new Promise((resolve, reject) => {
      const req = tx.objectStore(STORE_BUILDS).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    items.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    return items.slice(0, 20);
  } catch {
    return [];
  }
}

export async function saveHostedBuild(record) {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_BUILDS, "readwrite");
    tx.objectStore(STORE_BUILDS).put(structuredClone(record));
    await txDone(tx);
    db.close();
  } catch {
    // ignore storage errors
  }
}

export async function saveHostedArtifactBlob(buildId, filename, blob) {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_BLOBS, "readwrite");
    tx.objectStore(STORE_BLOBS).put({ key: `${buildId}/${filename}`, buildId, filename, blob });
    await txDone(tx);
    db.close();
  } catch {
    // ignore quota errors
  }
}

export async function getHostedArtifactBlob(buildId, filename) {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_BLOBS, "readonly");
    const rec = await new Promise((resolve, reject) => {
      const req = tx.objectStore(STORE_BLOBS).get(`${buildId}/${filename}`);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rec?.blob || null;
  } catch {
    return null;
  }
}

export async function deleteHostedBuild(buildId) {
  try {
    const db = await openDb();
    const tx = db.transaction([STORE_BUILDS, STORE_BLOBS], "readwrite");
    tx.objectStore(STORE_BUILDS).delete(buildId);
    const blobStore = tx.objectStore(STORE_BLOBS);
    await new Promise((resolve) => {
      const req = blobStore.getAllKeys();
      req.onsuccess = () => {
        for (const k of req.result || []) {
          if (String(k).startsWith(`${buildId}/`)) blobStore.delete(k);
        }
        resolve();
      };
      req.onerror = () => resolve();
    });
    await txDone(tx);
    db.close();
  } catch {
    // ignore
  }
}

export async function deleteOlderHostedBuilds(keep = 1) {
  const all = await listHostedBuilds();
  const toDrop = all.slice(keep);
  for (const b of toDrop) await deleteHostedBuild(b.id);
  return toDrop.length;
}

export async function deleteAllHostedBuilds() {
  const all = await listHostedBuilds();
  for (const b of all) await deleteHostedBuild(b.id);
  return all.length;
}
