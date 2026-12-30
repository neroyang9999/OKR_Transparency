import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { OkrDetailDrawer } from "./okr-detail-drawer";
import type { OkrRecord } from "@/lib/okr/types";

const route = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({}), useSearchParams: () => new URLSearchParams(route.query) }));

const record = (id: string, extra: object = {}) => ({
  okr_id: id, team: "QA Team", owner: "Lead", objective: "Goal", kr: "", parent_id: "", type: "Committed", confidence: "Yellow", score: 0.66,
  last_update: "2026-12-22", baseline: "", target: "", actual: "", dependencies: "", risks: "", decisions_needed: "", ...extra
}) as unknown as OkrRecord;
const records = [record("QA-O1"), record("QA-O1-KR1", { kr: "Result", parent_id: "QA-O1" })];
function drawer(detail: string, query: string, lang: "zh" | "en" = "zh") {
  route.query = query;
  return renderToStaticMarkup(<OkrDetailDrawer records={records} ownerLabels={{}} progressNotes={[]} showProgressNotes={false}
    selectedPeriod="2026-q4" selectedDetailId={detail} lang={lang}/>);
}

it("shows neither an ID nor a way to the full page", () => {
  for (const [lang, copy] of [["zh", "复制链接"], ["en", "Copy link"]] as const) for (const id of ["QA-O1", "QA-O1-KR1"]) {
    const html = drawer(id, "team=QA+Team&period=2026-q4&detail=" + id, lang);
    expect(html).toContain(copy);
    expect(html).toContain("66%");
    expect(html).not.toMatch(/OKR ID|打开完整页|full page|href="\/okr\//);
    expect(html).not.toContain(`>${id}<`);
  }
});
it("opens the objective and its KRs in the same drawer", () => {
  expect(drawer("QA-O1", "team=QA+Team&period=2026-q4&detail=QA-O1&lang=en")).toContain('href="/?team=QA+Team&amp;period=2026-q4&amp;detail=QA-O1-KR1"');
  expect(drawer("QA-O1-KR1", "team=QA+Team&member=a%40example.org&period=2026-q4&detail=QA-O1-KR1")).toContain('href="/?team=QA+Team&amp;member=a%40example.org&amp;period=2026-q4&amp;detail=QA-O1"');
  // The default page names neither the team nor the quarter.
  expect(drawer("QA-O1", "detail=QA-O1")).toContain('href="/?detail=QA-O1-KR1&amp;period=2026-q4&amp;team=QA+Team"');
});
