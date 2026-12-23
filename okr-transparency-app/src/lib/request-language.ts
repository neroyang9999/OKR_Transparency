import { cookies, headers } from "next/headers";
import type { Lang } from "./i18n";
import { knownLanguage, languageCookie, pickLanguage } from "./language";

/** The language to render this request in. Every page has to ask here, or it would forget the person's choice. */
export async function requestLanguage(requested?: string, fallback?: Lang): Promise<Lang> {
  const [jar, sent] = await Promise.all([cookies(), headers()]);
  return pickLanguage({ saved: jar.get(languageCookie)?.value, requested, accepts: sent.get("accept-language"), fallback });
}

export async function savedLanguage(): Promise<Lang | null> {
  return knownLanguage((await cookies()).get(languageCookie)?.value) ?? null;
}
