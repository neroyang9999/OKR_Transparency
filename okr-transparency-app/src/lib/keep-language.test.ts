import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { keepLanguage } from "./keep-language";

function visit(path: string, { cookie, accept = "text/html,*/*" }: { cookie?: string; accept?: string } = {}) {
  const response = keepLanguage(new NextRequest("https://okr.example.org" + path, { headers: { accept, ...(cookie ? { cookie } : {}) } }));
  return response.cookies.get("okr-lang");
}

describe("keeping the language", () => {
  it("remembers an older link for someone who never chose, before the page can redirect", () => {
    expect(visit("/okr/ENG-2026-q4-1-1?period=2026-q4&lang=en")).toMatchObject({ value: "en", path: "/", maxAge: 31536000 });
    expect(visit("/teams?lang=fr")).toBeUndefined();
    expect(visit("/teams")).toBeUndefined();
  });

  it("renews a choice and never lets a link replace it", () => {
    expect(visit("/my", { cookie: "okr-lang=en" })).toMatchObject({ value: "en", maxAge: 31536000 });
    expect(visit("/my?lang=en", { cookie: "okr-lang=zh" })).toMatchObject({ value: "zh" });
  });

  it("leaves everything but pages alone", () => {
    expect(visit("/api/workspace?lang=en", { accept: "application/json" })).toBeUndefined();
    expect(visit("/my", { cookie: "okr-lang=en", accept: "*/*" })).toBeUndefined();
  });
});
