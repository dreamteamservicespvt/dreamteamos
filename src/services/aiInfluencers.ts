/**
 * AI Influencers & Products storage (2026-12-05). Rules: `utils/aiInfluencers`; module: `ai-accounts.md` §9.25.
 *
 *   ai_influencers/{id}          name, sector, createdOn, accounts[] (link, username, stats history), team, creator
 *   ai_influencer_secrets/{id}   { passwords: { [accountId]: string } } — read only on "Show", like the Flow secrets
 *   ai_products/{id}             name, link, image, the influencers it is promoted on, its post links, team, creator
 *
 * Scoped by `teamAdminUid` (the tech admin's uid), like Daily Operations.
 */
import {
  addDoc, collection, deleteDoc, doc, getDoc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where,
} from "firebase/firestore";
import { db } from "@/services/firebase";
import type { AppUser } from "@/types";
import { teamAdminUidOf } from "@/utils/dailyOps";
import type { SocialAccount, SocialPlatform, SocialStats } from "@/utils/aiInfluencers";
import { withStats } from "@/utils/aiInfluencers";
import type { PostStats, ProductStatus } from "@/utils/aiProducts";
import { withPostStats } from "@/utils/aiProducts";

export const AI_INFLUENCERS = "ai_influencers";
export const AI_INFLUENCER_SECRETS = "ai_influencer_secrets";
export const AI_PRODUCTS = "ai_products";

export interface AiInfluencer {
  id: string;
  name: string;
  sector: string;
  /** yyyy-MM-dd */
  createdOn: string;
  accounts: SocialAccount[];
  teamAdminUid: string;
  createdByUid: string;
  createdByName: string;
}

/** `stats` (2026-12-05): typed views / likes / comments readings, ≤ 30 — only `recordPostStats` adds to it. */
export interface ProductLink { id: string; platform: SocialPlatform; url: string; stats?: PostStats[] }

export interface AiProduct {
  id: string;
  name: string;
  link: string;
  imageUrl?: string | null;
  notes?: string | null;
  influencerIds: string[];
  postLinks: ProductLink[];
  /** 2026-12-05; absent = "promoting" (`utils/aiProducts.statusOf`). */
  status?: ProductStatus | null;
  teamAdminUid: string;
  createdByUid: string;
  createdByName: string;
  /** ms, set on create (2026-12-05) for the "Newest" sort; absent on older products. */
  createdMs?: number;
}

/** The creator, the team leader and the tech admin may edit and see passwords; others in the team only look. */
export function canManage(user: Pick<AppUser, "uid" | "role">, item: { createdByUid: string }): boolean {
  return user.role === "tech_admin" || user.role === "tech_team_leader" || item.createdByUid === user.uid;
}

export function watchInfluencers(teamAdminUid: string, cb: (rows: AiInfluencer[]) => void): () => void {
  return onSnapshot(
    query(collection(db, AI_INFLUENCERS), where("teamAdminUid", "==", teamAdminUid)),
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, accounts: [], ...d.data() } as AiInfluencer))),
    () => cb([]),
  );
}

export function watchProducts(teamAdminUid: string, cb: (rows: AiProduct[]) => void): () => void {
  return onSnapshot(
    query(collection(db, AI_PRODUCTS), where("teamAdminUid", "==", teamAdminUid)),
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, influencerIds: [], postLinks: [], ...d.data() } as AiProduct))),
    () => cb([]),
  );
}

export interface InfluencerInput {
  name: string;
  sector: string;
  createdOn: string;
  accounts: SocialAccount[];
  /** accountId → password typed in the form. Empty string = leave the saved one alone. */
  passwords: Record<string, string>;
}

/** Stats history is never written from the form — only `recordStats` adds to it. */
const accountsForSave = (accounts: SocialAccount[], previous: SocialAccount[] = []) =>
  accounts.map((a) => ({
    id: a.id, platform: a.platform, label: a.label ?? null, url: a.url, username: a.username ?? null,
    stats: previous.find((p) => p.id === a.id)?.stats ?? [],
  }));

async function savePasswords(id: string, passwords: Record<string, string>, keepIds: string[]): Promise<void> {
  const ref = doc(db, AI_INFLUENCER_SECRETS, id);
  const old = (await getDoc(ref).catch(() => null))?.data()?.passwords as Record<string, string> | undefined;
  const next: Record<string, string> = {};
  for (const accId of keepIds) {
    const typed = passwords[accId];
    if (typed) next[accId] = typed;
    else if (old?.[accId]) next[accId] = old[accId];
  }
  await setDoc(ref, { passwords: next, updatedAt: serverTimestamp() });
}

