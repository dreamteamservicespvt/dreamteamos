/**
 * ── What Nidhi does with her whole body (2026-12-28, owner: "hand gestures, body language, walking, dance, fun: she has to be interactive") ──
 *
 * The same kind of film as her expressions (`nidhiFeelings`): silent, three to five seconds, from the rest pose to the rest pose. Here are only their names and
 * when they suit; which of them exist is `films.ts` `FILMED`, and one that is not filmed is never chosen.
 *
 *   `MOVES`     every one of them;
 *   `MORE`      an expression → moves that say the same: "clap" may be a small dance instead;
 *   `ASKED`     words that ask for one: "dance cheyyi", "selfie", "magic";
 *   `BETWEEN`   what she does by herself while nothing else goes on.
 */
export const MOVES = [
  // walking and dancing
  "walk-back-in", "walk-think", "walk-phone", "walk-up", "walk-wave", "walk-catwalk", "walk-tiptoe",
  "dance-sway", "dance-hands", "dance-bounce", "dance-classic", "dance-side", "dance-finger", "dance-shoulder", "dance-folk", "dance-free", "dance-robot-fun", "dance-win", "clap-dance", "spin-point", "twirl-saree",
  "dance-kolatam", "dance-peacock", "dance-clap-turn", "dance-slow", "walk-dance-in", "walk-spin-back",
  // to you
  "namaste-bow", "namaste-side", "blow-kiss-air", "high-five", "hand-shake", "fist-bump", "wave-both", "point-you", "come-here", "bow-thanks", "gift-give", "head-pat-you", "shoulder-support", "there-there",
  // glad and proud
  "victory", "both-thumbs", "salute", "jump-joy", "fist-both", "high-arms", "applause-high", "pat-back", "ta-da", "drum-roll", "curtain", "muscles", "boxing", "crown", "nails-look", "heart-fingers", "hand-on-heart", "hug-self",
  // fun and games
  "peekaboo", "catch-throw", "balloon", "pop", "butterfly", "flower-smell", "star-pick", "magic-snap", "magic-wand", "abracadabra", "robot", "mime-wall", "freeze", "rock-hand", "coin-flip", "dice",
  "photo-frame", "selfie", "photo-click", "drive-wheel", "train-pull", "fly-arms", "sing-mic", "guitar", "violin", "kite", "sparkler", "colours-throw", "rangoli", "lamp-light", "gift-open", "cake-blow",
  "aarti-turn", "flower-offer", "bell-ring", "cricket-bat", "ball-bowl", "sixer", "badminton", "skip-rope", "yo-yo", "cat-paws", "bunny-ears", "bird-flap", "elephant", "lion-claws", "fish-swim",
  "paint-wall", "draw-heart", "sign-name", "rocket", "telescope", "world-hold", "snow-catch", "umbrella-open", "seed-grow",
  // feelings
  "facepalm", "hands-cheeks", "tongue-oops", "shy-face-hide", "hair-twirl", "look-away", "pout", "fake-cry", "sulk", "eye-roll", "side-eye", "squint", "shiver-fear", "jump-scare", "phew", "tear-wipe", "strong-you", "rise-up", "mind-blown", "fingers-crossed", "pray-hope", "please",
  // money and counting
  "money-rub", "purse-tight", "coins-count", "plus-sign", "minus-sign", "equal-sign", "big-size", "small-size", "half-size", "up-up", "down-down", "balance", "one-two-three", "five-fingers", "ten-fingers",
  // showing and telling
  "stop-hand", "no-finger", "cross-arms-no", "this-way", "that-way", "look-here", "next-swipe", "tap-air", "zoom-air", "list-tick", "page-turn", "book-close", "lock-safe", "key-turn", "zip-lips", "shh", "whisper", "ear-cup", "lean-in",
  "phone-call", "type-air", "write-palm", "clock-wrist", "hurry", "slow-down", "brain-point", "bulb-on", "maybe-hand", "so-so", "weigh-think", "look-around", "search-far", "tiptoe", "arms-crossed-smile", "hands-hips",
  // every day
  "stretch", "neck-roll", "shake-off", "tea-sip", "cook-stir", "taste-good", "rain-hand", "cold-shiver", "hot-fan", "yawn-cover", "wake-up", "eyes-rub", "saree-fix", "ring-look", "deep-breath", "calm-hands", "meditate", "warm-up",
  "mirror-look", "bindi-fix", "lipstick", "jhumka-touch", "necklace-touch", "hair-back", "perfume", "mehendi-show", "bangles-show", "coffee-hold", "popcorn", "ice-cream", "spicy", "sour", "water-drink",
  "plant-water", "sun-shade", "wind-hair", "file-stack", "stamp", "calculator", "bag-carry", "box-lift", "door-open", "broom-sweep", "wipe-glass", "fold-cloth",
] as const;
export type Move = (typeof MOVES)[number];

