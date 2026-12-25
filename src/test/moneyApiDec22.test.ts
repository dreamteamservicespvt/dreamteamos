/**
 * `api/money` (2026-12-22): who is told when money moves, once, and what the two daily notices say. Runs on the in-memory Firestore behind a small
 * stand-in for firebase-admin; no push leaves this test.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Timestamp, __all, __missingIndex, __read, __reset, __seed } from "./memoryFirestore";
import { NEWS_KEPT, newsIn, type KeptNews, type MoneyBell } from "../utils/moneyNews";

const h = vi.hoisted(() => ({
  tokens: new Map<string, string>(), pushed: [] as { token: string; data: Record<string, string>; webpush: { headers: Record<string, string> } }[],
  dead: new Set<string>(), broken: new Set<string>(),
  /** When a person's password was changed last; "down" = the server cannot say. */
  changed: new Map<string, string>(), signIns: "up" as "up" | "down",
}));

vi.mock("firebase-admin", async () => {
  const mem = await import("./memoryFirestore");
  const wrap = (d: { id: string; exists: () => boolean; data: () => unknown }) => ({ id: d.id, exists: d.exists(), data: () => d.data() });
  /** As the real one: nothing may be `undefined`, however deep it lies. */
  const noBlanks = (data: object, at = ""): void => Object.entries(data).forEach(([k, v]) => {
    if (v === undefined) throw new Error(`undefined in ${at}${k}`);
    if (v && Object.getPrototypeOf(v) === Object.prototype) noBlanks(v as object, `${at}${k}.`);
  });
  const docRef = (path: string) => {
    const ref = mem.doc(null, path);
    return {
      get: async () => wrap(await mem.getDoc(ref)),
      set: async (data: Record<string, unknown>, o?: { merge?: boolean }) => {
        if (h.broken.has(path)) throw new Error("14 UNAVAILABLE");
        noBlanks(data);
        await mem.setDoc(ref, data, o);
      },
    };
  };
  const col = (path: string, filters: ReturnType<typeof mem.where>[] = []) => ({
    where: (f: string, op: string, v: unknown) => col(path, [...filters, mem.where(f, op, v)]),
    doc: (id: string) => docRef(`${path}/${id}`),
    get: async () => ({ docs: (await mem.getDocs(mem.query(mem.collection(null, path), ...filters))).docs.map(wrap) }),
  });
  const db = {
    collection: (p: string) => col(p), doc: docRef,
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const writes: (() => Promise<void>)[] = [];
      const answer = await fn({ get: (r: ReturnType<typeof docRef>) => r.get(), set: (r: ReturnType<typeof docRef>, d: Record<string, unknown>, o?: { merge?: boolean }) => { writes.push(() => r.set(d, o)); } });
      for (const write of writes) await write();
      return answer;
    },
  };
  const admin = {
    apps: [{}], initializeApp: () => undefined, credential: { cert: () => ({}) },
    auth: () => ({
      verifyIdToken: async (t: string) => { const uid = h.tokens.get(t); if (!uid) throw new Error("bad token"); return { uid }; },
      getUsers: async (who: { uid: string }[]) => {
        if (h.signIns === "down") throw new Error("14 UNAVAILABLE");
        return { users: who.filter(({ uid }) => uid !== "acc").map(({ uid }) => ({ uid, tokensValidAfterTime: h.changed.get(uid) })), notFound: [] };
      },
    }),
    firestore: Object.assign(() => db, { FieldValue: { serverTimestamp: mem.serverTimestamp, delete: mem.deleteField }, Timestamp: { fromMillis: (ms: number) => mem.Timestamp.fromMillis(ms) } }),
    messaging: () => ({
      sendEach: async (all: (typeof h.pushed)[number][]) => {
        h.pushed.push(...all);
        const responses = all.map((m) => (h.dead.has(m.token) ? { success: false, error: { code: "messaging/registration-token-not-registered" } } : { success: true }));
        return { responses, successCount: responses.filter((r) => r.success).length };
      },
    }),
  };
  return { default: admin };
});

import handler from "../../api/money";

