/** "Forward from my WhatsApp" in a new offer: picture and words to the clients she picks in WhatsApp. */
import { Forward } from "lucide-react";
import { useWaForward } from "@/hooks/useWaForward";
import type { WaTemplate } from "@/utils/waOffers";

export default function WaForward({ template, whatsapp }: { template: WaTemplate | null; whatsapp: string }) {
  const { forward, ready } = useWaForward(template, whatsapp);
  if (!template) return null;
  return (
    <button type="button" data-test="wa-forward" disabled={!ready} onClick={() => void forward()} className="mx-4 mb-2 flex min-h-12 shrink-0 items-center gap-3 rounded-xl bg-[var(--wa-chip)] px-4 py-1.5 text-left text-[var(--wa-chip-text)] disabled:opacity-60">
      <Forward className="h-5 w-5 shrink-0" />
      <span className="min-w-0"><span className="block text-sm font-medium">Forward from my WhatsApp</span><span className="block text-xs">Not counted in the daily limit</span></span>
    </button>
  );
}