export async function createInfluencer(user: AppUser, input: InfluencerInput): Promise<string> {
  const ref = await addDoc(collection(db, AI_INFLUENCERS), {
    name: input.name.trim(),
    sector: input.sector.trim(),
    createdOn: input.createdOn,
    accounts: accountsForSave(input.accounts),
    teamAdminUid: teamAdminUidOf(user),
    createdByUid: user.uid,
    createdByName: user.name,
    createdAt: serverTimestamp(),
  });
  await savePasswords(ref.id, input.passwords, input.accounts.map((a) => a.id));
  return ref.id;
}

export async function updateInfluencer(row: AiInfluencer, input: InfluencerInput): Promise<void> {
  await updateDoc(doc(db, AI_INFLUENCERS, row.id), {
    name: input.name.trim(),
    sector: input.sector.trim(),
    createdOn: input.createdOn,
    accounts: accountsForSave(input.accounts, row.accounts),
    updatedAt: serverTimestamp(),
  });
  await savePasswords(row.id, input.passwords, input.accounts.map((a) => a.id));
}

export async function deleteInfluencer(row: AiInfluencer): Promise<void> {
  // Secrets first: their rule reads the influencer to know who may touch them.
  await deleteDoc(doc(db, AI_INFLUENCER_SECRETS, row.id)).catch(() => undefined);
  await deleteDoc(doc(db, AI_INFLUENCERS, row.id));
}

export async function getInfluencerPassword(influencerId: string, accountId: string): Promise<string> {
  const snap = await getDoc(doc(db, AI_INFLUENCER_SECRETS, influencerId));
  return (snap.data()?.passwords as Record<string, string> | undefined)?.[accountId] || "";
}

/** Adds one stats reading to an account's history. */
export async function recordStats(row: AiInfluencer, accountId: string, stats: SocialStats): Promise<void> {
  const accounts = row.accounts.map((a) => (a.id === accountId ? withStats(a, stats) : a));
  await updateDoc(doc(db, AI_INFLUENCERS, row.id), { accounts, updatedAt: serverTimestamp() });
}

export type ProductInput = Pick<AiProduct, "name" | "link" | "imageUrl" | "notes" | "influencerIds" | "postLinks" | "status">;

/** The form never writes stats: a kept post keeps its saved readings, a new one starts empty. */
const postsForSave = (posts: ProductLink[], previous: ProductLink[] = []) =>
  posts.map((p) => ({ id: p.id, platform: p.platform, url: p.url, stats: previous.find((x) => x.id === p.id)?.stats ?? [] }));

export async function createProduct(user: AppUser, input: ProductInput): Promise<void> {
  await addDoc(collection(db, AI_PRODUCTS), {
    ...input, name: input.name.trim(), link: input.link.trim(), postLinks: postsForSave(input.postLinks),
    status: input.status ?? "promoting", createdMs: Date.now(),
    teamAdminUid: teamAdminUidOf(user), createdByUid: user.uid, createdByName: user.name, createdAt: serverTimestamp(),
  });
}

export async function updateProduct(row: AiProduct, input: ProductInput): Promise<void> {
  await updateDoc(doc(db, AI_PRODUCTS, row.id), { ...input, name: input.name.trim(), link: input.link.trim(), postLinks: postsForSave(input.postLinks, row.postLinks), status: input.status ?? "promoting", updatedAt: serverTimestamp() });
}

export async function deleteProduct(row: AiProduct): Promise<void> {
  await deleteDoc(doc(db, AI_PRODUCTS, row.id));
}

/** Changes only the status (the card's quick switch). */
export async function setProductStatus(row: AiProduct, status: ProductStatus): Promise<void> {
  await updateDoc(doc(db, AI_PRODUCTS, row.id), { status, updatedAt: serverTimestamp() });
}

/** Adds one views / likes / comments reading to one post link. */
export async function recordPostStats(row: AiProduct, postId: string, stats: PostStats): Promise<void> {
  const postLinks = row.postLinks.map((p) => (p.id === postId ? withPostStats(p, stats) : p));
  await updateDoc(doc(db, AI_PRODUCTS, row.id), { postLinks, updatedAt: serverTimestamp() });
}
