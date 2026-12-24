import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// Renders the real shell with the pages replaced by probes, so that what a page receives is tested as it is put together.
type Row = { id: string; title: string; owner: string; accepted?: object; startsLater?: boolean };
type Context = {
  month: number; reportMonth: number; people: string[]; rows: Row[]; all: Row[]; scopeRows: Row[]; teams: { id: string; lead: string }[]; missed: object[];
  tl: boolean; home?: { id: string }; recent: { id: string }[];
  mayFill: (g: Row) => boolean; maySignOff: (g: Row) => boolean; signOffMonth: (g: Row) => number;
};
const seen = vi.hoisted(() => ({ page: null as unknown, form: null as unknown, workspace: {} as Record<string, unknown> }));
vi.mock("@lab/client", () => ({
  current: () => seen.workspace, periods: () => ["2027-q1"], load: (id: string) => (seen.workspace.catalog as Record<string, unknown>)[id],
  useDraftBody: () => ({}), useTranslations: () => ({ tr: (text: string) => text, source: (text: string) => text }), Translations: () => null,
  Bootstrap: ({ App }: { App: () => React.ReactNode }) => <App/>, draftKey: () => "", send() {}, poll() {}, saveDraft() {}, flushDrafts() {}, dropDrafts() {}, discardDraft() {}
}));
vi.mock("@lab/Engineering", () => ({ default: ({ ctx }: { ctx: unknown }) => { seen.page = ctx; return null; }, scopedBatch: (ctx: unknown) => ctx }));
vi.mock("@lab/Team", () => ({ default: ({ ctx }: { ctx: unknown }) => { seen.page = ctx; return null; } }));
vi.mock("@lab/MyActions", () => ({ default: ({ ctx }: { ctx: unknown }) => { seen.page = ctx; return null; } }));
vi.mock("@lab/Monthly.jsx", () => ({ default: ({ ctx }: { ctx: unknown }) => { seen.form = ctx; return null; } }));
vi.mock("@lab/MapView", () => ({ default: () => null }));
vi.mock("@lab/Secondary", () => ({ Statistics: () => null, SearchPage: () => null }));
vi.mock("@lab/Planner", () => ({ default: () => null }));
vi.mock("@lab/Archive", () => ({ Archive: () => null }));
vi.mock("@lab/Quarter.jsx", () => ({ default: () => null, QuarterControl: () => null }));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/language", () => ({ useLanguage: () => ({ lang: "zh", choose() {} }) }));

const kr = (id: string, more: object = {}) => ({ id, group: "Goal " + id, title: "Deliver " + id, criterion: "10 units", team: "a", home: "a", master: false, personal: false,
  mode: "lead", owner: "", supports: [], editors: [], ...more });
const event = (month: number, more: object) => ({ month, by: "Lead", at: month, label: "", changes: [], affected: [], ...more });
const filed = (id: string, month: number, pct = 50, criteriaKey = "10 units") => ({ id, month, pct, criteriaKey, actual: "Done", version: 1, by: "Lead", owner: "Lead", tracked: true });
const accepted = (id: string, month: number, value: object | null = { month, by: "Lead", criteriaKey: "10 units", actual: "Done", pct: 50 }) => event(month, { follow: { id, accepted: value } });