interface Answer { statusCode: number; body: { error?: string; told?: number; rang?: number; ran?: boolean; why?: string; phones?: number }; headers: Record<string, string> }
async function call(method: string, token?: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answer> {
  const res = {
    statusCode: 200, body: {} as Answer["body"], headers: {} as Record<string, string>,
    setHeader(k: string, v: string) { res.headers[k] = v; return res; },
    status(c: number) { res.statusCode = c; return res; },
    json(b: Answer["body"]) { res.body = b; return res; },
    end() { return res; },
  };
  await (handler as unknown as (q: unknown, r: typeof res) => Promise<unknown>)({ method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body }, res);
  return res;
}

const at = (iso: string) => new Date(`${iso}+05:30`).getTime();
const stamp = (iso: string) => Timestamp.fromMillis(at(iso));
/** What this person's bell holds, the newest first; the four admins who have anything in it; and what lies where the whole staff can read. */
const bell = (uid: string): KeptNews[] => newsIn(__read(`notification_state/${uid}`) as MoneyBell | undefined).map(([, n]) => n);
const told = () => ["acc", "boss", "gov", "mem", "old", "srinu"].filter((uid) => bell(uid).length > 0);
const open = () => __all("notifications");
const listed = (uid: string) => Object.values((__read(`notification_state/${uid}`) as MoneyBell | undefined)?.moneyPhones ?? {}).map((p) => p.token);
const phones = (...tokens: string[]) => ({ moneyPhones: Object.fromEntries(tokens.map((token) => [`d_${token}`, { token, platform: "android", seenAt: 100 }])) });
const expense = { id: "ev1", at: 0, act: "added", what: "expense", key: "expense#x1", amount: 4500, category: "Rent", description: "Office rent", account: "DTS bank" };
const tell = (token: string, over: Record<string, unknown> = {}) => call("POST", token, { action: "tell", event: { ...expense, at: Date.now(), ...over } });

beforeEach(() => {
  __reset(); h.tokens.clear(); h.pushed.length = 0; h.dead.clear(); h.broken.clear(); h.changed.clear(); h.signIns = "up"; delete process.env.CRON_SECRET;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at("2026-12-23T11:00:00"));
  for (const [uid, name, role] of [["srinu", "Srinu", "tech_admin"], ["gov", "Govardhan", "sales_admin"], ["boss", "Boss", "main_admin"], ["acc", "Accounts", "accounts_admin"], ["mem", "Member", "tech_member"]]) {
    __seed(`users/${uid}`, { name, role, isActive: true });
    h.tokens.set(`t_${uid}`, uid);
  }
  __seed("users/old", { name: "Old", role: "sales_admin", isActive: false });
  h.tokens.set("t_old", "old");
  __seed("notification_state/srinu", { clearedUpTo: 7, ...phones("phoneS") });
  __seed("notification_state/gov", phones("phoneG", "tabG"));
  // DTS-OS's own devices are another app's: never rung from here.
  __seed("fcmTokens/osB", { userId: "boss", token: "osB" });
});
afterEach(() => { vi.useRealTimers(); });

describe("who may tell", () => {
  it("only a signed-in, active money admin", async () => {
    expect((await call("POST", undefined, { action: "tell", event: expense })).statusCode).toBe(401);
    expect((await call("POST", "nobody", { action: "tell", event: expense })).statusCode).toBe(401);
    expect((await tell("t_mem")).statusCode).toBe(403);
    expect((await tell("t_old")).statusCode).toBe(403);
    expect((await tell("t_srinu", { act: "burn" })).statusCode).toBe(400);
    expect((await call("POST", "t_srinu", { action: "wipe" })).statusCode).toBe(400);
    expect((await call("PUT", "t_srinu")).statusCode).toBe(405);
    expect(told()).toEqual([]);
    expect(open()).toEqual([]);
  });
  it("answers the two apps' addresses and no other page's", async () => {
    expect((await call("OPTIONS", undefined, undefined, { origin: "https://dtsmoney.vercel.app" })).headers["Access-Control-Allow-Origin"]).toBe("https://dtsmoney.vercel.app");
    expect((await call("OPTIONS", undefined, undefined, { origin: "https://dreamteamos.vercel.app" })).headers["Access-Control-Allow-Origin"]).toBe("https://dreamteamos.vercel.app");
    expect((await call("OPTIONS", undefined, undefined, { origin: "https://dtsmoney.vercel.app.evil.example" })).headers).not.toHaveProperty("Access-Control-Allow-Origin");
  });
});

