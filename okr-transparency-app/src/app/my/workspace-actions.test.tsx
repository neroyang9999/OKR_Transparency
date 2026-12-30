import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import MapView from "@lab/MapView";
import MyActions from "@lab/MyActions";
import { canFill } from "@lab/model.mjs";

const stored = vi.hoisted(() => ({ drafts: {} as Record<string, object> }));
vi.mock("@lab/AlignmentCanvas", () => ({ AlignmentCanvas: () => null }));
vi.mock("@lab/client", () => ({ current: () => ({ drafts: stored.drafts, simulated: false }), draftKey: (scope: string, id: string) => scope + ":" + id }));
vi.mock("@/app/my/history-panel", () => ({ HistoryPanel: () => null }));

const goal = (id: string, extra: object = {}) => ({
  id, group: "Objective", title: "KR " + id, criterion: "", owner: "Lead", team: "a", home: "a", mode: "person", editors: [], supports: [], issues: [],
  stage: "active", finalScore: null, last: null, ...extra
});
const risk = { risk: "Late", issues: [{ id: "i", kind: "risk", text: "Late", month: 1, by: "Other" }] };
function render(extra: object) {
  const teams = [{ id: "eng", name: "Engineering", lead: "Chief" }, { id: "a", name: "Team A", lead: "Lead", members: ["Mia"] }];
  const ctx = {
    actor: "Lead", rows: [], teams, month: 2, thisMonth: 2, reportMonth: 1, recent: [], candidates: [], drafts: {}, english: false, open() {}, openGoal() {}, go() {}, manager: false,
    db: { stage: "active", reports: [] }, filter: {}, setFilter() {}, monthLabel: (n: number) => n + " 月", personalRows: [], allPersonal: [], publishedPersonal: [],
    people: ["Lead", "Mia", "Other"], editable: true, reportable: true, canPlan: false, memberUnits: [teams[1]], missed: [], priorMissed: [], calendar: { periods: [] },
    periodLabel: "2027 Q1", tr: (text: string) => text, all: [], team: teams[1], home: teams[1], tl: true,
    mayFill: (g: object) => canFill(g, "Lead"), leadsNow: () => true, ...extra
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
it("says that KRs of this person were changed by someone else, and that a month has not started", () => {
  expect(render({})).not.toContain("本月有改动");
  expect(render({ recent: [{ id: "x", at: 2, events: [] }, { id: "y", at: 1, events: [] }] })).toContain("你负责或对齐的 2 条 KR 本月有改动");
  expect(render({ month: 3, reportMonth: 3 })).toContain("3 月还没开始。");
});
it("still asks for a plan that is missing once the quarter runs", () => {
  const january = { month: 1, thisMonth: 1, reportMonth: 1 };
  // Claimed from the master is not a plan of the team's own.
  const claimed = goal("m", { home: "eng", master: true });
  const lead = render({ ...january, rows: [claimed] });
  expect(lead).toContain("Team A 还没有发布 2027 Q1 的团队 OKR 去制定");
  expect(lead).toContain("待我更新 1");
  expect(render({ ...january, rows: [claimed], english: true })).toContain("Team A has not published its team OKRs for 2027 Q1 Plan now");
  expect(render({ ...january, rows: [goal("own")] })).not.toContain("还没有发布");
  expect(render({ ...january, rows: [goal("own", { terminated: true })] })).toContain("还没有发布");
  expect(render({ rows: [claimed] })).not.toContain("还没有发布");
  expect(render({ ...january, rows: [claimed], leadsNow: () => false })).not.toContain("还没有发布");
  expect(render({ ...january, rows: [claimed], editable: false, db: { stage: "closing", reports: [] } })).not.toContain("还没有发布");
  expect(render({ ...january, rows: [claimed], db: { stage: "setting", reports: [] } })).not.toContain("还没有发布");
});
it("tells a member without OKRs what to write instead of that nothing is due", () => {
  const member = (extra: object = {}) => render({ actor: "Mia", tl: false, month: 1, thisMonth: 1, reportMonth: 1, ...extra });
  expect(member({ rows: [goal("t")] })).toContain("你在 2027 Q1 还没有 OKR。可以新增个人 OKR，优先对齐本组目标。");
  expect(member()).toContain("你在 2027 Q1 还没有 OKR，本组目标也还没发布。");
  expect(member({ rows: [goal("t")], english: true })).toContain("You have no OKRs for 2027 Q1 yet. You can add personal OKRs");
  // The tab someone left last time opens again.
  for (const stage of ["setting", "active"]) expect(member({ filter: { actionTab: "owned" }, db: { stage, reports: [] } })).toContain("你在 2027 Q1 还没有 OKR，本组目标也还没发布。");
  expect(render({ filter: { actionTab: "owned" } })).toContain("当前没有待办事项。");
  // Written, accepted or contributed to: nothing is missing.
  for (const extra of [{ personalRows: [goal("p", { personal: true, owner: "Mia", exempt: true })] }, { rows: [goal("s", { editors: ["Mia"], exempt: true })] }]) {
    expect(member(extra)).toContain("1 月没有需要你填写的 KR。");
    expect(member(extra)).not.toContain("还没有 OKR");
  }
  expect(member({ memberUnits: [] })).not.toContain("还没有 OKR");
  expect(member({ editable: false, db: { stage: "closing", reports: [] } })).not.toContain("还没有 OKR");
  expect(member({ month: 2, reportMonth: 2 })).toContain("2 月还没开始。");
});
it("says what is missing from the quarter before, in both languages", () => {
  const priorMissed = [{ period: "2027-q1", month: 3, count: 2 }];
  expect(render({})).not.toContain("进展待填");
  expect(render({ priorMissed })).toContain("2027 Q1 还有 2 条 3 月进展待填 去补填");
  expect(render({ priorMissed, english: true, monthLabel: () => "Mar" })).toContain("2027 Q1 · 2 not filed for Mar File now");
  expect(render({ priorMissed, db: { stage: "locked", reports: [] } })).not.toContain("进展待填");
});
it("lists someone's own updates on the tab the reminder opens, whatever their role", () => {
  const list = (actor: string, extra: object = {}) => render({ actor, tl: false, filter: { actionTab: "updates" }, mayFill: () => true, rows: [goal("own", { owner: actor }), goal("other", { owner: "Other" })], ...extra });
  for (const html of [list("Chief", { canPlan: true }), list("Mia"), list("Lead", { tl: true })]) {
    expect(html).toContain("KR own");
    expect(html).not.toContain("KR other");
  }
});
it("still lists the KRs a member contributes to among their updates", () => {
  const html = render({ actor: "Mia", tl: false, mayFill: () => true, rows: [goal("s", { owner: "Other", editors: ["Mia"] })] });
  expect(html).toContain("待我更新 1");
  expect(html).toContain("KR s");
});
it("keeps a report with the person who had the KR that month", () => {
  const rows = [goal("h", { owner: "Mia", reporter: "Lead", reporters: [], reportMonth: 1 }), goal("n", { startsLater: true })];
  const mine = render({ rows });
  expect(mine).toContain("待我更新 1");
  expect(mine).toContain("1 月待更新（Lead）");
  expect(render({ rows, filter: { actionTab: "owned" } })).toContain("2 月起更新");
});
it("lists a draft by the teams of today, whatever month is on screen", () => {
  const eng = { id: "eng", name: "Engineering", lead: "Chief" }, a = { id: "a", name: "Team A", lead: "Lead", members: [] }, b = { id: "b", name: "Team B", lead: "Other", members: ["Lead"] };
  stored.drafts = { "team:a": { body: { month: 2, groups: [{ rows: [{ team: "a" }] }] } } };
  const drafts = (teams: object[], teamsNow: object[], month: number) => render({ teams, teamsNow, month, filter: { actionTab: "draftPlans" } });
  // Team A goes into team B in March.
  expect(drafts([eng, b], [eng, a, b], 3)).toContain("Team A · 2027 Q1 · 2 月");
  expect(drafts([eng, a, b], [eng, b], 2)).toContain("原团队的团队草稿 · 只读，可复制");
  stored.drafts = {};
});
it("names the objective of another team a personal KR is aligned with", () => {
  const teams = [{ id: "eng", name: "Engineering", lead: "Chief" }, { id: "a", name: "Team A", lead: "Lead", members: ["Mia"] }, { id: "b", name: "Team B", lead: "Other", members: [] }];
  const rows = [goal("t", { team: "a" }), goal("k", { team: "b", group: "Quality", objectiveId: "o" }), goal("m", { team: "b", home: "eng", master: true, group: "Growth", objectiveId: "g" })];
  const map = (alignedObjectiveId: string) => renderToStaticMarkup(<MapView ctx={{ rows, teams, all: [...rows, goal("p", { personal: true, owner: "Mia", alignedObjectiveId })], filter: { personalScope: true, mapTeam: "a" },
    setFilter() {}, english: false, monthLabel: (n: number) => n + " 月", month: 2, thisMonth: 2, reportMonth: 2, tr: (text: string) => text, memberUnits: [], periodLabel: "2027 Q1", period: "2027-q1", openGoal() {}, go() {} }}/>)
    .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  expect(map("o")).toContain("Mia · KR p → Team B · Quality");
  expect(map("g")).toContain("Mia · KR p → 工程总表 · Growth");
  expect(map("gone")).toContain("Mia · KR p → 原目标已变更");
});
