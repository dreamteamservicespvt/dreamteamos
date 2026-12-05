import { describe, expect, it } from "vitest";
import {
  buildPlanMessage, buildReportMessage, cleanItemText, hasDailyOpsAccess, moveItem, reportReady, usableItems,
} from "@/utils/dailyOps";
import {
  compactCount, growthSince, latestStats, normalizeUrl, parseCount, platformOfUrl, usernameFromUrl, withStats,
  type SocialAccount,
} from "@/utils/aiInfluencers";

describe("Daily Operations access (full-time + on-site tech)", () => {
  it("members and team leaders: full-time and not remote", () => {
    expect(hasDailyOpsAccess({ role: "tech_member" }, null)).toBe(true);
    expect(hasDailyOpsAccess({ role: "tech_member", employmentType: "full_time" }, "onsite")).toBe(true);
    expect(hasDailyOpsAccess({ role: "tech_team_leader" }, "hybrid")).toBe(true);
    expect(hasDailyOpsAccess({ role: "tech_member", employmentType: "part_time" }, "onsite")).toBe(false);
    expect(hasDailyOpsAccess({ role: "tech_team_leader" }, "remote")).toBe(false);
  });
  it("tech admin always; other roles and external creators never", () => {
    expect(hasDailyOpsAccess({ role: "tech_admin" }, "remote")).toBe(true);
    expect(hasDailyOpsAccess({ role: "sales_member" }, "onsite")).toBe(false);
    expect(hasDailyOpsAccess({ role: "tech_member", externalCreator: true }, "onsite")).toBe(false);
    expect(hasDailyOpsAccess(null, "onsite")).toBe(false);
  });
});

describe("Daily Operations messages", () => {
  const items = [
    { id: "a", text: "1. Sri Sai Silks reel", status: "done" as const },
    { id: "b", text: "   ", status: null },
    { id: "c", text: "- Poster for Anand Travels", status: "not_done" as const, remark: "client logo pending" },
  ];
  it("drops blanks and typed numbering", () => {
    expect(cleanItemText("2) Edit video")).toBe("Edit video");
    expect(cleanItemText("3️⃣ Edit")).toBe("Edit");
    expect(usableItems(items).map((i) => i.text)).toEqual(["Sri Sai Silks reel", "Poster for Anand Travels"]);
  });
  it("plan: name, the plan's date and the priority order", () => {
    const m = buildPlanMessage("Ashwinitha", "2025-12-25", items);
    expect(m).toContain("Hi, I'm Ashwinitha");
    expect(m).toContain("Today (Thursday, 25 Dec 2025)");
    expect(m).toContain("1️⃣ Sri Sai Silks reel\n2️⃣ Poster for Anand Travels");
    expect(m).toContain("2 tasks planned");
  });
  it("report: completed, not completed with the remark, the score", () => {
    const m = buildReportMessage("Ashwinitha", "2025-12-25", items);
    expect(m).toContain("✅ *I have completed:*\n1️⃣ Sri Sai Silks reel");
    expect(m).toContain("⏳ *Not completed yet:*\n2️⃣ Poster for Anand Travels\n      💬 client logo pending");
    expect(m).toContain("Completed 1 of 2 tasks");
  });
  it("report is ready only when every item is marked and every miss has a remark", () => {
    expect(reportReady(items)).toBe(true);
    expect(reportReady([{ id: "x", text: "a", status: "not_done" }])).toBe(false);
    expect(reportReady([{ id: "x", text: "a" }])).toBe(false);
    expect(reportReady([])).toBe(false);
  });
  it("moves keep the list and refuse the edges", () => {
    expect(moveItem([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
    expect(moveItem([1, 2, 3], 1, -1)).toEqual([2, 1, 3]);
  });
});

describe("AI influencer links and stats", () => {
  it("links", () => {
    expect(normalizeUrl("instagram.com/dts.ai")).toBe("https://instagram.com/dts.ai");
    expect(normalizeUrl("hello")).toBe("");
    expect(platformOfUrl("https://www.instagram.com/dts.ai/")).toBe("instagram");
    expect(platformOfUrl("youtube.com/@dtsai")).toBe("youtube");
    expect(usernameFromUrl("https://www.instagram.com/dts.ai/?hl=en")).toBe("dts.ai");
    expect(usernameFromUrl("https://www.youtube.com/@dtsai")).toBe("@dtsai");
    expect(usernameFromUrl("https://www.instagram.com/reel/abc")).toBe("");
  });
  it("counts", () => {
    expect(parseCount("12,345")).toBe(12345);
    expect(parseCount("1.2K")).toBe(1200);
    expect(parseCount("2 lakh")).toBe(200000);
    expect(parseCount("abc")).toBeNull();
    expect(compactCount(1200)).toBe("1.2K");
    expect(compactCount(3_400_000)).toBe("3.4M");
  });
  it("history: latest and growth", () => {
    const day = 86_400_000;
    let acc: SocialAccount = { id: "1", platform: "instagram", url: "x", stats: [] };
    acc = withStats(acc, { a: 100, b: 5, c: 3, at: 0 });
    acc = withStats(acc, { a: 250, b: 6, c: 9, at: 8 * day });
    expect(latestStats(acc)?.a).toBe(250);
    expect(growthSince(acc, 7, 8 * day)).toBe(150);
    expect(growthSince({ stats: [] }, 7, 0)).toBeNull();
  });
});