describe("an expense was added", () => {
  it("is in the bell of each of the four admins, and on every phone with the app", async () => {
    const r = await tell("t_srinu");
    expect(r.body).toMatchObject({ told: 4, rang: 3 });
    expect(told()).toEqual(["acc", "boss", "gov", "srinu"]);
    expect(bell("gov")).toEqual([{
      type: "money_added", title: "₹4,500 spent · Rent", body: "Office rent · DTS bank · added by Srinu", at: Date.now(), key: "expense#x1", what: "expense", category: "Rent",
    }]);
    expect(__read("notification_state/srinu")!.clearedUpTo).toBe(7); // DTS-OS's own part of that document
    expect(h.pushed.map((p) => p.token).sort()).toEqual(["phoneG", "phoneS", "tabG"]);
    expect(h.pushed.find((p) => p.token === "phoneG")).toMatchObject({ data: { app: "money", title: "₹4,500 spent · Rent", link: "/money?entry=expense%23x1" }, webpush: { headers: { Urgency: "high" } } });
  });
  it("the one who did it has it as already read, and their phone hears it quietly", async () => {
    await tell("t_srinu");
    expect(bell("srinu")[0]).toMatchObject({ read: true, own: true });
    expect(h.pushed.find((p) => p.token === "phoneS")).toMatchObject({ data: { own: "1" }, webpush: { headers: { Urgency: "normal" } } });
    expect(h.pushed.find((p) => p.token === "phoneG")!.data).not.toHaveProperty("own");
  });
  it("sent twice (a bad connection), it is told once", async () => {
    const when = Date.now();
    await tell("t_srinu", { at: when });
    expect((await tell("t_srinu", { at: when })).body).toMatchObject({ told: 0, rang: 0 });
    expect(["acc", "boss", "gov", "srinu"].map((uid) => bell(uid).length)).toEqual([1, 1, 1, 1]);
    expect(open()).toHaveLength(2);
    expect(h.pushed).toHaveLength(3);
  });
  it("a bell that cannot be written keeps it from nobody else, and has it when it is sent again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const when = Date.now();
    h.broken.add("notification_state/boss");
    expect((await tell("t_srinu", { at: when })).statusCode).toBe(500);
    expect(told()).toEqual(["acc", "gov", "srinu"]);
    expect(h.pushed).toHaveLength(3);
    h.broken.clear();
    expect((await tell("t_srinu", { at: when })).body).toMatchObject({ told: 1, rang: 0 });
    expect(told()).toEqual(["acc", "boss", "gov", "srinu"]);
  });
  it("a phone whose clock runs ahead does not stay on top of the list", async () => {
    await tell("t_srinu", { id: "ahead", at: Date.now() + 40 * 86_400_000, amount: 1 });
    vi.setSystemTime(Date.now() + 1000);
    await tell("t_srinu", { id: "now", amount: 2 });
    expect(bell("gov").map((n) => n.title)).toEqual(["₹2 spent · Rent", "₹1 spent · Rent"]);
  });
  it("the bell keeps the last ones, and does not tell again what fell off", async () => {
    const first = Date.now();
    for (let i = 0; i < NEWS_KEPT + 2; i++) { vi.setSystemTime(first + i * 1000); await tell("t_srinu", { id: `e${i}`, amount: i + 1 }); }
    const had = bell("gov").map((n) => n.title);
    expect(had).toHaveLength(NEWS_KEPT);
    expect([had[0], had[NEWS_KEPT - 1]]).toEqual([`₹${NEWS_KEPT + 2} spent · Rent`, "₹3 spent · Rent"]);
    expect((await tell("t_srinu", { id: "e0", at: first, amount: 1 })).body).toMatchObject({ told: 0, rang: 0 });
  });
  it("switched off, the phone stays quiet and the bell keeps it", async () => {
    __seed("users/gov", { name: "Govardhan", role: "sales_admin", isActive: true, moneyNotify: { entries: false } });
    __seed("users/srinu", { name: "Srinu", role: "tech_admin", isActive: true, moneyNotify: { own: false } });
    expect((await tell("t_srinu")).body).toMatchObject({ told: 4, rang: 0 });
    expect((await tell("t_gov", { id: "ev2" })).body).toMatchObject({ told: 4, rang: 3 }); // Srinu's phone, and Govardhan's own two
  });
  it("a phone that is gone is forgotten", async () => {
    h.dead.add("tabG");
    expect((await tell("t_srinu")).body).toMatchObject({ rang: 2 });
    expect(listed("gov")).toEqual(["phoneG"]);
    expect(bell("gov")).toHaveLength(1);
  });
  it("a phone that changed hands rings once, for the last who opened the app on it", async () => {
    __seed("notification_state/gov", { moneyPhones: { x: { token: "phoneS", platform: "android", seenAt: 99 }, y: { token: "phoneG", platform: "android", seenAt: 100 } } });
    expect((await tell("t_gov")).body).toMatchObject({ told: 4, rang: 2 });
    expect(h.pushed.map((p) => [p.token, p.data.own])).toEqual(expect.arrayContaining([["phoneS", undefined], ["phoneG", "1"]]));
  });
  it("a phone from before the password was changed stays silent until its owner opens the app on it again", async () => {
    const changed = at("2026-12-22T18:00:00");
    h.changed.set("gov", new Date(changed).toUTCString());
    const phone = (token: string, seenAt: number) => ({ token, platform: "android", seenAt });
    // Lost at noon; the new phone's clock is two minutes behind the server's.
    __seed("notification_state/gov", { moneyPhones: { lost: phone("lost", changed - 6 * 3_600_000), mine: phone("mine", changed - 2 * 60_000) } });
    expect((await tell("t_srinu")).body).toMatchObject({ told: 4, rang: 2 });
    expect(h.pushed.map((p) => p.token).sort()).toEqual(["mine", "phoneS"]);
    expect(bell("gov")).toHaveLength(1);
    // Found again, and opened with the new password.
    __seed("notification_state/gov", { moneyPhones: { lost: phone("lost", changed + 60_000) } });
    expect((await tell("t_srinu", { id: "ev2" })).body).toMatchObject({ rang: 2 });
  });
  it("when nobody can say since when a sign-in counts, the phones ring without a figure and the bell has all of it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    h.signIns = "down";
    expect((await tell("t_srinu")).body).toMatchObject({ told: 4, rang: 3 });
    expect([...new Set(h.pushed.map((p) => `${p.data.title}. ${p.data.body}`))]).toEqual(["News from the money book. Open the app to read it."]);
    expect(bell("gov")[0].title).toBe("₹4,500 spent · Rent");
  });
  it("a phone of somebody who can no longer sign in is not rung", async () => {
    __seed("notification_state/acc", { moneyPhones: { old: { token: "old", platform: "android", seenAt: Date.now() } } });
    expect((await tell("t_srinu")).body).toMatchObject({ told: 4, rang: 3 });
    expect(h.pushed.map((p) => p.token)).not.toContain("old");
  });
  it("a deleted entry opens the book, not an entry that is gone", async () => {
    await tell("t_gov", { act: "deleted" });
    expect(bell("srinu")[0].title).toBe("Deleted: ₹4,500 · Rent");
    expect(bell("srinu")[0]).not.toHaveProperty("key");
    expect(open()[0].link).not.toContain("entry=");
    expect(h.pushed[0].data.link).toBe("/money");
  });
  it("news from a phone that was away for weeks is not told any more", async () => {
    expect((await tell("t_srinu", { at: Date.now() - 20 * 86_400_000 })).body).toMatchObject({ told: 0 });
    expect(told()).toEqual([]);
  });
});

