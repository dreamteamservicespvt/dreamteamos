/**
 * The message for a client who is holding their own work up, ready to send (owner, 2026-12-24: "a message
 * must come to the Team Lead, with a copy option"). Editable first; Copy or WhatsApp; nothing is sent by the app.
 */
import { useEffect, useState } from "react";
import { Check, Copy, MessageCircle } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";

export default function ClientMessageDialog({ open, onOpenChange, title, message, children }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  message: string;
  children?: React.ReactNode;
}) {
  const { toast } = useToast();
  const [text, setText] = useState(message);
  const [copied, setCopied] = useState(false);
  // A fresh wording each time it opens; what was typed is never replaced while it is open.
  useEffect(() => {
    if (open) { setText(message); setCopied(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      toast({ title: "Could not copy", description: "Press and hold the message to copy it.", variant: "destructive" });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto" data-test="client-message-dialog">
        <DialogHeader>
          <DialogTitle>Message for the client</DialogTitle>
          <DialogDescription>{title}</DialogDescription>
        </DialogHeader>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={13}
          aria-label="Message for the client"
          data-test="client-message-text"
          className="text-sm leading-relaxed"
        />
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={copy} data-test="client-message-copy">
            {copied ? <Check size={16} className="mr-2" /> : <Copy size={16} className="mr-2" />}
            {copied ? "Copied" : "Copy message"}
          </Button>
          <Button asChild variant="outline">
            <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
              <MessageCircle size={16} className="mr-2" /> WhatsApp
            </a>
          </Button>
        </div>
        {children}
      </DialogContent>
    </Dialog>
  );
}
