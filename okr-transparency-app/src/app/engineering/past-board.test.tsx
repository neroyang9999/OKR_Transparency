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

const section = (html: string, team: string) => html.split("data-team=").find(part => part.startsWith('"' + team + '"'))!;
const row = (html: string, title: string) => html.split("data-id=").find(part => part.includes(title))!;

it("shows every team on one page for old monthly and meeting links, including when no report exists", () => {
  for (const query of ["", "tab=monthly&month=5&meeting=1","tab=plan","group=Other"]) {
    const html = board("2026-q2",query,example,teams);
    expect(html).toContain("实际成果");
    expect(html).toContain("六月记录");
    expect(html).toContain("Read 5 books");
    expect(html).not.toMatch(/四月记录|会议模式|月度进展|季末均值|tab=monthly|<aside/);
  }
  const other = board("2026-q2","tab=monthly&scope=Other",null,teams);
  expect(other).toContain("Read 5 books");
  expect(other).toContain("暂无月报");
  expect(other).not.toMatch(/独立月报|月报仅覆盖|月度进展|>0%|六月记录|无 6 月分数/);
});

it("never presents an earlier month as the missing closing result", () => {
  const html = board("2026-q2","",example,teams);
  const missing = row(html, "准确率");
  expect(missing).toContain("<b>无 6 月分数</b>");
  expect(missing).toContain("缺 → 70 → 缺");
  expect(missing).toContain("5 月：历史值");
  expect(missing).not.toContain("70%");
  expect(row(html, "检索")).toContain("30 → 45 → 0");
  expect(row(html, "检索")).toContain("比 5 月低 45 分");
});

it("counts each KR once by closing status and names what each team is missing", () => {
  const html = board("2026-q2","",example,teams);
  expect(html).toContain("2 个目标，4 条 KR");
  expect(html).toMatch(/data-status="zero"[^>]*>.*?<b>1<\/b>/);
  expect(html).toMatch(/data-status="none"[^>]*>.*?<b>3<\/b> <span>无 6 月分数/);
  const nav = html.split('aria-label="按团队"')[1].split("</nav>")[0];
  expect(nav).toContain("2 条无分数");
  expect(nav).toContain("无 6 月月报");
  expect(section(html, "Example")).not.toContain("Read 5 books");
});

it("keeps disputed scores out of averages and marks them unverified", () => {
  const data = structuredClone(example);
  data.teams[0].items = [data.teams[0].items[0]];
  data.teams[0].items[0].entries[2]!.review = {kind:"basis",zh:"口径",en:"Basis"};
  const only = [{...teams[0],objectives:[{...teams[0].objectives[0],results:[teams[0].objectives[0].results[0]]}]}];
  const html = board("2026-q2","",data,only);
  expect(html).toMatch(/data-status="unverified"[^>]*>.*?<b>1<\/b>/);
  expect(html).toContain("口径待核");
  // A quarter without teams has no team navigation or headings.
  expect(html).not.toMatch(/按团队|<h2/);
});

it("labels a bare figure in the English outcome", () => {
  const data = structuredClone(example);
  Object.assign(data.teams[0].items[0].entries[2]!, {analysis:"",actual:"3"});
  expect(board("2026-q2","lang=en",data,teams)).toContain("Reported result: 3");
});

it("opens the KR of the linked team and keeps its records and wording in the details", () => {
  const html = board("2026-q2","group=Example&detail=O1-KR1",example,teams).split("<aside>")[1];
  for (const text of ["月度记录","四月记录","五月记录","查看原文","Find 3 items","改进搜索"]) expect(html).toContain(text);
  expect(html).not.toContain("历史值");
  const en = board("2026-q2","detail=O1-KR3&lang=en",example,teams).split("<aside>")[1];
  for (const text of ["Monthly records","70%","No record","Accuracy ≥ 90%","View original"]) expect(en).toContain(text);
  expect(board("2026-q2","group=Other&detail=O1-KR1",example,teams).split("<aside>")[1]).toContain("Read 5 books");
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
          expect(html).not.toMatch(/月度进展|会议模式|Monthly progress|Exit meeting|<aside/);
          expect(section(html,team.name).match(/aria-haspopup="dialog"/g)?.length).toBe(rows.length);
          for (const row of rows) {
            expect(html).not.toMatch(/周报参考|Weekly reference|团队原文|Team document/);
            if (!row.item?.entries.some(Boolean)) continue;
            query.set("group",team.name);
            query.set("detail",row.id);
            // One team is enough for its own details. Every team was rendered together above.
            const detail = board(master.period,query.toString(),data,[team]);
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
