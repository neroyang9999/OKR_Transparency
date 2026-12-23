import { describe, expect, it } from "vitest";
import { hrefWithLang } from "./i18n";
import { languageCookieText, pickLanguage } from "./language";

describe("the language someone reads in", () => {
  it("follows the person, not the link they were sent", () => {
    expect(pickLanguage({ saved: "zh", requested: "en" })).toBe("zh");
    expect(pickLanguage({ saved: "en", requested: "zh", accepts: "zh-CN" })).toBe("en");
  });

  it("takes an older link with a language for people who never chose", () => {
    expect(pickLanguage({ requested: "en", accepts: "zh-CN,zh;q=0.9", fallback: "zh" })).toBe("en");
    expect(pickLanguage({ requested: "fr", fallback: "zh" })).toBe("zh");
  });

  it("gives English only to browsers without any Chinese", () => {
    expect(pickLanguage({ accepts: "en-US,en;q=0.9", fallback: "zh" })).toBe("en");
    expect(pickLanguage({ accepts: "en-US,en;q=0.9,zh-CN;q=0.8", fallback: "zh" })).toBe("zh");
    expect(pickLanguage({ accepts: "de-DE", fallback: "zh" })).toBe("zh");
    expect(pickLanguage({})).toBe("zh");
  });

  it("keeps the choice for a year on the whole site", () => {
    expect(languageCookieText("en")).toBe("okr-lang=en; path=/; max-age=31536000; samesite=lax");
  });

  it("leaves the language out of links", () => {
    expect(hrefWithLang("/teams?team=AP&lang=en", "en")).toBe("/teams?team=AP");
    expect(hrefWithLang("/my", "en")).toBe("/my");
  });
});
