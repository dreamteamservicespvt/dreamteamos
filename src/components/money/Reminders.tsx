import { useCallback, useEffect, useState } from "react";
import { deleteField, doc, onSnapshot, setDoc, updateDoc } from "firebase/firestore";
import { Bell } from "lucide-react";
import { shortDay } from "@/components/money/screen";
import { db } from "@/services/firebase";
import { BELL } from "@/utils/moneyNews";
import { remindersIn, type KeptReminder } from "@/utils/moneyReminders";

/** The reminders of the person who is signed in. The app's bell listens to the same document, so they cost no reading of their own. */
export function useReminders(uid: string, on: boolean) {
  const [all, setAll] = useState<KeptReminder[]>([]);
  useEffect(() => {
    if (!on || !uid) return;
    return onSnapshot(doc(db, BELL, uid), (s) => {
      const next = remindersIn(s.data());
      setAll((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    }, () => undefined);
  }, [uid, on]);
  /** Done, or not wanted any more. */
  const drop = useCallback((r: KeptReminder) => updateDoc(doc(db, BELL, uid), { [`moneyReminders.${r.id}`]: deleteField() }), [uid]);
  /** Put back, or put off to another day; then the phone is told of it again. */
  const put = useCallback(({ id, what, at }: KeptReminder, date: string) => setDoc(doc(db, BELL, uid), { moneyReminders: { [id]: { what, date, at, told: deleteField() } } }, { merge: true }), [uid]);
  return { reminders: all, drop, put };
}

/** Those whose day has come. The later ones are in Nidhi's room, under "…". */
export default function Reminders({ due, today, onDone, onTomorrow }: { due: KeptReminder[]; today: string; onDone: (r: KeptReminder) => void; onTomorrow: (r: KeptReminder) => void }) {
  if (due.length === 0) return null;
  return (
    <section className="mn-bills" aria-label="Reminders" data-test="reminders">
      <div className="mn-bar-row"><h2 className="mn-h2">Reminders</h2></div>
      <ul className="mn-list">
        {due.map((r) => (
          <li className="mn-row-wrap" key={r.id}>
            <div className="mn-bill is-asked">
              <span className="mn-tile is-bell" aria-hidden="true"><Bell size={19} strokeWidth={2.1} /></span>
              <div className="mn-row-text">
                <p className="mn-row-title"><span>{r.what}</span></p>
                <p className="mn-row-sub">{r.date === today ? "Today" : `Since ${shortDay(r.date)}`}</p>
              </div>
              <div className="mn-asked-do">
                <button type="button" className="mn-btn is-short is-word" onClick={() => onTomorrow(r)} aria-label={`${r.what}: remind me tomorrow`} data-test="reminder-tomorrow">Tomorrow</button>
                <button type="button" className="mn-btn is-short is-word is-solid" onClick={() => onDone(r)} aria-label={`${r.what}: done`} data-test="reminder-done">Done</button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
