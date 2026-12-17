import { beforeEach, describe, expect, it, vi } from "vitest";
import path from "node:path";
import { GET, PUT } from "../../app/api/engineering/month/route";
import { currentEntry } from "../../app/engineering/model";
import { getPageAccess } from "../admin/page-access";
import { readMonths, readQ4Months, saveMonth } from "./month-store";

const state = vi.hoisted(() => ({
  files: new Map<string, string>(), enabled: true, stage: "active", cookie: "Sample%20One",
  q4Cookie: undefined as string | undefined, signedIn: true
}));

vi.mock("node:fs", () => ({ promises: {
  mkdir: vi.fn(),
  readFile: async (key: string) => {
    if (!state.files.has(key)) throw Object.assign(new Error(), { code: "ENOENT" });
    return state.files.get(key);
  },
  writeFile: async (key: string, text: string) => state.files.set(key, text),
  rename: async (from: string, to: string) => {
    state.files.set(to, state.files.get(from)!);
    state.files.delete(from);
  }
} }));
vi.mock("./preview", () => ({
  engineeringLive: () => false,
  previewEnabled: () => state.enabled,
  previewDir: "preview",
  plan: () => ({
    groups: [{ rows: [] }, { rows: [{ id: "unassigned", owner: "待确认" }, { id: "kr", owner: "Sample One" }] }],
    entries: { "kr@2": { score: 60, note: "交付 2 台", flag: false } }
  }),
  q4Plan: () => ({
    groups: [{ rows: [{ id: "example-a", owner: "Sample Two" }, { id: "example-b", owner: "Sample One" }, { id: "example-c", owner: "Sample Three" }] }],
    changes: { "example-c": { kind: "移交" } },
    entries: {
      "example-a@10": { score: 100, note: "10 月", flag: false },
      "example-a@11": { score: 95, note: "11 月", flag: false }
    }
  })
}));
vi.mock("next/headers", () => ({ cookies: async () => ({
  get: (name: string) => ({ value: name === "okr-q4-person" ? state.q4Cookie : state.cookie })
}) }));
vi.mock("../admin/page-access", () => ({
  getPageAccess: vi.fn(async () => ({
    access: state.signedIn ? {} : null, adminConfig: { periods: [{ id: "2027-q1", status: state.stage }] }
  }))
}));

const next = { score: 83.5, note: "首批交付", flag: true };
const request = (fields = {}, host = "127.0.0.1:3000") => PUT(new Request("http://" + host + "/api/engineering/month", {
  method: "PUT",
  headers: { host, origin: "http://" + host },
  body: JSON.stringify({ period: "2027-q1", month: 3, id: "kr", entry: next, previous: null, ...fields })
}));

