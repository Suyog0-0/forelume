import { useCallback, useEffect, useState } from "react";

export type Theme = "light" | "dark";
const STORAGE_KEY = "forelume-theme";

export function resolveTheme(stored: string | null, prefersDark: boolean): Theme {
  return stored === "light" || stored === "dark" ? stored : prefersDark ? "dark" : "light";
}

function readStored(): Theme | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === "light" || stored === "dark" ? stored : null;
  } catch { return null; }
}

function systemPrefersDark(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => {
    if (typeof document !== "undefined") {
      const attribute = document.documentElement.getAttribute("data-theme");
      if (attribute === "light" || attribute === "dark") return attribute;
    }
    return resolveTheme(readStored(), systemPrefersDark());
  });

  // The attribute is the one source: CSS reads it, the 3D stage watches it, and the browser's own bars follow it here.
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = bg;
  }, [theme]);
  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => { if (!readStored()) setTheme(resolveTheme(null, query.matches)); };
    // The same choice, made in another tab.
    const onStorage = (e: StorageEvent) => { if (e.key === STORAGE_KEY || e.key === null) setTheme(resolveTheme(readStored(), query.matches)); };
    query.addEventListener("change", onChange);
    window.addEventListener("storage", onStorage);
    return () => { query.removeEventListener("change", onChange); window.removeEventListener("storage", onStorage); };
  }, []);

  const toggle = useCallback(() => setTheme((current) => {
    const next: Theme = current === "dark" ? "light" : "dark";
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* session-only preference */ }
    return next;
  }), []);
  return [theme, toggle];
}