describe("DTS-OS's bell, which the whole staff can read", () => {
  it("says who did what to an admin without the app, and to nobody else", async () => {
    await tell("t_srinu");
    expect(open().sort((a, b) => String(a.userId).localeCompare(String(b.userId)))).toMatchObject([
      { userId: "acc", type: "money_added", title: "Srinu added an expense", message: "Open Income & Expenses to see it.", read: false, link: "/accounts/money?entry=expense%23x1" },
      { userId: "boss", title: "Srinu added an expense", link: "/main-admin/money?entry=expense%23x1" },
    ]);
    await tell("t_boss", { id: "ev2" });
    expect(open().filter((x) => String(x.title).startsWith("Boss")).map((x) => x.userId)).toEqual(["acc"]); // not to themselves
  });
  it("holds no figure and no word of an entry, whatever was done", async () => {
    const entry = { amount: 84211, before: 73999, category: "Rent", description: "Office rent", party: "Ramesh", account: "HDFC", to: "Cash box", day: "2026-12-20" };
    const all = [
      { act: "added" }, { act: "changed" }, { act: "deleted" }, { act: "added", what: "income" }, { act: "added", what: "transfer" },
      { act: "balance", what: undefined, accounts: [{ name: "HDFC", amount: 84211 }, { name: "Cash box", amount: 73999 }] }, { act: "checked", what: undefined },
    ];
    for (const [i, over] of all.entries()) await tell("t_srinu", { ...entry, ...over, id: `e${i}` });
    expect(bell("gov")).toHaveLength(all.length);
    expect(open().filter((x) => x.userId === "boss").map((x) => x.title).sort()).toEqual([
      "Srinu added a transfer", "Srinu added an expense", "Srinu added an income entry", "Srinu changed an expense", "Srinu checked an account against the bank", "Srinu deleted an expense", "Srinu typed what the accounts hold",
    ]);
    const said = open().map((x) => `${x.title} ${x.message}`).join(" ");
    expect(said).not.toMatch(/\d|₹|Rent|Office|Ramesh|HDFC|Cash/);
    expect(new Set(open().flatMap((x) => Object.keys(x)))).toEqual(new Set(["id", "userId", "type", "title", "message", "read", "link", "createdAt"]));
  });
});

it("a test rings the caller's own phones only, and leaves nothing in the bell", async () => {
  expect((await call("POST", "t_gov", { action: "test" })).body).toMatchObject({ phones: 2, rang: 2 });
  expect((await call("POST", "t_gov", { action: "test", token: "tabG" })).body).toMatchObject({ phones: 1, rang: 1 });
  expect((await call("POST", "t_gov", { action: "test", token: "phoneS" })).body).toMatchObject({ phones: 0, rang: 0 });
  expect(told()).toEqual([]);
});

