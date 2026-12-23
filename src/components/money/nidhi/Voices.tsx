import { useState, useSyncExternalStore } from "react";
import { AudioLines } from "lucide-react";
import "@/components/money/nidhi/voices.css";
import { chooseVoice, voiceNow } from "@/components/money/nidhi/clips";
import { lineNow, say, watchSay } from "@/components/money/nidhi/say";
import { NIDHI_VOICES } from "@/utils/nidhi";

/**
 * Her three voices side by side, chosen by listening: a tap says a few words in it, and whoever draws her lets her lips move with them (`lineNow`,
 * `sayLevels`). The welcome and the menu of her room share it.
 */
export default function Voices({ test, silent = false, onPick }: { test: string; /** She is talking herself: two voices at once would be nobody's. */ silent?: boolean; onPick?: () => void }) {
  const [voice, setVoice] = useState(voiceNow);
  const line = useSyncExternalStore(watchSay, lineNow);
  const pick = (id: string) => {
    chooseVoice(id);
    setVoice(id);
    if (!silent) void say("sample", { asked: true });
    onPick?.();
  };
  return (
    <div className="mn-voices" role="radiogroup" aria-label="Her voice">
      {NIDHI_VOICES.map((v) => (
        <button type="button" key={v.id} role="radio" aria-checked={voice === v.id} data-sounds={(line === "sample" && voice === v.id) || undefined} onClick={() => pick(v.id)} data-test={`${test}-${v.id}`}>
          <AudioLines size={22} strokeWidth={2.1} aria-hidden="true" /><b>{v.label}</b><small>{v.text}</small>
        </button>
      ))}
    </div>
  );
}
