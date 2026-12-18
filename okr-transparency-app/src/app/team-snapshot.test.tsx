import { existsSync } from "node:fs";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { previewTeam, TeamReference } from "./team-snapshot";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("./engineering/board", () => ({
  Overlay: ({children, title}: {children: ReactNode; title: string}) => <dialog aria-label={title}>{children}</dialog>
}));

const props = { team: "QA Team", lang: "zh" as const, returnHref: "/?team=QA+Team&period=2026-q3" };
describe("optional Master reference", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV","development");
    vi.stubEnv("OKR_STORAGE","file");
    vi.stubEnv("OKR_ENGINEERING_PREVIEW","1");
    vi.stubEnv("K_SERVICE","");
  });
  afterEach(() => {vi.unstubAllEnvs();});

  it("keeps the team's own quarter and opens no reference by default", async () => {
    for (const master of [undefined, "invalid"]) {
      const html = renderToStaticMarkup(await TeamReference({...props,master}));
      expect(html).toContain('href="/?team=QA+Team&amp;period=2026-q3&amp;master=2026-q4"');
      expect(html).not.toMatch(/dialog aria-label|<select|Master 快照/);
    }
    vi.stubEnv("NODE_ENV","production");
    expect(await TeamReference({...props,master:"2027-q1"})).toBeNull();
  });

  it("links only unambiguous team names", () => {
    expect(previewTeam(["QA Team"],"QA")).toBe("QA Team");
    expect(previewTeam(["AP Ops"],"AP OPS")).toBe("AP Ops");
    expect(previewTeam(["Application"],"Application Team")).toBe("Application");
    expect(previewTeam(["AP AI","NA AI"],"AI")).toBeUndefined();
    expect(previewTeam(["Application","QA"],"Software")).toBeUndefined();
  });

  it.skipIf(!existsSync(".local-preview/plan.json"))("keeps both reference periods out of editing and publishing", async () => {
    for (const master of ["2026-q4","2027-q1"]) {
      for (const lang of ["zh","en"] as const) {
        const html = renderToStaticMarkup(await TeamReference({...props, master, lang}));
        expect(html).toContain("QA");
        expect(html).toContain(lang === "zh" ? "只读" : "Read only");
        expect(html).not.toMatch(/team=Engineering|mode=edit|<form|会议模式|最终完成度|\/engineering\?/);
        for (const id of ["2026-q4","2027-q1"]) expect(html).toContain("master="+id);
        if (lang === "zh" && existsSync(".local-preview/q1-teams-zh.json")) expect(html).toContain("查看原文");
      }
    }
  });
});
