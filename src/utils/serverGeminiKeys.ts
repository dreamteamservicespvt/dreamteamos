/** The Gemini keys the server may use (moved from `api/devos`, 2026-12-30, so `api/daily-streak` has the same ones). */
interface KeyDb { collection(name: string): { limit(n: number): { get(): Promise<{ docs: { data(): unknown }[] }> } } }

/** The deployment's API_KEY_n (as AdGen) + the working keys saved in AI Accounts. */
export async function serverGeminiKeys(db: KeyDb, vars: Record<string, string | undefined>): Promise<string[]> {
  const keys: string[] = [];
  for (const prefix of ["API_KEY_", "VITE_API_KEY_"]) for (let i = 1; i <= 40; i++) {
    const v = vars[`${prefix}${i}`];
    if (v) keys.push(v);
  }
  for (const k of ["GEMINI_API_KEY", "API_KEY", "VITE_API_KEY"]) { const v = vars[k]; if (v) keys.push(v); }
  try {
    const snap = await db.collection("gemini_api_keys").limit(60).get();
    for (const d of snap.docs) {
      const data = d.data() as { key?: string; status?: string };
      if (data.key && data.status !== "failed") keys.push(data.key);
    }
  } catch {
    // AI Accounts unreadable — the environment keys still work.
  }
  return [...new Set(keys.map((k) => k.trim()).filter((k) => k.length > 20))];
}