async function open(url: string, { actor = "Lead", events = [] as object[], reports = [] as object[] } = {}) {
  const teams = [{ id: "eng", name: "Engineering", lead: "Chief", parent: "" }, { id: "a", name: "A", lead: "Lead", members: ["Mia"], parent: "eng" }, { id: "b", name: "B", lead: "Bo", members: [], parent: "eng" }];
  const db = { period: "2027-q1", stage: "active", rev: 1, startTeams: teams, people: ["Lead", "Mia", "Gone"], names: {}, reports,
    events: [event(1, { changes: [kr("x"), kr("y")] }), ...events] };
  seen.workspace = { period: db.period, actor, catalog: { [db.period]: db }, people: ["Lead", "Mia", "Bo", "Chief", "New"], drafts: {}, isAdmin: false, calendar: { periods: [] } };
  vi.stubGlobal("location", new URL("https://okr.example.org" + url));
  const { default: Page } = await import("@lab/main.jsx");
  seen.page = seen.form = null;
  renderToStaticMarkup(<Page/>);
  const page = seen.page as Context;
  return { page, form: seen.form as Context, row: (id: string) => page.all.find(g => g.id === id)! };
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-02-03T04:00:00Z") });
  const storage = { getItem: () => null, setItem() {}, removeItem() {} };
  vi.stubGlobal("sessionStorage", storage);
  vi.stubGlobal("localStorage", storage);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("offers the accounts of today, not the names a quarter was stored with", async () => {
  expect((await open("/my?period=2027-q1")).page.people).toEqual(["Lead", "Mia", "Bo", "Chief", "New"]);
  expect((await open("/my?period=2027-q1&edit=x")).form.people).toContain("New");
});
it("shows today's plan with last month's progress until the tenth, and the month itself once picked", async () => {
  const events = [event(2, { changes: [kr("z"), { id: "x", title: "Reworded" }], teams: [{ id: "c", name: "C", lead: "Mia", members: [], parent: "eng" }] })];
  const { page, row } = await open("/my?period=2027-q1", { events });
  expect([page.month, page.reportMonth, row("x").title, row("z").startsLater, page.teams.some(t => t.id === "c")]).toEqual([2, 1, "Reworded", true, true]);
  const picked = await open("/my?period=2027-q1&tab=monthly&month=1", { events });
  expect([picked.page.month, picked.page.reportMonth, picked.row("x").title, picked.row("z")]).toEqual([1, 1, "Deliver x", undefined]);
  expect((await open("/my?period=2027-q1&tab=monthly", { events })).page.month).toBe(1);
  vi.setSystemTime(new Date("2027-02-11T04:00:00Z"));
  expect([(await open("/my?period=2027-q1", { events })).page].map(p => [p.month, p.reportMonth])).toEqual([[2, 2]]);
});
it("files a batch for the KRs the page lists, as they were last month", async () => {
  const events = [event(2, { changes: [{ id: "x", team: "b", home: "b", mode: "person", owner: "Bo" }] })];
  const { page, form } = await open("/?period=2027-q1&team=B&edit=x", { actor: "Bo", events });
  expect(page.scopeRows.map(g => [g.id, g.owner])).toEqual([["x", "Bo"]]);
  expect(form.scopeRows.map(g => [g.id, g.owner])).toEqual([["x", "Lead"]]);
});
it("keeps a personal KR handed over since on the former owner's list and in their batch", async () => {
  const events = [event(1, { changes: [kr("p", { personal: true, mode: "person", owner: "Mia" })] }), event(2, { changes: [{ id: "p", owner: "Lead" }] })];
  const { page, form } = await open("/my?period=2027-q1&edit=p", { actor: "Mia", events });
  expect([page.scopeRows.map(g => g.id), form.scopeRows.map(g => [g.id, g.owner]), page.missed]).toEqual([["p"], [["p", "Mia"]], []]);
});
it("does not remind a lead of KRs they only contribute to", async () => {
  const events = [event(1, { changes: [kr("s", { team: "b", home: "b", editors: ["Lead", "Mia"] })] }), event(2, { changes: [{ id: "s", terminated: true, reason: "Dropped" }] })];
  expect((await open("/my?period=2027-q1", { events })).page.missed).toEqual([]);
  expect((await open("/my?period=2027-q1", { events, actor: "Mia" })).page.missed).toEqual([{ month: 1, count: 1 }]);
});
it("lets the lead of today plan while another one is entered for later, and lists what others changed", async () => {
  const events = [event(3, { teams: [{ id: "a", lead: "Mia", members: ["Lead"] }] }), event(2, { by: "Chief", at: Date.UTC(2027, 1, 2), changes: [{ id: "x", criterion: "20 units" }] }),
    event(2, { by: "Lead", at: Date.UTC(2027, 1, 2), changes: [{ id: "y", criterion: "20 units" }] })];
  const { page } = await open("/?period=2027-q1&team=A", { events });
  expect([page.tl, page.home?.id, page.recent]).toEqual([true, "a", []]);
  expect((await open("/my?period=2027-q1", { events })).page.recent.map(item => item.id)).toEqual(["x"]);
  expect((await open("/?period=2027-q1&team=A", { events, actor: "Mia" })).page.tl).toBe(false);
  vi.setSystemTime(new Date("2027-03-20T04:00:00Z"));
  expect((await open("/?period=2027-q1&team=A", { events, actor: "Mia" })).page.tl).toBe(true);
});
it("gives and withdraws acceptance for the month of the report", async () => {
  const rights = async (events: object[], reports = [filed("x", 1)]) => {
    const { page, row } = await open("/?period=2027-q1&team=A", { events, reports }), g = row("x");
    return [!!g.accepted, page.maySignOff(g), page.signOffMonth(g), page.mayFill(g)];
  };
  expect(await rights([])).toEqual([false, true, 1, true]);
  expect(await rights([accepted("x", 1)])).toEqual([true, true, 1, false]);
  expect(await rights([accepted("x", 1), accepted("x", 1, null)])).toEqual([false, true, 1, true]);
  // Resumed from this month on: last month stays accepted, so there is nothing to correct or to accept in it.
  expect(await rights([accepted("x", 1), accepted("x", 2, null)])).toEqual([false, false, 1, false]);
  // The target has changed since. Accepting the old one would not count.
  expect(await rights([event(2, { changes: [{ id: "x", criterion: "20 units", criteriaRevision: "v2" }] })])).toEqual([false, false, 1, true]);
  // This month was accepted early while last month is missing.
  expect(await rights([accepted("x", 2)], [filed("x", 2)])).toEqual([true, true, 2, true]);
});
it("reminds of last month only what the page does not list", async () => {
  const events = [event(2, { changes: [{ id: "x", terminated: true, reason: "Dropped" }] })];
  expect((await open("/my?period=2027-q1", { events })).page.missed).toEqual([{ month: 1, count: 1 }]);
  expect((await open("/my?period=2027-q1&tab=monthly&month=2", { events })).page.missed).toEqual([{ month: 1, count: 2 }]);
});
