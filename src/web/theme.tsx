import { isTheme, type Theme, THEMES } from "../shared/types.js";

const KEY = "theme";

/** Colours the page, and remembers the theme so that the next visit starts with it. */
export function showTheme(theme: Theme | null): void {
  if (theme === null) delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  try {
    if (theme === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {
    // Without storage the page only starts in the default colours until the server has answered.
  }
}

/** Avoids a flash of the default colours before the server says who is signed in. */
export function showLastTheme(): void {
  try {
    const theme = localStorage.getItem(KEY);
    if (isTheme(theme)) document.documentElement.dataset.theme = theme;
  } catch {
    // See above.
  }
}

export function ThemePicker({ theme, onChange }: { theme: Theme | null; onChange: (theme: Theme | null) => void }) {
  const options = (scheme: "light" | "dark") =>
    THEMES.filter((option) => option.scheme === scheme).map(({ id, name }) => <option key={id} value={id}>{name}</option>);
  return (
    <label>
      Theme{" "}
      <select value={theme ?? ""} onChange={({ target }) => onChange(isTheme(target.value) ? target.value : null)}>
        <option value="">Evenguard (light or dark)</option>
        <optgroup label="Light">{options("light")}</optgroup>
        <optgroup label="Dark">{options("dark")}</optgroup>
      </select>
    </label>
  );
}
