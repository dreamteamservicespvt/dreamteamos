/**
 * "Ask this person to fill their details" — the on / off switch for the profile-details popup.
 *
 * Shown in every add-member form and in Edit member. ON (the default, and what an absent field
 * means) = the popup behaves exactly as it always did: asked once a day, put off three times, then
 * it must be completed. OFF = the person is never asked and is never blocked (`users.profilePromptEnabled
 * === false`, read by `utils/profileCompletion.needsProfilePrompt`).
 */
export default function ProfilePromptToggle({ value, onChange }: {
  value: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label
      className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2.5"
      data-test="profile-prompt-toggle"
    >
      <span className="min-w-0">
        <span className="block text-xs font-medium text-foreground">Ask for personal details</span>
        <span className="mt-0.5 block text-[10px] leading-snug text-muted-foreground">
          {value
            ? "ON — the member is asked to fill their details after login (put off 3 times, then it must be completed)."
            : "OFF — the member is never asked to fill their details and is never blocked."}
        </span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        onClick={() => onChange(!value)}
        data-test="profile-prompt-switch"
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors ${value ? "bg-primary" : "bg-muted"}`}
      >
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${value ? "left-[18px]" : "left-0.5"}`} />
      </button>
    </label>
  );
}
