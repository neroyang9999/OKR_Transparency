import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { plainReason } from "../../local/messages.mjs";
import { POST as workspace } from "../app/api/workspace/route";
import { POST as periods } from "../app/api/periods/route";

const mock = vi.hoisted(() => ({
  log: vi.fn(async (entry: { event: string; level: string; message: string; details?: Record<string, unknown> }) => { void entry; }),
  execute: vi.fn(),
  reader: { email: "member@example.org", viewer: false } as { email: string; viewer: boolean } | null
}));
vi.mock("./app-log", () => ({ writeAppLog: mock.log }));
vi.mock("@lab/store.mjs", () => ({ execute: mock.execute }));
vi.mock("./local-runtime", () => ({ localRuntime: () => false }));
vi.mock("./quarter-access", () => ({
  workspaceEnabled: () => true,
  isSameSitePost: () => true,
  workspaceReader: async () => mock.reader,
  registeredAccount: async () => ({ role: "super_admin", email: "admin@example.org", displayName: "Admin" })
}));
vi.mock("./admin/config", () => ({ readAdminConfig: async () => ({ periods: [] }), writeAdminConfig: vi.fn() }));
vi.mock("./admin/permissions", () => ({ canManageAdmin: () => true, resolveRequestAccess: vi.fn() }));

const request = (body: unknown) =>
  new NextRequest("https://review.example.org/api", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
const refusal = (message: string, code?: string) => Object.assign(Error(message), { name: "WorkflowError", code });
const logged = () => mock.log.mock.calls.map(([entry]) => entry);

beforeEach(() => {
  mock.log.mockReset().mockResolvedValue(undefined);
  mock.execute.mockReset();
  mock.reader = { email: "member@example.org", viewer: false };
});

describe("the reason in the log", () => {
  it("leaves out the names and titles a message carries", () => {
    expect(plainReason("该月份还没开始，请选择已开始的月份")).toBe("该月份还没开始，请选择已开始的月份");
    expect(plainReason("AP OPS 在 2027 Q1 有未发布的计划草稿（Ann Lee 最后编辑），请先发布或放弃，再撤销团队"))
      .toBe("… has an unpublished plan for … (last edited by …). Publish or discard it first.");
    expect(plainReason("本组已有相同的结果和验收标准，请使用已有 KR：降低误检率")).not.toContain("降低误检率");
    expect(plainReason("Ann Lee 的新情况")).toBe("unlisted reason");
  });
});

describe("saving in the workspace", () => {
  it("logs why a save was refused and answers as before", async () => {
    mock.execute.mockRejectedValue(refusal("草稿已在其他窗口或由他人更新，请核对。", "draft-conflict"));
    const response = await workspace(request({ type: "draft", period: "2027-q1", body: { text: "secret plan" } }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "草稿已在其他窗口或由他人更新，请核对。", code: "draft-conflict" });
    expect(logged()).toEqual([expect.objectContaining({
      event: "workspace.refused", level: "warn", message: "草稿已在其他窗口或由他人更新，请核对。",
      details: { type: "draft", period: "2027-q1", code: "draft-conflict", count: 1 }
    })]);
    expect(JSON.stringify(logged())).not.toMatch(/secret plan|example\.org/);
  });

  it("logs monthly results that were refused within an accepted request", async () => {
    mock.execute.mockResolvedValue({ result: { ok: ["a"], errors: { b: "请核对实际值和百分比", c: "请核对实际值和百分比" } }, saved: true });
    expect((await workspace(request({ type: "report", period: "2027-q1" }))).status).toBe(200);
    expect(logged()).toEqual([expect.objectContaining({ event: "workspace.refused", message: "请核对实际值和百分比", details: expect.objectContaining({ count: 2 }) })]);
  });

  it("logs an account without access, and nothing for a save that went well", async () => {
    mock.execute.mockResolvedValue({ result: { ok: ["a"], errors: {} }, saved: true });
    await workspace(request({ type: "report", period: "2027-q1" }));
    expect(logged()).toEqual([]);
    mock.reader = null;
    expect((await workspace(request({ type: "load" }))).status).toBe(403);
    expect(logged()).toEqual([expect.objectContaining({ event: "workspace.refused", message: "当前账号没有使用权限" })]);
  });

  it("does not count a page that is only left open, nor what a browser makes up", async () => {
    mock.reader = null;
    expect((await workspace(request({ type: "poll" }))).status).toBe(403);
    expect(logged()).toEqual([]);
    await workspace(request({ type: "ann.lee@example.org", period: "a plan about something" }));
    expect(logged()).toEqual([expect.objectContaining({ details: { type: undefined, period: undefined, code: undefined, count: 1 } })]);
  });

  it("still answers when the log cannot be written", async () => {
    mock.log.mockRejectedValue(Error("disk full"));
    mock.execute.mockRejectedValue(refusal("事项已解决"));
    expect((await workspace(request({ type: "follow" }))).status).toBe(409);
  });
});

describe("creating and starting quarters", () => {
  it("reports a failure of the service as one, so that it raises an alert", async () => {
    mock.execute.mockRejectedValue(Error("Firestore commit failed: 503"));
    const response = await periods(request({ period: "2027-q1", to: "active", rev: 1 }));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "保存失败，请重试" });
    expect(logged()).toEqual([expect.objectContaining({ event: "workspace.failed", level: "error", details: { type: "phase", period: "2027-q1" } })]);
  });

  it("keeps refusing what is not allowed", async () => {
    mock.execute.mockRejectedValue(refusal("请先发布工程总表"));
    expect((await periods(request({ period: "2027-q1", to: "active", rev: 1 }))).status).toBe(409);
    expect(logged()).toEqual([expect.objectContaining({ event: "workspace.refused", message: "请先发布工程总表" })]);
    expect((await periods(request("not json"))).status).toBe(400);
    mock.log.mockClear();
    mock.execute.mockRejectedValue(Object.assign(Error("配置已被其他管理员更新，请刷新后重试"), { name: "AdminConfigConflictError" }));
    expect((await periods(request({ period: "2027-q1", to: "active", rev: 1 }))).status).toBe(409);
    expect(logged()).toEqual([expect.objectContaining({ message: "配置已被其他管理员更新，请刷新后重试", details: expect.objectContaining({ code: "stale" }) })]);
  });
});
