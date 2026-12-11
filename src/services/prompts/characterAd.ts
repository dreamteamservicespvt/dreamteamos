import { CHARACTER_FAMILY_LABELS, ownerPhotoSlots, packAdKind, packModelGender, packNameSpellings, type CharacterPack, type OwnerPhotoSlot } from "@/services/characterPacks";

/** The single Real Owner Face's person, by kind (2026-10-23). */
const ownerKind = (pack: CharacterPack): "man" | "woman" => (packModelGender(pack) === "female" ? "woman" : "man");
/**
 * How every frame prompt names the single real owner: by the photograph, like the duo ("the man from owner photo 1").
 * "Business Owner" is a label the image tool cannot see — live, the frame writer put it in the picture's first line.
 */
export const singleOwnerName = (pack: CharacterPack): string => `the ${ownerKind(pack)} in the attached owner image`;
import {
  countSpokenWords,
} from "@/utils/dialogueFormat";
import { CLIP_SECONDS } from "@/utils/voiceOverFormat";
import { PROFESSIONAL_CLEAN_FOREHEAD } from "@/utils/castWardrobe";
import { wordContractBlock, type WordContractRegister } from "./wordContract";
import { packLocationSubject, packStagingRole, realLocationFormula } from "./realLocation";
import { coreMessageBlock, type CoreMessageBrief } from "./coreMessage";
import { everydaySpeechRules } from "./everydaySpeech";
import { latinLettersException } from "@/utils/englishWords";
import { deityWishLine, wishAudienceRule } from "./festivalWish";
import { festivalNameIn } from "@/utils/festivalNames";
import {
  VEO_DIRECTION_SYSTEM_PROMPT, compositionFor, framingForMotion, withoutApproach,
  withoutStillness, withoutTravel, type ClipMotionPlan, type Performer,
} from "./motion";

/**
 * Prompts for character-pack ads — two cartoon characters talking to each other inside a real
 * business location.
 *
 * These are entirely separate from the standard human-model prompts in services/prompts.ts and are
 * only reached when a pack is selected, so the proven single-model path is never touched.
 *
 * Three things make or break this format, and every prompt below is built around them:
 *
 *  1. NAME THE CHARACTERS, NEVER DESCRIBE THEM. These are famous characters the image and video
 *     models already know. An explicit physical description competes with that knowledge and
 *     produces a generic cartoon that merely matches the words, so the prompts say "Motu and Patlu"
 *     and stop. This also keeps every prompt short. (See the note in services/characterPacks.)
 *
 *  2. THE 8-SECOND TWO-HANDER. Both characters speak inside the same clip, so the clip's 17–20 words
 *     are split between them, about 8–10 each (the one contract: utils/scriptContract, prompts/wordContract).
 *
 *  3. CARTOON SUBJECT, PHOTOREAL WORLD. The characters are drawn; the shop is photographed. The
 *     most common failure is the model "helpfully" cartoonifying the whole frame, so that is a
 *     hard negative everywhere.
 */

// ── Shared building blocks ────────────────────────────────────────────────────────────────────

/**
 * How this cast meets the word budget naturally — children with simple words, a deity unhurried, a
 * cartoon in its own rhythm. Only HOW; the budget itself (17–20 a clip) is the same for every cast.
 */
export const contractRegisterFor = (pack: CharacterPack): WordContractRegister => {
  if (pack.family === "kids") return "children";
  if (pack.family === "owner_duo") return "owners";
  if (pack.family === "human" || pack.family === "human_duo") return "people";
  return packPerformer(pack) === "deity" ? "deity" : packPerformer(pack) === "cartoon" ? "cartoon" : "people";
};

/**
 * Who the cast IS, for the quality judge (prompts/scriptQa castNote): the entry, its family, each speaker's
 * job in the script and how the entry is written — so a deity is held to a blessing, two children to simple
 * words and the two owners to "we", instead of every script being judged as a generic presenter's.
 */
export const castNoteFor = (pack: CharacterPack): string => {
  const family = pack.family ? CHARACTER_FAMILY_LABELS[pack.family] : "Special category";
  const who = pack.characters.map((c) => `${c.name} — ${c.scriptRole}`).join(" ");
  const style = (pack.scriptStyle || "").trim();
  return `${pack.label} (${family}). ${who}${style ? ` How it is written: ${style}` : ""}`.replace(/\s+/g, " ").trim().slice(0, 1600);
};

/**
 * Who is on screen — names only.
 *
 * Deliberately three lines. Anything longer here is a physical description by another route, and
 * that is exactly what made the generated characters stop looking like themselves.
 */
export const characterCastBlock = (pack: CharacterPack, wardrobe?: string, castSheet = ""): string => {
  const cast = pack.characters.map((c) => c.name).join(" and ");

  /**
   * What kind of identity this is, and therefore what “get it right” means.
   *
   * The original wording — “the REAL, ORIGINAL characters … exactly as they appear on screen in
   * that show … NOT a new pair of Indian cartoon men” — is precisely correct for a cartoon and
   * actively wrong for everything else. A deity does not appear in a show. A Real Owner Face ad
   * has no franchise at all: the identity is a photograph the client sent, and telling the model
   * to reach for a recognisable existing character is the one instruction guaranteed to lose the
   * client’s actual face. So each family is told what its own identity anchor is.
   */
  /*
    The face is the photograph's, forehead included (2026-10-08, owner: real-face frames came back with a
    BINDI the owner does not wear — "check male and female both"). An ordered outfit changes the clothes,
    never the face: a Traditional saree read to the image model as "a traditional Indian woman", and it
    completed the look with a forehead mark. Code also stamps this into every finished prompt
    (utils/frameBrand.withOwnerFaceLock), because this block never reaches the image tool.
  */
  /*
    The Real Owner Duo (2026-10-14): two real faces, one per photograph — each tied to the side its person
    stands on, because an image model given two reference photos blends them, swaps them or uses one face
    twice. The labels "Owner 1" / "Owner 2" mean nothing to the image tool, so every prompt names each person
    by side, kind and photograph.
  */
  const owners = pack.usesClientFace && pack.characters.length > 1 ? ownerPhotoSlots(pack) : [];
  const ownerName = (s: OwnerPhotoSlot) => `the ${s.kind} on the ${s.side} (the person in the attached ${s.photo})`;
  const identity = owners.length > 1
    ? `THE CLIENT'S TWO REAL OWNERS, built from the TWO photographs supplied with this job — one photograph per person:
${owners.map((s) => `• ${s.name} = the ${s.kind} in ${s.photo} — ${s.kind === "man" ? "he" : "she"} ALWAYS stands on the ${s.side}.`).join("\n")}
Each photograph is the only source of that one person's face. Reproduce each exactly: the same bone structure, the
same age, the same skin tone, the same hair, the same build — in EVERY clip, from every angle. Never blend the two
faces, never put one person's face on the other side, never give both the same face, and never substitute a model who
merely resembles either of them. If either owner's own family would not say "that is them", the frame is WRONG.
Add NOTHING to either face or forehead that its photograph does not show: no bindi, tilak, kumkum, sindoor or vibhuti
mark, no nose ring or new face jewellery, no added make-up, no new beard or moustache. A bare forehead stays bare; a
mark a photograph shows stays exactly as it is. The outfits below change the CLOTHES only.
In every prompt name them ONLY as ${owners.map((s) => `"${ownerName(s)}"`).join(" and ")} — never "${owners.map((s) => s.name).join('" or "')}" on
their own (labels the image tool cannot see), and never describe either face in words.`
    : pack.usesClientFace
    ? `${cast} IS THE CLIENT THEMSELF, built from the photograph supplied with this job.
That photograph is the only source of this face. Reproduce it exactly: the same bone structure, the same
age, the same skin tone, the same hair, the same build — in EVERY clip, from every angle.
Do NOT beautify, slim, de-age, lighten, restyle or “improve” them, and do NOT substitute a model who merely
resembles them. If the owner’s own family would not say “that is them”, the frame is WRONG.
Add NOTHING to the face or forehead that the photograph does not show: no bindi, tilak, kumkum, sindoor or
vibhuti mark, no nose ring or new face jewellery, no added make-up, no new beard or moustache. A bare forehead
in the photograph stays bare; a mark the photograph shows stays exactly as it is. The outfit below changes the
CLOTHES only — a traditional outfit is never a reason to add a bindi, a tilak or jewellery to the face.
In every prompt name ${ownerKind(pack) === "woman" ? "her" : "him"} ONLY as "${singleOwnerName(pack)}" — never "${cast}" (a label the image tool
cannot see), and never describe the face, hair or beard in words: the photograph shows them.`
    : pack.family === "god"
      ? `${cast} — ${pack.franchise}.
Depict the deity with full devotional accuracy and respect: the established iconography, attributes, vahana,
posture and colour associations, exactly as a devotee would expect to see them.
Never comic, never romanticised, never casual, and never blended with another deity’s iconography.
The same ${cast}, identical in every clip.`
      : pack.family === "human"
        ? `${cast} — ${pack.franchise}.
One consistent person: cast them once, in clip 1, and keep that exact face, age, build, hair and wardrobe
in every clip after. A presenter who changes between clips reads as a different person and destroys the ad.`
        : pack.family === "human_duo" || pack.family === "kids"
          ? `${pack.family === "kids" ? "TWO REAL CHILDREN" : "TWO REAL PEOPLE"} — ${pack.franchise}.
Cast both once, in clip 1, and keep each one's exact face, age, build, hair and wardrobe in every clip after.
"${pack.characters.map((c) => c.name).join('" and "')}" are ROLE LABELS for the script, not names: never write
them as text, and never give either ${pack.family === "kids" ? "child" : "person"} a cartoon or drawn look. They are photoreal ${pack.family === "kids" ? "children" : "people"}.`
        : pack.family === "custom"
          ? `${cast} — ${pack.franchise}`
          : `${cast} — the REAL, ORIGINAL character${pack.characters.length > 1 ? "s" : ""} from ${pack.franchise}, exactly as they appear on screen in that show.
These specific existing characters and nobody else: NOT look-alikes, NOT "inspired by", NOT newly invented cartoons.
If a viewer who watches the show would not instantly recognise them as ${cast}, the frame is WRONG.
Do not restyle, redesign or reinterpret them, and do not describe their appearance in the prompt: name them and let them be themselves.
They must be the same ${cast} in every clip.`;

  /**
   * The outfit that was ordered, for an entry with a real person on screen.
   *
   * The human-model entries' STAGING offers "a formal suit or a designer saree" and leaves the
   * generator to choose — which it did differently from one ad to the next, whatever the client had
   * asked for. When an attire was ordered it is stated after STAGING and said to override it, so
   * the choice the team made is the one on screen, identical in every clip.
   */
  const wardrobeBlock = wardrobe && (pack.family === "human" || pack.family === "owner_duo" || pack.family === "human_duo" || pack.family === "kids")
    ? `\n\nWARDROBE (as ordered — this overrides any outfit STAGING offers): ${wardrobe}. The exact same outfit, colour and styling in every clip.`
    : "";
  /*
    The cast sheet (utils/castSheet) is the identity of a person nobody has seen before. A label is
    not an identity — see the note there — so the frames are written from it, word for word, and it
    decides the outfit's exact colour where the wardrobe line leaves a choice.
  */
  const sheetBlock = castSheet
    ? `\n\n${castSheet}\nEvery prompt describes ${pack.characters.length > 1 ? "them" : "this person"} in exactly these words (code also stamps this sheet onto every prompt), and the outfit colours above are final.`
    : "";

  return `===== CHARACTERS =====

${identity}

STAGING: ${pack.styleDirective}${wardrobeBlock}${sheetBlock}`;
};

/*
  ── A professional look has a clean forehead (2026-12-11) ──
  The owner: "the model in the professional suit gets a bindi — we decided long ago there is no bindi there". The
  "NO bindi in this professional-suit look" line lived only in the frame WRITER's system prompt (prompts.ts), which
  never reaches the image tool, and this outfit line — stamped on every frame (frameBrand withOrderedOutfit) — said
  nothing about the forehead, so ChatGPT / Gemini added the bindi they give any Indian woman by default. The bindi
  belongs to the saree / traditional look only. A real owner's forehead stays as photographed, so the owner
  directives strip this clause (`clothesOnly`). The invented cast gets the same clause from utils/castWardrobe.
*/

/** The ordered outfit as CLOTHES only, for a real owner: no added jewellery, no forehead rule (the photograph decides). */
const clothesOnly = (outfit: string): string =>
  outfit.replace(/,\s*with tasteful traditional jewellery\s*$/i, "").replace(PROFESSIONAL_CLEAN_FOREHEAD, "");

/**
 * The ordered attire, written as a wardrobe line for a human-model entry.
 *
 * Mirrors the four AttireType values without importing them, so this prompt module stays free of
 * the app's form types. Colour always comes from the client's brand palette — the one choice the
 * brief never makes.
 */
