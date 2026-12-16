// Pure Typst + pdftoppm contact-sheet builder (replaces ImageMagick `montage`).
// Can be imported by web/server.ts or invoked via CLI:
//   bun run web/contact-sheet.ts <out.png> <page1.png> <page2.png> ...

import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export async function renderTypstContactSheet(
  appRoot: string,
  pngPaths: string[],
  outPngPath: string,
  cols = 4,
  signal?: AbortSignal,
): Promise<{ ok: true } | { ok: false; aborted?: boolean; error: string }> {
  if (pngPaths.length === 0) return { ok: false, error: "No PNG images provided for contact sheet" };
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "cf-diary-cs-"));
  try {
    // Copy PNGs + contact-sheet.typ into one clean temp root so Typst `--root` stays strictly sandboxed
    const localNames: string[] = [];
    for (let i = 0; i < pngPaths.length; i++) {
      const fn = `p-${String(i + 1).padStart(3, "0")}.png`;
      await copyFile(pngPaths[i]!, path.join(tmpDir, fn));
      localNames.push(fn);
    }
    await copyFile(path.join(appRoot, "pages", "contact-sheet.typ"), path.join(tmpDir, "contact-sheet.typ"));
    const pdfOut = path.join(tmpDir, "sheet.pdf");
    const pngPrefix = path.join(tmpDir, "sheet");

    // One SHARED 60-second deadline across typst + pdftoppm (matching the former single montage timeout)
    const deadline = Date.now() + 60_000;

    const runWithAbort = async (argv: string[]) => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        return { exitCode: 124, stderr: "Contact-sheet budget expired before launch", aborted: true };
      }
      const proc = Bun.spawn(argv, { cwd: tmpDir, stdout: "pipe", stderr: "pipe" });
      let aborted = false;
      let timedOut = false;
      const onAbort = () => {
        aborted = true;
        try {
          proc.kill("SIGTERM");
        } catch {}
      };
      if (signal?.aborted) onAbort();
      else signal?.addEventListener("abort", onAbort, { once: true });
      const timer = setTimeout(() => {
        timedOut = true;
        try {
          proc.kill("SIGTERM");
        } catch {}
      }, remaining);
      const [stderr, exitCode] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      return { exitCode, stderr, aborted: aborted || timedOut };
    };

    const comp = await runWithAbort([
      "typst",
      "compile",
      "--input",
      `images=${JSON.stringify(localNames)}`,
      "--input",
      `cols=${cols}`,
      "contact-sheet.typ",
      pdfOut,
    ]);
    if (comp.aborted || signal?.aborted) return { ok: false, aborted: true, error: "Cancelled" };
    if (comp.exitCode !== 0) return { ok: false, error: `Typst contact sheet failed: ${comp.stderr}` };

    const ppm = await runWithAbort(["pdftoppm", "-r", "150", "-singlefile", "-png", pdfOut, pngPrefix]);
    if (ppm.aborted || signal?.aborted) return { ok: false, aborted: true, error: "Cancelled" };
    if (ppm.exitCode !== 0) return { ok: false, error: `pdftoppm failed on contact sheet: ${ppm.stderr}` };

    await mkdir(path.dirname(path.resolve(outPngPath)), { recursive: true });
    await copyFile(`${pngPrefix}.png`, outPngPath);
    return { ok: true };
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

if (import.meta.main) {
  const [outPng, ...inputs] = Bun.argv.slice(2);
  if (!outPng || inputs.length === 0) {
    console.error("Usage: bun run web/contact-sheet.ts <out.png> <page1.png> [page2.png ...]");
    process.exit(1);
  }
  const appRoot = path.resolve(import.meta.dir, "..");
  const res = await renderTypstContactSheet(appRoot, inputs, outPng);
  if (!res.ok) {
    console.error(res.error);
    process.exit(1);
  }
}
