/**
 * Keeps the progress reminders on time (owner, 2026-12-30: "notifications are not coming"). Vercel's own clock may be an hour
 * late, so the first open app of the tech team in each part of the day also asks the server to look. The server decides
 * who gets one, and sends each part of the day only once however many apps ask.
 */
import { useEffect } from "react";
import { askReminders } from "@/services/dailyStreak";
import { dayOf, isSunday, slotOf } from "@/utils/dailyStreak";

const ASKED = "streak-reminders-asked";
const EVERY_MS = 5 * 60_000;

export function useStreakReminders(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const look = () => {
      const now = Date.now();
      const slot = slotOf(now);
      if (!slot || isSunday(dayOf(now))) return;
      try { if (localStorage.getItem(ASKED) === slot) return; localStorage.setItem(ASKED, slot); } catch { /* the server still sends once */ }
      askReminders().catch(() => { try { localStorage.removeItem(ASKED); } catch { /* asked again in five minutes anyway */ } });
    };
    // Not in the first seconds: the page itself comes first.
    const first = setTimeout(look, 8_000);
    const timer = setInterval(look, EVERY_MS);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [on]);
}
