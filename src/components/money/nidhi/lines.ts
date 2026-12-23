/**
 * What Nidhi says outside a talk, recorded once for each of her voices (`public/dts-money/nidhi/1/<voice>-<line>.mp3`, 2026-12-23): spoken in Telugu, to be
 * read in Tenglish. The words here and in the recordings are the same: change one, record the other.
 */
export const LINES = {
  first: "Namaste andi! Nenu Nidhi. Mee dabbu lekkalanni ika nunchi nene chusukuntanu.",
  sample: "Hi! Naa gonthu ila untundhi. Bagundha?",
  lock: "Mundu ee app ni lock cheddam. Meeru thappa evaru chudaleru.",
  news: "Evaru kharchu raasina, ventane mee phone ki chepthanu.",
  talk: "Type cheyyakkarledu. Mic nokki, mamuluga matladandi chalu.",
  start: "Ippudu bank lo entha undo, chethilo entha undo raayandi. Lekka akkadi nunchi modalu.",
  done: "Anthe andi! Anni set aipoyayi. Modati kharchu cheppandi.",
} as const;
export type Line = keyof typeof LINES;
