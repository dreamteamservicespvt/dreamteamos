/**
 * Linking a Team Lead login to a personal account, and opening one from the other without a password (2026-12-23).
 * `api/staff-account` signs a person into another account here, so every way round it is tried: another team, a
 * browser-written `personalUid`, a half link, an inactive account.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const users = new Map<string, Record<string, unknown>>();
  const claims = new Map<string, Record<string, unknown>>();
  const admin = {
    apps: [{}],
    initializeApp: () => undefined,
    credential: { cert: () => ({}) },
    auth: () => ({
      verifyIdToken: async (t: string) => { if (!users.has(t)) throw new Error("bad token"); return { uid: t }; },
      getUser: async (uid: string) => {
        if (!claims.has(uid)) throw Object.assign(new Error("gone"), { code: "auth/user-not-found" });
        return { uid, customClaims: claims.get(uid) };
      },
      setCustomUserClaims: async (uid: string, c: Record<string, unknown>) => { claims.set(uid, c); },
      createCustomToken: async (uid: string) => `signin:${uid}`,
    }),
    firestore: () => {
      const doc = (id: string) => ({ id, get: async () => ({ exists: users.has(id), data: () => users.get(id) }) });
      return {
        collection: () => ({ doc }),
        batch: () => {
          const ops: (() => void)[] = [];
          return {
            update: (ref: { id: string }, data: Record<string, unknown>) => ops.push(() => users.set(ref.id, { ...users.get(ref.id), ...data })),
            commit: async () => ops.forEach((o) => o()),
          };
        },
      };
    },
  };
  return { users, claims, admin };
});
vi.mock("firebase-admin", () => ({ default: h.admin }));
import handler from "../../api/staff-account";

async function call(as: string, body: Record<string, unknown>) {
  const res = {
    statusCode: 200, body: {} as { uid?: string; token?: string; error?: string },
    setHeader: () => res, status(c: number) { res.statusCode = c; return res; }, json(b: typeof res.body) { res.body = b; return res; }, end() { return res; },
  };
  await (handler as unknown as (req: unknown, r: typeof res) => Promise<unknown>)({ method: "POST", headers: { authorization: `Bearer ${as}` }, body }, res);
  return res;
}
const add = (uid: string, data: Record<string, unknown>) => { h.users.set(uid, { isActive: true, ...data }); h.claims.set(uid, {}); };
const link = () => call("ta", { action: "link", leadUid: "lead", memberUid: "asha" });

beforeEach(() => {
  h.users.clear(); h.claims.clear();
  add("ta", { role: "tech_admin" }); add("ta2", { role: "tech_admin" });
  add("lead", { role: "tech_team_leader", createdBy: "ta" }); add("asha", { role: "tech_member", createdBy: "ta" });
  add("ravi", { role: "tech_member", createdBy: "ta" }); add("lead2", { role: "tech_team_leader", createdBy: "ta" });
});

describe("link", () => {
  it("joins the two logins and each opens the other, and only the other", async () => {
    h.claims.set("asha", { keep: 1 });
    expect((await link()).statusCode).toBe(200);
    expect(h.users.get("lead")?.personalUid).toBe("asha");
    expect(h.users.get("asha")?.leadUid).toBe("lead");
    expect(h.claims.get("asha")).toEqual({ keep: 1, dtsLink: "lead" });
    expect((await call("lead", { action: "switch", uid: "ta" })).body).toEqual({ uid: "asha", token: "signin:asha" });
    expect((await call("asha", { action: "switch" })).body.token).toBe("signin:lead");
  });

  it("only the team's own Tech Admin, a Team Lead with a member, active, and one to one", async () => {
    const body = { action: "link", leadUid: "lead", memberUid: "asha" };
    for (const who of ["lead", "asha", "ravi"]) expect((await call(who, body)).statusCode).toBe(403);
    expect((await call("ta2", body)).statusCode).toBe(404);
    expect((await call("ta", { ...body, memberUid: "lead2" })).statusCode).toBe(404);
    expect((await call("ta", { ...body, memberUid: "ta" })).statusCode).toBe(404);
    expect((await call("ta", { ...body, leadUid: "ravi" })).statusCode).toBe(404);
    expect((await call("nobody", body)).statusCode).toBe(401);
    h.users.set("asha", { ...h.users.get("asha"), isActive: false });
    expect((await link()).statusCode).toBe(409);
    h.users.set("asha", { ...h.users.get("asha"), isActive: true });
    await link();
    expect((await call("ta", { ...body, leadUid: "lead2" })).statusCode).toBe(409);
    expect((await call("ta", { ...body, memberUid: "ravi" })).statusCode).toBe(409);
    expect((await link()).statusCode).toBe(200);
  });

  it("a member whose Team Lead login was deleted can be linked to a new one", async () => {
    await link();
    h.users.delete("lead"); h.claims.delete("lead");
    expect((await call("asha", { action: "switch" })).statusCode).toBe(403);
    expect((await call("ta", { action: "link", leadUid: "lead2", memberUid: "asha" })).statusCode).toBe(200);
  });
});

describe("switch refuses", () => {
  it("a link written only in the browser's documents", async () => {
    h.users.set("ravi", { ...h.users.get("ravi"), leadUid: "lead" });
    h.users.set("lead", { ...h.users.get("lead"), personalUid: "ravi" });
    expect((await call("ravi", { action: "switch" })).statusCode).toBe(403);
  });

  it("a one-sided link, an inactive account, a changed team or role, and after unlinking", async () => {
    await link();
    const was = h.users.get("asha")!;
    for (const change of [{ isActive: false }, { createdBy: "ta2" }, { role: "tech_admin" }]) {
      h.users.set("asha", { ...was, ...change });
      expect((await call("lead", { action: "switch" })).statusCode).toBe(403);
    }
    h.users.set("asha", was);
    h.claims.set("asha", {});
    expect((await call("lead", { action: "switch" })).statusCode).toBe(403);
    await link();
    expect((await call("ta", { action: "unlink", leadUid: "lead" })).statusCode).toBe(200);
    expect(h.users.get("lead")?.personalUid).toBeNull();
    expect(h.users.get("asha")?.leadUid).toBeNull();
    for (const who of ["lead", "asha"]) expect((await call(who, { action: "switch" })).statusCode).toBe(403);
  });

  it("an unlink after the personal account was deleted still frees the lead", async () => {
    await link();
    h.users.delete("asha"); h.claims.delete("asha");
    expect((await call("ta", { action: "unlink", leadUid: "lead" })).statusCode).toBe(200);
    expect((await call("ta", { action: "link", leadUid: "lead", memberUid: "ravi" })).statusCode).toBe(200);
  });

  it("an unknown action never falls through to creating an account", async () => {
    expect((await call("ta", { action: "x", email: "a@b.co", password: "secret1", role: "tech_member" })).statusCode).toBe(400);
  });
});