export const wardrobeDirective = (
  attireType?: string | null,
  customAttire?: string | null,
  gender?: string | null,
  /**
   * Two children (the Kids entries): dressed as children — never a saree, a suit or jewellery. Since
   * 2026-10-05 an ad run dresses the Kids from the cast sheet instead (utils/castSheet `dressKids`: the
   * ad's theme and brand colours; geminiService `packWardrobe`), so only a Custom order reads this.
   */
  kids = false,
): string => {
  // A woman and a man (or a girl and a boy): one attire choice, each dressed for themselves.
  if (gender === "mixed") {
    if (attireType === "custom") {
      return customAttire?.trim() ? `exactly this, for the two of them: ${customAttire.trim()}` : "the outfits described in the client's brief";
    }
    const her = wardrobeDirective(attireType, customAttire, "female", kids);
    const him = wardrobeDirective(attireType, customAttire, "male", kids);
    return her && him ? `the ${kids ? "girl" : "woman"} wears ${her}; the ${kids ? "boy" : "man"} wears ${him}` : "";
  }
  const male = gender === "male";
  if (kids) {
    if (attireType === "custom") {
      return customAttire?.trim() ? `exactly this outfit: ${customAttire.trim()}` : "the outfit described in the client's brief";
    }
    if (attireType === "traditional") {
      return male
        ? "a neat traditional kurta with a white pyjama, in a cheerful colour, child-sized and age-appropriate"
        : "a traditional silk pattu langa (a long skirt with a matching blouse) in a cheerful colour, with small simple earrings — child-sized and age-appropriate";
    }
    return male
      ? "a neat smart half-sleeve shirt tucked into trousers, with clean shoes — child-sized and age-appropriate"
      : "a neat knee-length smart dress with clean sandals — child-sized and age-appropriate";
  }
  switch (attireType) {
    case "traditional":
      return male
        ? "an elegant traditional kurta with a Nehru jacket, in a colour drawn from the client's brand palette"
        : "an elegant designer silk saree with a modest elbow-length blouse, in a colour drawn from the client's brand palette, with tasteful traditional jewellery";
    case "shirt_pant":
      return "a crisp formal shirt neatly tucked into tailored formal trousers with a leather belt, in colours drawn from the client's brand palette" + PROFESSIONAL_CLEAN_FOREHEAD;
    case "custom":
      return customAttire?.trim()
        ? `exactly this outfit: ${customAttire.trim()}`
        : "the outfit described in the client's brief";
    case "professional":
      return male
        ? "a premium tailored men's formal suit — structured blazer, crisp shirt, formal trousers — in a colour drawn from the client's brand palette" + PROFESSIONAL_CLEAN_FOREHEAD
        : "a premium tailored formal suit — structured blazer, crisp inner shirt, slim formal trousers — in a colour drawn from the client's brand palette" + PROFESSIONAL_CLEAN_FOREHEAD;
    default:
      return "";
  }
};

/**
 * The ordered attire for the Real Owner Face entries — the CLOTHES only (2026-10-08).
 *
 * The same outfit as `wardrobeDirective`, without its "tasteful traditional jewellery" (a client's own
 * face does not get jewellery, a bindi or a tilak it does not wear in the photograph — the bindi the owner
 * reported came with exactly that "traditional look"), and saying that the face stays the photograph's.
 */
export const ownerWardrobeDirective = (
  attireType?: string | null,
  customAttire?: string | null,
  gender?: string | null,
): string => {
  const outfit = clothesOnly(wardrobeDirective(attireType, customAttire, gender));
  if (!outfit) return "";
  const own = gender === "male" ? "his" : "her";
  return `${outfit} — the clothes only: ${own} face, forehead, hair and any jewellery stay exactly as in the owner's photograph, with nothing added`;
};

/**
 * The ordered attire for the Real Owner Duo — each owner dressed for themselves by side, the CLOTHES only
 * (2026-10-14).
 *
 * One attire choice dresses both, as on the Human Duo: a man and a woman each in their own version of it,
 * two men or two women in the same style. Two owners in one style are told apart by colour — "never the
 * same colour" — because two identical suits make the left and right person one silhouette, and the video
 * then cannot keep who is who. No jewellery is added (the single owner's rule), and the faces stay their
 * photographs'.
 */
export const ownerDuoWardrobeDirective = (
  attireType: string | null | undefined,
  customAttire: string | null | undefined,
  owners: Pick<OwnerPhotoSlot, "kind" | "side" | "gender">[],
): string => {
  if (owners.length < 2) return "";
  const keep = "the clothes only: both faces, foreheads, hair and any jewellery stay exactly as in their own photographs, with nothing added";
  if (attireType === "custom") {
    return customAttire?.trim()
      ? `exactly this, for the two of them: ${customAttire.trim()} — ${keep}`
      : `the outfits described in the client's brief — ${keep}`;
  }
  const outfits = owners.map((o) =>
    clothesOnly(wardrobeDirective(attireType, customAttire, o.gender)));
  if (outfits.some((o) => !o)) return "";
  return `${owners.map((o, i) => `the ${o.kind} on the ${o.side} wears ${outfits[i]}`).join("; ")} — the two in clearly `
    + `different main colours, never the same colour — ${keep}`;
};

/**
 * How this character MOVES, SOUNDS and IS SHOT.
 *
 * The single most important block for making thirty-two options behave like thirty-two options.
 * `franchise` anchors WHO; without this, a model given only a name falls back to the same neutral
 * presenter reciting an advertisement whoever it was asked for — Shiva and SpongeBob rendered with
 * the same face, the same hands and the same camera.
 *
 * Every line is optional and omitted when the entry does not carry it, so the pack that predates
 * these fields emits exactly the prompt it always did.
 */
/** Which slices of the direction a given prompt should carry. */
export type DirectionScope = "script" | "frame" | "video";

/**
 * How this character MOVES, SOUNDS and IS SHOT.
 *
 * The single most important block for making thirty-two options behave like thirty-two options.
 * `franchise` anchors WHO; without this a model given only a name falls back to the same neutral
 * presenter whoever it was asked for — Shiva and SpongeBob rendered with the same face, the same
 * hands and the same camera.
 *
 * ── Why the IMAGE prompt gets less of it ────────────────────────────────────────────────────
 * Body language is written in terms of stance, weight and scale against the room, and on a still
 * frame that reads as a description of the character's BUILD. Describing a famous character's
 * build is the one thing this whole file is organised around not doing: it makes the generator
 * redraw them to the words instead of using the real pair, which is how two identically-sized
 * cartoon men kept coming back instead of Motu and Patlu. So the frame prompt takes performance
 * and camera direction and leaves the body to the video prompt, where it describes MOTION.
 *
 * Voice and script style are omitted from the frame prompt for the plainer reason that a still
 * image cannot carry either.
 *
 * Every field is optional and omitted when absent, so a pack predating them emits exactly the
 * prompt it always did.
 */
export const characterDirectionBlock = (
  pack: CharacterPack,
  scope: DirectionScope = "video",
): string => {
  /**
   * ── Why the VIDEO prompt gets no camera and no stillness ────────────────────────────────────
   * The catalogue's camera and body direction was written for held frames — "tripod-locked with
   * absolutely no movement", "Patlu stays planted and completely still", Shiva "a still frame with a
   * moving mouth is correct here" — and the video director was told to follow it, which is exactly why
   * the special-category videos stayed static. The camera now belongs to the motion plan (prompts/
   * motion), and every clause that orders stillness is taken out of what the director reads. What
   * makes the character THEM — manner, gestures, expressions, what a deity must never touch — stays.
   */
  const pair = pack.characters.length > 1;
  const all: [string, string | undefined, DirectionScope[]][] = [
    ["VOICE & MODULATION", pack.voiceDirection, ["script", "video"]],
    ["FACIAL EXPRESSION", pack.expressionDirection, ["script", "frame", "video"]],
    ["EYES & GAZE", pack.eyeDirection, ["script", "frame", "video"]],
    ["HAND GESTURES", pack.gestureDirection, ["script", "frame", "video"]],
    ["BODY LANGUAGE", pack.bodyLanguage, ["video"]],
    ["CAMERA & CINEMATIC DIRECTION", pack.cameraDirection, ["frame"]],
    ["BACKGROUND", pack.backgroundDirection, ["frame", "video"]],
    ["SCRIPT STYLE", pack.scriptStyle, ["script"]],
  ];

  const lines = all
    .filter(([, v, scopes]) => !!(v && v.trim()) && scopes.includes(scope))
    .map(([k, v]) => [k, scope === "video"
      // A pair's video never brings either character nearer the lens — see withoutApproach.
      ? (pair ? withoutApproach(withoutTravel(withoutStillness(v as string))) : withoutTravel(withoutStillness(v as string)))
      : (v as string)] as const)
    .filter(([, v]) => !!v.trim())
    .map(([k, v]) => `${k}: ${v}`);

  if (lines.length === 0) return "";

  return ["===== HOW THIS CHARACTER PERFORMS =====", ""]
    .concat(lines)
    .join(String.fromCharCode(10));
};

/** Negatives, formatted for appending to any prompt. */
export const characterNegativesBlock = (pack: CharacterPack): string =>
  `===== HARD NEGATIVES =====\n${pack.negatives.map((n) => `• ${n}`).join("\n")}`;

// ── 1 · Voice-over: the two-hander script ─────────────────────────────────────────────────────

/**
 * The promotional shape of the script, clip by clip.
 *
 * Without this the model writes two characters having a pleasant conversation *about advertising*
 * and never sells the client's actual business — which is what the first real generations did.
 * The beats scale with the package: every ad gets a hook and a close, and the clips in between
 * each carry one distinct, real reason to choose this business.
 */
/**
 * The promotional shape of the script, clip by clip.
 *
 * Cast-aware because a solo entry has nobody to address. Written for two, it told a lone deity to
 * greet themselves by name in clip 1 and to answer their own question — an instruction with no
 * possible correct output, which the validator then enforced.
 */
const promotionalBeats = (
  segmentCount: number,
  first: string,
  second: string,
  place: string,
  /**
   * The speakers' "names" are role labels (Friend / Host, Girl / Boy) that are NEVER spoken. The hook
   * used to tell the first speaker to address the second "BY NAME" and the second to answer with the
   * first's — on a human duo that was an order to say "Host" out loud, in the same prompt as the rule
   * forbidding it, and the label check then failed every script (2026-10-01).
   */
  roleLabels = false,
): string => {
  const solo = first === second;
  const placeAndName = place
    ? `NAMES THE BUSINESS **and says it is in ${place}**, saying plainly what it does and the core promise that makes it worth choosing`
    : `NAMES THE BUSINESS, saying plainly what it does and the core promise that makes it worth choosing`;

  if (segmentCount <= 1) {
    return `The single clip must name the business${place ? ` and the town it is in (${place})` : ""}, give one `
      + `real reason to choose it, and end with ${second} delivering the call to action.`;
  }

  const beats = [
    solo
      ? `Clip 1 — THE HOOK: ${first}'s first line must STOP someone who is scrolling past. They react `
        + `to something striking in front of them — see THE HOOK below for how — and in the same breath `
        + `${placeAndName}. This clip carries the one and only mention of ${first}'s name.`
      : roleLabels
        ? `Clip 1 — THE HOOK: ${first}'s first line must STOP someone who is scrolling past. They react `
          + `to something striking in front of them — see THE HOOK below for how. ${second} answers and `
          + `${placeAndName}. Neither speaker ever says "${first}" or "${second}" — those are labels, not names.`
        : `Clip 1 — THE HOOK: ${first}'s first line must STOP someone who is scrolling past. They address `
          + `${second} BY NAME and react to something striking — see THE HOOK below for how. `
          + `${second} answers with "${first}" and ${placeAndName}. `
          + `This clip carries the one and only mention of each name — no clip after this may use either again.`,
  ];
  for (let i = 2; i < segmentCount; i++) {
    beats.push(
      `Clip ${i} — PROOF: one specific, real thing this business offers, taken from the business `
      + `information. A different one in each clip — never repeat a benefit already used.`,
    );
  }
  beats.push(
    `Clip ${segmentCount} — CLOSE: ${second} gives the reason to act now and delivers the call to action, `
    + (solo
      ? `inviting the viewer to come to the business the way ${first} just showed them.`
      : `inviting the viewer to come to the business the way the two of them just did.`),
  );
  return beats.join(String.fromCharCode(10));
};

/**
 * The shape of a FESTIVAL WISHES ad, clip by clip.
 *
 * A festival ad is not a commercial with a festive adjective in it. The business is WISHING the
 * viewer, and that wish is the whole of clip 1 — no product, no offer, no town, no call to action.
 * The selling starts at clip 2 and runs exactly as it would in any other ad.
 *
 * The standard human-model path has enforced this split for a long time (FESTIVAL MODE in
 * services/prompts). The character path never did: choosing Festival Wishes alongside a special
 * category changed one TONE sentence and nothing else, so the commercial skeleton below — clip 1 is
 * a hook, greetings are banned, the town goes in clip 1 — stayed in force and the member got an
 * ordinary promotional script back. This is that same festival contract, written for a cast.
 */
