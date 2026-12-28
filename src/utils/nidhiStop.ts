/**
 * ── "Stop" is the phone's own business (2026-12-28, owner: "I say stop and she says she will be quiet; the mic has to go off") ──
 *
 * Whoever says "stop", "aapey", "shut down" wants the microphone off now, not an answer about it. So the device itself listens for these words and does not wait
 * for Google to decide. It counts only when it is ALL that was said: "bus stop daggara tea 20" is an expense, and "stop" inside a longer sentence goes to her
 * (she has `end_talk` for it). "Aagu" (wait) and "vaddu" (no) end nothing.
 *
 * Read from English letters (`tenglish`), as the talk is written down.
 */

/** Said around it, and changing nothing. */
const FILLERS = /^(ok|okay|okey|k|sare|sarey|sari|inka|ika|ikaa|please|plz|andi|garu|ippudu|ipudu|now|just|and|the|a|to|nuvvu|meeru|talk|talking|listening|mic|mike|maik|microphone|hey|haa|ha|aa|hmm|um|uh|thanks|thank|you|thankyou|amma|ra|le|sir|madam|app|nidhi)$/;
const DO = "(?: ?(?:che(?:y|yi|yyi|yu|yyu|yandi|yyandi|sey|seyi|seyyi|seyandi|seyyandi|si ?ey|si ?eyi|seddam|ddam)|avvu|aipo|ayipo|avvandi|it|that))?";
const STOP = new RegExp(`^(?:${[
  `(?:stop|shut ?down|shat ?down|shut ?up|switch ?off|turn ?off|off|mute|close|cut|kat|call (?:cut|kat|end|off|close|stop)|end(?: call)?|exit|quit|disconnect|band|bandh|silent)${DO}`,
  "aa?p(?:u|ey|eyi|eyyi|ey+andi|andi|esey|esei|eseyi|eseyyi|esey+andi|ivey|i ?vey|i ?veyi|ivey+i|ivey+andi|edd?aa?m)",
  "aagipo(?:ndi|vali)?", "chaa?lu", "maa?t+h?l?aa?d(?:aku|akandi|akunda undu|akunda undandi|odd?h?u)", "(?:silent|quiet) ?gaa? (?:undu|undandi|undipo)", "be quiet|quiet", "noru (?:muyyi|musuko|muy)", "cheppaku|cheppoddu",
].join("|")})$`);
const BYE = /^(?:(?:good ?)?bye|bye ?bye|ta ?ta|taata|good ?night|see|velli ?(?:vastha|osta|osthanu|vastanu))$/;

/** Its words without the ones that change nothing; `her` is the name she was given. */
function bare(text: string, her: string): string[] {
  const names = new Set(her.toLowerCase().split(/[^a-z]+/).filter(Boolean));
  return text.toLowerCase().replace(/[^a-z0-9₹\s]+/g, " ").split(/\s+/).filter((w) => w && !names.has(w) && !FILLERS.test(w));
}
/** All of it is one of these, once or more: "stop, stop", "aapey, chalu". */
function only(words: string[], what: RegExp): boolean {
  if (words.length === 0) return true;
  for (let n = Math.min(3, words.length); n > 0; n--) if (what.test(words.slice(0, n).join(" ")) && only(words.slice(n), what)) return true;
  return false;
}

/** The microphone is to go off, now. */
export function saysStop(text: string, her = ""): boolean {
  const words = bare(text, her);
  return words.length > 0 && words.length <= 8 && only(words, STOP);
}
/** They take their leave: she may say her goodbye, and then it is over, whether she thinks of it or not. */
export function saysBye(text: string, her = ""): boolean {
  const words = bare(text, her);
  return words.length > 0 && words.length <= 6 && only(words, new RegExp(`${BYE.source}|${STOP.source}`)) ;
}
