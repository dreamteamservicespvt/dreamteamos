import { describe, it, expect } from "vitest";
import { checkStyledCast, PROFESSIONAL_CLEAN_FOREHEAD, type CastPerson } from "@/utils/castWardrobe";
import { CAST_WARDROBE_SYSTEM_PROMPT } from "@/services/prompts/castWardrobe";
import { castSheetFor } from "@/utils/castSheet";
import { getCharacterPack } from "@/services/characterPacks";
import { ownerDuoWardrobeDirective, ownerWardrobeDirective, wardrobeDirective } from "@/services/prompts/characterAd";
import { withOrderedOutfit } from "@/utils/frameBrand";

/**
 * 2026-12-11 — the owner: "the model in the professional suit gets a bindi; we decided long ago there is no
 * bindi there". The "NO bindi" rule lived only in the frame writer's system prompt, never in the copied prompt
 * the image tool reads. A professional look now says "a clean forehead" in code on the outfit itself — the single
 * presenter, the stylist's cast and the cast sheet's own outfits — while the saree keeps its bindi and a real
 * owner's forehead stays as photographed.
 */

const pack = (id: string) => getCharacterPack(id)!;
const MIXED: CastPerson[] = [{ position: "LEFT", kind: "woman", age: 25 }, { position: "RIGHT", kind: "man", age: 30 }];

describe("a professional look has a clean forehead", () => {
  it("the single presenter's ordered outfit (stamped on every frame) says no bindi for a suit and a shirt and trousers", () => {
    for (const attire of ["professional", "shirt_pant"]) {
      for (const gender of ["female", "male"]) {
        const outfit = wardrobeDirective(attire, null, gender);
        expect(outfit, `${attire} ${gender}`).toContain(PROFESSIONAL_CLEAN_FOREHEAD);
        const frame = withOrderedOutfit("A presenter in her showroom.\n\n📎 Attach the logo", outfit);
        expect(frame).toMatch(/OUTFIT \(AS ORDERED\): .*no bindi, tilak, kumkum or any forehead mark/);
      }
    }
    // A duo from one choice: both people.
    expect(wardrobeDirective("professional", null, "mixed").split(PROFESSIONAL_CLEAN_FOREHEAD).length - 1).toBe(2);
  });

  it("the saree, the kurta and a Custom order are untouched", () => {
    expect(wardrobeDirective("traditional", null, "female")).not.toMatch(/forehead|bindi/);
    expect(wardrobeDirective("traditional", null, "male")).not.toMatch(/forehead|bindi/);
    expect(wardrobeDirective("custom", "a red saree with a bindi", "female")).toBe("exactly this outfit: a red saree with a bindi");
  });

  it("a real owner's forehead stays the photograph's — the clause is never on the owner's clothes", () => {
    for (const attire of ["professional", "shirt_pant"]) {
      expect(ownerWardrobeDirective(attire, null, "female")).not.toContain("clean forehead");
      expect(ownerWardrobeDirective(attire, null, "female")).toContain("forehead, hair and any jewellery stay exactly as in the owner's photograph");
    }
    const duo = ownerDuoWardrobeDirective("professional", null, [
      { kind: "woman", side: "LEFT", gender: "female" } as any, { kind: "man", side: "RIGHT", gender: "male" } as any,
    ]);
    expect(duo).toContain("formal suit");
    expect(duo).not.toContain("clean forehead");
  });

  it("the stylist is told so, its example carries no bindi, and a forehead mark on a suit is refused", () => {
    expect(CAST_WARDROBE_SYSTEM_PROMPT).toMatch(/A bindi, tilak, kumkum or any forehead mark with a formal suit or a shirt and trousers/);
    expect(CAST_WARDROBE_SYSTEM_PROMPT).not.toContain("a small bindi\" }");
    const bindiOnSuit = checkStyledCast([MIXED[0]], "professional", { people: [{
      position: "LEFT", colour: "navy blue", garment: "blazer",
      outfit: "a navy blue tailored blazer and slim formal trousers over an ivory silk shell top, small pearl studs and a small bindi",
    }] });
    expect(bindiOnSuit.outfits).toBeNull();
    expect(bindiOnSuit.problems[0]).toMatch(/bindi/);
  });

  it("a passed suit outfit gets the clean forehead in code; a saree keeps the stylist's own words", () => {
    const suit = checkStyledCast(MIXED, "professional", { people: [
      { position: "LEFT", colour: "navy blue", garment: "blazer", outfit: "a navy blue tailored blazer and slim formal trousers over an ivory silk shell top with small pearl studs" },
      { position: "RIGHT", colour: "charcoal grey", garment: "suit", outfit: "a charcoal grey two-piece formal suit over a crisp white shirt with a slim maroon tie and black oxfords" },
    ] });
    expect(suit.problems).toEqual([]);
    for (const o of suit.outfits!) expect(o.outfit.endsWith(PROFESSIONAL_CLEAN_FOREHEAD)).toBe(true);

    const saree = checkStyledCast([MIXED[0]], "traditional", { people: [{
      position: "LEFT", colour: "deep teal", garment: "saree",
      outfit: "a deep teal Kanchipuram silk saree with a thin antique-gold zari border, an elbow-length gold blouse, small gold jhumkas and a small bindi",
    }] });
    expect(saree.outfits![0].outfit).toContain("a small bindi");
    expect(saree.outfits![0].outfit).not.toContain("clean forehead");
  });

  it("the cast sheet's own suit and shirt outfits (no stylist) carry it too; its saree does not", () => {
    for (const attire of ["professional", "shirt_pant"]) {
      const sheet = castSheetFor(pack("human_duo_mixed"), { attireType: attire, seed: "IconoIQ" });
      for (const m of sheet) expect(m.outfit, `${attire} ${m.short}`).toContain(PROFESSIONAL_CLEAN_FOREHEAD);
    }
    const saree = castSheetFor(pack("human_duo_mixed"), { attireType: "traditional", seed: "IconoIQ" });
    for (const m of saree) expect(m.outfit).not.toContain("clean forehead");
  });
});
