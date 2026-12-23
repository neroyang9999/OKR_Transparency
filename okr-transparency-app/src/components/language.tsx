"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { Lang } from "@/lib/i18n";
import { knownLanguage, languageCookie, languageCookieText, pickLanguage } from "@/lib/language";

type Language = { saved: Lang | null; initial: Lang; choose: (lang: Lang) => void };
const LanguageContext = createContext<Language>({ saved: null, initial: "zh", choose: () => {} });

/** `saved` is the choice this person made before, `initial` what the server rendered for someone who never did. */
export function LanguageProvider({ saved: before, initial, children }: { saved: Lang | null; initial: Lang; children: ReactNode }) {
  const [saved, setSaved] = useState(before);
  function choose(lang: Lang) {
    document.cookie = languageCookieText(lang);
    document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
    setSaved(lang);
  }
  return <LanguageContext.Provider value={{ saved, initial, choose }}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const { saved, initial, choose } = useContext(LanguageContext);
  const requested = useSearchParams()?.get("lang");
  return { lang: pickLanguage({ saved, requested, fallback: initial }), choose };
}

/**
 * Another tab may have changed the choice. The header stays in place between
 * pages, so it has to catch up with what the server renders from now on.
 */
export function FollowLanguage() {
  const { saved, choose } = useContext(LanguageContext);
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    function follow() {
      const now = knownLanguage(document.cookie.match(new RegExp(`(?:^|; )${languageCookie}=(\\w+)`))?.[1]);
      // Reloading the page in another language would drop what is typed but not saved.
      if (!now || now === saved || document.querySelector('[data-okr-dirty="true"]')) return;
      choose(now);
      router.refresh();
    }
    follow();
    window.addEventListener("focus", follow);
    return () => window.removeEventListener("focus", follow);
  }, [saved, choose, router, pathname]);
  return null;
}
