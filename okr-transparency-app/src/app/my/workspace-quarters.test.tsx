import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

// A page that is open receives only the quarters that changed. Everything it works out across quarters has to come out as
// on a page that was just opened. Runs the real client, shell, statistics and store on a stored copy of two quarters.
type Quarters = Record<string, { period: string; stage: string; rev: number; supervisor: boolean; events: { label?: string; resolvedPrior?: string }[] }>;
type Client = { current: () => { catalog: Quarters; quarters: object; drafts: object; calendar: object }; send: (payload: object) => Promise<{ ok?: string[] }> };
type Context = { priorIssues: { key: string; period: string; mayResolve: boolean; issue: { text: string } }[]; priorMissed: object[]; canCreate: boolean; missed: object[] };
const seen = vi.hoisted(() => ({ page: null as unknown }));
const store = vi.hoisted(() => ({
  docs: new Map<string, { value: Record<string, unknown>; updateTime: string }>(), clock: 0,
  cfg: { revision: 1, periods: [{ id: "2026-q3", shortLabel: "2026 Q3", status: "locked" }], teams: ["A", "B"].map(name => ({ name, enabled: true, owner: "Lead" + name, parentTeam: "", color: "blue" })),
    users: [["Admin", ""], ["LeadA", "A"], ["LeadB", "B"], ["Mia", ""]].map(([name, team]) => ({ email: name.toLowerCase() + "@example.org", displayName: name, enabled: true,
      role: name === "Admin" ? "super_admin" : team ? "team_leader" : "user", teams: team ? [team] : name === "Mia" ? ["A"] : [], ownerAliases: [name], leaderTeams: team ? [team] : [] })) }
}));
vi.mock("@/lib/admin/config", () => ({ readAdminConfig: async () => store.cfg, prepareAdminConfigWrite: async () => null, appendAdminEvent: async () => {} }));
vi.mock("@/lib/engineering/preview", () => ({ snapshotDir: () => "/test-quarters", previewEnabled: () => false }));
vi.mock("node:fs", async original => ({ ...await original<typeof import("node:fs")>(), readFileSync: () => '[{"period":"2026-q4"}]' }));
vi.mock("@/lib/storage/firestore", () => ({
  FirestorePreconditionError: class extends Error {}, queryFirestoreDocuments: async () => [], queryFirestoreCollection: async () => [],
  readFirestoreDocument: async (path: string) => store.docs.get(path)?.value ?? null, readFirestoreDocumentWithMetadata: async (path: string) => store.docs.get(path) ?? null,
  commitFirestoreDocuments: async (updates: { path: string; value: Record<string, unknown> }[]) => updates.map(({ path, value }) => {
    store.docs.set(path, { value: JSON.parse(JSON.stringify(value)), updateTime: String(++store.clock) });
    return String(store.clock);
  })
}));
vi.mock("@lab/client", async original => ({ ...await original<object>(), Bootstrap: ({ App }: { App: () => React.ReactNode }) => <App/>, Translations: () => null }));
vi.mock("@lab/MyActions", () => ({ default: ({ ctx }: { ctx: unknown }) => { seen.page = ctx; return null; } }));
for (const name of ["Engineering", "Team", "MapView", "Planner"]) vi.doMock("@lab/" + name, () => ({ default: () => null }));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/language", () => ({ useLanguage: () => ({ lang: "zh", choose() {} }) }));

const first = "2027-q2", second = "2027-q3", third = "2027-q4";
let user = "", answers: { catalog?: object }[] = [], withholds = true;
const mail = (name: string) => name.toLowerCase() + "@example.org";
/** A browser tab: the client with a memory of its own, and the shell drawn from it. */
async function tab(name: string, period = second) {
  vi.resetModules();
  const client = await import("@lab/client") as unknown as Client;
  const { default: Page } = await import("@lab/main.jsx");
  const send = async (payload: object) => { user = name; answers = []; return client.send(payload); };
  await send({ type: "load", period });
  const draw = (path: string) => {
    vi.stubGlobal("location", new URL("https://okr.example.org" + path + "?period=" + period));
    seen.page = null;
    return renderToStaticMarkup(<Page/>);
  };
  return { client, reload: () => send({ type: "load", period }), send,
    sent: () => Object.keys(answers.at(-1)!.catalog!),
    actions: () => { draw("/my"); const { priorIssues, priorMissed, canCreate, missed } = seen.page as Context; return { priorIssues, priorMissed, canCreate, missed }; },
    statistics: () => draw("/teams") };
}
const kr = (id: string, team: string, more: object = {}) => ({ id, group: "Goal " + id, title: "Deliver " + id, criterion: "10 units", team, home: team, master: false, personal: false,
  mode: "lead", owner: "", supports: [], editors: [], ...more });
