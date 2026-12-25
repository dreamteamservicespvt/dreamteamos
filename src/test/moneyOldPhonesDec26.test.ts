/**
 * DTS Money on an iPhone before iOS 16.4 (2026-12-26): its browser refuses a pattern with "(?<!" or "(?<=" in it. In a file the app loads at its start that is a white screen, elsewhere the
 * button does nothing. Nothing in a file of ours that the app can reach may hold one.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");
/** Which files the app is made of. In a process of its own: esbuild does not run in the made-up browser of the tests. */
const ASK = `
  require("esbuild").build({
    entryPoints: ["src/money/main.tsx"], bundle: true, splitting: true, format: "esm", outdir: "never-written", write: false, metafile: true, jsx: "automatic",
    tsconfig: "tsconfig.app.json", logLevel: "error", external: ["*.css", "virtual:*"], packages: "external", alias: { "@": process.cwd() + "/src" },
    loader: Object.fromEntries([".png", ".webp", ".jpg", ".svg", ".mp3", ".mp4", ".woff2", ".wasm"].map((e) => [e, "empty"])),
  }).then((r) => console.log(JSON.stringify(Object.keys(r.metafile.inputs))));`;

describe("every file DTS Money can load", () => {
  it("has no pattern that an older iPhone refuses", () => {
    const files = (JSON.parse(execFileSync(process.execPath, ["-e", ASK], { cwd: root, encoding: "utf8" })) as string[]).filter((f) => /^src\/.*\.tsx?$/.test(f));
    expect(files).toEqual(expect.arrayContaining(["src/utils/moneyDetails.ts", "src/utils/papers.ts", "src/pages/shared/IncomeExpenses.tsx"]));
    const refused = files.flatMap((f) => readFileSync(path.join(root, f), "utf8").split("\n").flatMap((line, i) => (/\(\?<[=!]/.test(line.replace(/^\s*(?:\*|\/\/).*/, "")) ? [`${f}:${i + 1}`] : [])));
    expect(refused).toEqual([]);
  }, 60_000);
});