describe("isolated monthly preview", () => {
  beforeEach(() => {
    state.files.clear();
    state.enabled = true;
    state.stage = "active";
    state.cookie = "Sample%20One";
    state.q4Cookie = undefined;
    state.signedIn = true;
  });

  const december = { period: "2026-q4", month: 12, id: "example-a" };

  it("blocks an SA handoff even for the original owner and ignores stale local values without writing", async () => {
    state.q4Cookie = "Sample%20Three";
    const file = path.join("preview", "q4-december.json");
    const stale = JSON.stringify({ "example-c@12": next });
    state.files.set(file, stale);
    expect((await request({ ...december, id: "example-c", previous: next })).status).toBe(422);
    expect((await readQ4Months())["example-c@12"]).toBeUndefined();
    expect(state.files.get(file)).toBe(stale);
  });

  it("refreshes current entries per quarter only for an authorized local preview", async () => {
    const get = (id: string, host = "localhost") => GET(new Request("http://" + host + "/api/engineering/month?period=" + id, { headers: {host} }));
    expect((await get("2027-q1", "example.invalid")).status).toBe(404);
    expect((await get("2026-q3")).status).toBe(422);
    state.signedIn = false;
    expect((await get("2026-q4")).status).toBe(401);
    state.signedIn = true;
    await request(december);
    const response = await get("2026-q4");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.json()).entries["example-a@12"]).toEqual(next);
    expect((await (await get("2027-q1")).json()).entries).toEqual(await readMonths());
  });

  it("merges December updates with read-only monthly reports and keeps Q1 storage separate", async () => {
    expect((await request()).status).toBe(200);
    const q1 = await readMonths();
    const reports = await readQ4Months();
    expect(Object.keys(reports).sort()).toEqual(["example-a@10", "example-a@11"]);
    const entry = { ...next, score: 0 };
    const result = await request({ ...december, entry });
    expect(result.status).toBe(200);
    expect(getPageAccess).toHaveBeenLastCalledWith();
    expect((await result.json()).entries).toEqual({ ...reports, "example-a@12": entry });
    expect(JSON.parse(state.files.get(path.join("preview", "q4-december.json"))!)).toEqual({ "example-a@12": entry });
    expect(await readMonths()).toEqual(q1);
  });

  it("only accepts December updates for the locally selected Q4 owner", async () => {
    for (const month of [1, 10, 11, 13]) expect((await request({ ...december, month })).status).toBe(422);
    expect((await request({ ...december, simulated: true })).status).toBe(422);
    expect((await request({ ...december, entry: { ...next, score: null } })).status).toBe(422);
    expect((await request({ ...december, id: "kr" })).status).toBe(404);
    state.signedIn = false;
    expect((await request(december)).status).toBe(401);
    state.signedIn = true;
    state.q4Cookie = "Sample%20One";
    expect((await request({ ...december, owner: "Sample Two" })).status).toBe(403);
    expect(state.files.size).toBe(0);
    const other = { ...december, id: "example-b" };
    expect((await request(other)).status).toBe(200);
    expect((await request(other)).status).toBe(409);
    expect((await request({ ...other, previous: next, entry: { ...next, score: 95 } })).status).toBe(200);
    expect((await readQ4Months())["example-b@12"].score).toBe(95);
  });

  it("keeps seed data separate, accepts 0%, and never lets a backfill replace the latest month", async () => {
    state.cookie = "";
    const reply = await request();
    expect(reply.status).toBe(200);
    expect((await reply.json()).entries["kr@3"]).toEqual(next);
    await saveMonth("Sample One", "kr", 1, { ...next, score: 0 }, null);
    const entries = await readMonths();
    expect(entries["kr@1"].score).toBe(0);
    expect(entries["kr@2"].score).toBe(60);
    expect(currentEntry(entries, "kr")).toEqual(next);
    expect(state.files.size).toBe(1);
    expect([...state.files.values()][0]).not.toContain("kr@2");
  });

  it("detects conflicting edits, then allows a retry based on the latest value", async () => {
    const results = await Promise.all([request(), request()]);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    expect((await request({ entry: { ...next, score: 100 }, previous: next })).status).toBe(200);
    expect((await readMonths())["kr@3"].score).toBe(100);
  });

  it("checks the preview cookie rather than a claimed owner and denies unassigned KRs", async () => {
    state.cookie = "Sample Four";
    expect((await request({ person: "Sample One" })).status).toBe(403);
    state.cookie = encodeURIComponent("待确认");
    expect((await request({ id: "unassigned" })).status).toBe(403);
    expect(state.files.size).toBe(0);
  });

  it("rejects invalid submissions before writing", async () => {
    for (const bad of [{ score: 101 }, { score: -1 }, { score: 0.01 }, { note: "  " }, { note: "a".repeat(201) }, { flag: "false" }]) {
      expect((await request({ entry: { ...next, ...bad } })).status).toBe(422);
    }
    expect((await request({ period: "2026-q3" })).status).toBe(422);
    expect((await request({ month: 4 })).status).toBe(422);
    expect((await request({ month: 2 })).status).toBe(409);
    expect(state.files.size).toBe(0);
  });

  it("only accepts explicit Q1 simulations while planning and never modifies Master snapshots", async () => {
    state.stage = "setting";
    expect((await request()).status).toBe(403);
    expect((await request({ simulated: true, period: "2026-q4" })).status).toBe(422);
    expect(state.files.size).toBe(0);
    expect((await request({ simulated: true })).status).toBe(200);
    state.stage = "locked";
    expect((await request({ simulated: true })).status).toBe(403);
  });

  it("only accepts an enabled, local preview in an open progress period", async () => {
    expect((await request({}, "example.invalid")).status).toBe(404);
    state.enabled = false;
    expect((await request()).status).toBe(404);
    state.enabled = true;
    state.stage = "locked";
    expect((await request()).status).toBe(403);
    expect(state.files.size).toBe(0);
  });
});