let execute: (token: string, input: object, account: string) => Promise<{ state: { catalog: Quarters }; result: { ok: string[] } }>;
const act = async (name: string, period: string, data: object) => execute("", { period, month: 1, actor: name, ...data }, mail(name));
const live = async (period: string) => (await act("Admin", period, { type: "load" })).state.catalog[period] as Quarters[string] & { startTeams: { id: string; name: string }[] };
const change = async (name: string, period: string, data: object) => act(name, period, { type: "change", rev: (await live(period)).rev, ...data });
const report = (id: string, more: object = {}) => ({ id, criteriaKey: "10 units", version: 0, actual: "Half done", pct: 50, ...more });
let a = "", b = "";
vi.setConfig({ testTimeout: 20000 });
// The first import of the whole shell takes a few seconds.
beforeAll(async () => { await import("@lab/main.jsx"); }, 60000);

beforeEach(async () => {
  for (const [key, value] of Object.entries({ OKR_INTEGRATION: "", K_SERVICE: "service", IAP_EXPECTED_AUDIENCE: "audience", OKR_STORAGE: "firestore", NODE_ENV: "production" })) vi.stubEnv(key, value);
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-06-20T04:00:00Z") });
  const storage = { getItem: () => null, setItem: () => {} };
  vi.stubGlobal("sessionStorage", storage);
  vi.stubGlobal("localStorage", storage);
  store.docs.clear(); withholds = true;
  vi.resetModules();
  // One server for all tabs. It is loaded once, so that each tab only starts its own client.
  execute = (await import("@lab/store.mjs")).execute as unknown as typeof execute;
  vi.stubGlobal("fetch", async (_: string, init: { body: string }) => {
    const { have, ...input } = JSON.parse(init.body);
    const packet = JSON.parse(JSON.stringify(await execute("", withholds ? { ...input, have } : input, mail(user))));
    if (!withholds) delete packet.state?.quarters;
    answers.push(packet.state ?? {});
    return Response.json(packet);
  });
  // Q2 ends with scores, two open risks and one KR that is not filed, and Q3 has begun.
  await act("Admin", first, { type: "create", id: first, adminCommand: true });
  const teams = (await live(first)).startTeams;
  a = teams.find(t => t.name === "A")!.id; b = teams.find(t => t.name === "B")!.id;
  await change("Admin", first, { action: "plan", changes: [kr("x", a, { home: "eng", master: true }), kr("y", b, { home: "eng", master: true }), kr("z", b)] });
  await act("Admin", first, { type: "phase", to: "active", adminCommand: true, rev: (await live(first)).rev });
  await act("LeadA", first, { type: "report", month: 3, items: [report("x", { risk: "Supplier is late" })] });
  await act("LeadB", first, { type: "report", month: 3, items: [report("y", { pct: 80, risk: "Too few testers" })] });
  await act("Admin", first, { type: "create", id: second });
  await change("Admin", second, { action: "plan", changes: [kr("m", a, { home: "eng", master: true }), kr("n", b, { home: "eng", master: true })] });
  vi.setSystemTime(new Date("2027-07-20T04:00:00Z"));
  await act("Admin", second, { type: "phase", to: "active", adminCommand: true, rev: (await live(second)).rev });
}, 30000);
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

/** Compares a page that stayed open with one opened now, for everything taken from several quarters. */
async function sameAsNew(open: Awaited<ReturnType<typeof tab>>, name: string, period = second) {
  const kept = [open.client.current(), open.actions(), open.statistics()] as const;
  const fresh = await tab(name, period);
  const now = [fresh.client.current(), fresh.actions(), fresh.statistics()] as const;
  expect(kept[0].catalog).toEqual(now[0].catalog);
  expect(kept[0].calendar).toEqual(now[0].calendar);
  expect(kept.slice(1)).toEqual(now.slice(1));
  return kept;
}

