import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import type { HandoffInput, HandoffSource } from "@/lib/team-handoff";
import { personKey } from "@lab/accounts.mjs";
import { project } from "@lab/model.mjs";

type Row = Record<string, unknown> & { id: string };
type Stored = { quarter: { body: string } } & { pointers: Record<string, string> };
const mock = vi.hoisted(() => ({
  documents: new Map<string, { value: unknown; updateTime: string }>(), clock: 0, source: "workspace", unbound: ""
}));
const people = ["Ann", "Bob", "Cat", "Dan", "Eve"];
const mail = (name: string) => name.toLowerCase() + "@example.org";
const [ann, bob, cat, dan, eve] = people.map(mail);
const config = vi.hoisted(() => ({
  version: 2, revision: 7, defaultTeam: "QA", defaultPeriodId: "2027-q1", periods: [], settings: {},
  teams: [] as unknown[], users: [] as unknown[]
}));
config.users = people.map(name => ({ displayName: name, email: mail(name), enabled: true, ownerAliases: [], teams: ["QA"], role: name === "Ann" ? "super_admin" : "user" }));
config.teams = [{ id: "qa", name: "QA", owner: "Ann", ownerEmail: ann, enabled: true, color: "blue", parentTeam: "" }];

vi.mock("@/lib/storage/firestore", () => ({
  FirestorePreconditionError: class extends Error {},
  readFirestoreDocument: async (path: string) => structuredClone(mock.documents.get(path)?.value ?? null),
  readFirestoreDocumentWithMetadata: async (path: string) => structuredClone(mock.documents.get(path) ?? null),
  queryFirestoreCollection: async () => [],
  queryFirestoreDocuments: async () => [],
  commitFirestoreDocuments: async (writes: { path: string; value: object }[]) => writes.map(({ path, value }) => {
    const updateTime = "t" + ++mock.clock;
    mock.documents.set(path, { value: structuredClone(value), updateTime });
    return updateTime;
  })
}));
vi.mock("@/lib/quarter-access", () => ({ workspaceEnabled: () => true, isSameSitePost: () => true }));
vi.mock("@/lib/engineering/preview", async original => {
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join((await import("node:os")).tmpdir(), "okr-handoff-"));
  writeFileSync(join(dir, "history.json"), "[]");
  return { ...await original<object>(), snapshotDir: () => dir };
});
vi.mock("@/lib/admin/config", async original => ({ ...await original<object>(), readAdminConfig: async () => config }));
vi.mock("@/lib/admin/permissions", () => ({
  resolveRequestAccess: async () => ({ displayName: "Ann", email: "ann@example.org" }), canManageAdmin: () => true
}));
vi.mock("@/lib/quarter-workspace", () => ({ getCalendar: async () => ({ periods: [
  { id: "2027-q1", shortLabel: "2027 Q1", source: mock.source, status: "setting" }
] }) }));
vi.mock("@/lib/okr/drafts", () => ({
  readPeriodSnapshotState: async () => ({ records: [], revision: "r1" }), readPeriodRecords: async () => [], readStoredDraft: async () => null
}));
vi.mock("@lab/store.mjs", async original => {
  const store = await original<typeof import("@lab/store.mjs")>();
  return { ...store, workspaceRoster: async (...args: Parameters<typeof store.workspaceRoster>) => {
    const roster = await store.workspaceRoster(...args);
    roster.people.delete(mock.unbound);
    return roster;
  } };
});

const kr = (id: string, team: string, patch: object = {}): Row => ({ id, title: id, criterion: id, group: "Goal " + id, objectiveId: "O-" + id,
  home: team, team, mode: "lead", owner: "", master: false, personal: false, supports: [], editors: [], ...patch });
