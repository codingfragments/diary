#!/usr/bin/env bun
// M2 Release Builder: compiles standalone `cf-diary` binary via `bun build --compile`,
// bundles immutable templates/fonts/UI into share/cf-diary/, archives .tar.gz + SHA256,
// and generates a Homebrew formula (Formula/cf-diary.rb) for codingfragments/homebrew-tap.

import { copyFile, cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import crypto from "node:crypto";
import path from "node:path";

export interface FormulaTarget {
  version: string;
  repo: string;
  darwinArm64Sha?: string;
  darwinX64Sha?: string;
  linuxArm64Sha?: string;
  linuxX64Sha?: string;
}

export const SUPPORTED_OSES = new Set(["macos", "linux"]);
export const SUPPORTED_ARCHES = new Set(["arm64", "x64"]);
const TAG_RE = /^v[0-9][0-9A-Za-z._-]{0,63}$/;

export function renderHomebrewFormula(t: FormulaTarget): string {
  const tag = t.version.startsWith("v") ? t.version : `v${t.version}`;
  const cleanVer = tag.replace(/^v/, "");
  const base = `https://github.com/${t.repo}/releases/download/${tag}`;

  const block = (osName: string, armSha?: string, x64Sha?: string) => {
    const lines: string[] = [`  on_${osName} do`];
    if (armSha) {
      lines.push(`    on_arm do`);
      lines.push(`      url "${base}/cf-diary-${tag}-${osName}-arm64.tar.gz"`);
      lines.push(`      sha256 "${armSha}"`);
      lines.push(`    end`);
    }
    if (x64Sha) {
      lines.push(`    on_intel do`);
      lines.push(`      url "${base}/cf-diary-${tag}-${osName}-x64.tar.gz"`);
      lines.push(`      sha256 "${x64Sha}"`);
      lines.push(`    end`);
    }
    lines.push(`  end`);
    return lines.join("\n");
  };

  return `class CfDiary < Formula
  desc "Hyperlinked e-paper diary generator and local Studio web app"
  homepage "https://github.com/${t.repo}"
  version "${cleanVer}"
  license "MIT"

  depends_on "typst"
  depends_on "poppler"

${block("macos", t.darwinArm64Sha, t.darwinX64Sha)}

${block("linux", t.linuxArm64Sha, t.linuxX64Sha)}

  def install
    pkgshare.install Dir["share/cf-diary/*"]
    libexec.install "bin/cf-diary"
    (bin/"cf-diary").write_env_script libexec/"cf-diary", CF_DIARY_APP_ROOT: pkgshare
  end

  test do
    assert_match "cf-diary", shell_output("#{bin}/cf-diary --help")
  end
end
`;
}

async function sha256File(fp: string): Promise<string> {
  const bytes = await readFile(fp);
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function detectPlatformLabel(): { osName: "macos" | "linux"; arch: "arm64" | "x64"; bunTarget: string } {
  const osName = process.platform === "darwin" ? "macos" : "linux";
  const arch = process.arch === "arm64" ? "arm64" : "x64";
  const bunOs = osName === "macos" ? "darwin" : "linux";
  return { osName, arch, bunTarget: `bun-${bunOs}-${arch}` };
}

async function main() {
  const repoRoot = path.resolve(import.meta.dir, "..");
  const args = Bun.argv.slice(2);
  let version = "v0.1.0-dev";
  let outDir = path.join(repoRoot, "dist");
  let osLabel = detectPlatformLabel().osName;
  let archLabel = detectPlatformLabel().arch;
  let bunTarget = detectPlatformLabel().bunTarget;

  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--version" && args[i + 1]) version = args[++i]!;
    else if (a === "--out" && args[i + 1]) outDir = path.resolve(args[++i]!);
    else if (a === "--os" && args[i + 1]) osLabel = args[++i]!;
    else if (a === "--arch" && args[i + 1]) archLabel = args[++i]!;
    else if (a === "--target" && args[i + 1]) bunTarget = args[++i]!;
  }

  if (!TAG_RE.test(version)) {
    throw new Error(`Invalid version tag '${version}' (expected e.g. v0.1.0)`);
  }
  if (!SUPPORTED_OSES.has(osLabel)) {
    throw new Error(`Unsupported --os '${osLabel}' (expected ${[...SUPPORTED_OSES].join(" or ")})`);
  }
  if (!SUPPORTED_ARCHES.has(archLabel)) {
    throw new Error(`Unsupported --arch '${archLabel}' (expected ${[...SUPPORTED_ARCHES].join(" or ")})`);
  }

  const tag = version.startsWith("v") ? version : `v${version}`;
  const archiveName = `cf-diary-${tag}-${osLabel}-${archLabel}.tar.gz`;
  const stageDir = path.join(outDir, `stage-${osLabel}-${archLabel}`);
  const binDir = path.join(stageDir, "bin");
  const shareDir = path.join(stageDir, "share", "cf-diary");
  const oflNoticeDir = path.join(repoRoot, "assets", "fonts");

  await rm(stageDir, { recursive: true, force: true });
  await mkdir(binDir, { recursive: true });
  await mkdir(shareDir, { recursive: true });

  console.log(`Compiling cf-diary (${bunTarget})...`);
  const comp = Bun.spawnSync(
    ["bun", "build", "--compile", `--target=${bunTarget}`, path.join(repoRoot, "web", "cli.ts"), "--outfile", path.join(binDir, "cf-diary")],
    { cwd: repoRoot, stdout: "inherit", stderr: "inherit" },
  );
  if (comp.exitCode !== 0) {
    throw new Error(`bun build --compile failed (exit ${comp.exitCode})`);
  }

  // Copy immutable runtime assets into share/cf-diary/
  for (const dir of ["assets/fonts", "crafted", "lib", "pages", "profiles", "web/public"]) {
    await cp(path.join(repoRoot, dir), path.join(shareDir, dir), { recursive: true });
  }
  await mkdir(path.join(shareDir, "config"), { recursive: true });
  await copyFile(path.join(repoRoot, "config", "2027.yaml"), path.join(shareDir, "config", "2027.yaml"));
  await copyFile(path.join(repoRoot, "planner.typ"), path.join(shareDir, "planner.typ"));
  // Copy application license + standalone OFL font redistribution notices into the archive
  if (existsSync(path.join(repoRoot, "LICENSE"))) {
    await copyFile(path.join(repoRoot, "LICENSE"), path.join(stageDir, "LICENSE"));
  }
  for (const f of await readdir(oflNoticeDir)) {
    const upper = f.toUpperCase();
    if (upper.startsWith("LICENSE") || upper.startsWith("OFL") || upper.includes("NOTICE")) {
      await copyFile(path.join(oflNoticeDir, f), path.join(shareDir, "assets", "fonts", f));
    }
  }

  const archivePath = path.join(outDir, archiveName);
  const tarEntries = existsSync(path.join(stageDir, "LICENSE")) ? ["bin", "share", "LICENSE"] : ["bin", "share"];
  const tar = Bun.spawnSync(["tar", "-czf", archivePath, "-C", stageDir, ...tarEntries], {
    stdout: "inherit",
    stderr: "inherit",
  });
  if (tar.exitCode !== 0) throw new Error(`tar failed (exit ${tar.exitCode})`);

  const sha = await sha256File(archivePath);
  await writeFile(`${archivePath}.sha256`, `${sha}  ${archiveName}\n`, "utf8");
  await rm(stageDir, { recursive: true, force: true });

  console.log(`Created ${archivePath}`);
  console.log(`SHA256: ${sha}`);
}

if (import.meta.main) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
