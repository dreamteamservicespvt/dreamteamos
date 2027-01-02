/** Writes for My Leads > Not converted (owner, 2027-01-02). The number rules are the app's own: `claimNumber` and the holder check. */
import { arrayUnion, doc, updateDoc } from "firebase/firestore";
import { db } from "@/services/firebase";
import { claimNumber, fetchNumberLock } from "@/services/numberLock";
import { findNumberHolding } from "@/services/numberRequests";
import { leadHasSale } from "@/utils/numberRequest";
import { addNote, campaignsOf, statusFromNote, type PastedLead } from "@/utils/notConverted";
import { phoneLockId } from "@/utils/phone";
import type { Lead } from "@/types";

/** `lastUpdated` stays: naming the campaign is not a contact with the client. */
export async function setLeadCampaign(lead: Lead, from: string | null, to: string): Promise<void> {
  const rest = campaignsOf(lead).filter((c) => c !== from && c !== to);
  await updateDoc(doc(db, "leads", lead.id), { campaigns: to ? [...rest, to] : rest });
}

export type PasteOutcome = "added" | "updated" | "sold" | "taken" | "failed";
export interface PasteResult { lead: PastedLead; outcome: PasteOutcome; who?: string }

/**
 * Puts the pasted people on the list, five at a time. Her own lead without a sale gets the campaign and the note; a new number becomes her lead. A number
 * with a sale, hers or a colleague's, is skipped. So is a number a colleague holds: a pasted list must not move a colleague's clients in one press.
 */
export async function addNotConverted(user: { uid: string; name: string }, pasted: PastedLead[], campaign: string, mine: Lead[], tell: (done: number) => void): Promise<PasteResult[]> {
  const own = new Map<string, Lead[]>();
  for (const l of mine) { const id = phoneLockId(l.phone || ""); own.set(id, [...(own.get(id) ?? []), l]); }

  const one = async (lead: PastedLead): Promise<PasteResult> => {
    const had = own.get(lead.phone) ?? [];
    if (had.some(leadHasSale)) return { lead, outcome: "sold" };
    try {
      const { holder } = await findNumberHolding(`+${lead.phone}`, user.uid, { fresh: true });
      if (holder?.hasSale) return { lead, outcome: "sold", who: holder.name };
      const status = statusFromNote(lead.note);
      // The newest, as the list shows it.
      const live = had.filter((l) => !l.frozen).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))[0];
      if (live) {
        await updateDoc(doc(db, "leads", live.id), {
          campaigns: arrayUnion(campaign),
          ...(lead.note ? { notes: addNote(live.notes, lead.note) } : {}),
          // What she set herself on the lead stays; only a lead without an answer takes it from the note.
          ...(status && (live.status === "not_called" || live.status === "answered") ? { status } : {}),
        });
        return { lead, outcome: "updated" };
      }
      if (holder) return { lead, outcome: "taken", who: holder.name };
      const lock = await fetchNumberLock(`+${lead.phone}`);
      if (lock && lock.ownerId !== user.uid) return { lead, outcome: lock.saleFrozen ? "sold" : "taken", who: lock.ownerName };
      const got = await claimNumber({
        user, phone: `+${lead.phone}`, displayName: lead.name,
        extra: { campaigns: [campaign], notes: lead.note, ...(status ? { status } : {}) },
      });
      if (got.kind === "created" || got.kind === "takeover") return { lead, outcome: "added" };
      if (got.kind === "sale_frozen") return { lead, outcome: "sold", who: got.saleByName };
      if (got.kind === "already_yours") return { lead, outcome: "failed" };
      return { lead, outcome: "taken", who: got.ownerName };
    } catch (e) {
      console.warn("The number was not added:", e);
      return { lead, outcome: "failed" };
    }
  };

  const out: PasteResult[] = [];
  for (let i = 0; i < pasted.length; i += 5) {
    out.push(...await Promise.all(pasted.slice(i, i + 5).map(one)));
    tell(out.length);
  }
  return out;
}