/** Seen in her face alone: these are also for the small round picture. */
export const FACE_ONLY: readonly Move[] = ["look-away", "pout", "eye-roll", "side-eye", "squint", "look-around", "neck-roll", "so-so", "wake-up"];

/** An expression, and moves that say the same. The expression itself stays the first choice. */
export const MORE: Readonly<Record<string, readonly Move[]>> = {
  "listen-lean": ["lean-in"],
  "think-chin": ["walk-think"], "think-side": ["weigh-think"], "think-up": ["maybe-hand", "so-so"], "think-temple": ["brain-point"],
  "count-fingers": ["one-two-three", "coins-count"], "count-eyes": ["coins-count", "calculator"], "count-air": ["list-tick"],
  "read-close": ["zoom-air", "squint"], "read-down": ["page-turn"], "write-down": ["type-air", "write-palm", "list-tick"], idea: ["bulb-on"], "got-it": ["tap-air", "book-close"],
  "doubt-brow": ["side-eye"], "doubt-lips": ["maybe-hand"], confused: ["look-around", "so-so"], suspicious: ["side-eye", "hands-hips"], shrug: ["maybe-hand"], "cannot-hear": ["ear-cup"], "which-one": ["this-way", "that-way", "balance"], "wait-palm": ["stop-hand"],
  "tell-below": ["look-here"], "tell-palm": ["next-swipe"], no: ["no-finger", "cross-arms-no"],
  "thumbs-up": ["both-thumbs", "salute", "list-tick", "stamp", "sign-name"], "ok-sign": ["lock-safe", "equal-sign"], "dust-hands": ["book-close", "file-stack"], "heart-hand": ["draw-heart", "heart-fingers", "bow-thanks", "namaste-bow"], promise: ["hand-on-heart", "lock-safe"],
  happy: ["dance-sway", "hug-self"], "smile-big": ["victory", "both-thumbs"], laugh: ["peekaboo"], giggle: ["shy-face-hide", "tongue-oops"], clap: ["applause-high", "clap-dance", "jump-joy"],
  "fist-pump": ["dance-win", "fist-both", "high-arms", "money-rub"], wow: ["rocket", "hands-cheeks", "mind-blown", "jump-joy"], proud: ["pat-back", "nails-look", "crown"], shy: ["shy-face-hide", "hair-twirl"], wink: ["point-you"],
  relief: ["phew", "deep-breath"], yummy: ["tea-sip", "taste-good"], tease: ["hands-hips", "no-finger", "cat-paws"],
  "big-eyes": ["big-size", "hands-cheeks"], shock: ["jump-scare", "hands-cheeks", "mind-blown"], whistle: ["purse-tight"],
  ayyo: ["facepalm"], sad: ["tear-wipe"], comfort: ["there-there", "shoulder-support", "calm-hands"], courage: ["strong-you", "rise-up"], sigh: ["purse-tight", "down-down"], sorry: ["please", "tongue-oops"], caring: ["shoulder-support"],
  sleepy: ["yawn-cover", "eyes-rub"], secret: ["zip-lips", "shh", "whisper"],
  hello: ["namaste-bow", "namaste-side"], wave: ["walk-wave", "wave-both", "blow-kiss-air"], welcome: ["door-open", "wave-both", "come-here", "namaste-side", "walk-up"],
};