describe("the daily notices", () => {
  const book = () => {
    __seed("money_accounts/bank", { name: "DTS bank", kind: "bank", openingBalance: 100000, openingDate: "2026-12-23", salesLand: true, order: 1 });
    __seed("money_accounts/cash", { name: "Cash", kind: "cash", openingBalance: 5000, openingDate: "2026-12-23", order: 2 });
  };
  const evening = (day = "2026-12-23") => { vi.setSystemTime(at(`${day}T20:45:00`)); return call("GET"); };
  const morning = (day: string) => { vi.setSystemTime(at(`${day}T09:40:00`)); return call("GET"); };

  it("the evening: the day in one line, with the sales and salaries that moved by themselves", async () => {
    book();
    __seed("expenses/a", { date: "2026-12-23", category: "Travel", description: "Auto", amount: 500.5, accountId: "cash", createdAt: stamp("2026-12-23T12:00:00") });
    __seed("other_income/b", { date: "2026-12-23", category: "Refund", description: "Meta", amount: 1000, accountId: "bank", createdAt: stamp("2026-12-23T12:00:00") });
    __seed("money_transfers/t", { date: "2026-12-23", amount: 2000, fromId: "bank", toId: "cash", createdAt: stamp("2026-12-23T12:00:00") });
    __seed("expenses/older", { date: "2026-12-01", category: "Travel", description: "Before the start", amount: 9999, accountId: "cash" });
    __seed("leads/l1", { saleDone: true, lastUpdated: stamp("2026-12-23T15:00:00"), displayName: "Sri Sai", assignedTo: "s", saleItems: [{ saleId: "s1", amount: 3000, category: "poster_development", verificationStatus: "verified", submittedAt: stamp("2026-12-23T15:00:00") }] });
    __seed("payroll_lines/p1", { memberName: "Asha", month: "2026-11", netSalary: 10000, paymentStatus: "completed", paidAt: stamp("2026-12-23T00:10:00") });
    const r = await evening();
    expect(r.body).toMatchObject({ ran: true, told: 2, rang: 3 });
    // 00:10 here is still the day before in the server's own time; the salary belongs to the 23rd.
    expect(bell("gov")).toEqual([{ type: "money_evening", title: "Today: ₹4,000 in, ₹10,500.50 out", body: "The accounts hold ₹98,499.50.", at: Date.now() }]);
    expect(told()).toEqual(["gov", "srinu"]); // nobody without the app
    expect(open()).toEqual([]);
  });
  it("the evening says the same while the leads have no index yet", async () => {
    book();
    __missingIndex("leads");
    __seed("leads/l1", { saleDone: true, lastUpdated: stamp("2026-12-23T15:00:00"), displayName: "Sri Sai", assignedTo: "s", saleItems: [{ saleId: "s1", amount: 3000, paidBy: "cash", category: "poster_development", verificationStatus: "verified", submittedAt: stamp("2026-12-23T15:00:00") }] });
    expect((await evening()).body).toMatchObject({ ran: true, told: 2 });
    expect(bell("gov")[0].body).toBe("Today: ₹3,000 in, by itself. No expense was added today. The accounts hold ₹1,08,000.");
  });
  it("comes once a day, in its own hours, and only once the book has begun", async () => {
    expect((await evening()).body).toMatchObject({ ran: true, told: 0 });
    book();
    expect((await evening()).body).toMatchObject({ ran: false, why: "done today" });
    expect((await evening("2026-12-24")).body).toMatchObject({ ran: true, told: 2 });
    expect(bell("gov")[0]).toMatchObject({ title: "Spent anything today?", open: "add=expense" });
    expect(h.pushed[h.pushed.length - 1].data.link).toBe("/money?add=expense");
    vi.setSystemTime(at("2026-12-24T15:00:00"));
    expect((await call("GET")).statusCode).toBe(202);
  });
  it("a Sunday or a holiday with nothing on it is a day off", async () => {
    book();
    expect((await evening("2026-12-27")).body).toMatchObject({ ran: true, told: 0 });
    __seed("holidays/2026-12-25", { name: "Christmas" });
    expect((await evening("2026-12-25")).body).toMatchObject({ ran: true, told: 0 });
  });
  it("the first of the month: check the balances, on some days while it waits", async () => {
    book();
    expect((await morning("2027-01-01")).body).toMatchObject({ told: 2 });
    expect(bell("gov")[0]).toMatchObject({ type: "money_check_due", title: "December is over: check the balance", open: "do=check" });
    expect((await morning("2027-01-02")).body).toMatchObject({ told: 0 });
    expect((await morning("2027-01-03")).body).toMatchObject({ told: 2 });
    __seed("money_accounts/bank", { name: "DTS bank", kind: "bank", openingBalance: 1, openingDate: "2026-12-23", salesLand: true, order: 1, checks: [{ date: "2026-12-31", balance: 1, at: 1 }] });
    __seed("money_accounts/cash", { name: "Cash", kind: "cash", openingBalance: 1, openingDate: "2026-12-23", order: 2, checks: [{ date: "2027-01-02", balance: 1, at: 1 }] });
    expect((await morning("2027-01-07")).body).toMatchObject({ told: 0 });
  });
  it("the rent that is not added yet, on its day and three days later", async () => {
    __seed("expenses/r", { date: "2026-12-05", category: "Rent", description: "Office rent Dec", amount: 25000 });
    expect((await morning("2027-01-05")).body).toMatchObject({ told: 0 }); // nobody has typed a balance yet: the book has not begun
    __seed("app_settings/money_reminders", {});
    book();
    expect((await morning("2027-01-05")).body).toMatchObject({ told: 2 });
    expect(bell("gov")[0]).toMatchObject({ type: "money_bills", title: "Office rent Jan: paid this month?", open: "do=bills" });
    expect((await morning("2027-01-06")).body).toMatchObject({ told: 0 });
    __seed("money_accounts/cash", { ...__read("money_accounts/cash"), billsAside: ["2027-01|Rent|office rent"] });
    expect((await morning("2027-01-08")).body).toMatchObject({ told: 0 }); // somebody said "not this month"
    __seed("app_settings/money_reminders", {});
    __seed("money_accounts/cash", { ...__read("money_accounts/cash"), billsAside: ["2026-12|Rent|office rent"] });
    expect((await morning("2027-01-08")).body).toMatchObject({ told: 2 });
  });
  it("switched off, or without the app, nobody is told", async () => {
    book();
    for (const uid of ["srinu", "gov"]) __seed(`users/${uid}`, { ...__read(`users/${uid}`), moneyNotify: { evening: false } });
    expect((await evening()).body).toMatchObject({ told: 0 });
  });
  describe("what somebody asked Nidhi to be reminded of", () => {
    const noted = (uid: string, all: Record<string, unknown>) => __seed(`notification_state/${uid}`, { ...__read(`notification_state/${uid}`), moneyReminders: all });
    const kept = (uid: string) => (__read(`notification_state/${uid}`) as { moneyReminders?: Record<string, { told?: string }> }).moneyReminders ?? {};
    const gst = { what: "Pay the GST", date: "2026-12-24", at: 1 };

    it("rings on its day, for the one who asked and nobody else, once, whatever is switched off", async () => {
      noted("gov", { r1: gst });
      __seed("users/gov", { ...__read("users/gov"), moneyNotify: { entries: false, own: false, evening: false, reminders: false } });
      expect((await morning("2026-12-23")).body).toMatchObject({ ran: true, told: 0 });
      expect((await morning("2026-12-24")).body).toMatchObject({ ran: true, told: 1, rang: 2 }); // the book has not even begun
      expect(bell("gov")).toMatchObject([{ type: "money_asked", title: "Pay the GST", body: "You asked Nidhi to remind you today." }]);
      expect(told()).toEqual(["gov"]);
      expect(h.pushed.map((p) => p.data.title)).toEqual(["Pay the GST", "Pay the GST"]);
      expect(kept("gov").r1).toMatchObject({ ...gst, told: "2026-12-24" });
      expect(open()).toEqual([]);
      expect((await evening("2026-12-24")).body).toMatchObject({ ran: true, told: 0 });
      expect((await morning("2026-12-25")).body).toMatchObject({ ran: true, told: 0 });
    });
    it("asked for after the morning's round, it comes in the evening", async () => {
      noted("gov", { r1: gst });
      await morning("2026-12-24");
      noted("gov", { ...kept("gov"), r2: { what: "Call the bank", date: "2026-12-24", at: 2 }, r3: { what: "Next week", date: "2026-12-31", at: 3 } });
      expect((await evening("2026-12-24")).body).toMatchObject({ told: 1 });
      expect(bell("gov").map((n) => n.title)).toEqual(["Call the bank", "Pay the GST"]);
      expect(kept("gov").r3.told).toBeUndefined();
    });
    it("the day the server was down is made good the day after, several in one", async () => {
      noted("gov", { r1: gst, r2: { what: "Call the bank", date: "2026-12-25", at: 2 } });
      await morning("2026-12-25");
      expect(bell("gov")).toMatchObject([{ title: "2 reminders for today", body: "Pay the GST and Call the bank." }]);
    });
    it("without the app: DTS-OS's bell says that there is one, and not what; the words are where only that person can read", async () => {
      noted("boss", { r1: gst });
      expect((await morning("2026-12-24")).body).toMatchObject({ told: 1, rang: 0 });
      expect(bell("boss")).toMatchObject([{ title: "Pay the GST" }]);
      expect(open()).toHaveLength(1);
      expect(open()[0]).toMatchObject({ userId: "boss", type: "money_asked", title: "A reminder in the money book", link: "/main-admin/money" });
      expect(JSON.stringify(open())).not.toContain("GST");
      expect(kept("boss").r1.told).toBe("2026-12-24");
    });
  });
  it("with a secret set, only its holder may start them; a failure can be tried again", async () => {
    process.env.CRON_SECRET = "s3cret";
    vi.setSystemTime(at("2026-12-23T20:45:00"));
    expect((await call("GET")).statusCode).toBe(401);
    expect((await call("GET", "s3cret")).body).toMatchObject({ ran: true });
  });
});

