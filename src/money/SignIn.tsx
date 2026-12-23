import { useRef, useState } from "react";
import { signInWithEmailAndPassword } from "firebase/auth";
import { doc, getDoc, getDocFromServer } from "firebase/firestore";
import { Eye, EyeOff } from "lucide-react";
import { auth, db } from "@/services/firebase";
import { reportCacheTrouble } from "@/services/localCacheRecovery";
import { authWords } from "@/money/lock";
import Gate, { BigButton, Problem } from "@/money/Gate";
import type { TourStep } from "@/money/tour";

/** The DTS login, once per phone. Who is signed in, and whether that login still works, is `hooks/useAuth`'s business, as in DTS-OS. */
export default function SignIn({ guide }: { guide?: TourStep }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [seen, setSeen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!email.trim() || !password) { setError("Type the email and the password."); return; }
    setBusy(true); setError(null);
    try {
      const { user } = await signInWithEmailAndPassword(auth, email.trim(), password);
      const me = doc(db, "users", user.uid);
      const profile = await getDocFromServer(me).catch(() => getDoc(me));
      if (!profile.exists()) setError("This login has no DTS profile. Ask the main admin.");
      else if (profile.data()?.isActive === false) setError("This login is switched off. Ask the main admin.");
      else return; // the next screen comes by itself
    } catch (err) {
      if (String((err as { code?: unknown }).code ?? "").startsWith("auth/")) { setError(authWords(err, "The email or the password is wrong.")); field.current?.select(); }
      else { reportCacheTrouble("money-login-profile-read-failed"); setError("Signed in, but your profile did not load. Check the internet and try again."); }
    }
    setBusy(false);
  };

  return (
    <form noValidate onSubmit={submit}>
      <Gate guide={guide} title="Sign in" text="With your DTS login, the same as in DTS Manager." test="sign-in"
        foot={<>{error && <Problem>{error}</Problem>}<BigButton type="submit" busy={busy} data-test="sign-in-go">{busy ? "Signing in…" : "Sign in"}</BigButton></>}
        row={<p className="mn-gate-small">Forgot it? The main admin can set a new one.</p>}>
        <div className="mn-group mn-gate-form">
          <label className="mn-field"><span className="mn-sr">Email</span><input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setError(null); }} placeholder="Email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="email" enterKeyHint="next" data-test="email" /></label>
          <label className="mn-field"><span className="mn-sr">Password</span><input ref={field} type={seen ? "text" : "password"} value={password} onChange={(e) => { setPassword(e.target.value); setError(null); }} placeholder="Password" autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" data-test="password" />
            <button type="button" className="mn-eye" onClick={() => setSeen(!seen)} aria-label={seen ? "Hide the password" : "Show the password"}>{seen ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}</button></label>
        </div>
      </Gate>
    </form>
  );
}
