/** ⋮ → "Client chat number" (owner, 2026-12-30): the number a client reaches with the button in this login's offers. */
import { ExternalLink } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatPhoneDisplay } from "@/utils/phone";
import { waPhone } from "@/utils/waOffers";

export default function WaNumber({ whatsapp, name, onClose }: { whatsapp: string; name: string; onClose: () => void }) {
  const phone = waPhone(whatsapp);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-test="wa-number" className="wa w-[calc(100vw-32px)] max-w-[400px] gap-0 rounded-3xl border-[var(--wa-line)] bg-[var(--wa-pop)] p-6 text-[var(--wa-text)] sm:rounded-3xl">
        <DialogTitle className="pr-8 text-xl font-medium">Client chat number</DialogTitle>
        {phone ? (
          <>
            <DialogDescription className="mt-2 text-sm text-[var(--wa-sub)]">When a client taps “Chat on WhatsApp” in your offer, this number opens.</DialogDescription>
            <div className="mt-5 rounded-2xl bg-[var(--wa-field)] px-5 py-4">
              <p className="truncate text-sm text-[var(--wa-sub)]">{name}</p>
              <p data-test="wa-number-value" className="mt-0.5 text-2xl font-semibold tabular-nums">{formatPhoneDisplay(phone)}</p>
            </div>
            {/* The same address as in the client's button, so she sees what the client sees. */}
            <a data-test="wa-number-test" href={`https://dreamteamos.vercel.app/chat/${phone}`} target="_blank" rel="noopener noreferrer"
              className="mt-4 flex h-11 items-center justify-center gap-2 rounded-full bg-[var(--wa-green)] text-[15px] font-medium text-[var(--wa-on-green)]"><ExternalLink className="h-[18px] w-[18px]" />Open as a client</a>
            <p className="mt-4 text-center text-[13px] text-[var(--wa-sub)]">Wrong number? Ask your sales admin to change it. Offers already sent keep the number they were sent with.</p>
          </>
        ) : (
          <DialogDescription data-test="wa-number-none" className="mt-2 text-sm text-[var(--wa-sub)]">No number is set for you yet, so a client cannot reach you from an offer. Ask your sales admin to add your WhatsApp number.</DialogDescription>
        )}
      </DialogContent>
    </Dialog>
  );
}
