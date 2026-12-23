import { NextResponse, type NextRequest } from "next/server";
import { knownLanguage, languageCookie, languageYear } from "./language";

/**
 * Runs before every page. An older link with `?lang=` is remembered here for
 * someone who never chose, because many of these links redirect. An existing
 * choice is renewed here, because some browsers drop a cookie that only the page
 * itself has written after a week, and people come back once a month.
 */
export function keepLanguage(request: NextRequest) {
  const response = NextResponse.next();
  if (!request.headers.get("accept")?.includes("text/html")) return response;
  const lang = knownLanguage(request.cookies.get(languageCookie)?.value) ?? knownLanguage(request.nextUrl.searchParams.get("lang"));
  if (lang) response.cookies.set(languageCookie, lang, { path: "/", maxAge: languageYear, sameSite: "lax" });
  return response;
}
