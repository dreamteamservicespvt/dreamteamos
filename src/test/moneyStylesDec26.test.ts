import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every class name of the money pages has a style. On 25 December a clean-up of the tools' styles also took the one of
 * the message box in Collect, which then showed two of its lines in the browser's own small white box, and no test saw it.
 */
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => f.isDirectory() ? files(join(dir, f.name)) : [join(dir, f.name)]);
const all = [...files("src/components/money"), ...files("src/money"), "src/pages/shared/IncomeExpenses.tsx"];
const read = (ends: string) => all.filter((f) => f.endsWith(ends)).map((f) => readFileSync(f, "utf8")).join("\n");
/** Names only the code uses: they mark a place and look like nothing. */
const MARKS = new Set(["md-view", "mn-go"]);

describe("the money pages' styles", () => {
  it("has a style for every class that is used", () => {
    const styles = read(".css") + readFileSync("money.html", "utf8"), used = new Set<string>();
    for (const m of read(".tsx").matchAll(/className=(?:"([^"]+)"|\{`([^`]+)`\}|\{([^}]+)\})/g))
      for (const c of (m[1] ?? m[2] ?? m[3]).match(/\b(?:m[a-z]|n[a-z]|is)-[a-z0-9-]*[a-z0-9]\b/g) ?? []) used.add(c);
    expect(used.size).toBeGreaterThan(200);
    expect([...used].filter((c) => !MARKS.has(c) && !new RegExp(`\\.${c}(?![\\w-])`).test(styles))).toEqual([]);
  });
});
