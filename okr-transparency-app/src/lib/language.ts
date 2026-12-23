import type { Lang } from "./i18n";

/** A person's own choice. It follows them, not the links they open or send. */
export const languageCookie = "okr-lang";
export const languageYear = 60 * 60 * 24 * 365;

export function languageCookieText(lang: Lang) {
  return `${languageCookie}=${lang}; path=/; max-age=${languageYear}; samesite=lax`;
}

export const knownLanguage = (value?: string | null): Lang | undefined => value === "zh" || value === "en" ? value : undefined;

/**
 * The person's own choice wins, even over a link someone sent them. A `?lang=`
 * link decides only for people who never chose. Without either, a browser that
 * lists no Chinese at all gets English and everyone else the configured default.
 */
export function pickLanguage({ saved, requested, accepts, fallback }: {
  saved?: string | null; requested?: string | null; accepts?: string | null; fallback?: Lang;
}): Lang {
  const chosen = knownLanguage(saved) ?? knownLanguage(requested);
  if (chosen) return chosen;
  const languages = (accepts ?? "").toLowerCase().split(",").map((entry) => entry.trim().split(/[-;]/)[0]).filter(Boolean);
  if (languages.includes("en") && !languages.includes("zh")) return "en";
  return fallback ?? "zh";
}
