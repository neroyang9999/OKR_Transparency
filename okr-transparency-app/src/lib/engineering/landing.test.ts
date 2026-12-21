import { beforeEach, expect, it, vi } from "vitest";
import { openLatestPlan } from "./landing";

const state = vi.hoisted(() => ({
  live: true, role: "user", periods: [] as { id: string; status: string }[],
  workspace: [] as { id: string; status: string; hasMaster: boolean }[],
  redirect: vi.fn()
}));
vi.mock("next/navigation", () => ({ redirect: state.redirect }));
vi.mock("./preview", () => ({ engineeringLive: () => state.live, previewEnabled: () => false }));
vi.mock("../admin/page-access", () => ({
  getPageAccess: async () => ({
    access: state.role ? {role: state.role} : null,
    adminConfig: { periods: state.periods, settings: {defaultLanguage: "zh"} }
  })
}));
vi.mock("../quarter-workspace", () => ({
  getCalendar: async () => ({periods: state.workspace.map(p => ({...p, source:"workspace"}))})
}));

beforeEach(() => {
  state.redirect.mockClear();
  state.role = "user";
  state.live = true;
  state.periods = [];
  state.workspace = [];
});

it("lands on the newest populated plan, preserving English and skipping empty quarters", async () => {
  await openLatestPlan({});
  expect(state.redirect).toHaveBeenLastCalledWith("/engineering?period=2027-q1");
  state.workspace = [
    {id:"2027-q4", status:"setting", hasMaster:false},
    {id:"2027-q2", status:"active", hasMaster:true},
    {id:"2027-q3", status:"setting", hasMaster:true}
  ];
  await openLatestPlan({lang:"en"});
  expect(state.redirect).toHaveBeenLastCalledWith("/engineering?period=2027-q3&lang=en");
});

it("respects planned snapshot visibility", async () => {
  state.periods = [{id:"2027-q1", status:"planned"}];
  await openLatestPlan({});
  expect(state.redirect).toHaveBeenLastCalledWith("/engineering?period=2026-q4");
  state.role = "super_admin";
  await openLatestPlan({});
  expect(state.redirect).toHaveBeenLastCalledWith("/engineering?period=2027-q1");
});

it("leaves explicit links, login and installations without snapshots alone", async () => {
  for (const key of ["period","team","member","mode","detail","master","tab","view"]) {
    await openLatestPlan({lang:"en", [key]:"selected"});
  }
  state.role = "";
  await openLatestPlan({});
  state.role = "user";
  state.live = false;
  await openLatestPlan({});
  expect(state.redirect).not.toHaveBeenCalled();
});