function seed(rows: Row[], events: object[] = []) {
  const team = (id: string, name: string, lead: string, members: string[], color: string) => ({ id, name, lead, members, color, parent: "eng" });
  const body = { period: "2027-q1", stage: "setting", importedMaster: true, rev: 3, names: {}, people, reports: [], startTeams: [
    { id: "eng", name: "Engineering", lead: "Ann", members: [], parent: "" },
    team("qa", "QA", "Ann", ["Bob", "Cat"], "blue"), team("hw", "Hardware", "Dan", ["Eve"], "rose"), team("ops", "Ops", "Eve", [], "amber")
  ], events: [{ month: 1, at: 1, by: "Ann", label: "plan", changes: rows, affected: [] }, ...events] };
  const revision = "quarterRevisions/seed-" + ++mock.clock;
  mock.documents.clear();
  mock.documents.set(revision, { updateTime: "q", value: { quarter: { id: "2027-q1", rev: 3, body: JSON.stringify(body) } } });
  mock.documents.set("quarterWorkspace/index", { updateTime: "t" + ++mock.clock, value: { revision: 1, quarters: [],
    pointers: { "quarter-2027-q1": revision }, bindings: Object.fromEntries(people.map(name => [personKey(mail(name)), name])) } });
}
function current(month = 1) {
  const read = (path: string) => mock.documents.get(path)!.value as Stored;
  return project(JSON.parse(read(read("quarterWorkspace/index").pointers["quarter-2027-q1"]).quarter.body), month);
}
const url = "https://test.invalid/api/admin/organization/handoff?period=2027-q1&team=qa&month=1";
const load = async () => (await (await GET(new NextRequest(url))).json()) as { source: HandoffSource };
async function send(operation: string, input: object, token?: string) {
  const { source } = await load();
  const response = await POST(new NextRequest(url, { method: "POST", body: JSON.stringify({ operation, version: source.version, input, token }) }));
  return { status: response.status, ...await response.json() };
}
async function apply(input: object) {
  const review = await send("preview", input);
  if (review.error) return review;
  return { preview: review.preview, ...await send("apply", input, review.token) };
}
const existing = (...ids: string[]) => ids.map(id => ({ id, name: "", lead: "" }));
const spread: HandoffInput = { mode: "full", teams: existing("hw", "ops"), people: { [ann]: "hw", [bob]: "hw", [cat]: "ops" }, results: {} };
beforeEach(() => { mock.source = "workspace"; mock.unbound = ""; });

it("spreads a team over two existing teams in one step and keeps the named owners", async () => {
  seed([
    kr("lead-run", "qa"), kr("bob-kr", "qa", { mode: "person", owner: "Bob" }),
    kr("claimed", "qa", { master: true, home: "eng", suggest: "qa", awaiting: false, mode: "person", owner: "Cat" }),
    kr("handed-over", "hw", { home: "qa", mode: "person", owner: "Dan" }),
    kr("bob-personal", "qa", { personal: true, mode: "person", owner: "Bob" })
  ]);
  expect((await load()).source).toMatchObject({ native: true, results: [
    { id: "lead-run", email: ann, named: false }, { id: "bob-kr", email: bob, named: true }, { id: "claimed", email: cat, named: true }
  ] });
  const input = { ...spread, results: { "lead-run": "hw", "bob-kr": "hw", claimed: "ops" } };
  const done = await apply(input);
  expect(done).toMatchObject({ status: 200, preview: { toLead: 1, personal: 1, moves: [
    { id: "lead-run", owner: dan, previous: "Ann", changed: true }, { id: "bob-kr", owner: bob, changed: false }, { id: "claimed", owner: cat, changed: false }
  ] } });
  for (const month of [1, 3]) {
    const view = current(month);
    const teams = view.teams.filter((t: { id: string }) => t.id !== "eng");
    expect(teams.map((t: { name: string; lead: string; color: string }) => [t.name, t.lead, t.color])).toEqual([["Hardware", "Dan", "rose"], ["Ops", "Eve", "amber"]]);
    expect(teams.map((t: { members: string[] }) => [...t.members].sort())).toEqual([["Ann", "Bob", "Eve"], ["Cat"]]);
    expect(Object.fromEntries(view.rows.map((g: Row) => [g.id, [g.team, g.home, g.mode, g.owner]]))).toEqual({
      "lead-run": ["hw", "hw", "lead", "Dan"], "bob-kr": ["hw", "hw", "person", "Bob"],
      claimed: ["ops", "eng", "person", "Cat"], "handed-over": ["hw", "hw", "person", "Dan"]
    });
    expect(view.personalRows.map((g: Row) => [g.id, g.team, g.owner])).toEqual([["bob-personal", "hw", "Bob"]]);
  }
});

