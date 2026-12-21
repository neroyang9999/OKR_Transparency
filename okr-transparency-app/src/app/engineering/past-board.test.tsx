import { existsSync } from "node:fs";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { readArchive, readPastProgress, type ArchiveTeam } from "../../lib/engineering/archive";
import { archiveRows, type PastQuarter } from "../../lib/engineering/past-progress";
import { HistoryBrowser } from "./history-browser";
import { wording } from "./wording";

const route = vi.hoisted(() => ({ query: new URLSearchParams() }));
vi.mock("next/navigation", () => ({useSearchParams: () => route.query}));
vi.mock("./board", () => ({Overlay: ({children}: {children: ReactNode}) => <aside>{children}</aside>}));
vi.mock("@/lib/engineering/past-progress", () => import("../../lib/engineering/past-progress"));
vi.mock("../../lib/engineering/preview", () => ({previewEnabled: () => true, previewDir:".local-preview"}));

function board(period: string, query: string, data: PastQuarter | null, teams: ArchiveTeam[]) {
  route.query = new URLSearchParams(query);
  return renderToStaticMarkup(
    <HistoryBrowser period={period} teams={teams} past={data} lang={route.query.get("lang")==="en" ? "en" : "zh"}/>
  );
}

const teams: ArchiveTeam[] = [
  {name:"Example",objectives:[{title:"O1: Improve search",summary:"改进搜索",results:[
    {text:"KR1: Find 3 items",summary:"找到 3 项"},
    {text:"KR3: 准确率 ≥ 90%",summary:"Accuracy ≥ 90%"},
    {text:"KR4: Pending translation"}
  ]}]},
  {name:"Other",objectives:[{title:"O1: Training",results:[{text:"KR1: Read 5 books"}]}]}
];
const entry = (score: number, note: string) => ({score,note,actual:"",analysis:"Reported",target:"Find 3 items"});
const example: PastQuarter = { start:4,teams:[{name:"Example",label:"Example",sources:[],objectives:[],items:[
  {o:1,kr:1,goal:"Find 3 items",title:"检索",owner:"Sample",entries:[entry(30,"四月记录"),entry(45,"五月记录"),entry(0,"六月记录")]},
  {o:1,kr:3,goal:"准确率 ≥ 90%",title:"准确率",entries:[null,entry(70,"历史值"),null]}
]}],english:{"检索":"Search","准确率":"Accuracy"} };

it("uses a single archive view for old monthly and meeting links, including when no report exists", () => {
  for (const query of ["", "tab=monthly&month=5&meeting=1","tab=plan"]) {
    const html = board("2026-q2",query,example,teams);
    expect(html).toContain("最终完成度");
    expect(html).toContain("实际成果");
    expect(html).toContain("六月记录");
    expect(html).toContain("0%");
    expect(html).not.toMatch(/四月记录|历史值|70%|会议模式|月度进展|月度记录|季末均值|tab=monthly/);
  }
  const other = board("2026-q2","tab=monthly&scope=Other",null,teams);
  expect(other).toContain("Read 5 books");
  expect(other).not.toMatch(/独立月报|月报仅覆盖|月度进展|0%|六月记录/);
});

it("keeps all records and wording inside KR details, without filling a missing final result", () => {
  const html = board("2026-q2","detail=O1-KR1",example,teams);
  expect(html).toContain("月度记录");
  expect(html).toContain("四月记录");
  expect(html).toContain("五月记录");
  expect(html).toContain("查看原文");
  expect(html).toContain("Find 3 items");
  expect(html).not.toContain("历史值");
  const en = board("2026-q2","detail=O1-KR3&lang=en",example,teams);
  expect(en).toContain("Monthly records");
  expect(en).toContain("70%");
  expect(en).toContain("No record");
  expect(en).toContain("Accuracy ≥ 90%");
  expect(en).toContain("View original");
});

it("shows the summary in the list and separates reported values, explanations and scores in details", () => {
  const data = structuredClone(example);
  const final = data.teams[0].items[0].entries[2]!;
  Object.assign(final, { actual:"5 units", actualTranslation:"5 台", analysis:"Down from 7 to 5", analysisTranslation:"从 7 台降至 5 台" });
  const list = board("2026-q2","",data,teams);
  expect(list).toContain("六月记录");
  expect(list).not.toContain("从 7 台降至 5 台");
  const zh = board("2026-q2","detail=O1-KR1",data,teams).split("<aside>")[1];
  for (const text of ["0%", "实绩", "5 台", "5 units", "偏差说明", "从 7 台降至 5 台", "Down from 7 to 5"]) expect(zh).toContain(text);
  expect(zh).not.toContain("六月记录");
  const en = board("2026-q2","detail=O1-KR1&lang=en",data,teams);
  expect(en).toContain("Down from 7 to 5");
  expect(en).not.toContain("从 7 台降至 5 台");
});

