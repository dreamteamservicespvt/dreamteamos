/**
 * Where the card's QR points.
 *
 * A printed badge proves nothing on its own — anyone can laminate a rectangle. The QR resolves to
 * a page served by the company that says whether this person is currently employed here, which is
 * the question somebody scanning a badge is actually asking.
 *
 * Always the production origin: a card is printed once and carried for years, and a QR baked
 * against `localhost` on the day it was generated is a dead square of ink forever.
 *
 * ── Why this one constant has a file of its own (2027-01-02) ─────────────────────────────────
 * `utils/publicIdCard` needs only this string, and it is on the first screen of every member:
 * Sidebar / Topbar → `useMyDesignation` → services/hr → publicBadge → services/publicIdCard →
 * utils/publicIdCard. Taking it from `utils/idCard` tied that whole first-paint chain to the card
 * builder and its date-fns `format` + `parse` (the card's date printing), which only the ID card
 * screens use. `utils/idCard` re-exports it, so every existing import keeps working.
 */
export const ID_VERIFY_ORIGIN = "https://dreamteamos.vercel.app";
