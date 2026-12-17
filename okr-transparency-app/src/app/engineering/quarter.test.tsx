import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Quarter } from "./quarter";
import { EngineeringBoard } from "./board";
import { EngineeringActions } from "./my-actions";
import { englishQ1 } from "./q4-english";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), useSearchParams: () => new URLSearchParams("lang=en") }));
vi.mock("@/lib/i18n", () => import("../../lib/i18n"));

const kr = { id: "1-1", title: "书目", short: "书目", goal: "完成索引", note: "复核", original: "原始长文", owner: "Test" };
const data = {
  groups: [{ id: "O1", cn: "图书馆", en: "Library", rows: [kr, { ...kr, id: "1-2", owner: "待确认" }] }],
  changes: [{ id: "1-1", before: "", from: "", to: "完成索引" }], teams: [],
  entries: { "1-1@2": { score: 50, note: "已验证", flag: true } },
  translations: { 书目: "Catalog", 图书馆: "Library", 完成索引: "Complete the index", 复核: "Review", 已验证: "Verified" }
};

describe("Q1 localization", () => {
  it("shows the translated criteria and note without repeating source text", () => {
    const props = { ...englishQ1(data), owner: "", english: true, revision: true, collapsed: [],
      onToggle: vi.fn(), onDetail: vi.fn(), onReset: vi.fn() };
    const plan = renderToStaticMarkup(<Quarter {...props} filter="" />);
    expect(plan).not.toMatch(/[\u4e00-\u9fff]/);
    for (const text of ["Quarterly plan", "Complete the index", "Review", "Added", "TBD"]) expect(plan).toContain(text);
    expect(renderToStaticMarkup(<Quarter {...props} filter="dates" />)).toContain("Clear filters");
  });

  it("shows the original and revisions without preview actions on production deep links", () => {
    const props = { data, choices: [], production: true, personAtStart: "Test", startMonth: 2, english: true,
      startMonthly: true, startEdit: "1-1", startRevision: true };
    const detail = renderToStaticMarkup(<EngineeringBoard {...props} startDetail="1-1" />);
    expect(detail).toContain("Original OKR");
    expect(detail).toContain("Revision history");
    expect(detail).not.toMatch(/Simulat|Preview stage|Monthly progress|Linked example|Team example|Verified|<form/);
    const history = renderToStaticMarkup(<EngineeringBoard {...props} startDetail="history" />);
    expect(history).toContain("1 added, 0 revised");
  });

  it("keeps the language, month and KR when opening a monthly update", () => {
    const props = { data, initialPerson: "Test", initialMonth: 2 };
    const html = renderToStaticMarkup(<EngineeringActions {...props} english />);
    expect(html).not.toMatch(/[\u4e00-\u9fff]/);
    expect(html).toContain('aria-label="Update Feb progress for Catalog"');
    expect(html).toContain("Verified");
    expect(html).toContain('href="/my?lang=en"');
    expect(html).toContain('href="/engineering?period=2027-q1&amp;tab=monthly&amp;month=2&amp;edit=1-1&amp;lang=en"');
    const zh = renderToStaticMarkup(<EngineeringActions {...props} english={false} />);
    expect(zh).toContain("更新书目的2月进展");
    expect(zh).not.toContain("lang=en");
  });
});