it("rejects a retired or unknown destination, a stale token and an incomplete assignment without writing", async () => {
  seed([kr("bob-kr", "qa", { mode: "person", owner: "Bob" })], [{ month: 1, at: 2, by: "Ann", changes: [], affected: [], teams: [{ id: "ops", retired: true }] }]);
  const before = mock.documents.size;
  const input = { ...spread, results: { "bob-kr": "hw" } };
  expect(await send("preview", input)).toMatchObject({ status: 422, error: expect.stringContaining("已撤销") });
  const single = { ...input, teams: existing("hw"), people: { [ann]: "hw", [bob]: "hw", [cat]: "hw" } };
  expect((await send("apply", single, "stale")).status).toBe(409);
  expect((await send("preview", { ...single, people: { [ann]: "hw", [bob]: "hw" } })).status).toBe(422);
  expect((await send("preview", { ...single, results: {} })).status).toBe(422);
  expect((await send("preview", single)).status).toBe(200);
  expect(mock.documents.size).toBe(before);
});

it("names the KR that still waits for the team being dissolved", async () => {
  seed([kr("waiting", "eng", { master: true, home: "eng", suggest: "qa", awaiting: true })]);
  expect(await send("preview", spread)).toMatchObject({ status: 422, error: expect.stringContaining("waiting") });
});

it("does not let a later roster change drop the people who join now", async () => {
  seed([kr("bob-kr", "qa", { mode: "person", owner: "Bob" })], [{ month: 2, at: 2, by: "Ann", changes: [], affected: [], teams: [{ id: "ops", members: ["Dan"] }] }]);
  expect(await send("preview", { ...spread, results: { "bob-kr": "hw" } })).toMatchObject({ status: 422, error: expect.stringContaining("Ops 在后续月份") });
});

it("moves only the leaver in a partial split and lets the lead take over what stays", async () => {
  seed([kr("stays", "qa", { mode: "person", owner: "Bob" }), kr("goes", "qa", { mode: "person", owner: "Bob" }), kr("cat-kr", "qa", { mode: "person", owner: "Cat" })]);
  const done = await apply({ mode: "partial", teams: [{ name: "Lab", lead: bob }], people: { [ann]: "qa", [bob]: "new-0", [cat]: "qa" },
    results: { stays: "qa", goes: "new-0", "cat-kr": "qa" } });
  expect(done).toMatchObject({ status: 200, preview: { toLead: 1 } });
  const view = current();
  const lab = view.teams.find((t: { name: string }) => t.name === "Lab").id;
  expect(view.rows.map((g: Row) => [g.id, g.team, g.mode, g.owner])).toEqual([
    ["stays", "qa", "lead", "Ann"], ["goes", lab, "person", "Bob"], ["cat-kr", "qa", "person", "Cat"]
  ]);
});

it("reports an account that the quarter does not know", async () => {
  seed([]);
  mock.unbound = eve;
  expect(await send("preview", spread)).toMatchObject({ status: 422, error: expect.stringContaining("Eve 的账号") });
});

it("only offers new teams for quarters outside the workspace", async () => {
  mock.source = "engineering";
  expect((await load()).source.native).toBe(false);
  expect(await send("preview", { ...spread, results: {} })).toMatchObject({ status: 422, error: expect.stringContaining("新团队") });
});
