// Heavy content-addressed preview PNG cache (L1 Memory LRU + optional L2 Disk + Singleflight coalescing).
// Computes canonical SHA-256 keys over only the config slice that actually affects `pageType`,
// maximizing cross-user cache hit rates in Hosted Mode.

import crypto from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PlannerConfig } from "./config-utils.ts";

function canonicalJson(val: unknown): string {
  if (val === null || typeof val !== "object") return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map(canonicalJson).join(",")}]`;
  const obj = val as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
}

// Extract ONLY the config fields that affect the rendered pixels of `pageType`,
// so users sharing default templates/extras hit the same cached PNG even when their
// personal fixed dates, working hours, or other sections differ.
export function relevantConfigSlice(pageType: string, cfg: PlannerConfig): unknown {
  const navSlice = {
    year: cfg.year,
    sections_nav: cfg.sections_nav,
    nav_sections: (cfg.sections || []).map((s) => ({
      slug: s.slug,
      title: s.title,
      short_label: s.short_label,
      show_in_header: s.show_in_header,
      enabled: s.enabled,
      copies: s.copies,
      pagesLen: (s.pages || []).length,
    })),
  };

  if (pageType.startsWith("tpl-bare:")) {
    // Pure headerless template: depends ONLY on profile + pageType!
    return { kind: "tpl-bare" };
  }
  if (pageType.startsWith("tpl:")) {
    return navSlice;
  }
  if (pageType === "templates-index") {
    return { ...navSlice, enabled_templates: cfg.options.enabled_templates };
  }
  if (
    pageType === "year-goals" ||
    pageType === "reading-log" ||
    pageType === "tv-log" ||
    pageType === "quarter-1" ||
    pageType === "month-habits" ||
    pageType === "month-fitness" ||
    pageType === "month-gratitude" ||
    pageType === "month-review"
  ) {
    return { ...navSlice, include: cfg.options.include };
  }
  if (pageType === "sections-others" || pageType.startsWith("sections-others:") || pageType.startsWith("sec-toc:") || pageType.startsWith("sec-page:") || pageType.startsWith("toc-alt:")) {
    return { year: cfg.year, sections_nav: cfg.sections_nav, sections: cfg.sections };
  }
  if (pageType === "day-notes" || pageType.startsWith("day-notes-")) {
    return {
      ...navSlice,
      week_start: cfg.week_start,
      weekday_notes_style: cfg.options.weekday_notes_style,
      holiday_regions: cfg.options.holiday_regions,
      holidays: cfg.holidays,
      fixed_dates: cfg.fixed_dates,
    };
  }
  // Default (year, month, week, day-weekday, day-weekend, hub): full normalized config
  return cfg;
}

export function computePreviewCacheKey(opts: {
  cacheVersion: string;
  profileName: string;
  profileData?: Record<string, unknown> | null;
  pageType: string;
  config: PlannerConfig;
  orientation?: "portrait" | "landscape";
}): string {
  const payload = canonicalJson({
    v: opts.cacheVersion,
    p: opts.profileName,
    pd: opts.profileData ?? null,
    pt: opts.pageType,
    o: opts.orientation ?? "portrait",
    c: relevantConfigSlice(opts.pageType, opts.config),
  });
  return crypto.createHash("sha256").update(payload).digest("hex");
}

export interface PreviewCacheStats {
  hits: number;
  misses: number;
  coalesced: number;
  memEntries: number;
  memBytes: number;
  maxBytes: number;
}

export class PreviewCache {
  private mem = new Map<string, Uint8Array>();
  private memBytes = 0;
  private inflight = new Map<string, Promise<{ ok: true; pngBytes: Uint8Array } | { ok: false; error: string }>>();
  private hits = 0;
  private misses = 0;
  private coalesced = 0;
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly diskDir: string | null;

  constructor(opts: { maxEntries?: number; maxBytes?: number; diskDir?: string | null } = {}) {
    this.maxEntries = Math.max(32, opts.maxEntries ?? 1500);
    this.maxBytes = Math.max(8 * 1024 * 1024, opts.maxBytes ?? 256 * 1024 * 1024);
    this.diskDir = opts.diskDir ?? null;
  }

  private memGet(key: string): Uint8Array | null {
    const hit = this.mem.get(key);
    if (!hit) return null;
    // Refresh LRU recency
    this.mem.delete(key);
    this.mem.set(key, hit);
    return hit;
  }

  private memSet(key: string, bytes: Uint8Array) {
    const existing = this.mem.get(key);
    if (existing) {
      this.memBytes -= existing.length;
      this.mem.delete(key);
    }
    this.mem.set(key, bytes);
    this.memBytes += bytes.length;
    while (this.mem.size > this.maxEntries || this.memBytes > this.maxBytes) {
      const oldestKey = this.mem.keys().next().value;
      if (!oldestKey) break;
      const oldVal = this.mem.get(oldestKey);
      this.mem.delete(oldestKey);
      if (oldVal) this.memBytes -= oldVal.length;
    }
  }

  private diskPath(key: string): string | null {
    if (!this.diskDir) return null;
    return path.join(this.diskDir, `${key}.png`);
  }

  async getOrRender(
    key: string,
    renderFn: () => Promise<{ ok: true; pngBytes: Uint8Array } | { ok: false; error: string }>,
  ): Promise<{ ok: true; pngBytes: Uint8Array; cacheStatus: "HIT-MEM" | "HIT-DISK" | "COALESCED" | "MISS" } | { ok: false; error: string }> {
    const mHit = this.memGet(key);
    if (mHit) {
      this.hits += 1;
      return { ok: true, pngBytes: mHit, cacheStatus: "HIT-MEM" };
    }

    const dp = this.diskPath(key);
    if (dp) {
      try {
        await stat(dp);
        const bytes = new Uint8Array(await readFile(dp));
        if (bytes.length > 8) {
          this.memSet(key, bytes);
          this.hits += 1;
          return { ok: true, pngBytes: bytes, cacheStatus: "HIT-DISK" };
        }
      } catch {
        // cache miss on disk
      }
    }

    const existingPromise = this.inflight.get(key);
    if (existingPromise) {
      this.coalesced += 1;
      const res = await existingPromise;
      return res.ok ? { ok: true, pngBytes: res.pngBytes, cacheStatus: "COALESCED" } : res;
    }

    this.misses += 1;
    const p = (async () => {
      try {
        const res = await renderFn();
        if (res.ok) {
          this.memSet(key, res.pngBytes);
          if (dp && this.diskDir) {
            await mkdir(this.diskDir, { recursive: true }).catch(() => undefined);
            await writeFile(dp, res.pngBytes).catch(() => undefined);
          }
        }
        return res;
      } finally {
        this.inflight.delete(key);
      }
    })();

    this.inflight.set(key, p);
    const res = await p;
    return res.ok ? { ok: true, pngBytes: res.pngBytes, cacheStatus: "MISS" } : res;
  }

  async clear() {
    this.mem.clear();
    this.memBytes = 0;
    if (this.diskDir) {
      await rm(this.diskDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  getStats(): PreviewCacheStats {
    return {
      hits: this.hits,
      misses: this.misses,
      coalesced: this.coalesced,
      memEntries: this.mem.size,
      memBytes: this.memBytes,
      maxBytes: this.maxBytes,
    };
  }
}