const w = (words: string): RegExp => new RegExp(`(?:^|[^a-z])(?:${words})`, "i");
/** Somebody asks for it, or speaks of it. Read after what is sad and before what is only money (`nidhiFeelings.feelingsOfHeard`). */
export const ASKED: readonly (readonly [test: RegExp, suits: readonly Move[]])[] = [
  [w("dances?\\b|dancing|dans\\b|naatyam|natyam|naatu naatu|step(s|lu|pulu)? (vey|vesi)|bore\\b|boring|bor kod"), ["dance-side", "dance-folk", "dance-bounce", "dance-hands", "dance-sway", "dance-shoulder", "dance-classic", "dance-finger", "dance-free", "dance-robot-fun", "clap-dance", "twirl-saree", "dance-kolatam", "dance-peacock", "dance-clap-turn", "dance-slow", "walk-dance-in"]],
  [w("walk(ing)?\\b|cat ?walk|naduvu|nadavandi|nadichi"), ["walk-catwalk", "walk-up", "walk-back-in", "walk-think", "walk-tiptoe", "walk-phone", "walk-spin-back", "walk-dance-in"]],
  [w("sing\\b|song\\b|singer|paata paad|paatalu|music"), ["sing-mic", "guitar", "violin", "dance-sway"]],
  [w("magic|indrajal"), ["magic-snap", "magic-wand", "abracadabra", "star-pick"]],
  [w("games?\\b|aata\\b|aatalu|aadu(dam|kund)|fun\\b"), ["rock-hand", "coin-flip", "dice", "catch-throw", "balloon", "peekaboo"]],
  [w("cricket|bat(ting)?\\b|sixer|bowling"), ["cricket-bat", "sixer", "ball-bowl"]],
  [w("badminton|shuttle"), ["badminton"]],
  [w("pooja|puja\\b|aarti|haa?rathi|haa?rati|devudu|gudi (ki|ke)|temple"), ["aarti-turn", "bell-ring", "flower-offer", "pray-hope"]],
  [w("pilli\\b|cat\\b"), ["cat-paws"]],
  [w("kundelu|rabbit|bunny"), ["bunny-ears"]],
  [w("enugu|elephant"), ["elephant"]],
  [w("simham|lion\\b|tiger|puli\\b"), ["lion-claws"]],
  [w("nemali|peacock"), ["dance-peacock"]],
  [w("kolatam|kolaatam|daa?ndiya"), ["dance-kolatam"]],
  [w("mehendi|mehandi|gorintaku"), ["mehendi-show"]],
  [w("make ?up|lipstick|andam ga"), ["mirror-look", "lipstick", "hair-back", "bindi-fix"]],
  [w("popcorn|cinema|movie"), ["popcorn"]],
  [w("ice ?cream"), ["ice-cream"]],
  [w("kaaram|kaaranga|spicy"), ["spicy"]],
  [w("rocket"), ["rocket"]],
  [w("robot"), ["robot", "dance-robot-fun"]],
  [w("selfie"), ["selfie", "photo-frame", "photo-click"]],
  [w("(high|hi|hai)[ -]?five\\b|(high|hi|hai)[ -]?fi\\b|haifai|hai fai\\b"), ["high-five", "fist-bump"]],
  [w("shake ?hands?\\b|hand ?shake|cheyi kalupu"), ["hand-shake", "fist-bump"]],
  [w("love (you|u)\\b|premisth?un|nuvvante ishtam|nuvvu ante ishtam"), ["heart-fingers", "shy-face-hide", "hand-on-heart"]],
  [w("birth ?day|barth day|puttina ?roju"), ["cake-blow", "clap-dance", "gift-give", "applause-high"]],
  [w("diwali|deepavali"), ["sparkler", "lamp-light"]],
  [w("sankrant|kite\\b|gaalipatam|galipatam"), ["kite", "rangoli"]],
  [w("hug\\b|kaugili|kougili"), ["hug-self", "heart-fingers", "hand-on-heart"]],
  [w("kiss\\b|muddu (ivv|pett|iyy)"), ["blow-kiss-air", "heart-fingers"]],
  [w("jump\\b|eguru|egaru|gentu"), ["jump-joy", "dance-bounce"]],
  [w("claps?\\b|chappatlu"), ["applause-high", "clap-dance"]],
  [w("holi\\b"), ["colours-throw"]],
  [w("yoga|meditat|dhyaa?nam"), ["meditate", "deep-breath", "calm-hands"]],
  [w("gym\\b|exercise|vyayam"), ["muscles", "warm-up", "boxing"]],
  [w("varsham|vaana\\b|raining"), ["rain-hand", "umbrella-open"]],
  [w("chaliga|chali ga|chali\\b"), ["cold-shiver", "snow-catch"]],
  [w("endalu|enda ?ga|veediga|vedi ga|ukka"), ["hot-fan", "sun-shade", "water-drink"]],
  [w("flight|vimanam"), ["fly-arms"]],
  [w("train\\b"), ["train-pull"]],
  [w("(time|taim) ent?ha|ent?ha (time|taim)|what time"), ["clock-wrist"]],
  [w("th?ondara|twaraga|thvaraga|tvaraga|hurry"), ["hurry", "clock-wrist"]],
];

/** By herself, among the expressions of the same moment. While she listens or tells there are none: her hands would speak over the person. */
export const BETWEEN: Readonly<Record<string, readonly Move[]>> = {
  idle: ["saree-fix", "walk-phone", "hair-twirl", "stretch", "butterfly", "ring-look", "flower-smell", "walk-think", "neck-roll", "look-around", "sing-mic", "dance-sway", "tea-sip", "deep-breath",
    "jhumka-touch", "necklace-touch", "hair-back", "bangles-show", "mirror-look", "bindi-fix", "wind-hair", "coffee-hold", "plant-water", "telescope", "fold-cloth", "yo-yo"],
  think: ["walk-think", "weigh-think", "brain-point"],
  happy: ["dance-bounce", "clap-dance", "victory", "high-arms", "dance-hands", "ta-da", "walk-dance-in", "dance-clap-turn", "bird-flap"],
  caring: ["there-there", "shoulder-support"],
};

/** Moves that are fetched soon, so that "dance cheyyi" has its answer; the others come a few at each visit, or when they are wanted. */
export const SOON: readonly Move[] = ["dance-side", "dance-hands", "walk-catwalk", "walk-back-in", "namaste-bow", "high-five", "dance-sway", "heart-fingers", "both-thumbs", "saree-fix"];
