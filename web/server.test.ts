import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { computePageBreakdown, validateConfig, validateProfile, type PlannerConfig } from "./config-utils.ts";
import { createApp } from "./server.ts";

const REPO_ROOT = path.resolve(import.meta.dir, "..");

async function loadBaseConfig(): Promise<PlannerConfig> {
  const raw = await readFile(path.join(REPO_ROOT, "config", "2027.yaml"), "utf8");
  return Bun.YAML.parse(raw) as PlannerConfig;
}

describe("config-utils", () => {
  test("computes exact 524-page baseline and 785-page weekday-notes total", async () => {
    const cfg = await loadBaseConfig();
    const base = computePageBreakdown(cfg);
    expect(base.total).toBe(524);
    expect(base.days_weekday).toBe(261);
    expect(base.days_weekend).toBe(104);
    expect(base.weekday_notes).toBe(0);

    const withNotes: PlannerConfig = structuredClone(cfg);
    withNotes.options.weekday_notes_page = true;
    const expanded = computePageBreakdown(withNotes);
    expect(expanded.weekday_notes).toBe(261);
    expect(expanded.total).toBe(785);
  });

  test("validates slugs, area refs, capacities, and custom page styles", async () => {
    const cfg = await loadBaseConfig();
    expect(validateConfig(cfg).ok).toBe(true);

    const dupProj = structuredClone(cfg);
    dupProj.projects.items.push({ slug: "01", title: "Dup" });
    expect(validateConfig(dupProj).ok).toBe(false);

    const badAreaRef = structuredClone(cfg);
    badAreaRef.projects.items[0]!.area = "nonexistent";
    expect(validateConfig(badAreaRef).ok).toBe(false);

    const badStyle = structuredClone(cfg);
    badStyle.options.custom_pages = [{ slug: "bad", title: "Bad", style: "hex" as any }];
    expect(validateConfig(badStyle).ok).toBe(false);

    const tooManyNotes = structuredClone(cfg);
    tooManyNotes.notes_pool.dotted = 55;
    expect(validateConfig(tooManyNotes).ok).toBe(false);

    const zeroPages = structuredClone(cfg);
    for (const k of Object.keys(zeroPages.options.include) as Array<keyof typeof zeroPages.options.include>) {
      zeroPages.options.include[k] = false;
    }
    expect(validateConfig(zeroPages).ok).toBe(false);
  });

  test("validates device profiles", async () => {
    const raw = await readFile(path.join(REPO_ROOT, "profiles", "rmpro.yaml"), "utf8");
    const prof = Bun.YAML.parse(raw) as any;
    expect(validateProfile(prof).ok).toBe(true);

    const bad = structuredClone(prof);
    bad.colors.accent = "not-a-hex";
    expect(validateProfile(bad).ok).toBe(false);
  });
});

describe("Diary Studio HTTP API", () => {
  let server: ReturnType<typeof Bun.serve>;
  let baseUrl = "";
  const createdBuildIds: string[] = [];
  const createdFeedbackIds: string[] = [];

  beforeAll(() => {
    const app = createApp(REPO_ROOT);
    server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: app.handleRequest });
    baseUrl = `http://127.0.0.1:${server.port}`;
  });

  afterAll(async () => {
    server.stop(true);
    for (const id of createdBuildIds) {
      await rm(path.join(REPO_ROOT, "studio", "builds", id), { recursive: true, force: true });
    }
    for (const id of createdFeedbackIds) {
      // already cleaned inside tests if needed
      void id;
    }
  });

  test("serves index.html and blocks static path traversal", async () => {
    const res = await fetch(`${baseUrl}/`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Diary 2027 Studio");

    const trav = await fetch(`${baseUrl}/..%2Fconfig%2F2027.yaml`);
    expect([400, 403, 404]).toContain(trav.status);
  });

  test("GET /api/state returns valid config and breakdown", async () => {
    const res = await fetch(`${baseUrl}/api/state`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.breakdown.total).toBe(524);
    expect(data.profiles.manta.name).toBe("manta");
    expect(data.profiles.rmpro.name).toBe("rmpro");
    expect(data.pageCatalog.length).toBeGreaterThanOrEqual(15);
  });

  test("POST /api/preview renders live PNG for weekday notes page", async () => {
    const cfg = await loadBaseConfig();
    cfg.options.weekday_notes_page = true;

    const res = await fetch(`${baseUrl}/api/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile: "rmpro", pageType: "day-notes", config: cfg }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    const bytes = new Uint8Array(await res.arrayBuffer());
    // PNG magic signature: 89 50 4E 47
    expect(bytes[0]).toBe(0x89);
    expect(bytes[1]).toBe(0x50);
    expect(bytes[2]).toBe(0x4e);
    expect(bytes[3]).toBe(0x47);

    const bad = await fetch(`${baseUrl}/api/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile: "rmpro", pageType: "../../etc/passwd" }),
    });
    expect(bad.status).toBe(400);
  }, 30_000);

  test("POST /api/build compiles custom sampler with weekday notes and streams PDF download", async () => {
    const cfg = await loadBaseConfig();
    cfg.options.weekday_notes_page = true;
    cfg.projects.items[0]!.title = "Custom Studio Project";

    const res = await fetch(`${baseUrl}/api/build`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "sampler", profiles: ["manta", "rmpro"], config: cfg }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.ok).toBe(true);
    createdBuildIds.push(data.build.id);
    expect(data.build.parityOk).toBe(true);
    expect(data.build.pageCount).toBe(13); // 12 standard + 1 weekday notes page
    expect(data.build.linkCounts.rmpro).toBeGreaterThan(100);

    const pdfArtifact = data.build.artifacts.find((a: any) => a.filename.endsWith("-rmpro.pdf"));
    expect(pdfArtifact).toBeTruthy();

    const dl = await fetch(`${baseUrl}${pdfArtifact.url}`);
    expect(dl.status).toBe(200);
    expect(dl.headers.get("content-type")).toBe("application/pdf");
    expect(dl.headers.get("content-disposition")).toContain("attachment;");
    const buf = await dl.arrayBuffer();
    expect(new TextDecoder("latin1").decode(buf.slice(0, 5))).toBe("%PDF-");

    // Traversal rejected
    const badDl = await fetch(`${baseUrl}/api/builds/${data.build.id}/..%2F..%2Fconfig%2F2027.yaml`);
    expect([400, 403, 404]).toContain(badDl.status);
  }, 60_000);

  test("Feedback CRUD and Markdown export work end-to-end", async () => {
    const createRes = await fetch(`${baseUrl}/api/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category: "device",
        device: "manta",
        pageRef: "day-notes",
        priority: "normal",
        title: "Test feedback entry",
        details: "Checking persistence and export",
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as any;
    const id = created.item.id;
    createdFeedbackIds.push(id);

    const patchRes = await fetch(`${baseUrl}/api/feedback/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "resolved" }),
    });
    expect(patchRes.status).toBe(200);
    expect(((await patchRes.json()) as any).item.status).toBe("resolved");

    const expRes = await fetch(`${baseUrl}/api/feedback/export`);
    expect(expRes.status).toBe(200);
    const md = await expRes.text();
    expect(md).toContain("Test feedback entry");

    const delRes = await fetch(`${baseUrl}/api/feedback/${id}`, { method: "DELETE" });
    expect(delRes.status).toBe(200);
  });
});
