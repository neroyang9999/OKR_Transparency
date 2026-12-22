import { beforeEach, expect, it, vi } from "vitest";
import { openCurrentQuarter } from "./landing";

const state = vi.hoisted(() => ({
  live: true, role: "user", periods: [] as { id: string; status: string }[],
  workspace: [] as { id: string; status: string; hasMaster: boolean }[],
  archive: [] as string[], calendar: true, redirect: vi.fn()
}));
vi.mock("next/navigation", () => ({ redirect: state.redirect }));
vi.mock("./preview", () => ({ engineeringLive: () => state.live, previewEnabled: () => false }));
vi.mock("../admin/page-access", () => ({
  getPageAccess: async () => ({
    access: state.role ? {role: state.role} : null,
    adminConfig: { periods: state.periods, settings: {defaultLanguage: "zh"} }
  })
}));
vi.mock("../quarter-access", () => ({ workspaceEnabled: () => true, workspaceReader: async () => ({}) }));
vi.mock("@lab/store.mjs", () => ({}));
vi.mock("../quarter-workspace", async original => ({
  ...await original<typeof import("../quarter-workspace")>(),
  getCalendar: async () => state.calendar ? {periods: [
    ...state.workspace.map(p => ({...p, source:"workspace"})),
    ...state.archive.map(id => ({id, source:"engineering", status:"locked"}))
  ]} : null
}));

beforeEach(() => {
  state.redirect.mockClear();
  state.role = "user";
  state.live = true;
  state.periods = [];
  state.workspace = [];
  state.archive = [];
  state.calendar = true;
});

it("lands on the quarter in progress rather than the plan being drafted, preserving English", async () => {
  state.workspace = [{id:"2027-q1", status:"setting", hasMaster:true}];
  state.archive = ["2026-q3", "2026-q4"];
  await openCurrentQuarter({});
  expect(state.redirect).toHaveBeenLastCalledWith("/engineering?period=2026-q4");
  state.workspace = [
    {id:"2027-q4", status:"setting", hasMaster:false},
    {id:"2027-q2", status:"active", hasMaster:true},
    {id:"2027-q3", status:"setting", hasMaster:true}
  ];
  await openCurrentQuarter({lang:"en"});
  expect(state.redirect).toHaveBeenLastCalledWith("/engineering?period=2027-q2&lang=en");
  state.archive = [];
  state.workspace = [{id:"2027-q2", status:"closing", hasMaster:true}, {id:"2027-q3", status:"setting", hasMaster:true}];
  await openCurrentQuarter({});
  expect(state.redirect).toHaveBeenLastCalledWith("/engineering?period=2027-q2");
});

it("respects planned snapshot visibility without a shared calendar", async () => {
  state.calendar = false;
  state.periods = [{id:"2026-q4", status:"planned"}];
  await openCurrentQuarter({});
  expect(state.redirect).toHaveBeenLastCalledWith("/engineering?period=2027-q1");
  state.role = "super_admin";
  await openCurrentQuarter({});
  expect(state.redirect).toHaveBeenLastCalledWith("/engineering?period=2026-q4");
});

it("leaves explicit links, login and installations without snapshots alone", async () => {
  for (const key of ["period","team","member","mode","detail","master","tab","view"]) {
    await openCurrentQuarter({lang:"en", [key]:"selected"});
  }
  state.role = "";
  await openCurrentQuarter({});
  state.role = "user";
  state.live = false;
  await openCurrentQuarter({});
  expect(state.redirect).not.toHaveBeenCalled();
});
