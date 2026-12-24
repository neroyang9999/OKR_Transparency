import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import MyActions from "@lab/MyActions";
import { canFill } from "@lab/model.mjs";

vi.mock("@lab/client", () => ({ current: () => ({ drafts: {}, simulated: false }), draftKey: (scope: string, id: string) => scope + ":" + id }));
vi.mock("@/app/my/history-panel", () => ({ HistoryPanel: () => null }));

const goal = (id: string, extra: object = {}) => ({
  id, group: "Objective", title: "KR " + id, criterion: "", owner: "Lead", team: "a", home: "a", mode: "person", editors: [], supports: [], issues: [],
  stage: "active", finalScore: null, last: null, ...extra
});
const risk = { risk: "Late", issues: [{ id: "i", kind: "risk", text: "Late", month: 1, by: "Other" }] };
function render(extra: object) {
  const teams = [{ id: "eng", name: "Engineering", lead: "Chief" }, { id: "a", name: "Team A", lead: "Lead", members: ["Mia"] }];
  const ctx = {
    actor: "Lead", rows: [], teams, month: 2, reportMonth: 1, candidates: [], drafts: {}, english: false, open() {}, openGoal() {}, go() {}, manager: false,
    db: { stage: "active", reports: [] }, filter: {}, setFilter() {}, monthLabel: (n: number) => n + " 月", personalRows: [], allPersonal: [], publishedPersonal: [],
    people: ["Lead", "Mia", "Other"], editable: true, reportable: true, canPlan: false, memberUnits: [teams[1]], missed: [], calendar: { periods: [] },
    periodLabel: "2027 Q1", tr: (text: string) => text, all: [], team: teams[1], home: teams[1], tl: true,
    mayFill: (g: object) => canFill(g, "Lead"), ...extra
  };
  return renderToStaticMarkup(<MyActions ctx={ctx}/>).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}

it("follows members' personal KRs, but not those of people who have left", () => {
  const html = render({ filter: { actionTab: "members" }, publishedPersonal: [goal("p", { personal: true, owner: "Mia" }), goal("q", { personal: true, owner: "Gone" }),
    goal("r", { personal: true, owner: "Mia", reporter: "Gone", reporters: [], reportMonth: 1 })] });
  expect(html).toContain("跟进组员 1 人 · 1 项");
  expect(html).toContain("KR p");
  expect(html).toContain("1 月待更新 1 项");
  expect(html).not.toMatch(/KR [qr]/);
});
it("shows a lead who is also a CTO or VP what all of Engineering has open", () => {
  const rows = [goal("x", { team: "b", owner: "Other", ...risk })];
  expect(render({ rows })).not.toContain("全工程待跟进");
  expect(render({ rows, canPlan: true })).toContain("全工程待跟进 1");
  expect(render({ rows, canPlan: true, reportable: false })).not.toContain("全工程待跟进");
  expect(render({ rows, canPlan: true, filter: { actionTab: "engineering" } })).toContain("KR x");
});
it("keeps a report with the person who had the KR that month", () => {
  const rows = [goal("h", { owner: "Mia", reporter: "Lead", reporters: [], reportMonth: 1 }), goal("n", { startsLater: true })];
  const mine = render({ rows });
  expect(mine).toContain("待我更新 1");
  expect(mine).toContain("1 月待更新（Lead）");
  expect(render({ rows, filter: { actionTab: "owned" } })).toContain("2 月起更新");
});
