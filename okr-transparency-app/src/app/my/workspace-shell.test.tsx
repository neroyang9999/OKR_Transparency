import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Renders the real shell with the pages replaced by probes, so that what a page receives is tested as it is put together.
type Row = { id: string; title: string; owner: string; accepted?: object; startsLater?: boolean };
type Context = {
  month: number; reportMonth: number; people: string[]; rows: Row[]; all: Row[]; scopeRows: Row[]; teams: { id: string; lead: string }[]; missed: object[]; priorMissed: object[]; monthLabel: (n: number, quarter?: string) => string;
  tl: boolean; home?: { id: string }; recent: { id: string }[];
  mayFill: (g: Row) => boolean; maySignOff: (g: Row) => boolean; signOffMonth: (g: Row) => number;
};
const seen = vi.hoisted(() => ({ page: null as unknown, form: null as unknown, workspace: {} as Record<string, unknown>, lang: "zh" }));
vi.mock("@lab/client", () => ({
  current: () => seen.workspace, periods: () => Object.keys(seen.workspace.catalog as object).sort(), load: (id: string) => (seen.workspace.catalog as Record<string, unknown>)[id],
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
vi.mock("@/components/language", () => ({ useLanguage: () => ({ lang: seen.lang, choose() {} }) }));

const kr = (id: string, more: object = {}) => ({ id, group: "Goal " + id, title: "Deliver " + id, criterion: "10 units", team: "a", home: "a", master: false, personal: false,
  mode: "lead", owner: "", supports: [], editors: [], ...more });
const event = (month: number, more: object) => ({ month, by: "Lead", at: month, label: "", changes: [], affected: [], ...more });
const filed = (id: string, month: number, pct = 50, criteriaKey = "10 units") => ({ id, month, pct, criteriaKey, actual: "Done", version: 1, by: "Lead", owner: "Lead", tracked: true });
const accepted = (id: string, month: number, value: object | null = { month, by: "Lead", criteriaKey: "10 units", actual: "Done", pct: 50 }) => event(month, { follow: { id, accepted: value } });

async function open(url: string, { actor = "Lead", events = [] as object[], reports = [] as object[], later = [] as object[], stage = "active" } = {}) {
  const teams = [{ id: "eng", name: "Engineering", lead: "Chief", parent: "" }, { id: "a", name: "A", lead: "Lead", members: ["Mia"], parent: "eng" }, { id: "b", name: "B", lead: "Bo", members: [], parent: "eng" }];
  const db = { period: "2027-q1", stage, rev: 1, startTeams: teams, people: ["Lead", "Mia", "Gone"], names: {}, reports,
    events: [event(1, { changes: [kr("x"), kr("y")] }), ...events] };
  const next = { ...db, period: "2027-q2", stage: "active", reports: [], events: [event(1, { changes: [kr("x"), kr("y")] }), ...later] };
  const shown = url.includes(next.period) ? next : db;
  seen.workspace = { period: shown.period, actor, catalog: { [db.period]: db, ...(shown === next ? { [next.period]: next } : {}) }, people: ["Lead", "Mia", "Bo", "Chief", "New"], drafts: {}, isAdmin: false, calendar: { periods: [] } };
  vi.stubGlobal("location", new URL("https://okr.example.org" + url));
  const { default: Page } = await import("@lab/main.jsx");
  seen.page = seen.form = null;
  renderToStaticMarkup(<Page/>);
  const page = seen.page as Context;
  return { page, form: seen.form as Context, row: (id: string) => page.all.find(g => g.id === id)! };
}
// The first import of the whole shell takes seconds, more on a busy machine. It must not count against the first test.
beforeAll(async () => { await import("@lab/main.jsx"); }, 60000);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-02-03T04:00:00Z") });
  const storage = { getItem: () => null, setItem() {}, removeItem() {} };
  vi.stubGlobal("sessionStorage", storage);
  vi.stubGlobal("localStorage", storage);
});
afterEach(() => { seen.lang = "zh"; vi.useRealTimers(); vi.unstubAllGlobals(); });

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
it("reminds people of their own KRs only, not of those they contribute to", async () => {
  const shared = kr("s", { team: "b", home: "b", editors: ["Lead", "Mia"] }), own = kr("o", { mode: "person", owner: "Mia", editors: ["New"] });
  const missed = async (actor: string, krs: object[], url = "/my?period=2027-q1&tab=monthly&month=2") => (await open(url, { actor, events: [event(1, { changes: krs })] })).page.missed;
  expect([await missed("Mia", [shared]), await missed("Mia", [shared, own]), await missed("New", [shared, own])]).toEqual([[], [{ month: 1, count: 1 }], []]);
  // Leads are asked for x and y, which their team has, as before.
  expect([await missed("Lead", [shared]), await missed("Bo", [shared])]).toEqual([[{ month: 1, count: 2 }], [{ month: 1, count: 1 }]]);
  // Stopped since, so the page itself no longer lists them.
  const events = [event(1, { changes: [shared, own] }), event(2, { changes: ["s", "o"].map(id => ({ id, terminated: true, reason: "Dropped" })) })];
  const left = async (actor: string) => (await open("/my?period=2027-q1", { actor, events })).page.missed;
  expect([await left("Lead"), await left("Mia"), await left("Bo")]).toEqual([[], [{ month: 1, count: 1 }], [{ month: 1, count: 1 }]]);
  // Contributors may still file.
  const { page, row } = await open("/my?period=2027-q1&tab=monthly&month=1", { actor: "Mia", events: [event(1, { changes: [shared] })] });
  expect([page.mayFill(row("s")), page.scopeRows.map(g => g.id)]).toEqual([true, ["s"]]);
});
it("asks whoever had the KR in the month that is missing", async () => {
  const events = [event(1, { changes: [kr("o", { mode: "person", owner: "Mia" })] }), event(2, { changes: [{ id: "o", owner: "New" }] })];
  const missed = async (actor: string) => (await open("/my?period=2027-q1&tab=monthly&month=2", { actor, events })).page.missed;
  expect([await missed("Mia"), await missed("New")]).toEqual([[{ month: 1, count: 1 }], []]);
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
describe("once the next quarter has started", () => {
  // Mia has p and a personal KR, New contributes to p, and Lead leads team A, which has x and y, and contributes to p as well.
  const plan = [event(1, { changes: [kr("p", { mode: "person", owner: "Mia", editors: ["New", "Lead"] }), kr("q", { mode: "person", owner: "Mia", personal: true })] })];
  const remind = async (actor: string, { events = [], ...more }: Parameters<typeof open>[1] = {}) =>
    (await open("/my?period=2027-q2", { actor, stage: "closing", ...more, events: [...plan, ...events] })).page.priorMissed;
  const march = (count: number) => [{ period: "2027-q1", month: 3, count }];
  beforeEach(() => { vi.setSystemTime(new Date("2027-04-03T04:00:00Z")); });

  it("reminds people of the last month until it is filed or the quarter is archived", async () => {
    expect(await remind("Mia")).toEqual(march(2));
    expect(await remind("Mia", { reports: [filed("p", 2), filed("q", 3)] })).toEqual(march(1));
    expect(await remind("Mia", { reports: [filed("p", 3), filed("q", 3)] })).toEqual([]);
    expect(await remind("Mia", { stage: "locked" })).toEqual([]);
    vi.setSystemTime(new Date("2027-05-20T04:00:00Z"));
    expect(await remind("Mia")).toEqual(march(2));
  });
  it("leaves out what was stopped or accepted before that month", async () => {
    expect(await remind("Mia", { events: [accepted("p", 2), event(3, { changes: [{ id: "q", terminated: true, reason: "Dropped" }] })], reports: [filed("p", 2)] })).toEqual([]);
  });
  it("asks whoever had the KR in that month", async () => {
    const handover = { changes: [{ id: "p", owner: "New", editors: [] }] };
    expect([await remind("Mia", { events: [event(3, handover)] }), await remind("New", { events: [event(3, handover)] })]).toEqual([march(1), march(1)]);
    // Handed over with the new quarter: the old one stays as it was.
    const later = [event(1, { changes: [kr("p", { mode: "person", owner: "New" })] })];
    expect([await remind("Mia", { later }), await remind("New", { later })]).toEqual([march(2), []]);
  });
  it("asks leads for their own KRs only and contributors for none", async () => {
    expect([await remind("Lead"), await remind("New"), await remind("Bo")]).toEqual([march(2), [], []]);
  });
  it("shows it on My actions of a later quarter only, and opens the month it names", async () => {
    const quarter = { actor: "Mia", stage: "closing", events: plan };
    expect((await open("/?period=2027-q2&team=A", quarter)).page.priorMissed).toEqual([]);
    const { page, form } = await open("/my?period=2027-q1&tab=monthly&month=3&view=updates&edit=p", quarter);
    expect([page.priorMissed, page.month, page.reportMonth, form.scopeRows.map(g => g.id)]).toEqual([[], 3, 3, ["p", "q"]]);
  });
  it("names the month of that quarter in both languages", async () => {
    const label = async () => { const { page } = await open("/my?period=2027-q2"); return [page.monthLabel(3, "2027-q1"), page.monthLabel(1)]; };
    expect(await label()).toEqual(["3 月", "4 月"]);
    seen.lang = "en";
    expect(await label()).toEqual(["Mar", "Apr"]);
  });
});

describe("someone's page", () => {
  const own = event(1, { personal: true, by: "Mia", changes: [kr("p", { personal: true, mode: "person", owner: "Mia" })] });
  const given = event(1, { changes: [{ id: "x", mode: "person", owner: "Mia" }] });
  async function person(name: string, actor: string, options: object = {}, back?: object) {
    const { page } = await open("/?period=2027-q1&team=A", { actor, events: [own, given], ...options });
    const { Overlay, Studio } = await import("@lab/views.jsx");
    const Provider = Studio.Provider as React.Provider<unknown>;
    return renderToStaticMarkup(<Provider value={{ ...page, modal: { kind: "person", person: name, back } }}><Overlay/></Provider>).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  }
  it("lets its owner file progress for team and personal KRs", async () => {
    const page = await person("Mia", "Mia");
    expect(page).toContain("1 月还有 2 条进展待填 制定个人 OKR");
    expect(page.match(/填写 /g)).toHaveLength(2);
    const filedOne = await person("Mia", "Mia", { reports: [filed("p", 1)] });
    expect(filedOne).toContain("1 月还有 1 条进展待填");
    expect(filedOne).toContain("修正");
    expect(await person("Mia", "Mia", { reports: [filed("p", 1), filed("x", 1)] })).toContain("1 月进展已全部更新");
    seen.lang = "en";
    expect(await person("Mia", "Mia")).toContain("2 updates due for Jan");
  });
  it("offers others only what they may file, and no task list", async () => {
    // A lead files for team KRs. A personal KR is up to its owner.
    const lead = await person("Mia", "Lead");
    expect(lead.match(/代填 /g)).toHaveLength(1);
    expect(lead).not.toMatch(/进展待填|制定个人 OKR/);
    expect(await person("Mia", "Bo")).not.toMatch(/代填|填写|修正/);
  });
  it("says where progress goes before the quarter starts, and stays read-only in a meeting", async () => {
    const planned = await person("Mia", "Mia", { stage: "setting" });
    expect(planned).toContain("季度开始执行后，每月进展在这里填写。");
    expect(planned).not.toMatch(/填写 |待填/);
    expect(await person("Mia", "Mia", {}, { kind: "meeting" })).not.toMatch(/填写|待填|制定个人/);
  });
  it("counts a person's own KRs among their updates on the page of that team only", async () => {
    const tasks = async (url: string, actor: string) => ((await open(url, { actor, events: [own, given] })).page as unknown as { assigned: Row[] }).assigned.map(g => g.id);
    expect(await tasks("/?period=2027-q1&team=A", "Mia")).toEqual(["x", "p"]);
    expect(await tasks("/?period=2027-q1&team=B", "Mia")).toEqual([]);
    expect(await tasks("/?period=2027-q1&team=A", "Lead")).toEqual(["y"]);
    expect(await tasks("/engineering?period=2027-q1", "Mia")).toEqual([]);
  });
});
