/**
 * What Nidhi says outside a talk, recorded once for each of her voices (`public/dts-money/nidhi/1/<voice>-<line>.mp3`, 2026-12-23): spoken in Telugu, to be
 * read in English: the screens of the app are in English (owner, 2026-12-24). The meaning here and in the recordings is the same: change one, record the other.
 */
export const LINES = {
  first: "Hello! I am Nidhi. From now on I look after all your money accounts.",
  sample: "Hi! This is how I sound. Do you like it?",
  lock: "First, let us lock this app, so that nobody but you can see it.",
  news: "Whoever adds an expense, I tell your phone at once.",
  talk: "No need to type. Tap the mic and just talk.",
  start: "Write what is in the bank and in your hand now. The count starts from there.",
  done: "That is all, everything is set! Tell me the first expense.",
} as const;
export type Line = keyof typeof LINES;
