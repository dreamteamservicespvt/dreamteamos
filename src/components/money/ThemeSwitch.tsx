import { Moon, Sun } from "lucide-react";
import { useMoneyTheme } from "@/components/money/theme";

/** Light or dark, for the money pages only: the thumb lies under the one that is on. */
export default function ThemeSwitch() {
  const { theme, setTheme } = useMoneyTheme();
  const dark = theme === "dark";
  return (
    <button type="button" role="switch" aria-checked={dark} aria-label="Dark mode, only for this page" title={dark ? "Light, only this page" : "Dark, only this page"}
      className="mn-mode" onClick={() => setTheme(dark ? "light" : "dark")} data-test="money-theme">
      <Sun size={17} strokeWidth={2.2} aria-hidden="true" /><Moon size={16} strokeWidth={2.2} aria-hidden="true" />
    </button>
  );
}
