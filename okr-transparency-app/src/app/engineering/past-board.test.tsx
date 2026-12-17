import { existsSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { quarterChoices, readArchive, readPastProgress, type ArchiveTeam } from "../../lib/engineering/archive";
import { comparableChange, reportSummary, type PastQuarter } from "../../lib/engineering/past-progress";
import { HistoryBrowser } from "./history-browser";
import { PastBoard } from "./past-board";

const route = vi.hoisted(() => ({ query: new URLSearchParams() }));
vi.mock("next/navigation", () => ({useSearchParams: () => route.query}));
vi.mock("./board", () => ({Overlay: () => null}));
vi.mock("@/lib/engineering/past-progress", () => import("../../lib/engineering/past-progress"));
vi.mock("../../lib/engineering/preview", () => ({previewEnabled: () => true, previewDir:".local-preview"}));

function board(period: string, query: string, data: PastQuarter, teams: ArchiveTeam[], source: string) {
  route.query = new URLSearchParams(query);
  const english = route.query.get("lang") === "en";
  const results = Object.fromEntries(data.teams.map(t => [t.name, reportSummary(t.items,2)]));
  return renderToStaticMarkup(
    <PastBoard period={period} data={data} choices={quarterChoices([{period,source,teams}],english)} source={source} english={english}>
      <HistoryBrowser period={period} teams={teams} results={results} lang={english ? "en" : "zh"}/>
    </PastBoard>
  );
}

it.each(["zh","en"])("keeps the missing-report notice off the 3D Team plan header in %s", lang => {
  const teams = [{name:"3D Team", objectives:[{title:"O1: Example",results:[]}]}];
  const render = (tab:string) => board("2026-q3",`group=3D+Team&tab=${tab}&lang=${lang}`, {start:7, teams:[]},teams,"source");
  const plan = render("plan");
  expect(plan).toMatch(/<h2[^>]*>3D Team<\/h2>/);
  expect(plan).not.toMatch(/无独立月报|没有独立月报|separate report|text-amber-800/i);
  expect(render("monthly")).toContain(lang === "zh" ? "3D Team 在本季度没有独立月报" : "3D Team has no separate report");
});

describe.skipIf(!existsSync(".local-preview/history-progress.json"))("archived engineering boards", () => {
  async function snapshot(period: string) {
    const {teams,source} = (await readArchive()).find(q => q.period === period)!;
    const data = (await readPastProgress(period,teams))!;
    return {data, render: (query:string) => board(period,query,data,teams,source)};
  }

  it("shows source scores without drawing a disputed gain", async () => {
    const {data,render} = await snapshot("2026-q2");
    const team = data.teams.find(t => t.items.some(item => item.entries[2]?.review?.kind === "basis"))!;
    const [,prior,final] = team.items.find(item => item.entries[2]?.review?.kind === "basis")!.entries;
    const html = render("tab=monthly&group=" + encodeURIComponent(team.name));
    expect(html).toContain("评分口径待核");
    for (const entry of [prior!,final!]) expect(html).toContain(entry.score + "%");
    expect(html).toContain(`可比 ${comparableChange(team.items,2).count}/${reportSummary(team.items,2).listed}`);
    expect(html).not.toContain("+" + (final!.score! - prior!.score!));
    const other = data.teams.find(t => t !== team)!;
    expect(html.includes(other.objectives[0].title)).toBe(false);
  });

  it.each(["2026-q1","2025-q4"])("follows the scope back to the correct review notes in %s", async period => {
    const {data,render} = await snapshot(period);
    const team = data.teams.find(t => reportSummary(t.items,2).reviews.length)!;
    const html = render("scope=" + encodeURIComponent(team.name) + "&tab=plan");
    for (const issue of reportSummary(team.items,2).reviews) expect(html.includes(issue.zh)).toBe(true);
  });

  it("renders all twelve English reports with English headings and progress", async () => {
    for (const period of ["2025-q4","2026-q1","2026-q2","2026-q3"]) {
      const {render} = await snapshot(period);
      const start = Number(period.at(-1)) * 3 - 2;
      for (const month of [start,start+1,start+2]) {
        const html = render("tab=monthly&lang=en&month=" + month);
        expect(html).toContain("Monthly progress");
        expect(html).toContain("Actual · ");
        expect(html.replace(/<[^>]*>/g, "")).not.toMatch(/\p{Script=Han}/u);
      }
    }
  });
});