describe("the key of My details", () => {
  const ask = async (token: string | undefined, of: unknown) => { const r = await call("POST", token, { action: "key", of }); return { code: r.statusCode, key: (r.body as { key?: string }).key, cache: r.headers["Cache-Control"] }; };
  it("one for the company, the same for every admin and for ever; one for each person alone", async () => {
    const first = await ask("t_srinu", "company");
    expect(first.code).toBe(200); expect(Buffer.from(first.key!, "base64")).toHaveLength(32); expect(first.cache).toBe("no-store");
    expect((await ask("t_gov", "company")).key).toBe(first.key);
    const mine = await ask("t_srinu", "me");
    expect(mine.key).not.toBe(first.key); expect((await ask("t_srinu", "me")).key).toBe(mine.key); expect((await ask("t_gov", "me")).key).not.toBe(mine.key);
  });
  it("nobody else gets one, and no key of somebody else can be named", async () => {
    for (const t of ["t_mem", "t_old", undefined]) { const r = await ask(t, "company"); expect(r.code).toBeGreaterThanOrEqual(401); expect(r.key).toBeUndefined(); }
    for (const whose of ["gov", "", null, { x: 1 }]) expect((await ask("t_srinu", whose)).code).toBe(400);
    expect(__all("money_vault_keys")).toHaveLength(0);
  });
});

