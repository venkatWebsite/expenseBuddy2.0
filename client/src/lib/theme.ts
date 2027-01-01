export type AccentThemeId = "emerald" | "ocean" | "teal" | "amber" | "rose" | "slate";

export interface AccentThemeOption {
  id: AccentThemeId;
  label: string;
  swatchLight: string;
  swatchDark: string;
  metaLight: string;
  metaDark: string;
}

export const ACCENT_THEME_STORAGE_KEY = "expense_tracker_accent_theme";
export const THEME_MODE_STORAGE_KEY = "theme";

export const ACCENT_THEMES: AccentThemeOption[] = [
  {
    id: "emerald",
    label: "Emerald",
    swatchLight: "#0c9165",
    swatchDark: "#1fbe89",
    metaLight: "#059669",
    metaDark: "#0b1117",
  },
  {
    id: "ocean",
    label: "Ocean",
    swatchLight: "#0284c7",
    swatchDark: "#38bdf8",
    metaLight: "#0284c7",
    metaDark: "#091019",
  },
  {
    id: "teal",
    label: "Teal",
    swatchLight: "#0f766e",
    swatchDark: "#2dd4bf",
    metaLight: "#0f766e",
    metaDark: "#091313",
  },
  {
    id: "amber",
    label: "Amber",
    swatchLight: "#b45309",
    swatchDark: "#f59e0b",
    metaLight: "#d97706",
    metaDark: "#12100b",
  },
  {
    id: "rose",
    label: "Rose",
    swatchLight: "#be123c",
    swatchDark: "#fb7185",
    metaLight: "#e11d48",
    metaDark: "#140b0e",
  },
  {
    id: "slate",
    label: "Slate",
    swatchLight: "#334155",
    swatchDark: "#94a3b8",
    metaLight: "#334155",
    metaDark: "#0b0f14",
  },
];

const VALID_THEME_IDS = new Set<AccentThemeId>(ACCENT_THEMES.map((t) => t.id));

export function getAccentTheme(): AccentThemeId {
  try {
    const raw = localStorage.getItem(ACCENT_THEME_STORAGE_KEY) as AccentThemeId | null;
    if (raw && VALID_THEME_IDS.has(raw)) return raw;
  } catch {
    // ignore storage errors
  }
  return "emerald";
}

function syncThemeColorMeta(accentId: AccentThemeId, isDark: boolean) {
  const theme = ACCENT_THEMES.find((t) => t.id === accentId) ?? ACCENT_THEMES[0];
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", isDark ? theme.metaDark : theme.metaLight);
  }
}

export function applyAccentTheme(id: AccentThemeId): AccentThemeId {
  const validId = VALID_THEME_IDS.has(id) ? id : "emerald";
  try {
    localStorage.setItem(ACCENT_THEME_STORAGE_KEY, validId);
  } catch {
    // ignore storage errors
  }
  document.documentElement.dataset.accent = validId;
  const isDark = document.documentElement.classList.contains("dark");
  syncThemeColorMeta(validId, isDark);
  return validId;
}

export function applyThemeMode(isDark: boolean): boolean {
  document.documentElement.classList.toggle("dark", isDark);
  try {
    localStorage.setItem(THEME_MODE_STORAGE_KEY, isDark ? "dark" : "light");
  } catch {
    // ignore storage errors
  }
  syncThemeColorMeta(getAccentTheme(), isDark);
  return isDark;
}
