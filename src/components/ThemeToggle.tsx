import type { Theme } from "../theme";
import AppIcon from "./icons/AppIcon";

interface ThemeToggleProps {
  theme: Theme;
  onToggle: (button: HTMLButtonElement) => void;
}

export default function ThemeToggle({ theme, onToggle }: ThemeToggleProps) {
  const dark = theme === "dark";
  return (
    <button
      type="button"
      className="icon-button"
      onClick={(event) => onToggle(event.currentTarget)}
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
      title={dark ? "Light theme" : "Dark theme"}
    >
      <AppIcon name={dark ? "theme-light" : "theme-dark"} size={19} />
    </button>
  );
}
