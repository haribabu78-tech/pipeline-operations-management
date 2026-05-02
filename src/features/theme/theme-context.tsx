import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { ResolvedTheme, ThemeMode } from "../../api/types";

const STORAGE_KEY = "pipeline-theme";

interface ThemeContextValue {
  mode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  setMode: (mode: ThemeMode) => void;
  cycleMode: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const getSystemTheme = (): ResolvedTheme =>
  window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";

const resolveTheme = (mode: ThemeMode): ResolvedTheme => (mode === "system" ? getSystemTheme() : mode);

const loadThemeMode = (): ThemeMode => {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw === "light" || raw === "dark" || raw === "system") {
    return raw;
  }
  return "system";
};

export const ThemeProvider = ({ children }: { children: ReactNode }) => {
  const [mode, setModeState] = useState<ThemeMode>(() => loadThemeMode());
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() => resolveTheme(loadThemeMode()));

  useEffect(() => {
    const nextTheme = resolveTheme(mode);
    setResolvedTheme(nextTheme);
    localStorage.setItem(STORAGE_KEY, mode);

    const root = document.documentElement;
    root.classList.remove("light", "dark");
    root.classList.add(nextTheme);
  }, [mode]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => {
      if (mode === "system") {
        setResolvedTheme(resolveTheme("system"));
        const root = document.documentElement;
        root.classList.remove("light", "dark");
        root.classList.add(resolveTheme("system"));
      }
    };
    mediaQuery.addEventListener("change", listener);
    return () => mediaQuery.removeEventListener("change", listener);
  }, [mode]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      resolvedTheme,
      setMode: (nextMode: ThemeMode) => setModeState(nextMode),
      cycleMode: () => {
        setModeState((current) => {
          if (current === "light") return "dark";
          if (current === "dark") return "system";
          return "light";
        });
      }
    }),
    [mode, resolvedTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useTheme = (): ThemeContextValue => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within ThemeProvider");
  }
  return context;
};

