import { createContext, useContext, useEffect, useState } from "react";
import { THEME_PALETTE } from "./palette";

export type Theme = "dark" | "light";
const KEY = "algotr-theme";

function saved(): Theme {
  try {
    return localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function useTheme(): [Theme, () => void, (next: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(saved);
  useEffect(() => {
    const dark = theme === "dark";
    document.body.classList.toggle("bp6-dark", dark);
    document.documentElement.style.colorScheme = theme;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = THEME_PALETTE[theme].surface;
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      return;
    }
  }, [theme]);
  return [theme, () => setTheme((current) => (current === "dark" ? "light" : "dark")), setTheme];
}

export const ThemeContext = createContext<Theme>("dark");
export const ThemeActionContext = createContext<(next: Theme) => void>(() => {});

export function useDark(): boolean {
  return useContext(ThemeContext) === "dark";
}

export function useThemeControl(): [Theme, (next: Theme) => void] {
  return [useContext(ThemeContext), useContext(ThemeActionContext)];
}