it.each(["zh","en"])("keeps the active Q4 plan's bilingual rows and source wording in %s", lang => {
  const html = board("2026-q4","group=Example&lang="+lang,null,teams);
  expect(html).toContain("KR3");
  expect(html).toContain("Pending translation");
  expect(html).toContain(lang === "zh" ? "找到 3 项" : "Accuracy ≥ 90%");
  expect(html).toContain(lang === "zh" ? "查看原文" : "View original");
  expect(html).not.toMatch(/最终完成度|月度记录/);
});

it.skipIf(!existsSync(".local-preview/history-translations.json"))("covers both languages for every archived objective, result and nonempty criterion", async () => {
  function check(text: string, translation?: string) {
    if (!text) return;
    expect(Boolean(translation?.trim())).toBe(true);
    expect(/\p{Script=Han}/u.test(wording(text, translation, true))).toBe(false);
    expect(/\p{Script=Han}/u.test(wording(text, translation, false))).toBe(true);
  }
  for (const {period, teams} of await readArchive()) {
    for (const team of teams) for (const o of team.objectives) {
      check(o.title,o.summary);
      for (const row of o.results) check(row.text,row.summary);
    }
    const data = await readPastProgress(period, teams);
    for (const team of data?.teams ?? []) for (const item of team.items) {
      check(item.goal, item.goalTranslation);
      for (const e of item.entries) if (e) {
        check(e.target,e.targetTranslation);
        check(e.analysis,e.analysisTranslation);
      }
    }
  }
});

describe.skipIf(!existsSync(".local-preview/history-progress.json"))("archived engineering boards", () => {
  it("links every available record to the matching Master row and keeps all source flags", async () => {
    const counts = {rows:0, matched:0, months:0, reference:0, missing:0, score:0, basis:0, owner:0, reported:0};
    for (const master of await readArchive()) {
      if (master.period === "2026-q4") continue;
      const data = (await readPastProgress(master.period, master.teams))!;
      for (const team of master.teams) {
        const report = data.teams.find(t => t.name === team.name);
        const rows = archiveRows(team,report).flatMap(o=>o.rows);
        expect(rows.filter(r=>r.item)).toHaveLength(report?.items.length ?? 0);
        counts.rows += rows.length;
        for (const row of rows) {
          if (row.item) counts.matched++;
          counts.months += row.item?.entries.filter(Boolean).length ?? 0;
          counts[row.status]++;
        }
        for (const lang of ["zh","en"]) {
          const query = new URLSearchParams({scope:team.name,lang,tab:"monthly",meeting:"1"});
          const html = board(master.period,query.toString(),data,master.teams);
          expect(html).not.toMatch(/月度进展|会议模式|Monthly progress|Exit meeting|月度记录|Monthly records/);
          expect(html.match(/aria-haspopup="dialog"/g)?.length).toBe(rows.length);
          for (const row of rows) {
            expect(html).not.toMatch(/周报参考|Weekly reference|团队原文|Team document/);
            if (!row.item?.entries.some(Boolean)) continue;
            query.set("detail",row.id);
            const detail = board(master.period,query.toString(),data,master.teams);
            expect(detail).toContain(lang === "zh" ? "月度记录" : "Monthly records");
            expect(detail.match(/<section[^>]*data-selected=/g)?.length).toBe(3);
            expect(detail).not.toMatch(/周报参考|Weekly reference|周报原文|Weekly report|团队原文|Team document/);
            if (row.final?.reportedScore != null) expect(detail).toContain(lang === "zh" ? "月报分数待核" : "Unverified monthly score");
            const issue = row.final?.review;
            if (issue) expect(detail.includes(issue[lang === "zh" ? "zh" : "en"])).toBe(true);
          }
        }
      }
    }
    expect(counts).toEqual({rows:105, matched:105, months:305, reference:0, missing:17, score:1, basis:1, owner:2, reported:84});
  });
});