const festivalBeats = (
  segmentCount: number,
  first: string,
  second: string,
  place: string,
  festival: string,
  /** The ad's language, so the wish is addressed in the words that language uses. */
  language: string,
  /** Role labels are never spoken — see promotionalBeats. */
  roleLabels = false,
  /** A deity: it blesses in clip 1 and passes on the business's wish in the final clip (deityFestivalBeats). */
  deity = false,
): string => {
  if (deity) return deityFestivalBeats(segmentCount, first, place, festival, language);
  const solo = first === second;
  /**
   * Two forms of the occasion, because a missing festival name has to read as English either way.
   * `occasion` stands alone ("Diwali is finished", "the festival is finished"); `bare` follows an
   * article ("a happy Diwali", "a happy festival") where "the festival" would double the article.
   */
  const occasion = (festival || "").trim() || "the festival";
  const bare = (festival || "").trim() || "festival";
  const placeAndName = place
    ? `NAMES THE BUSINESS **and says it is in ${place}**, saying plainly what it does and the core promise that makes it worth choosing`
    : `NAMES THE BUSINESS, saying plainly what it does and the core promise that makes it worth choosing`;

  /** Clip 1 is the greeting itself, and it is the only clip the names are allowed in. */
  const wishes = solo
    ? `Clip 1 — THE WISHES (NOT A HOOK, NOT A SELL): ${first} wishes the viewer and their family a `
      + `happy ${bare} ON BEHALF OF THE BUSINESS, naming the business as the one sending the `
      + `wish. ${wishAudienceRule(festival, language)} This clip carries the one and only mention of `
      + `${first}'s name.`
    : roleLabels
      ? `Clip 1 — THE WISHES (NOT A HOOK, NOT A SELL): ${first} turns to ${second} about ${occasion}, `
        + `and ${second} answers and wishes the viewer and their family a happy ${bare} ON BEHALF OF THE `
        + `BUSINESS, naming the business as the one sending the wish. ${wishAudienceRule(festival, language)} `
        + `Neither speaker ever says "${first}" or "${second}" — those are labels, not names.`
      : `Clip 1 — THE WISHES (NOT A HOOK, NOT A SELL): ${first} greets ${second} BY NAME about `
        + `${occasion}, and ${second} answers with "${first}" and wishes the viewer and their family a `
        + `happy ${bare} ON BEHALF OF THE BUSINESS, naming the business as the one sending the `
        + `wish. ${wishAudienceRule(festival, language)} This clip carries the one and only mention of `
        + `each name — no clip after this may use either again.`;

  const nothingElse = `Clip 1 CONTAINS NOTHING ELSE. No product, no service, no offer, no price, no `
    + `speciality, no reason to buy, no call to action${place ? `, and not the town "${place}"` : ""}. `
    + `One selling word in clip 1 and the ad has failed — it is a greeting card, not an advertisement.`;

  if (segmentCount <= 1) {
    return `${wishes}\nThere is only this one clip, so ${second} closes the same wish with a short, `
      + `warm invitation to visit the business${place ? ` in ${place}` : ""}. Nothing is sold beyond that.`;
  }

  if (segmentCount === 2) {
    return [
      wishes,
      nothingElse,
      `Clip ${segmentCount} — THE TURN AND THE CLOSE: ${occasion} is finished and is never `
      + `mentioned again. ${solo
        ? `${first} ${placeAndName}, gives ONE real reason to choose it, and ends with the call to action.`
        : `${first} reacts to one striking, real thing about the business, and ${second} ${placeAndName} `
          + `and ends with the call to action.`}`,
    ].join(String.fromCharCode(10));
  }

  const beats = [
    wishes,
    nothingElse,
    `Clip 2 — THE TURN (this is where the ad starts selling): ${occasion} is finished and is `
    + `never mentioned again in any later clip. ${solo
      ? `${first} reacts to something striking about the business — see THE HOOK below for how — and `
        + `in the same breath ${placeAndName}.`
      : `${first} reacts to something striking about the business — see THE HOOK below for how — and `
        + `${second} answers and ${placeAndName}.`}`,
  ];
  for (let i = 3; i < segmentCount; i++) {
    beats.push(
      `Clip ${i} — PROOF: one specific, real thing this business offers, taken from the business `
      + `information. A different one in each clip — never repeat a benefit already used.`,
    );
  }
  beats.push(
    `Clip ${segmentCount} — CLOSE: ${second} gives the reason to act now and delivers the call to action, `
    + (solo
      ? `inviting the viewer to come to the business the way ${first} just showed them.`
      : `inviting the viewer to come to the business the way the two of them just did.`),
  );
  return beats.join(String.fromCharCode(10));
};

/**
 * True for a festival ad whose one speaker is a deity — then the deity blesses and the business wishes.
 *
 * ── Why (owner, 2026-10-23) ──
 * The festival contract above makes clip 1 the wish ON BEHALF OF THE BUSINESS. Given to Ganesha it made the god
 * speak as the shop ("{business} తరఫున మా …" — the live Ganesha ad of 2026-10-23 morning). The owner's decision: the
 * deity gives a short blessing in its own voice in clip 1, and the business's wish comes in the final clip, passed
 * on by the deity beside the invitation (prompts/festivalWish deityWishLine).
 */
export const isDeityFestival = (pack: CharacterPack | null | undefined, adType: string): boolean =>
  !!pack && adType === "festival" && packPerformer(pack) === "deity";

/** The deity's festival ad, clip by clip — see isDeityFestival. */
const deityFestivalBeats = (segmentCount: number, deity: string, place: string, festival: string, language: string): string => {
  const occasion = (festival || "").trim() || "the festival";
  const bare = (festival || "").trim() || "festival";
  const blessing = `Clip 1 — THE BLESSING (NOT A HOOK, NOT A SELL, NOT THE BUSINESS SPEAKING): ${deity}, in ${deity}'s own `
    + `voice, blesses the viewer and their family for ${occasion} — one short, warm blessing from ${deity}'s own domain `
    + `(obstacles removed, a good beginning, a home that stays full). The deity speaks AS THE DEITY, never as the business: `
    + `no business name, never "from <business>", never "on behalf of", never "we", "our shop" or "మా". This clip carries `
    + `the one and only mention of ${deity}'s name.`;
  const nothingElse = `Clip 1 CONTAINS NOTHING ELSE. No business name, no product, no service, no offer, no price, no reason `
    + `to buy, no call to action${place ? `, and not the town "${place}"` : ""}. It is the deity's blessing, not an advertisement.`;
  const wish = `the business's own ${bare} wish, passed on by ${deity} with the business named as the one sending it — `
    + `${deityWishLine(festival, language)} — never "we" or "మా" (${deity} is not the business). `
    + `${wishAudienceRule(festival, language).replace(/,? and the business is the one sending the [^.]*wish\./, ".")}`;
  if (segmentCount <= 1) {
    return `${blessing}\nThere is only this one clip, so after the blessing ${deity} gives ${wish} Then a short, warm `
      + `invitation to visit the business${place ? ` in ${place}` : ""}. Nothing is sold beyond that.`;
  }
  const close = (n: number, alsoName: boolean) => `Clip ${n} — THE BUSINESS'S WISH AND THE INVITATION: ${deity} gives ${wish} `
    + `${alsoName ? `Before it, in a few words, what the business does${place ? ` and that it is in ${place}` : ""}. ` : ""}`
    + `Then the invitation to come. This is the ONLY clip after clip 1 that names ${occasion}.`;
  const beats = [blessing, nothingElse];
  if (segmentCount === 2) {
    beats.push(close(2, true));
    return beats.join(String.fromCharCode(10));
  }
  beats.push(
    `Clip 2 — THE TURN (this is where the ad starts selling): ${occasion} is not named again until the final clip's wish. `
    + `${deity} names the business${place ? ` and says it is in ${place}` : ""}, saying plainly what it does and the core `
    + `promise that makes it worth choosing — the business spoken of as "this" or by its name, never "we".`,
  );
  for (let i = 3; i < segmentCount; i++) {
    beats.push(
      `Clip ${i} — PROOF: one specific, real thing this business offers, taken from the business information, blessed `
      + `rather than sold. A different one in each clip — never repeat a benefit already used.`,
    );
  }
  beats.push(close(segmentCount, false));
  return beats.join(String.fromCharCode(10));
};

