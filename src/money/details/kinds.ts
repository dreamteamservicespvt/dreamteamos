import { BookUser, Building2, Car, ContactRound, CreditCard, Fingerprint, IdCard, Landmark, MapPin, QrCode, StickyNote, Vote, type LucideIcon } from "lucide-react";
import type { DetailKind } from "@/utils/moneyDetails";

/** Each kind has its sign and its colour, the same in the list, on the card and in the form. White on the darker one is over 4.5:1. */
export const KIND_LOOK: Record<DetailKind, { icon: LucideIcon; c1: string; c2: string }> = {
  bank: { icon: Landmark, c1: "#3b82f6", c2: "#1d4ed8" },
  upi: { icon: QrCode, c1: "#8b5cf6", c2: "#6d28d9" },
  card: { icon: CreditCard, c1: "#475569", c2: "#1e293b" },
  pan: { icon: ContactRound, c1: "#f97316", c2: "#b4430a" },
  aadhaar: { icon: Fingerprint, c1: "#ef4444", c2: "#b91c1c" },
  passport: { icon: BookUser, c1: "#1e4b8f", c2: "#132f5e" },
  licence: { icon: IdCard, c1: "#0ea5e9", c2: "#0369a1" },
  voter: { icon: Vote, c1: "#6366f1", c2: "#4338ca" },
  vehicle: { icon: Car, c1: "#a16207", c2: "#713f12" },
  gst: { icon: Building2, c1: "#14b8a6", c2: "#0f766e" },
  address: { icon: MapPin, c1: "#ec4899", c2: "#be185d" },
  other: { icon: StickyNote, c1: "#84934a", c2: "#55651f" },
};
export const lookOf = (kind: DetailKind): React.CSSProperties => ({ "--c1": KIND_LOOK[kind].c1, "--c2": KIND_LOOK[kind].c2 }) as React.CSSProperties;
