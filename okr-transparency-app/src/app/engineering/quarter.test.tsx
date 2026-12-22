import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Quarter } from "./quarter";
import { EngineeringBoard } from "./board";
import { Q4Board } from "./q4-board";
import type { Q4Plan } from "./model";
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

describe("Engineering quarterly tables", () => {
  const nov = {score:65, note:"Reviewed three samples", flag:false};
  const q4: Q4Plan = {
    groups:data.groups, references:{"1-1":{date:"12/13", note:"Draft estimate", source:"example"}},
    changes:{}, reports:{}, actuals:{},
    entries:{"1-1@11":nov,"1-2@11":{...nov,score:55,note:"Reviewed four samples"}}
  };
  const render = (plan: Q4Plan) => renderToStaticMarkup(<Q4Board data={plan} choices={[]} production
    initialPerson="" english />);
  it("separates the phase from personal updates and uses full bilingual plan criteria", () => {
    const master = {name:"Engineering", objectives:[{title:"Full objective", summary:"完整目标", results:[
      {owner:"Test", text:"At least 50 books", summary:"至少 50 本书"}
    ]}]};
    const html = renderToStaticMarkup(<Q4Board data={q4} choices={[]} production master={master} initialPerson="" english={false}/>);
    expect(html).toContain("进行中");
    expect(html).toContain("完整目标");
    expect(html).toContain("至少 50 本书");
    expect(html).not.toMatch(/只读|填报 12 月|原始文档/);
    const en = renderToStaticMarkup(<Q4Board data={q4} choices={[]} production master={master} initialPerson="Test" english stage="closing"/>);
    expect(en).toContain("Closing");
    expect(en).toContain("Update Dec");
    expect(en).toContain("At least 50 books");
    expect(en).not.toContain("Master document");
  });
  it("renders confirmed monthly updates without the team browser or references", () => {
    const html = render(q4);
    expect(html).toContain("Latest progress");
    expect(html).toContain("Nov");
    expect(html).toContain("Reviewed three samples");
    expect(html).toContain("60%");
    expect(html).not.toMatch(/<aside|Draft estimate|<form/);
  });
  it("dates individual reports without averaging scores from different months", () => {
    const html = render({...q4,entries:{...q4.entries,"1-1@12":{score:0,note:"No accepted samples",flag:false}}});
    expect(html).toContain("No accepted samples");
    expect(html).toContain("Reviewed four samples");
    expect(html).toContain("<small>Dec</small>");
    expect(html).toContain("<small>Nov</small>");
    expect(html).not.toMatch(/Reviewed three samples|Average completion/);
  });
  it("keeps the Q1 planning table free of simulated progress", () => {
    const html = renderToStaticMarkup(<EngineeringBoard data={data} choices={[]} personAtStart="Test" startMonth={2}
      startMonthly={false} english startRevision={false}/>);
    expect(html).toContain("Baseline and milestones");
    expect(html).toContain("Revision history");
    expect(html).not.toMatch(/Simulate|Present|Latest progress|Monthly progress|<aside/);
  });
});

describe("Q1 localization", () => {
  it("shows milestones alongside workspace owners until reporting starts", () => {
    const groups = [{ ...data.groups[0], rows: [{ ...kr, timeline: [["1/01", "Start", "S"] as [string,string,string]] }] }];
    const slots = {owner: () => "Owner A", progress: () => "Report A", editor: () => null, mean: () => null};
    const html = renderToStaticMarkup(<Quarter groups={groups} slots={slots} changes={[]} owner="" filter=""
      english revision={false} collapsed={[]} onToggle={vi.fn()} onDetail={vi.fn()} onReset={vi.fn()}/>);
    expect(html).toContain("Owner A");
    expect(html).toContain("1/01");
    expect(html).not.toContain("Report A");
  });

  it("keeps milestones under the target once reporting starts and filters by status", () => {
    const groups = [{ ...data.groups[0], rows: [{ ...kr, timeline: [["1/01", "Start", "S"] as [string,string,string]] }, { ...kr, id: "1-2", title: "Second" }] }];
    const slots = {owner: () => "Owner A", progress: () => "Report A", editor: () => null, mean: () => null};
    const render = (filter: string) => renderToStaticMarkup(<Quarter groups={groups} slots={slots} changes={[]} owner="" filter={filter}
      updates={{latest:{},changes:{}}} statusOf={item => item.id === "1-2" ? "done" : "zero"} english revision={false} collapsed={[]}
      onToggle={vi.fn()} onDetail={vi.fn()} onReset={vi.fn()}/>);
    expect(render("")).toContain("1/01");
    expect(render("")).toContain("Report A");
    expect(render("done")).toContain("Second");
    expect(render("done")).toContain("KR2");
    expect(render("done")).not.toContain("1/01");
  });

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