it("receives every quarter once, then only the one that changed", async () => {
  const page = await tab("LeadA");
  expect(page.sent()).toEqual([first, second]);
  const before = page.client.current().catalog[first];
  await page.reload();
  expect(page.sent()).toEqual([]);
  await act("LeadB", second, { type: "report", items: [report("n", { pct: 70 })] });
  await page.reload();
  expect(page.sent()).toEqual([second]);
  // What did not change is still the very same object, so nothing is worked out again for it.
  expect(page.client.current().catalog[first]).toBe(before);
  await sameAsNew(page, "LeadA");
  // Own changes are answered the same way.
  expect((await page.send({ type: "report", actor: "LeadA", period: second, month: 1, items: [report("m")] })).ok).toEqual(["m"]);
  expect(page.sent()).toEqual([second]);
  await sameAsNew(page, "LeadA");
});
it("still lists open issues of earlier quarters, and drops them once somebody resolved them there or here", async () => {
  const page = await tab("LeadA");
  const [, { priorIssues }] = await sameAsNew(page, "LeadA");
  expect(priorIssues.map(x => [x.period, x.issue.text, x.mayResolve])).toEqual([[first, "Supplier is late", true]]);
  // A new issue in the closing quarter: only that quarter is sent.
  await act("LeadA", first, { type: "report", month: 3, items: [report("x", { version: 1, decision: "Second source?" })] });
  await page.reload();
  expect(page.sent()).toEqual([first]);
  expect((await sameAsNew(page, "LeadA"))[1].priorIssues).toHaveLength(2);
  // Resolved from the new quarter: the note is kept there, the old quarter stays as it is.
  await page.send({ type: "follow", action: "prior", actor: "LeadA", period: second, month: 1, issueId: priorIssues[0].key, rev: page.client.current().catalog[second].rev });
  expect(page.sent()).toEqual([second]);
  expect((await sameAsNew(page, "LeadA"))[1].priorIssues.map(x => x.issue.text)).toEqual(["Second source?"]);
});
it("still reminds people of the last month of the quarter before, until somebody files it", async () => {
  const page = await tab("LeadB");
  expect((await sameAsNew(page, "LeadB"))[1].priorMissed).toEqual([{ period: first, month: 3, count: 1 }]);
  // Something else happens in the new quarter. The reminder comes from the one that is not sent again.
  await act("LeadA", second, { type: "report", items: [report("m")] });
  await page.reload();
  expect(page.sent()).toEqual([second]);
  expect((await sameAsNew(page, "LeadB"))[1].priorMissed).toHaveLength(1);
  await act("Admin", first, { type: "report", month: 3, items: [report("z")] });
  await page.reload();
  expect(page.sent()).toEqual([first]);
  expect((await sameAsNew(page, "LeadB"))[1].priorMissed).toEqual([]);
});
it("still compares quarters in the statistics", async () => {
  const page = await tab("Mia");
  const before = page.statistics();
  expect(before).toContain("65");
  await act("LeadB", first, { type: "report", month: 3, items: [report("y", { version: 1, pct: 100, resolved: [], risk: "Too few testers" })] });
  await page.reload();
  expect(page.sent()).toEqual([first]);
  const [, , after] = await sameAsNew(page, "Mia");
  expect(after).toContain("75");
  expect(after).not.toBe(before);
});
it("still decides by the latest quarter who may create the next one", async () => {
  const page = await tab("LeadA");
  expect(page.actions().canCreate).toBe(false);
  const { rev, startTeams } = await live(second);
  await act("Admin", second, { type: "change", action: "org", rev, label: "org", changes: [], teams: startTeams.map(t => t.id === "eng" ? { ...t, members: ["LeadA"] } : t) });
  await page.reload();
  expect((await sameAsNew(page, "LeadA"))[1].canCreate).toBe(true);
  // On a page of the quarter before, too.
  const old = await tab("LeadA", first);
  expect(old.client.current().catalog[second].supervisor).toBe(true);
  await act("Admin", second, { type: "create", id: third });
  await old.reload();
  expect(old.sent()).toEqual([third]);
  await sameAsNew(old, "LeadA", first);
});
it("notices a role that changed while every quarter stayed the same", async () => {
  const page = await tab("Mia");
  const admin = store.cfg.users.find(u => u.displayName === "Mia")!;
  admin.role = "super_admin";
  try {
    await page.reload();
    expect(page.sent()).toEqual([]);
    expect(Object.values(page.client.current().catalog).map(q => q.supervisor)).toEqual([true, true]);
    await sameAsNew(page, "Mia");
  } finally { admin.role = "user"; }
});
it("works with a server that still sends everything, as after a rollback", async () => {
  const page = await tab("LeadA");
  withholds = false;
  await act("LeadB", second, { type: "report", items: [report("n", { pct: 70 })] });
  await page.reload();
  expect(page.sent()).toEqual([first, second]);
  await sameAsNew(page, "LeadA");
});
