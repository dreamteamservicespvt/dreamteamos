import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRODUCT_FILTER, POST_STATS_KEEP, filterProducts, latestPostStats, productTotals, statusCounts, statusOf,
  viewsGrowth, withPostStats, type PostStats,
} from "@/utils/aiProducts";

const DAY = 86_400_000;
const r = (views: number, at: number, likes = 0, comments = 0): PostStats => ({ views, likes, comments, at });

const prod = (over: Record<string, unknown> = {}) => ({
  name: "Serum", notes: null, createdByName: "Ravi", influencerIds: [] as string[], postLinks: [] as { stats?: PostStats[] }[],
  ...over,
});

describe("AI products: status", () => {
  it("absent or unknown status reads as promoting", () => {
    expect(statusOf({})).toBe("promoting");
    expect(statusOf({ status: "bogus" as never })).toBe("promoting");
    expect(statusOf({ status: "done" })).toBe("done");
  });
  it("counts per status", () => {
    expect(statusCounts([{}, { status: "draft" }, { status: "done" }, { status: "done" }])).toEqual({ all: 4, draft: 1, promoting: 1, done: 2 });
  });
});

describe("AI products: post stats", () => {
  it("latest reading and history cap", () => {
    let p: { stats?: PostStats[] } = {};
    for (let i = 0; i < POST_STATS_KEEP + 5; i++) p = withPostStats(p, r(i, i));
    expect(p.stats).toHaveLength(POST_STATS_KEEP);
    expect(latestPostStats(p)?.views).toBe(POST_STATS_KEEP + 4);
  });
  it("7-day growth needs an older reading", () => {
    const now = 20 * DAY;
    expect(viewsGrowth({ stats: [r(100, now)] }, 7, now)).toBeNull();
    expect(viewsGrowth({ stats: [r(50, now - 9 * DAY), r(80, now - 8 * DAY), r(300, now)] }, 7, now)).toBe(220);
  });
  it("totals add the latest reading of each post", () => {
    const t = productTotals({ postLinks: [{ stats: [r(10, 1, 1), r(100, 5, 7, 2)] }, { stats: [] }, { stats: [r(50, 3, 4, 1)] }] });
    expect(t).toEqual({ views: 150, likes: 11, comments: 3, measured: 2, posts: 3, updatedAt: 5 });
  });
});

describe("AI products: filter", () => {
  const rows = [
    prod({ name: "Alpha", status: "draft", createdMs: 1 }),
    prod({ name: "Beta", influencerIds: ["i1"], createdMs: 3, postLinks: [{ stats: [r(500, 1)] }] }),
    prod({ name: "Gamma", notes: "hair oil", status: "done", createdMs: 2, postLinks: [{ stats: [r(900, 1)] }] }),
  ];
  it("newest first by default", () => {
    expect(filterProducts(rows, DEFAULT_PRODUCT_FILTER).map((p) => p.name)).toEqual(["Beta", "Gamma", "Alpha"]);
  });
  it("status, influencer, search and sorts", () => {
    expect(filterProducts(rows, { ...DEFAULT_PRODUCT_FILTER, status: "promoting" }).map((p) => p.name)).toEqual(["Beta"]);
    expect(filterProducts(rows, { ...DEFAULT_PRODUCT_FILTER, influencer: "i1" }).map((p) => p.name)).toEqual(["Beta"]);
    expect(filterProducts(rows, { ...DEFAULT_PRODUCT_FILTER, search: "HAIR" }).map((p) => p.name)).toEqual(["Gamma"]);
    expect(filterProducts(rows, { ...DEFAULT_PRODUCT_FILTER, search: "ravi" })).toHaveLength(3);
    expect(filterProducts(rows, { ...DEFAULT_PRODUCT_FILTER, sort: "views" }).map((p) => p.name)).toEqual(["Gamma", "Beta", "Alpha"]);
    expect(filterProducts(rows, { ...DEFAULT_PRODUCT_FILTER, sort: "name" }).map((p) => p.name)).toEqual(["Alpha", "Beta", "Gamma"]);
  });
});
