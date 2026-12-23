import { keepLanguage } from "@/lib/keep-language";

// Pages only. Access is checked by each page and route itself.
export const proxy = keepLanguage;

export const config = { matcher: ["/((?!api/|_next/|.*\\..*).*)"] };