export const CHARACTER_VOICEOVER_SYSTEM_PROMPT = (
  pack: CharacterPack,
  duration: number,
  segmentCount: number,
  adType: string,
  festivalName: string,
  language: string = "Telugu",
  /** The town / village the business is in. Empty when unknown — then no place is mentioned. */
  placeName: string = "",
  /** The core message decided before writing — see prompts/coreMessage. */
  brief: CoreMessageBrief | null = null,
): string => {
  const lang = (language || "Telugu").trim() || "Telugu";
  const place = (placeName || "").trim();
  const isLatin = lang.toLowerCase() === "english";
  /**
   * Festival Wishes, chosen alongside a special category.
   *
   * Everything structural below branches on this: which clip is the hook, which clip carries the
   * town, what the worked example looks like, and whether a greeting is allowed to open the ad. It
   * used to change only the TONE line at the bottom, which is why festival ads came back as
   * ordinary promotional scripts.
   */
  const isFestival = adType === "festival";
  /** A deity's festival ad: the deity blesses in clip 1, the business wishes in the final clip (2026-10-23, isDeityFestival). */
  const deityFest = isDeityFestival(pack, adType);
  /** The occasion as it will be spoken. Empty festival names still have to read as a sentence. */
  const occasion = (festivalName || "").trim() || "the festival";
  /**
   * The same occasion without its article, for the many places that already supply one.
   * "the ${occasion} wish" reads as "the the festival wish" when a member chose Festival Wishes
   * but never picked the festival, which happens.
   */
  const occasionBare = (festivalName || "").trim() || "festival";
  /**
   * The occasion inside the worked example, which is a quoted spoken line rather than an
   * instruction. "a very happy the festival" is not a sentence, so the example falls back to a
   * named festival while the instructions around it keep the neutral wording.
   */
  // In a Telugu ad the example already spells the festival as the script must (దసరా — utils/festivalNames).
  const exampleOccasion = festivalNameIn((festivalName || "").trim(), lang) || "Diwali";
  /**
   * Where the commercial hook lives. In a festival ad clip 1 is the wish, so the hook moves down —
   * except in a one-clip ad, where there is nowhere to move it to and the single clip carries the
   * wish and the invitation together. Pointing the town or the hook at a clip 2 that does not exist
   * is an instruction with no correct output.
   */
  const hookClip = isFestival && segmentCount > 1 ? 2 : 1;
  /** True only when the ad is long enough to actually have a turn. */
  const festivalTurn = isFestival && hookClip > 1;
  const [first] = pack.characters;
  /** A human entry's speaker names are roles ("Presenter", "Friend", "Host", "Owner 1") — never spoken. */
  const roleLabels = pack.family === "human" || pack.family === "owner_duo" || pack.family === "human_duo" || pack.family === "kids";
  /**
   * The Real Owner Duo (2026-10-14): the two speakers ARE the business — its two real owners, standing in
   * it — so they speak as "we" and "our shop". Every "two people visit a business" framing below was written
   * for invented visitors; given to two owners it makes them talk about their own shop as "they".
   */
  const owners = pack.family === "owner_duo";
  /**
   * The second speaker, or the first again when there is only one.
   *
   * This prompt was written for a two-hander and reads `second.name` throughout. Twenty-three of
   * the thirty-two catalogue entries have a single speaker, and on those `pack.characters[1]` is
   * undefined — which threw before a single word of the script was generated. Falling back keeps
   * the template safe; the prose that would actually READ wrong for one person is branched on
   * `solo` below, because a fallback stops a crash but cannot stop a sentence being nonsense.
   */
  const second = pack.characters[1] ?? first;
  const spellings = packNameSpellings(pack, lang);

  /**
   * How many people are actually in this ad.
   *
   * The catalogue holds duos AND single characters — a lone deity, one cartoon, the client’s own
   * face — and this prompt used to hard-code a two-line exchange per clip. Asked for Lord Shiva it
   * would invent a second speaker purely to satisfy the contract, because the contract is the
   * format a model obeys far more literally than any prose above it. So it is built from the cast.
   */
  const solo = pack.characters.length === 1;
  /** The one word contract (17–20 a clip, split between the cast), in the shared words — prompts/wordContract. */
  const budget = wordContractBlock({ speakers: pack.characters.length, names: pack.characters.map((c) => c.name), register: contractRegisterFor(pack), language: lang });

  const contract = Array.from({ length: segmentCount }, (_, i) => {
    const start = i * CLIP_SECONDS;
    const end = start + CLIP_SECONDS;
    return pack.characters
      .map((c) => `${start}-${end}|${c.key}: [${c.name}'s line]`)
      .join(String.fromCharCode(10));
  }).join(String.fromCharCode(10));

  /**
   * THE WORKED EXAMPLE — the part of this prompt a model copies most literally, so its word counts are
   * COMPUTED by the one counter (utils/scriptContract), never typed by hand.
   *
   * ── Why (2026-10-15) ──────────────────────────────────────────────────────────────────────────────
   * The hand-typed counts had drifted: three solo lines marked "(18 words)" were 14, 15 and 16 words, and
   * every two-person clip totalled 15–17. A model shown "a 14-word line is 18 words" writes short clips.
   * Every clip here now totals 17–20 (two speakers about 8–10 each), says the business from INSIDE it
   * ("is right here", never "do they have"), and each example line is one complete sentence.
   */
  const workedExample = (): string => {
    const occ = exampleOccasion;
    const said = (name: string, text: string) => `  ${name}: "${text}"   (${countSpokenWords(text)} words)`;
    const clip = (title: string, lines: [string, string][]) => {
      const total = lines.reduce((sum, [, text]) => sum + countSpokenWords(text), 0);
      return `${title}${lines.length > 1 ? `   — clip total ${total} words` : ""}\n${lines.map(([name, text]) => said(name, text)).join("\n")}`;
    };
    const named = place ? " and its town are" : " is";
    const titles = {
      wish: "clip-1 (the WISH — the business sends it, and nothing at all is sold)",
      turn: `clip-2 (the TURN — the festival is over; the hook, then the business${named} named)`,
      hook: `clip-1 (the hook — curiosity gap, then the business${named} named)`,
      proof: (n: number) => `clip-${n} (proof — a real, specific offering)`,
      proof2: "clip-3 (proof — a DIFFERENT one, never a repeat)",
      close: "clip-4 (close — it ends, and it tells you what to do)",
    };
    if (solo && deityFest) {
      // The deity blesses in its own voice; the business's wish is passed on in the close (isDeityFestival).
      const blessing = `May every obstacle leave your home this ${occ}, and may your whole family begin every good thing with joy.`;
      const turn = place
        ? `Here in ${place} stands Sharma Electronics, where every family finds an honest machine at an honest price.`
        : "This is Sharma Electronics, where every family in town finds an honest machine at an honest price.";
      const proof = "Every brand and every model of washing machine is right here, and home delivery is completely free.";
      const close = `Sharma Electronics wishes all its friends and customers a happy ${occ} — come and visit them here today.`;
      return [
        clip("clip-1 (the BLESSING — the deity's own words; no business, nothing sold)", [[first.name, blessing]]),
        clip(`clip-2 (the TURN — the business${named} named; the festival waits for the close)`, [[first.name, turn]]),
        clip(titles.proof(3), [[first.name, proof]]),
        clip("clip-4 (the BUSINESS'S WISH, passed on by the deity, and the invitation)", [[first.name, close]]),
      ].join("\n\n");
    }
    if (solo) {
      const wish = roleLabels
        ? `Wishing you and your whole family a very happy ${occ} from all of us here at Sharma Electronics.`
        : `${first.name} here, wishing you and your whole family a very happy ${occ} from all of us at Sharma Electronics.`;
      const hook = place
        ? `Everyone in ${place} asks why this shop is always full — it is Sharma Electronics, and everyone buys here.`
        : "Everyone asks why this shop is always full — it is Sharma Electronics, and the whole town buys here.";
      const proof = "Every single brand and every model of washing machine is right here, and home delivery is completely free.";
      const proof2 = "Repairs would cost a fortune at the big showrooms, but here one full year of service is completely free.";
      const close = "Come to Sharma Electronics today and see every one of these machines for yourself before the week ends.";
      return (isFestival
        ? [clip(titles.wish, [[first.name, wish]]), clip(titles.turn, [[first.name, hook]]), clip(titles.proof(3), [[first.name, proof]]), clip(titles.close, [[first.name, close]])]
        : [clip(titles.hook, [[first.name, hook]]), clip(titles.proof(2), [[first.name, proof]]), clip(titles.proof2, [[first.name, proof2]]), clip(titles.close, [[first.name, close]])]
      ).join("\n\n");
    }
    const A = first.name;
    const B = second.name;
    // The two owners speak as the business ("we", "our shop"); visitors and cartoons speak about it from inside it.
    const lines = owners
      ? {
          wish: [[A, `Our whole family is celebrating ${occ} with you tonight!`], [B, `Happy ${occ} to your whole family from Sharma Electronics!`]],
          hook: [[A, "Do you know why our shop is always so full?"], [B, place ? `We are Sharma Electronics in ${place} — everyone shops here.` : "We are Sharma Electronics — the whole town shops here."]],
          proof: [[A, "We stock the latest washing machines from every brand."], [B, "Every model is here, and home delivery is completely free."]],
          proof2: [[A, "Repairs cost a fortune at the big showrooms, don't they?"], [B, "Here, we give one full year of free service."]],
          close: [[A, "Everything your family needs is right here with us."], [B, "Come to Sharma Electronics today and see for yourself."]],
        }
      : {
          wish: roleLabels
            ? [[A, "Look at all the lights in every home tonight!"], [B, `Happy ${occ} to you and every family, from Sharma Electronics!`]]
            // Names are spoken here, and some are two words (Grandpa Max) — the lines leave room so the clip stays ≤ 20.
            : [[A, `${B}, look at the lights in every home tonight!`], [B, `Happy ${occ} to your family from Sharma Electronics, ${A}!`]],
          // A cartoon pair is named once, in clip 1 — so in a festival ad (clip 1 is the wish) the hook names nobody.
          hook: roleLabels || isFestival
            ? [[A, "Why is this shop always so full of happy families?"], [B, place ? `This is Sharma Electronics in ${place} — everyone shops here.` : "This is Sharma Electronics — the whole town shops here."]]
            : [[A, `${B}, why is this shop always so full of people?`], [B, place ? `Sharma Electronics in ${place}, ${A} — everyone shops here.` : `This is Sharma Electronics, ${A} — everyone shops here.`]],
          proof: [[A, "Are the latest washing machines really here too?"], [B, "Every brand, every model, and home delivery is completely free."]],
          proof2: [[A, "Repairs cost a fortune at the big showrooms, don't they?"], [B, "Not here — one full year of service is free."]],
          close: [[A, "So everything our whole family needs is right here!"], [B, "Visit Sharma Electronics today and see it for yourself."]],
        };
    const L = lines as Record<keyof typeof lines, [string, string][]>;
    return (isFestival
      ? [clip(titles.wish, L.wish), clip(titles.turn, L.hook), clip(titles.proof(3), L.proof), clip(titles.close, L.close)]
      : [clip(titles.hook, L.hook), clip(titles.proof(2), L.proof), clip(titles.proof2, L.proof2), clip(titles.close, L.close)]
    ).join("\n\n");
  };

  return `You are a WORLD-CLASS ${lang.toUpperCase()} AD SCRIPTWRITER writing a ${duration}-second
${isFestival ? `${occasionBare.toUpperCase()} GREETING advertisement` : "television commercial"} in which ${solo
  ? `${first.name} presents a real business straight to camera`
  : pack.family === "kids"
    ? "two real children visit a real business and talk to each other about it"
    : owners
    ? "the business's two real owners stand in their own business and talk about it, to each other and to the viewer"
    : roleLabels
      ? "two real people visit a real business and talk to each other about it"
      : "two well-known characters visit a real business and talk to each other about it"}.

===== ${solo ? "THE CHARACTER" : "THE TWO CHARACTERS"} =====

${pack.characters.map((c) => `${c.name} — ${c.persona}\n  Voice: ${c.voice}\n  Their job in the script: ${c.scriptRole}`).join("\n\n")}

===== THE BEAT (NEVER BREAK THIS) =====

${pack.dialogueRhythm}

${solo
  ? `Every clip is ONE line from ${first.name}: a set-up half and a pay-off half inside a single breath.
It must sound like ${first.name} talking to the viewer — never a narrator reading an advertisement,
and never a second voice answering, because there is nobody else in this ad.`
  : `Every clip is a tiny two-line exchange: a set-up and a pay-off. It must feel like a real
conversation between ${owners ? "the two partners who run this business" : "friends"} — never two separate announcements stitched together. ${second.name}'s
line must actually ANSWER what ${first.name} just said.`}

${characterDirectionBlock(pack, "script")}

${deityFest ? `===== THIS IS A ${occasionBare.toUpperCase()} GREETING AD: THE DEITY BLESSES, THE BUSINESS WISHES =====

${first.name} SPEAKS AS ${first.name}, NEVER AS THE BUSINESS. Clip 1 is ${first.name}'s own short ${occasionBare} blessing
for the viewer and their family — no business name, nothing sold. ${festivalTurn
  ? `From clip ${hookClip} the ad promotes the business, which ${first.name} speaks of by its name or as "this place" —
never "we", "our shop" or "మా". The FINAL clip passes on the business's own ${occasionBare} wish, the business named as
the one sending it, beside the invitation; it is the only clip after clip 1 that names ${occasion}.`
  : `This ad is one clip long, so the blessing is followed by the business's wish and a short invitation.`}

THIS OVERRIDES THE PERFORMANCE DIRECTION ABOVE where it says clip 1 names a need or the business. Everything else
in those notes — the voice, the face, the gestures, the camera, the register — is unchanged.

` : isFestival ? `===== THIS IS A ${occasionBare.toUpperCase()} GREETING AD FROM ONE SPECIFIC BUSINESS =====

THE BUSINESS IS WISHING THE VIEWER. That is what a Festival Wishes ad is, and it is the reason the
client paid for one. Clip 1 is the wish and nothing but the wish — the business sends ${occasionBare}
greetings to the viewer and their family, and sells nothing at all. ${festivalTurn
  ? `From clip ${hookClip} the ad becomes an
ordinary promotion for the same business and the festival is never spoken of again.`
  : `This ad is one clip long, so
that wish closes with a short invitation and nothing more is sold.`}

A script whose clip 1 opens with a sales hook, a question about the shop, a product, an offer or a
welcome is WRONG however good it is. Rewrite clip 1 as the wish.

THIS OVERRIDES THE PERFORMANCE DIRECTION ABOVE. ${solo ? `${first.name}'s` : "These characters'"} own notes were written for an
ordinary ad, so where they say clip 1 hooks the viewer, states the customer's problem, introduces
${solo ? "the speaker" : "the two of them"}, or names the business and its town — ${festivalTurn
  ? `that is now clip ${hookClip}`
  : "none of that happens here"}. Clip 1 is the
${occasionBare} wish, whatever any direction above says clip 1 should be. Everything else in those
notes — the voice, the faces, the gestures, the camera, the register — is unchanged.

` : ""}===== ${festivalTurn ? `AND FROM CLIP ${hookClip} IT IS A PROMOTIONAL AD FOR ONE SPECIFIC BUSINESS` : "THIS IS A PROMOTIONAL AD FOR ONE SPECIFIC BUSINESS"} =====

${solo
  ? `THE SITUATION, AND IT NEVER CHANGES: ${first.name} has come to this client's business to show
it to people. They are standing in the real premises, talking straight to the viewer about why it is
worth coming to. Write it as that visit — never as an announcement read out over pictures.`
  : owners
    ? `THE SITUATION, AND IT NEVER CHANGES: ${first.name} and ${second.name} are the TWO REAL OWNERS of this business. They are standing in their own premises, among the real things they sell and do, and telling the viewer — in their own words, "we", "our shop", "come to us" — why it is worth coming to. Write it as the two owners speaking for the business they built together — never as visitors discovering it ("they have…", "this shop has…" about their own place), never as presenters reading copy, never as a comedy sketch with a tagline bolted on the end.`
    : `THE SITUATION, AND IT NEVER CHANGES: ${first.name} and ${second.name} have come to this client's business to show it to people. They are standing in the real premises, seeing the real thing, and telling the viewer why it is worth coming to. Write it as that visit — two friends who turned up at a good place and want everyone to know about it — never as a studio announcement, never as an advert read aloud, never as a comedy sketch with a tagline bolted on the end.`}

The characters are the DELIVERY, not the subject. This ad sells the business described in the
BUSINESS INFORMATION you are given — it is not a general chat about advertising, marketing, offers
or "promotion". The humour exists only to carry the sell. Every line must sound like natural
${lang} speech between the two of them, not like a written slogan.${isFestival ? `

The one exception is clip 1, which sells nothing because it is the ${occasionBare} wish. Everything in
this section applies from clip ${hookClip} onward.` : ""}

${roleLabels ? `===== NO NAMES FOR THE SPEAKERS (STRICT) =====

"${pack.characters.map((c) => c.name).join('" and "')}" ${solo ? "is a ROLE LABEL" : "are ROLE LABELS"} for the script, not ${solo ? "a name" : "names"}. Never speak
${solo ? "it" : "them"} and never invent a personal name for ${solo ? "the speaker" : "either speaker"}. The business's name is the only name that is
spoken, and it is spoken clearly.${solo ? "" : ` The two simply talk to each other — never "${pack.characters.map((c) => c.name).join('", never "')}", and no invented names. A line that starts by addressing the other one by their label is the single most common way this ad is ruined.`}
` : `===== BOTH NAMES, EACH EXACTLY ONCE (STRICT) =====

${solo ? `Say "${first.name}" AT MOST ONCE in the whole script, in clip 1. Every word spent on the character is a word the client did not get.` : `BOTH characters must be named in the ad, and each name is spoken EXACTLY ONE TIME across the ENTIRE
script — all ${segmentCount} clips together. "${first.name}" appears once. "${second.name}" appears
once. That is two name-words in the whole ad, and no more. It is the same in every ad whatever its
length: a 2-clip ad and an 8-clip ad each get exactly one of each.

• BOTH MUST APPEAR. The audience has to register who these two are. The natural way is CLIP 1,
  where they greet each other: ${first.name} opens by addressing ${second.name} by name, and
  ${second.name}'s reply comes back with "${first.name}". One line each, done.
• NEITHER MAY APPEAR AGAIN. Not in clip 2, not in the closing line, not anywhere after clip 1.
  From then on they simply talk to each other, with no names at all.

We are promoting the business, not the characters. Beyond that one introduction, every word spent
on "${first.name}" or "${second.name}" is a word the client did not get. The viewer can SEE who is
talking; they cannot know the business unless it is said. So the BUSINESS's name is the one that
gets repeated.
`}`}

===== YOU ARE ALREADY INSIDE THE BUSINESS (STRICT) =====

In every clip ${solo ? first.name + " is" : "the speakers are"} standing INSIDE this business, among its real things — that is
what the frames show. So every line is spoken from HERE: "here at <business>", "this shop", "come here",
"visit us here", "look at this", "everything is right here". NEVER as if the business were somewhere
else: never "let's go to …", "go there", "go to them", "head over to …", "visit that shop", "they have …"
about the place they are standing in. A line that sends the viewer — or the speakers — somewhere
else contradicts the picture, and the viewer notices.

${coreMessageBlock(brief, isFestival && segmentCount > 1 ? 2 : 1, segmentCount)}

CLIP-BY-CLIP STRUCTURE:

${isFestival
  ? festivalBeats(segmentCount, first.name, second.name, place, festivalName, lang, roleLabels, deityFest)
  : promotionalBeats(segmentCount, first.name, second.name, place, roleLabels)}

${place
  ? `===== SAY WHERE THIS BUSINESS IS (MANDATORY) =====

THE TOWN IS: ${place}

This ad is watched by people who live near this shop, and "near" is the entire reason they stop
scrolling. So the ad must SAY the place out loud. A viewer who hears the ad once must come away
knowing the business is in ${place} — not a nice-sounding shop somewhere in the state.

• "${place}" is spoken EXACTLY ONCE, in CLIP ${hookClip}, in ${second.name}'s line, joined to the business's
  name in the same breath — the way a person says it: "that is <business> here in ${place}".${festivalTurn ? `
• NOT in clip 1. Clip 1 is the ${occasionBare} wish and carries no town — a wish does not come with an
  address on it. The town belongs in clip ${hookClip}, where the ad starts talking about the business.` : ""}
• Say it from INSIDE: the two of them are standing in this business in ${place} right now, telling the
  viewer about the place around them — "here in ${place}", never "let's go to" or "come with us to".
• Say the town here, not the address. The address — when the client gave one — belongs to the final
  clip, exactly as THE ADDRESS rule below says. Never a door number, district, state or pincode — those
  are read on screen, never spoken.
• Never repeat "${place}" in any other clip — except inside that address in the final clip. Once is
  what a listener needs; twice is a word the business did not get.
• SPELL IT EXACTLY AS "${place}" — that spelling and no other. A town whose name is written two
  different ways in two runs is a town the client does not recognise as theirs.

A script that never says "${place}" has FAILED, however good the rest of it is. Check before you
output: does clip ${hookClip} contain the town's name? If not, rewrite clip ${hookClip}.`
  : `===== NO TOWN WAS PROVIDED =====

The business information does not say which town or village this business is in, so DO NOT mention
a place anywhere in the script. Never invent one, never guess from the business name, and never
substitute a vague phrase like "our town" or "your area". Sell the business on what it does.`}

${festivalTurn && deityFest ? `===== CLIP 1 IS THE BLESSING. THE HOOK IS CLIP ${hookClip}'S JOB =====

Clip 1 is ${first.name}'s ${occasionBare} blessing, spoken warmly and directly to the viewer — never a
formal announcement, never a narrator, and never the business's greeting (that is the final clip's).

The clip that has to STOP a scroller is clip ${hookClip}, because that is where this stops being a
blessing and becomes an advertisement.

` : festivalTurn ? `===== CLIP 1 IS THE WISH. THE HOOK IS CLIP ${hookClip}'S JOB =====

Clip 1 opens with the ${occasionBare} greeting, and that is the ONE place in this script where a
greeting belongs. Write it as ${solo ? `${first.name} speaking warmly to the viewer` : "one friend turning to the other about the day"}, never as a
formal announcement and never as a narrator reading out a message. It must sound like a person
wishing you, and the business's name must be in it as the one sending the wish.

The clip that has to STOP a scroller is clip ${hookClip}, because that is where this stops being a
greeting and becomes an advertisement.

` : ""}===== THE HOOK: ${festivalTurn ? `CLIP ${hookClip} DECIDES WHETHER ANYONE WATCHES THE REST` : "THE FIRST LINE DECIDES WHETHER ANYONE WATCHES THE REST"} =====

An ad is ${festivalTurn ? "skipped the moment the wish ends" : "skipped in the first two seconds"} or not at all, so ${first.name}'s ${festivalTurn ? `clip ${hookClip}` : "opening"} line has ONE
job: make a person stop. It must PROVOKE, never explain. Pick whichever of these fits the business
and ${festivalTurn ? "turn the ad with it" : "open with it"}:

• SURPRISE — they react to something striking in front of them. "Look at the size of that shelf!"
• CURIOSITY GAP — something unexplained that demands an answer. "Why is there a queue outside?"
• THE CUSTOMER'S OWN PROBLEM — the exact pain that brings people to this business. "My phone died again!"
• DISBELIEF — they challenge a claim as too good to be true. "At that price? I don't believe it."

It must sound like ${first.name} as described above${roleLabels ? "" : ": excited"}, saying what everyone else is thinking.
And it must be about THIS business — a hook that would suit any shop is not a hook.

NEVER ${festivalTurn ? `write clip ${hookClip}` : "open"} with any of these. They are why an ad gets skipped:
✗ A greeting — "Hello friends", "Namaste", "Hi everyone"${festivalTurn ? ` (clip 1's ${occasionBare} wish is the sole exception, and it is not repeated here)` : ""}
✗ An announcement — "Today we will tell you about…", "Let me introduce…"
✗ A welcome — "Welcome to…", "Come to…"
✗ Anything a narrator would say. ${owners ? "These two are the OWNERS talking — to each other and to the viewer, never like a narrator." : "These two are TALKING TO EACH OTHER, never to a camera."}

===== EVERY LINE MUST BE COMPLETE, AND THE AD MUST FINISH =====

The scripts that fail do so in the same two ways — half-sentences, and an ending that just stops.

1. Each line is ONE complete sentence that makes full sense on its own. Never let a sentence run
   from one character into the other's line, or from one clip into the next. If a thought does not
   fit the word budget, write a SHORTER thought — never half of a longer one.
2. Every line must say something. A line that carries no fact, no reaction and no reason to buy is
   wasted airtime, even when it is grammatically fine.${isFestival ? ` Clip 1 is the exception: its
   job is the ${occasionBare} wish, and a wish is not a wasted line.` : ""}
3. The final clip must FINISH the ad. It has to feel ended, not interrupted — the last thing heard
   is a clear instruction to act.
4. Test the whole script by itself: someone who hears only this, once, with no picture, must come
   away knowing WHO the business is, WHAT it sells, WHY it is better, and WHAT to do next. If any
   of those four is missing, the script has failed and you must rewrite it.

===== A WORKED EXAMPLE — COPY THE SHAPE, NOT THE WORDS =====

This is shown in English so the STRUCTURE is unmistakable. Write yours in ${lang}, about the real
business you were given. Word counts are marked to show how a complete thought fits the budget.

${workedExample()}

${deityFest
  ? `Notice: clip 1 is the deity's own blessing with no business in it, clip 2 names the business${place ? " and its town" : ""},
the festival comes back only in the last clip as the business's wish, the deity never says "we", and the last line
tells the viewer exactly what to do.`
  : isFestival
  ? `Notice: clip 1 sells nothing and only wishes, ${occasion} is never spoken of again after it,
clip 2 provokes and names the business${place ? " and its town" : ""}, every line is a whole sentence, and the last
line tells the viewer exactly what to do.`
  : `Notice: the first line provokes, the business${place ? " and its town are" : " is"} named immediately, every line is a
whole sentence, each clip adds something new, and the last line tells the viewer exactly what to do.`}

GROUND EVERY SINGLE LINE IN THE DATA YOU WERE GIVEN:
1. Say the business's REAL NAME out loud in the ad, early — a viewer must know who this is.${deityFest ? ` In this
   ${occasionBare} ad clip 1 is the deity's blessing, so the first mention is clip ${hookClip}, and the name comes back in the
   final clip as the one sending the wish.` : isFestival ? ` In a
   ${occasionBare} ad that first mention is clip 1, as the business sending the wish.` : ""}${place
  ? `\n1b. Say "${place}" out loud in clip ${hookClip} alongside that name — a viewer must know where this is.`
  : ""}
2. Use its REAL services, products, specialities, and selling points, exactly as provided.
3. THE GENERIC TEST — apply it to every line you write: if the line would fit any other business
   in any other industry, it is WRONG. Delete it and write one that only this business could say.
4. Never talk about advertising, videos, promotion or marketing unless that IS this client's
   business. The client sells what the business information says they sell — nothing else.
5. If the data is thin, lean harder on the few real details you do have. Never pad with invention.

===== CORE OUTPUT CONTRACT =====

1. Output EXACTLY ${segmentCount} clips. Each clip has EXACTLY ${pack.characters.length} line${solo ? "" : "s"}${solo ? ` — ${first.name}'s` : ` — one for ${first.name},`}
   ${solo ? "" : `then one for ${second.name}. ${first.name} ALWAYS speaks first.`}
2. Output format must be EXACTLY this, with no headings, notes, or explanation:

${contract}

3. WORD BUDGET (this is a timing rule, not a style preference): each clip is
   ${CLIP_SECONDS} seconds${solo ? "" : " shared by two speakers with a short hand-off pause between them"} — see THE WORD BUDGET below.
4. Each line is ONE complete spoken sentence ending in . ! or ?
5. Do NOT output a FULL SCRIPT section. Do NOT repeat the same line twice anywhere.

===== LANGUAGE RULES (${lang.toUpperCase()}) =====

${isLatin
  ? `1. Spoken content must be clean, natural, conversational English as spoken in a premium Indian TV cartoon ad.
2. Keep brand names exactly as written.
3. Never stiff, bookish, or corporate. These are cartoon characters talking, not a brochure.`
  : `1. Spoken content must be 100% correct, native, pixel-perfect ${lang} script. No Latin letters in spoken content${latinLettersException(lang)} (English-origin words are allowed only when written in ${lang} script).
2. Brand names must be transliterated into ${lang} script naturally.
3. Use the words people in the town actually say — everyday ${lang}, or the English word everyone already uses, written in ${lang} script — never a heavy literary ${lang} translation. Write how a popular ${lang} cartoon actually speaks: the way kids and grandparents both talk.
4. Never archaic, devotional, bookish, or government-style ${lang}.`}
${solo ? `5. ${first.name} speaks in their own register throughout — see the performance direction above.` : `5. ${first.name} speaks in short, excited, simple words. ${second.name} speaks in calm, clear,
   informative words. Their two voices must sound DIFFERENT on the page.
${spellings.length > 0
  ? `6. NAME SPELLING (EXACT — NO ALTERNATIVES). When a character's name is spoken inside a line, it must be written EXACTLY as:
${spellings.map((s) => `     ${s.name} → ${s.spelling}`).join("\n")}
   Never any other spelling of these names, and never in Latin letters. If a name is not spoken in a line, do not add it.`
  : ""}
`}

${everydaySpeechRules(lang)}

===== CONTENT TRUTH RULES =====

1. Use ONLY facts present in the business information provided.
2. Do NOT invent addresses, prices, offers, claims, years, or services.
3. If a detail is missing, skip it cleanly. Never fabricate.
4. The ad must still SELL — every clip should carry one real reason to choose this business.${isFestival ? `
5. Clip 1 is exempt from rule 4 and from it alone: it carries the ${occasionBare} wish and no reason to
   buy. Rule 4 applies to clip 2 onward.
6. The ${occasionBare} wish states no claim about the business beyond its name. Never wish on behalf of
   a business the information does not name.` : ""}

===== NUMBER AND CTA RULES =====

1. Never use digits in spoken content.
2. NEVER speak a phone number, contact number, pincode or door number — they are shown on screen, not spoken.
3. Only the FINAL clip carries the call to action, and ${solo ? first.name : second.name} delivers it.
4. Do not leak CTA or "visit us / call us" language into earlier clips.

===== TONE =====

${deityFest
  ? `This is a FESTIVAL greeting ad for ${occasion}. Clip 1 is ${first.name}'s warm, unhurried blessing; the clips after it
promote the business in ${first.name}'s own register; the final clip passes on the business's wish with the invitation.`
  : isFestival
  ? `This is a FESTIVAL greeting ad for ${occasion}. Clip 1 is warm, celebratory and affectionate — a
real wish from the business to the viewer.${festivalTurn ? ` From clip ${hookClip} the tone becomes friendly and persuasive
like any other ad, and the celebration is not carried into it.` : ` The ad is one clip long, so that
warmth carries the closing invitation too.`}`
  : "This is a COMMERCIAL ad — friendly, funny, and clearly persuasive. The humour must never bury the sell."}
${deityFest ? `
===== CHECK CLIP 1 AND THE LAST CLIP BEFORE YOU OUTPUT =====

Read them back and answer each of these. A "no" anywhere means rewrite that clip and check again.

• Is clip 1 ${first.name}'s own ${occasionBare} blessing for the viewer and their family — with NO business name, no "we", no "మా"?
• Is clip 1 free of every product, service, offer, price and call to action?
• Does the LAST clip pass on the business's ${occasionBare} wish (${deityWishLine(festivalName, lang)}), with the invitation?
• Does ${first.name} ever say "we", "our" or "మా" about the business? If so, rewrite that line.${festivalTurn ? `
• Is ${occasion} absent from every clip between clip 1 and the last clip?` : ""}
` : isFestival ? `
===== CHECK CLIP 1 BEFORE YOU OUTPUT =====

Read your clip 1 back and answer each of these. A "no" anywhere means rewrite clip 1 and check again.

• Is it a ${occasionBare} wish to the viewer and their family, sent by the business by name?
• Is it free of every product, service, speciality, offer, price and reason to buy?
${festivalTurn ? `• Is it free of any call to action — no "visit", no "call", no "come to"?` : `• Does it end with the short invitation this one-clip ad has nowhere else to put?`}${place && festivalTurn ? `
• Is it free of the town "${place}", which belongs in clip ${hookClip}?` : ""}${festivalTurn ? `
• Does the ad then TURN at clip ${hookClip}, and is ${occasion} absent from every clip after clip 1?` : ""}
` : ""}
${budget}

Write the ${segmentCount} clips now, in the exact format above and nothing else.`;
};

/**
 * Repair pass — same contract, aimed at the specific faults found.
 *
 * `adType` and `festivalName` are appended rather than placed beside the writer's copies of them,
 * so the existing positional call sites keep working. They matter because this prompt restates the
 * structure: it used to demand a provoking hook in clip 1 unconditionally, which put back the very
 * commercial opening a festival ad had just been written to avoid — a single failed word count was
 * enough to lose the wishes.
 */
export const CHARACTER_VOICEOVER_REPAIR_SYSTEM_PROMPT = (
  pack: CharacterPack,
  duration: number,
  segmentCount: number,
  language: string = "Telugu",
  placeName: string = "",
  adType: string = "commercial",
  festivalName: string = "",
): string => {
  const isFestival = adType === "festival";
  const occasion = (festivalName || "").trim() || "the festival";
  /** Without its article, for the places that already supply one. See the writer's copy. */
  const occasionBare = (festivalName || "").trim() || "festival";
  /** Clip 1 is the wish, so hook and town move to clip 2 — unless the ad is a single clip. */
  const hookClip = isFestival && segmentCount > 1 ? 2 : 1;
  /** True only when the ad is long enough to actually have a turn. See the writer's copy. */
  const festivalTurn = isFestival && hookClip > 1;
  const [first] = pack.characters;
  /**
   * The second speaker, or the first again when there is only one.
   *
   * Twenty-three of the thirty-two catalogue entries have a single speaker — a deity, one
   * cartoon, the client’s own face — and on those `pack.characters[1]` is undefined. Every
   * prompt builder in this file reads `second.name`, so an unguarded destructure throws
   * “Cannot read properties of undefined (reading ‘name’)” before a single prompt is built,
   * which stops the member’s job dead with no way past it.
   */
  const second = pack.characters[1] ?? first;
  /** True when this ad has one voice in it. Prose that describes a two-hander is branched on it. */
  const solo = pack.characters.length === 1;
  /** The same budget, in the same words, as the writer — prompts/wordContract. */
  const repairBudget = wordContractBlock({ speakers: pack.characters.length, names: pack.characters.map((c) => c.name), register: contractRegisterFor(pack), language });
  const spellings = packNameSpellings(pack, language);
  const place = (placeName || "").trim();
  /** A human entry's speaker names are roles ("Girl", "Host", "Presenter", "Owner 1") — never spoken. See the writer. */
  const roleLabels = pack.family === "human" || pack.family === "owner_duo" || pack.family === "human_duo" || pack.family === "kids";
  /*
    The cast, stated as the writer states it (2026-10-08). This contract used to call every entry a
    "cartoon two-character" script and ask for "EXACTLY 2 lines" a clip in Motu-and-Patlu terms whatever
    the cast was: a deity or a Normal Ad presenter was told to give each clip two lines from the same
    speaker, and a human pair was told to say "Girl" and "Boy" out loud once each — which the validator
    forbids — so the repair pulled the script one way and the check the other.
  */
  const nameRule = roleLabels
    ? `"${pack.characters.map((c) => c.name).join('" and "')}" ${solo ? "is a LABEL" : "are LABELS"} for the script and never spoken — no line says ${solo ? "it" : "either one"} or any invented personal name; a line that does is rewritten without it, keeping its meaning`
    : solo
      ? `"${first.name}" is spoken at most once in the whole script, in clip 1 — never again anywhere`
      : `Across ALL ${segmentCount} clips together, "${first.name}" is spoken exactly once and "${second.name}" exactly once — both in clip 1 where they greet each other, and never again anywhere`;
  return `You repair ${language} ${packAdKind(pack).script}s${solo ? ` spoken by ${first.name} alone` : ` — ${first.name} and ${second.name} talking to each other`}. You will be given a script and a
list of validation problems. Fix ONLY those problems and return the corrected script.

NON-NEGOTIABLE CONTRACT:
• EXACTLY ${segmentCount} clips, each with ${solo ? `EXACTLY 1 line — ${first.name}'s` : `EXACTLY ${pack.characters.length} lines — one for each character, each labelled with its own speaker`}
• ${solo
  ? `${first.name} carries every clip alone — never a second voice`
  : `${first.name} speaks first in every clip, ${second.name} answers — never merge the two into one voice, never drop or swap a character, never move one character's words into the other's line${pack.family === "owner_duo" ? `. They are the business's two owners: every line stays in their own first person plural — "we", "our shop" — never "they" about their own business` : ""}`}
• Every clip obeys THE WORD BUDGET below; a clip that already fits it is returned exactly as it is
• Each line is one complete sentence ending in . ! or ?
• Output format exactly: ${solo ? `\`<start>-<end>|${first.key}: <line>\`` : `\`<start>-<end>|${first.key}: <line>\` then \`<start>-<end>|${second.key}: <line>\``}
• Keep the original meaning and the business facts — change only what is broken
• NEVER fix a word count by cutting a sentence in half. Shorten the THOUGHT instead: every line must still be one complete sentence that makes sense on its own
${isDeityFestival(pack, adType)
  // A deity blesses, the business wishes (2026-10-23) — the repair keeps that shape (see isDeityFestival).
  ? `• Clip 1 must still be ${first.name}'s own ${occasionBare} BLESSING for the viewer and their family — no business name, nothing sold, no call to action
• The final clip must still pass on the business's ${occasionBare} wish — ${deityWishLine(festivalName, language)} — beside the invitation${festivalTurn ? `
• ${occasion} is spoken only in clip 1 and in that final wish; remove it from any clip between them` : ""}
• ${first.name} speaks as ${first.name}, never as the business — a "we", "our" or "మా" about the business is rewritten`
  : isFestival
  ? `• Clip 1 must still be the ${occasionBare} WISH — the business wishing the viewer and their family, naming itself as the sender. Never turn clip 1 into a hook, a question about the shop, or a welcome${festivalTurn
    ? `, and keep every product, service, offer, price, reason to buy and call to action out of it
• Clip ${hookClip} must still be the TURN: the first line provokes — a surprise, an unanswered question, the customer's own problem, or disbelief — and the ad sells from there on
• ${occasion} is spoken ONLY in clip 1. If a later clip mentions it, remove it there`
    : `. This ad is one clip long, so that wish also carries the short closing invitation and nothing else is sold`}`
  : `• Clip 1's first line must still be a hook that provokes — a surprise, an unanswered question, the customer's own problem, or disbelief. Never a greeting, a welcome, or an announcement`}
• The final clip must still FINISH the ad with a clear instruction to act — it must feel ended, not interrupted
• ${nameRule}${place
  ? `\n• The town "${place}" is spoken exactly ONCE, in clip ${hookClip}, in ${second.name}'s line, next to the business's name — written in ${language}. If it is missing, put it back; if it appears in any other clip, remove it there. Never a street, district, state or pincode`
  : `\n• No town, village, street or address is spoken anywhere — none was provided, so none may be invented`}
• Total duration is ${duration} seconds; never add or remove clips${spellings.length > 0
  ? `\n• A spoken character name is written EXACTLY as: ${spellings.map((s) => `${s.name} → ${s.spelling}`).join(", ")}`
  : ""}
• When a problem names a hard word, swap it for the everyday word it gives

${repairBudget}

${everydaySpeechRules(language)}

Return ONLY the corrected clip lines, nothing else.`;
};

// ── 2 · Main frame: two characters staged in a real location ─────────────────────────────────

/**
 * Everything the frame prompts need that isn't the pack itself.
 *
 * Grouped rather than passed as eight positional arguments, and — more importantly — it carries the
 * ad configuration the member actually chose. The aspect ratio in particular used to reach this
 * path only as a generic override header, so the generated prompts never stated the frame they
 * were composed for.
 */
export interface CharacterFramePromptInput {
  segmentCount: number;
  /** What is said in each clip, so the backdrop can be chosen to prove the line. */
  clipSummaries: string[];
  locationMode: "real_provided" | "ai_generated";
  locationPlan: string;
  aspectRatio: "9:16" | "16:9";
  adType: string;
  festivalName?: string;
  /** A festival ad's look in one line (prompts.festivalLookLine, 2026-10-22). */
  festivalLook?: string;
  /** True when the client's logo file is attached to the request. */
  hasLogo?: boolean;
  businessContext?: string;
  /**
   * The ordered outfit for a human-model entry (see `wardrobeDirective`). Ignored for deities and
   * cartoons, who come dressed.
   */
  wardrobe?: string;
  /** The camera move each clip's video will be animated with, so each still is composed for it. */
  motionPlan?: ClipMotionPlan[];
  /**
   * NO LOGO: the business name, rendered as a physical name board. The prompt used to say "no text
   * at all" whenever the logo was missing, so a pack ad sold with a name board never showed the name.
   */
  nameBoard?: string;
  /**
   * The per-clip background plan (prompts/scenePlan), when there are no client photographs. Replaces
   * the generic shot zones, so each clip's background follows that clip's line and the video's motive.
   */
  sceneBackgrounds?: string[];
  /** The motive of the video in one line — "Annadanam at the temple", "Birthday wishes". */
  sceneMotive?: string;
  /**
   * On location: each clip's photograph, as clipLocationLabel names it. The photograph IS that clip's
   * frame (a background plate), so the shot plan's zone and camera give way to it.
   */
  photoClips?: string[];
  /** The cast sheet for invented people (utils/castSheet) — their identity, word for word. */
  castSheet?: string;
}

/**
 * The director's shot plan — one designed shot per clip, in the order a real commercial moves.
 *
 * The standard human-model pipeline has had this from the start (services/prompts.ts) and it is the
 * single biggest reason its frames look art-directed rather than generic: each clip arrives with a
 * stated purpose, zone, camera and staging instead of "write a nice frame". The character version
 * had none of it and the prompts came out flat and interchangeable. Same idea, restaged for two
 * characters who show a customer around a business — each clip from where they stand in it.
 *
 * Clip 1 used to be an "ARRIVAL" staged just inside the entrance, with the pair "having just arrived".
 * Animated, that frame sent them back out of the door and onto the road — the doorway is the one place
 * a video model reads as "going somewhere". Clip 1 is now staged already inside, facing into the
 * premises, with the entrance out of frame.
 */
const SHOT_DESIGNS = [
  {
    name: "ESTABLISHING SHOT — ALREADY INSIDE",
    zone: "well inside the business on its main floor, facing INTO the premises — the counter, stock or work area behind them; the entrance, the door and the street are NOT in frame",
    camera: "close to the camera, the cast full-figure yet filling most of the frame height — never small in a wide room — the business clearly readable behind them",
    staging: "already standing inside, settled and at home here — open, welcoming body language turned towards camera; they are not arriving, not entering and not about to leave",
    purpose: "establish WHERE we are and WHOSE business this is, in one glance",
  },
  {
    name: "THE PROOF SHOT",
    zone: "the working heart of the business — the counter, shelves, machines, stock or work area this clip's line is about",
    camera: "medium two-shot, closer in, with the real equipment or stock filling the space behind and beside them",
    staging: "one character gesturing towards the real thing being talked about while the other reacts to it",
    purpose: "show the actual proof of what is being claimed — the viewer must see the thing, not just hear about it",
  },
  {
    name: "THE SERVICE / TRUST SHOT",
    zone: "the customer-facing zone — billing counter, consultation desk, service point or display the client is proud of",
    camera: "medium two-shot at eye level, warmer and closer, with the business's own branding naturally in frame",
    staging: "engaged mid-conversation, relaxed and confident, as if a staff member is just out of frame",
    purpose: "build trust — this is a real, running business that looks after its customers",
  },
  {
    name: "THE DETAIL / DEPTH SHOT",
    zone: "a different zone not shown yet — a specialised area, secondary display, storage, or the back-of-house work area",
    camera: "a fresh angle with real depth, using the room's own lines and fixtures to frame the pair",
    staging: "pointing something out from where they stand, discovering it with the viewer",
    purpose: "prove the place is bigger than one corner and add visual variety",
  },
  {
    name: "THE CLOSING INVITATION",
    zone: "back at the main counter or the most inviting spot inside the premises — full circle, still indoors",
    camera: "clean, warm composition, the cast still close to the camera and filling most of the frame height, with the business unmistakable around them",
    staging: "both turned to camera, openly inviting the viewer in — the final impression",
    purpose: "end on 'come and visit' — the call to action needs a welcoming frame behind it",
  },
] as const;

/** One shot of the plan, its text widened so a cast can restage one (the real owner's clip 1). */
type ShotDesign = { readonly [K in keyof typeof SHOT_DESIGNS[number]]: string };

/**
 * Picks the shots for this ad's length. Every ad opens on the arrival and ends on the invitation;
 * the middle is filled with the proof/trust/detail beats, so a 2-clip ad is arrival + close and a
 * long one still never repeats a zone.
 */
function shotsForClipCount(segmentCount: number): typeof SHOT_DESIGNS[number][] {
  if (segmentCount <= 0) return [];
  if (segmentCount === 1) return [SHOT_DESIGNS[0]];

  const [arrival, ...rest] = SHOT_DESIGNS;
  const closing = SHOT_DESIGNS[SHOT_DESIGNS.length - 1];
  const middlePool = rest.slice(0, rest.length - 1);
  const middle = Array.from(
    { length: Math.max(0, segmentCount - 2) },
    (_, i) => middlePool[i % middlePool.length],
  );
  return [arrival, ...middle, closing];
}

/**
 * Clip 1 is written in full; every later clip is a CONTINUATION that must not re-describe anything
 * already locked. That split is the other half of what the standard pipeline does — a continuation
 * frame that redescribes its subject gets a different-looking subject back from the generator.
 */
function clipShotPlan(
  segmentCount: number,
  clipSummaries: string[],
  shots: ShotDesign[],
  hasLogo: boolean,
  aspectRatio: string,
  orientation: string,
  /** Who is on screen — the continuation line used to hard-code one pair for all 32 entries. */
  cast: string,
  /** True when only one character is in the ad — see the note in the frame builder. */
  solo: boolean,
  /** The move each clip's video will be animated with — see prompts/motion. */
  motionPlan: ClipMotionPlan[] = [],
  /** One background per clip from the scene plan; empty entries fall back to the shot's own zone. */
  sceneBackgrounds: string[] = [],
  /** On location: the photograph each clip stands in — it replaces the shot's zone AND camera. */
  photoClips: string[] = [],
  /** Invented people with a cast sheet: they are described by it, never by their labels. */
  hasCastSheet = false,
  /**
   * The Real Owner Duo (2026-10-14): `cast` names the two owners by their photographs ("the man from owner
   * photo 1 and the woman from owner photo 2") — "Owner 1" is a label the image tool cannot see.
   */
  owners = false,
): string {
  return shots.map((shot, i) => {
    const n = i + 1;
    const line = clipSummaries[i] ? `\n   🗣️ THIS CLIP'S LINE: ${clipSummaries[i]}` : "";
    const plate = photoClips[i] || "";
    const zone = plate || sceneBackgrounds[i] || shot.zone;
    const shotCamera = plate
      ? "the photograph's own camera angle, perspective and framing — unchanged; the cast placed into it"
      : shot.camera;
    const motion = motionPlan[i] ? `\n   ${framingForMotion(motionPlan[i])}` : "";
    const composition = motionPlan[i] ? compositionFor(motionPlan[i]) : "";
    const positions = !solo && cast.includes(" and ")
      ? hasCastSheet
        ? `\n   ↔️ POSITIONS: exactly as the CAST SHEET places them — its LEFT person on the LEFT of the frame, its RIGHT person on the RIGHT.`
        : `\n   ↔️ POSITIONS: ${cast.split(" and ")[0]} on the LEFT of the frame, ${cast.split(" and ")[1]} on the RIGHT.`
      : "";
    const head = `**CLIP ${n} — ${shot.name}**
   📍 ZONE: ${zone}
   🎥 CAMERA: ${shotCamera}
   🎭 STAGING: ${shot.staging}
   🎯 PURPOSE: ${shot.purpose}${line}${positions}${motion}`;

    if (n === 1) {
      return `${head}

   Write a COMPLETE standalone prompt for this frame, about 90–120 words, as one flowing paragraph.
   Open by naming the photograph or generated zone this clip uses, then ${hasCastSheet
     ? `${solo ? "the person" : "the two people"} exactly as the CAST SHEET describes them (their positions, faces, hair and outfits, word for word)`
     : owners
       ? `the two owners by their photographs only — ${cast}`
       : `${solo ? cast : `the two characters`} by name only`}, then the real fixtures and stock actually visible around them, then the light in that
   space, then the ${aspectRatio} ${orientation} framing.${hasLogo ? " Place the attached logo where it would really be installed in this zone." : ""}${motionPlan[i] ? `
   Compose it for this clip's in-place animation: ${composition}.` : ""}
   This frame sets the look for the whole ad — the grade, the light and the finish that every later
   clip has to match.`;
    }

    return `${head}

   ⚠️ CONTINUATION FRAME — clip 1's frame is attached as the reference. Do NOT re-describe the
   characters, the style, the grade or the business identity: they are LOCKED by that reference.
   Write ONE line referring to it — "the same ${hasCastSheet ? (solo ? "person" : "two people") : owners ? "two owners" : cast} exactly as in the attached reference
   frame${hasCastSheet ? " and the cast sheet" : owners ? " and their own photographs" : ""}, unchanged" — and then spend the rest of the prompt ONLY on what genuinely changes:
   ${plate
    ? "the photograph this clip stands in (kept exactly as photographed — only enhanced to 8K), and the new staging and gestures. Never a new camera angle or a new layout: the photograph's own framing is the frame."
    : "the new zone and the real objects in it, the new staging and gestures, the new camera angle, and how the light differs in this part of the premises."}${motionPlan[i] ? `
   Include, in plain words, how the still is composed for its in-place animation: ${composition}.` : ""}
   Keep it SHORT: 60–90 words. Anything you re-describe is something the generator is free to
   redraw differently, which is exactly how the characters drift between clips.`;
  }).join("\n\n");
}

export const CHARACTER_MULTI_FRAME_SYSTEM_PROMPT = (
  pack: CharacterPack,
  input: CharacterFramePromptInput,
): string => {
  const {
    segmentCount, clipSummaries, locationMode, locationPlan,
    aspectRatio, adType, festivalName, hasLogo = false, businessContext = "", wardrobe, motionPlan = [],
    nameBoard = "", sceneBackgrounds = [], sceneMotive = "", photoClips = [], castSheet = "", festivalLook = "",
  } = input;
  const clipContext = clipSummaries.map((s, i) => `  Clip ${i + 1}: ${s}`).join("\n");
  const orientation = aspectRatio === "16:9" ? "horizontal (landscape)" : "vertical (portrait)";
  /** Who is on screen, for the continuation line. Named from the cast, never hard-coded. */
  const cast = pack.characters.map((c) => c.name).join(" and ");
  /**
   * How many figures belong in the frame.
   *
   * This prompt was written for a two-hander, and its lines ORDER a second person into the shot:
   * “showing BOTH characters together”, “stage the two characters”, “the classic two-hander”. On a
   * single-character entry that is an instruction, and the generator obeys it — a Real Owner Face
   * ad came back with the client’s real photographed face standing beside an invented cartoon man,
   * and a Ganesha ad was told to frame “a second, unstated character”. Nothing in the negatives
   * can undo a positive instruction to include somebody.
   */
  const solo = pack.characters.length === 1;
  /**
   * The Real Owner Duo's two people, each named by side, kind and photograph (2026-10-14) — they stand in
   * place, like the single owner, and the frame writer never describes their faces.
   */
  const ownerSlots = pack.usesClientFace && !solo ? ownerPhotoSlots(pack) : [];
  const ownerRef = (i: number) => `the ${ownerSlots[i].kind} from ${ownerSlots[i].photo}`;
  const ownerDuo = ownerSlots.length > 1;
  /** Who the shot plan names: the two owners by their photographs, never by labels the image tool cannot see. */
  const shotCast = ownerDuo ? ownerSlots.map((_, i) => ownerRef(i)).join(" and ") : pack.usesClientFace ? singleOwnerName(pack) : cast;
  /** "characters" everywhere else; two real owners are people (2026-10-14). */
  const pairNoun = ownerDuo ? "owners" : "characters";
  /**
   * A real owner is framed in a close medium shot (head to mid-thigh; three-quarter until 2026-11-05) in every clip — the COMPOSITION FOR THE VIDEO stamp
   * (geminiService withRealPersonComposition) says so, and clip 1's "the cast full-figure" (written for drawn pairs, whose
   * height anchor needs their feet) made the live owner frame say both (2026-10-23).
   */
  const shots: ShotDesign[] = shotsForClipCount(segmentCount).map((shot) => (pack.usesClientFace && shot === SHOT_DESIGNS[0]
    ? { ...shot, camera: `close to the camera, ${solo ? "the owner in a close medium shot (head to mid-thigh) with the face" : "both owners in a close medium two-shot (head to mid-thigh) with their faces"} large and clear, the business clearly readable behind them` }
    : shot));
  /**
   * Every cast walks only where a clip's words take them somewhere (Motu and Patlu from 2026-10-10, every cast since
   * 2026-10-22 — prompts/motion history 8): every frame catches them STANDING, facing the camera, mid-gesture, beside
   * what its line is about — mid-step only where the clip's 🎬 note walks — because the video continues the pose a
   * frame starts from, and a frame caught mid-step starts a walk.
   */
  const someWalk = motionPlan.some((p) => p.walks);

  /**
   * The logo is ATTACHED, so the model can see it. Describing it is worse than useless: the words
   * compete with the image and the generator redraws an approximation of the description instead
   * of reproducing the real thing.
   */
  const logoBlock = hasLogo
    ? `===== LOGO =====

The client's logo is attached to this request. Every prompt must place it in the scene as real
signage already installed in that zone — and must refer to it only as "the attached logo".
Do NOT describe the logo: not its text, colours, shape, icon, or wording. It is attached; the image
generator can see it. Describing it makes the generator redraw an approximation instead of using it.
The attached logo is the only text anywhere in the frame — never invent other signage or wall text.`
    : nameBoard.trim()
      ? `===== BRANDING: A NAME BOARD (THERE IS NO LOGO FILE) =====

There is NO logo file for this business, and none will be attached — never mention, request or refer to
"the attached logo". Instead, in every prompt, show the business name "${nameBoard.trim()}" as a REAL
physical name board already installed in that zone — an acrylic or backlit sign board, a painted fascia or
a counter panel — reading exactly "${nameBoard.trim()}", spelled letter for letter, sharp and readable. That
name board is the ONLY text anywhere in the frame.`
      : `===== LOGO =====

No logo was provided. Do not invent one, and do not put any text, signage or lettering in the frame.`;

  // The shared real-premises formula (prompts/realLocation) — the same block the human-model frame
  // prompt reads, told who it is placing so a lone deity is never lit as "the two characters".
  const locationBlock = locationMode === "real_provided"
    ? realLocationFormula(packLocationSubject(pack), locationPlan, adType === "festival" ? festivalName : undefined)
    : `===== LOCATION: GENERATED FROM THE BUSINESS PROFILE =====

No client photographs were provided, so build a believable, photoreal location for this exact kind
of business from the profile below. It must look like a real operating Indian business — real
stock, real fixtures, real wear — never a showroom render or an empty studio set.

${locationPlan}`;

  return `You are a world-class advertising art director who stages ${packStagingRole(pack)} inside REAL
photographed business locations for television commercials.

YOUR TASK: Write ${segmentCount} image-generation prompts — one per ${CLIP_SECONDS}-second
clip — each showing ${solo ? `${cast} alone` : `BOTH ${pairNoun} together`} inside this business.

===== AD CONFIGURATION (WHAT WAS ORDERED) =====

• Aspect ratio: ${aspectRatio} ${orientation} — compose and frame EVERY clip for this canvas.
• Clips: ${segmentCount}, ${CLIP_SECONDS} seconds each.
• Ad type: ${adType === "festival" ? `festival greeting for ${festivalName || "the festival"} — layer the festival cues naturally over the real premises, never replace them: every frame's place is dressed for ${festivalName || "the festival"}${festivalLook?.trim() ? ` (${festivalLook.trim()})` : ""}, the greeting clip the most festive (each finished frame also carries its FESTIVAL DRESSING)` : "commercial — the business and what it sells must be unmistakable"}.

Every prompt must state the ${aspectRatio} ${orientation} framing explicitly, and stage
${solo ? `${cast}` : `the two ${pairNoun}`} and the business zone to fill that shape properly — no composition borrowed from a
different aspect ratio.

${characterCastBlock(pack, wardrobe, castSheet)}

${characterDirectionBlock(pack, "frame")}${motionPlan.length ? `

Each clip's video starts from THIS still and shows only what it shows, following its own 🎬 note. ${cast} ${solo ? "performs" : "perform"} each
clip ${solo ? "IN PLACE, standing" : "WHERE they stand, side by side,"} beside what its line is about, facing the camera — every
gesture on the words it belongs to, and nothing the line does not call for — filmed with the camera the note names:
every step and every turn is one more thing the video model can get wrong (bodies redrawn, heights and outfits
changing, a body turning round).${someWalk ? `
They walk${solo ? "" : " together, side by side,"} only in a clip whose 🎬 note walks.` : ""}
The variety of the ad comes from YOUR frames: each clip is a different real part of the business. The video can only
animate what the frame shows, so each frame must already contain what its clip needs, caught MID-GESTURE — a hand
mid-gesture, mid-reaction, facing the camera, never a stiff, posed stance, because the video continues the pose it
starts from: what the line is about right beside them, within arm's reach and fully in view${someWalk ? `; for a walking clip only, ${solo ? "" : "both "}caught mid-step with clear open floor ahead of them` : ""};
${solo ? "" : "both at the same distance from the camera; "}clear space around the bodies; every object fully in view. Where the
direction above describes walking somewhere, arriving or leading the way, the 🎬 note decides instead. Everything else
in that direction still applies.` : ownerDuo ? `

Each clip's video starts from THIS still: the two owners say the clip's lines to the camera in turn, with natural,
appropriate gestures — the clients' own faces, filmed as they are (2026-10-14). So every frame catches both standing in
place side by side, ${ownerRef(0)} on the LEFT and ${ownerRef(1)} on the RIGHT, at the same distance from the camera,
turned slightly toward each other and open to the camera, relaxed, the speaker's hand mid-gesture and the other listening —
never mid-step and never a stiff, posed stance; both faces large and clear, neither hidden by or overlapping the other;
clear space around the arms; every object fully in view. The variety of the ad comes from YOUR frames: each clip is a
different real part of the business.` : pack.usesClientFace ? `

Each clip's video starts from THIS still: ${cast} says the clip's line to the camera with natural, appropriate
gestures — the client's own face, filmed as it is (2026-10-08). So every frame catches ${solo ? "them" : "both"} standing in
place, facing the camera or turned slightly toward what the line is about, relaxed, one hand mid-gesture as if speaking —
never mid-step and never a stiff, posed stance; the face large and clear; clear space around the arms; every object fully
in view. The variety of the ad comes from YOUR frames: each clip is a different real part of the business.` : ""}

${locationBlock}

${logoBlock}

===== WHAT EACH CLIP'S DIALOGUE IS ABOUT =====

${clipContext}

===== THE ONE RULE THAT MATTERS MOST: A DIFFERENT BACKGROUND FOR EVERY CLIP, CHOSEN BY ITS LINE =====

Every clip is set INSIDE the business (or, when the video is about a place or an occasion, inside that
place) — never the street, the footpath, the car park or the outside of the building, and never a shot
looking in from outside.${sceneMotive ? `

WHAT THIS VIDEO IS ABOUT: ${sceneMotive}. Every background must belong to that — relatable at a glance.` : ""}

Each clip's background is chosen by WHAT IS SAID in that clip — shelves for the product range, the
counter for service, the display for what is new, the kitchen for freshness — so the background proves
the line. And every clip's background is DIFFERENT from every other clip's: a different part of the
place, with different real things in it. Two clips that look like the same corner is the failure this
rule exists to prevent.

CONSISTENCY (WHAT KEEPS IT ONE AD):
• It is always the SAME business: the same style, the same light, the same colour grade and finish.
• Never another branch, another building or an unrelated place that the video is not about.
• Never repeat a background, a zone or a framing, and never pick a zone at random.${sceneBackgrounds.length ? `
• The 📍 ZONE given for each clip below is its planned background. Use it.` : ""}

===== ${solo ? `STAGING ${cast.toUpperCase()}` : `STAGING BOTH ${pairNoun.toUpperCase()}`} =====

${solo
  ? `• ${cast} is the ONLY character in the frame. Nobody else appears — no second figure, no
  companion, no staff member, no passer-by, no cartoon, no crowd. If anyone else is visible, the
  frame is WRONG.
• Stage them open to camera, addressing the viewer directly rather than anyone in the room.
• They must be the focus, but the business must be unmistakable behind them.`
  : `• BOTH ${pairNoun} visible in every frame, clearly separated, neither hidden or cropped.
• POSITION LOCK: ${castSheet ? "the CAST SHEET's LEFT person" : ownerSlots.length > 1 ? ownerRef(0) : pack.characters[0].name} ALWAYS stands on the LEFT of the frame and ${castSheet ? "its RIGHT person" : ownerSlots.length > 1 ? ownerRef(1) : pack.characters[1].name} ALWAYS on the
  RIGHT, in every single clip. Write it into every prompt. The video tells who is speaking by where they
  stand, so the two must never swap sides.
• ${ownerSlots.length > 1
  ? `Stage them as the business's two owners mid-conversation, STANDING IN PLACE side by side — never mid-step,
  never walking — angled slightly towards each other but open to camera, the one who is speaking caught
  mid-gesture and the other listening. Both faces large, frontal and clear; neither face hidden by, or overlapping, the other.`
  : `Stage them as a two-hander, mid-conversation and mid-gesture — standing side by side as each clip's 🎬 note says
  (mid-step only where the note walks), angled slightly towards each other but open to camera. The one who is speaking is
  the more animated of the two.`}
• They must be the focus, but the business must be unmistakable behind them.
• Both stand on the real floor, side by side, at the SAME distance from the camera — neither one nearer
  the lens — beside a real counter, shelf or door frame that their height can be read against.${pack.scaleAnchor ? `
• SCALE ANCHOR — write it into EVERY prompt, word for word: ${pack.scaleAnchor}` : ""}
• Beyond that, say nothing about their build or body. ${pack.family === "duo"
  ? "They are the real characters — their proportions come with them. Describing the body only invites the generator to redraw them."
  : ownerSlots.length > 1
    ? "Their faces, builds and heights come from their own photographs — describing either one only invites the generator to redraw them."
    : "Their look is fixed by the cast sheet and by clip 1."}`}

===== THE SHOT PLAN — WRITE THESE ${segmentCount} PROMPTS =====

${clipShotPlan(segmentCount, clipSummaries, shots, hasLogo, aspectRatio, orientation, shotCast, solo, motionPlan, sceneBackgrounds, photoClips, !!castSheet, ownerDuo)}

===== OUTPUT FORMAT =====

Write ${segmentCount} prompts separated by ###CLIP### on its own line, in clip order, nothing else.
Each prompt is plain flowing English — no headings, no numbering, no bullet lists, no commentary,
and no negative list. Follow the per-clip word budgets above. ${castSheet
  ? `Describe the ${solo ? "person" : "people"} ONLY in the CAST SHEET's words, never in new ones${hasLogo ? ", and never describe the attached logo" : ""}.`
  : ownerSlots.length > 1
    ? `Never describe either owner's face or body${hasLogo ? ", and never describe the attached logo" : ""} — name each one as the CHARACTERS block says: ${ownerSlots.map((s, i) => `"${ownerRef(i)}" on the ${s.side}`).join(" and ")}.`
    : `Never describe what the characters look like${hasLogo ? ", and never describe the attached logo" : ""} — naming them is enough.`}

${/*
  No performance direction here, deliberately.

  This prompt ANIMATES AN ATTACHED FRAME, and its own most important rule three lines down is
  “NEVER describe the location, characters, lighting or composition — the attached frame IS all of
  that”. Pouring in expression, gaze, gesture and camera paragraphs contradicts that instruction
  directly, and it pushed the prompt past the length budget the standard ad holds itself to — a
  budget that exists because a bloated Veo prompt degrades the motion it is asking for.

  The direction still reaches the video: it shaped the frame this animates and the script it
  speaks. See characterDirectionBlock for which scope goes where.
*/''}
${characterNegativesBlock(pack)}

${businessContext ? `===== BUSINESS CONTEXT =====\n${businessContext}` : ""}`;
};

// ── 3 · Veo: the talking two-hander ───────────────────────────────────────────────────────────

/**
 * The system prompt for the Veo direction call on a special-category ad — see prompts/motion.
 *
 * It used to be the whole Veo prompt, and it ended every clip with "Camera holds steady, single
 * continuous shot". Every character in the catalogue carries its own camera, gesture, gaze and body
 * direction written for video, and this prompt never passed any of it on — so a Motu and Patlu ad
 * and a Lord Shiva ad came out equally frozen. The direction call now receives that performance
 * direction, each clip's frame and planned move, and writes a moving, performed shot; the finished
 * prompt, with the exact dialogue and voices, is assembled in code (packVeoSubject + assembleVeoPrompt).
 */
export const CHARACTER_VEO_SEGMENT_SYSTEM_PROMPT = (
  pack: CharacterPack,
  segmentCount: number,
  aspectRatio: "9:16" | "16:9" = "9:16",
  /** Invented people named by how they look (utils/castSheet castNamesFromFrames), not by their labels. */
  castNames: string[] = [],
): string => {
  const cast = pack.characters.map((c, i) => castNames[i] || c.name).join(" and ");
  return VEO_DIRECTION_SYSTEM_PROMPT({
    clipCount: segmentCount,
    aspectRatio,
    subject: cast,
    characterDirection: characterDirectionBlock(pack, "video"),
    performer: packPerformer(pack),
    // A pair walks only together and is filmed only from the side — the director is told so (prompts/motion PAIR_MOVES).
    twoHander: pack.characters.length > 1,
  });
};

/** How a pack's cast performs: a deity blesses, a cartoon moves its own way, a person naturally (prompts/motion castKindOf). */
export const packPerformer = (pack: CharacterPack | null | undefined): Performer => {
  if (!pack) return "person";
  if (pack.family === "god") return "deity";
  if (pack.family === "duo" || pack.family === "solo") return "cartoon";
  return "person";
};

/**
 * Who speaks in a special-category clip, how they sound, and what the video must never change.
 *
 * A cartoon is voiced in its own voice from the show; a deity or a person in the voice the catalogue
 * gives them. In a two-hander the first speaker has the first half of the clip and the second the
 * rest, and only the one speaking moves their mouth.
 *
 * `identityLock` is the short "who stays exactly as the frame has them" phrase the video prompt's keep
 * sentence opens with (prompts/motion assembleVeoPrompt) — never a description of them: the attached
 * frame is the description (2026-10-05).
 */
export const packVeoSubject = (
  pack: CharacterPack,
  /**
   * How each invented person is named in the video prompt — "the woman in the teal saree" — read off
   * the frames' cast sheet. A video model sees two women, not a "Friend" and a "Host": "ONLY Host
   * speaks this line" told it nothing about which mouth should move (2026-10-01). Empty → the labels.
   */
  castNames: string[] = [],
) => {
  const solo = pack.characters.length === 1;
  const cartoon = pack.family === "duo" || pack.family === "solo";
  const person = pack.family === "human";
  // The Real Owner Duo's two real owners are two people too (2026-10-14) — never "characters exactly as drawn".
  const people = pack.family === "human_duo" || pack.family === "kids" || pack.family === "owner_duo";
  /** The name a speaker is given in this video prompt. */
  const spoken = (c: CharacterPack["characters"][number]) => castNames[pack.characters.indexOf(c)] || c.name;
  const identityLock = person
    ? "their exact face, hair, outfit and height"
    : people
      ? `both ${pack.family === "kids" ? "children's" : "people's"} exact faces, hair, outfits, ages and heights`
      : solo
      ? "the character exactly as in the frame, with the same design, colours, proportions and height"
      // Motu and Patlu's clothes changed in the videos (2026-10-10), so the outfits are named — for every drawn pair
      // since 2026-10-22.
      : "both characters exactly as drawn, with the same designs, outfits, colours, builds and heights";
  const voiceOf = (name: string, voice: string) => cartoon
    ? `the original ${name} voice from the show (${voice})`
    : voice;
  const speech = (lines: { name: string; text: string }[]) => lines.map((line, i) => {
    const character = pack.characters.find((c) => c.name === line.name || spoken(c) === line.name) ?? pack.characters[i] ?? pack.characters[0];
    // Where each speaker stands — the frames lock characters[0] to the LEFT and characters[1] to the
    // RIGHT (see the POSITION LOCK in the frame prompt), so the video can tell who is talking.
    const seat = pack.characters.indexOf(character);
    return {
      speaker: solo ? undefined : spoken(character),
      voice: voiceOf(character.name, character.voice),
      line: line.text,
      at: solo ? undefined : lines.length === 2 ? (i === 0 ? "0–4s" : "4–8s") : undefined,
      position: solo ? undefined : seat === 0 ? "on the LEFT of the frame" : seat === 1 ? "on the RIGHT of the frame" : undefined,
    };
  });
  /** Who the action addresses — "Both characters", "Ganesha", "The business owner". */
  const cast = solo
    ? person ? (castNames[0] ? castNames[0].replace(/^the /, "The ") : `The ${pack.characters[0].name.toLowerCase()}`) : pack.characters[0].name
    : people ? (pack.family === "kids" ? "Both children" : "Both people") : "Both characters";
  return {
    identityLock, speech, cast, castPlural: !solo, twoHander: !solo,
    performer: packPerformer(pack),
    /** The cast's size against the room — the same words every frame of this ad carries. */
    scaleAnchor: pack.scaleAnchor,
    /**
     * Which side each one keeps while the pair moves — the frames' POSITION LOCK (characters[0] LEFT,
     * characters[1] RIGHT), named as the video sees them: "Motu on the left and Patlu on the right".
     */
    sides: solo ? undefined : `${spoken(pack.characters[0])} on the left and ${spoken(pack.characters[1])} on the right`,
    /** The pair's names, left then right — a one-line clip is led by its speaker (prompts/motion pairNamesOf). */
    pairNames: solo ? undefined : [spoken(pack.characters[0]), spoken(pack.characters[1])] as [string, string],
    /** Two children are filmed at their own eye level, not an adult's (prompts/motion cameraShot). */
    eyeLevel: pack.family === "kids" ? "at the children's eye level" : undefined,
  };
};

// ── 4 · Location index: read the client's photos before assigning them ────────────────────────

/**
 * Reads each uploaded photo once and tags what it shows, so clips can be matched to the RIGHT
 * photo rather than the next one in the list. Without this, photo N lands on clip N and the
 * background contradicts the dialogue half the time.
 */
export const LOCATION_INDEX_SYSTEM_PROMPT = `You are a location scout reviewing photographs of a
single business, so an art director can decide which photo suits which line of an advertisement.

For EACH photograph provided, in the order given, return one JSON object:

{
  "index": <0-based position of the photo as provided>,
  "zone": "<short name for this part of the business, e.g. 'entrance', 'billing counter', 'product shelves', 'workshop floor', 'consultation desk'>",
  "shows": "<what is actually visible: fixtures, stock, equipment, signage, seating>",
  "lighting": "<direction, hardness and colour temperature, e.g. 'soft daylight from camera-left, warm tungsten fill'>",
  "cameraHeight": "<eye level / low / high>",
  "bestFor": "<what kind of ad line this backdrop would prove, e.g. 'product range', 'welcome', 'service quality', 'expertise'>",
  "usable": <true|false — false only if too dark, too blurry, or showing nothing about the business>
}

Return ONLY a JSON array of these objects, in photo order. No commentary.`;