describe("limits, the week, and a bill answered on its notice (2026-12-25)", () => {
  const secret = "{\"private_key\":\"made up\"}";
  beforeEach(() => { process.env.FIREBASE_SERVICE_ACCOUNT_KEY = secret; });
  afterEach(() => { delete process.env.FIREBASE_SERVICE_ACCOUNT_KEY; });
  const book = (over: object = {}) => {
    __seed("money_accounts/bank", { name: "DTS bank", kind: "bank", openingBalance: 100000, openingDate: "2026-12-01", salesLand: true, order: 1 });
    __seed("money_accounts/cash", { name: "Cash", kind: "cash", openingBalance: 5000, openingDate: "2026-12-01", order: 2, ...over });
  };
  const evening = (day: string) => { vi.setSystemTime(at(`${day}T20:45:00`)); return call("GET"); };
  const morning = (day: string) => { vi.setSystemTime(at(`${day}T09:40:00`)); return call("GET"); };
  const wants = (uid: string, moneyNotify: object) => __seed(`users/${uid}`, { ...__read(`users/${uid}`), moneyNotify });
  const spend = (id: string, date: string, amount: number, category = "Travel") => __seed(`expenses/${id}`, { date, category, description: id, amount, accountId: "cash", createdAt: stamp(`${date}T12:00:00`) });
  const rent = () => __seed("expenses/rent", { date: "2026-11-24", category: "Rent", description: "Office rent Nov", amount: 25000, accountId: "bank" });

  it("a limit a phone noticed is told to all four, once, whichever phones noticed it", async () => {
    const low = { id: "low_cash_2026-12-23", act: "limit", what: undefined, key: undefined, category: undefined, description: undefined, amount: 800, before: 1000, account: "Cash" };
    wants("gov", { limits: false });
    expect((await tell("t_srinu", low)).body).toMatchObject({ told: 4, rang: 1 });
    expect((await tell("t_gov", low)).body).toMatchObject({ told: 0 });
    expect(bell("srinu")[0]).toMatchObject({ type: "money_low", title: "Cash is down to ₹800" }); expect(bell("srinu")[0].own).toBeUndefined();
    expect(JSON.stringify(open().map((n) => [n.title, n.message]))).not.toMatch(/800|Cash/);
  });
  it("a large expense is said louder, also to whoever hears no other entries", async () => {
    __seed("money_settings/book", { big: 4000 });
    wants("gov", { entries: false });
    await tell("t_srinu");
    expect(bell("gov")[0].title).toBe("Large expense: ₹4,500 · Rent");
    expect(h.pushed.map((p) => p.token).sort()).toEqual(["phoneG", "phoneS", "tabG"]);
    h.pushed.length = 0;
    await tell("t_srinu", { id: "ev2", amount: 100 });
    expect(bell("gov").some((n) => n.title === "₹100 spent · Rent")).toBe(true); expect(h.pushed.map((p) => p.token)).toEqual(["phoneS"]);
  });
  it("the evening finds what no open page saw, and does not say again what one did", async () => {
    book({ lowAt: 1000 });
    __seed("money_settings/book", { budgets: { Travel: 5000 } });
    spend("a", "2026-12-23", 4600);
    await tell("t_srinu", { id: "low_cash_2026-12-23", act: "limit", what: undefined, amount: 400, before: 1000, account: "Cash" });
    await evening("2026-12-23");
    expect(bell("gov").map((n) => n.type).sort()).toEqual(["money_budget", "money_evening", "money_low"]);
    expect(bell("gov").find((n) => n.type === "money_budget")).toMatchObject({ title: "Travel: ₹400 left of its budget", open: "do=budget" });
    expect(bell("boss").map((n) => n.type).sort()).toEqual(["money_budget", "money_low"]); // without the app: limits, and no daily notice
    await evening("2026-12-24");
    expect(bell("gov").filter((n) => n.type !== "money_evening")).toHaveLength(2);
  });
  it("what is added after the evening has looked is told on the next one, once, and not when a page told it that night", async () => {
    book({ lowAt: 1000 });
    __seed("money_settings/book", { budgets: { Travel: 5000 } });
    await evening("2026-12-23");
    expect(bell("gov").filter((n) => n.type !== "money_evening")).toEqual([]);
    spend("late", "2026-12-23", 4600); // at 23:00, with the day of that evening
    await tell("t_srinu", { id: "low_cash_2026-12-23", act: "limit", what: undefined, amount: 400, before: 1000, account: "Cash" });
    await evening("2026-12-24");
    expect(bell("gov").map((n) => n.type).filter((t) => t !== "money_evening").sort()).toEqual(["money_budget", "money_low"]);
    await evening("2026-12-25");
    expect(bell("gov").filter((n) => n.type !== "money_evening")).toHaveLength(2);
    expect(__read("money_settings/seen")).toMatchObject({ day: "2026-12-25" });
    expect(__read("money_settings/book")).toEqual({ budgets: { Travel: 5000 } });
  });
  it("Sunday: the week for whoever wants it, the day for the others", async () => {
    book(); spend("a", "2026-12-21", 600); spend("b", "2026-12-22", 100, "Food"); spend("c", "2026-12-16", 1000); spend("d", "2026-12-27", 50);
    wants("srinu", { week: false });
    await evening("2026-12-27");
    expect(bell("gov")).toMatchObject([{ type: "money_week", title: "This week: ₹750 spent", body: "Most on Travel: ₹650. ₹250 less than last week." }]);
    expect(bell("srinu").map((n) => n.type)).toEqual(["money_evening"]);
  });
  it("no word of last week when the book began in it", async () => {
    book(); __seed("money_accounts/cash", { name: "Cash", kind: "cash", openingBalance: 5000, openingDate: "2026-12-16", order: 2 }); spend("a", "2026-12-21", 600);
    await evening("2026-12-27");
    expect(bell("gov")[0].body).toBe("Everything is in the book.");
  });
  it("in the quiet hours an Android phone gets it without a sound, an iPhone not at all; the bell has it; a test rings", async () => {
    wants("gov", { quiet: { from: "10:00", to: "12:00" } });
    __seed("notification_state/gov", { moneyPhones: { a: { token: "and", platform: "android", seenAt: 100 }, i: { token: "ip", platform: "ios", seenAt: 100 } } });
    await tell("t_srinu");
    expect(h.pushed.find((p) => p.token === "and")!.data.quiet).toBe("1");
    expect(h.pushed.map((p) => p.token)).not.toContain("ip"); expect(bell("gov")).toHaveLength(1);
    h.pushed.length = 0;
    await call("POST", "t_gov", { action: "test" });
    expect(h.pushed.map((p) => [p.token, p.data.quiet])).toEqual([["and", undefined], ["ip", undefined]]);
  });

  describe("Paid, or Tomorrow", () => {
    const answer = (over: object = {}) => { const { who: uid, bill, day, ticket } = h.pushed.find((p) => p.token === "phoneG")!.data; return call("POST", undefined, { action: "later", uid, bill, day, ticket, ...over }); };
    it("one bill brings what the phone needs to answer it; the bell keeps none of that", async () => {
      book(); rent();
      await morning("2026-12-24");
      const { data } = h.pushed.find((p) => p.token === "phoneG")!;
      expect(data).toMatchObject({ title: "Office rent Dec: paid this month?", link: "/money?do=bills", bill: "Rent|office rent", who: "gov", day: "2026-12-24" });
      expect(data.ticket.length).toBeGreaterThan(30);
      expect(JSON.stringify(bell("gov"))).not.toContain(data.ticket);
    });
    it("Tomorrow: said again the next morning to that person alone, then forgotten", async () => {
      book(); rent();
      await morning("2026-12-24");
      expect((await answer()).statusCode).toBe(200);
      h.pushed.length = 0;
      expect((await morning("2026-12-25")).body).toMatchObject({ told: 1, rang: 2 });
      expect(h.pushed.map((p) => p.token).sort()).toEqual(["phoneG", "tabG"]);
      expect(Object.keys((__read("notification_state/gov") as MoneyBell).moneyLater ?? {})).toHaveLength(0);
      expect((await morning("2026-12-26")).body).toMatchObject({ told: 0 });
    });
    it("Tomorrow, and paid meanwhile: nothing is said", async () => {
      book(); rent();
      await morning("2026-12-24"); await answer();
      __seed("expenses/dec", { date: "2026-12-24", category: "Rent", description: "Office rent Dec", amount: 25000, accountId: "bank" });
      expect((await morning("2026-12-25")).body).toMatchObject({ told: 0 });
    });
    it("only with its own ticket, for its own person, bill and day, and not for ever", async () => {
      book(); rent();
      await morning("2026-12-24");
      for (const over of [{ uid: "srinu" }, { bill: "Rent|x" }, { day: "2026-12-23" }, { ticket: "" }, { ticket: "x".repeat(43) }, { ticket: undefined }, { uid: "a/b" }]) expect((await answer(over)).statusCode).toBe(403);
      vi.setSystemTime(at("2026-12-28T09:00:00"));
      expect((await answer()).statusCode).toBe(410);
      expect(__read("notification_state/gov")).not.toHaveProperty("moneyLater");
    });
    it("a phone nobody can vouch for gets no bill and no ticket; more than three bills are one notice", async () => {
      book(); rent(); h.signIns = "down"; vi.spyOn(console, "error").mockImplementation(() => undefined);
      await morning("2026-12-24");
      expect(h.pushed[0].data).not.toHaveProperty("bill"); expect(h.pushed[0].data).not.toHaveProperty("ticket");
      h.signIns = "up"; h.pushed.length = 0;
      for (const [i, c] of ["Rent", "Electricity", "Internet & phone", "Software/Tools"].entries()) __seed(`expenses/m${i}`, { date: "2026-11-25", category: c, description: `Thing ${"abcd"[i]}`, amount: 100 + i, accountId: "bank" });
      await morning("2026-12-25");
      expect(h.pushed.filter((p) => p.token === "phoneG").map((p) => p.data.title)).toEqual(["4 usual bills are not added yet"]);
    });
  });
});
