import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  db: {} as Record<string, unknown>,
  docs: new Map<string, Record<string, string>>(),
  asked: [] as string[],
  requests: [] as string[][],
  down: false,
  storeDown: false
}));
vi.mock("../../local/store.mjs", () => ({ readQuarter: async () => mock.db }));
vi.mock("./storage/firestore", () => ({
  readFirestoreDocument: async (path: string) => mock.docs.get(path) ?? null,
  mergeFirestoreFields: async (path: string, fields: Record<string, string>) => {
    if (mock.storeDown) throw new Error("unavailable");
    mock.docs.set(path, { ...mock.docs.get(path), ...fields });
  }
}));
vi.mock("./okr/translation", () => ({
  // Like the real one: everything given to one translator is one request, answered or lost as a whole.
  createGoogleCloudTranslator: () => {
    const request: string[] = [];
    mock.requests.push(request);
    return {
      warnings: [],
      translate: async (text: string, lang: string) => {
        request.push(text);
        mock.asked.push(text);
        await new Promise((resolve) => setTimeout(resolve));
        return mock.down || request.some((item) => item.includes("拒绝")) ? "" : `[${lang}] ${text}`;
      }
    };
  }
}));

const change = (more: object) => ({ id: "1-1", title: "降低误检率", criterion: "误检率 ≤ 2%", group: "稳定交付", ...more });
const quarter = (more: object = {}) => ({ period: "2027-q1", events: [{ label: "发布计划", changes: [change({})] }], reports: [], ...more });
const translate = async (lang: string, options?: { stored: boolean }) => {
  // Each test starts like a new server instance.
  const { translateQuarter } = await import("../../local/translations.mjs");
  return translateQuarter("2027-q1", lang, options);
};

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  Object.assign(mock, { db: quarter(), docs: new Map(), asked: [], requests: [], down: false, storeDown: false });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("quarter content in the other language", () => {
  it("translates a text once and keeps it for everyone", async () => {
    const first = await translate("en");
    expect(first).toEqual({ pending: 0, texts: {
      "发布计划": "[en] 发布计划", "降低误检率": "[en] 降低误检率", "误检率 ≤ 2%": "[en] 误检率 ≤ 2%", "稳定交付": "[en] 稳定交付"
    } });
    vi.resetModules();
    expect(await translate("en")).toEqual(first);
    expect(mock.asked).toHaveLength(4);
  });

  it("can answer at once with what is stored", async () => {
    await translate("en");
    mock.db = quarter({ reports: [{ actual: "刚提交的进展" }] });
    const quick = await translate("en", { stored: true });
    expect(Object.keys(quick.texts)).toHaveLength(4);
    expect(quick.pending).toBe(1);
    expect(mock.asked).toHaveLength(4);
    expect((await translate("en")).texts).toHaveProperty("刚提交的进展");
  });

  it("works in both directions and leaves codes and numbers alone", async () => {
    mock.db = quarter({ reports: [{ actual: "Two sites are live", risk: "P0", decision: "12%" }] });
    expect((await translate("zh")).texts).toEqual({ "Two sites are live": "[zh] Two sites are live" });
    expect((await translate("en")).texts).not.toHaveProperty("Two sites are live");
  });

  it("prefers the reviewed English of the imported plan", async () => {
    mock.db = quarter({ importedMaster: { changes: [], translations: { "降低误检率": "Cut false positives" } } });
    expect((await translate("en")).texts["降低误检率"]).toBe("Cut false positives");
    expect(mock.asked).not.toContain("降低误检率");
  });

  it("covers progress, issues and reasons", async () => {
    mock.db = {
      period: "2027-q1",
      events: [
        { label: "", changes: [change({ reason: "范围取消", timeline: [["1/15", "完成验证", "验证"]] })] },
        { label: "", follow: { add: [{ id: "i1", text: "等待客户确认" }], accepted: { acceptNote: "客户已签收" } } }
      ],
      reports: [{ actual: "已完成一半", risk: "人手不足", decision: "是否延期" }]
    };
    expect(Object.keys((await translate("en")).texts)).toEqual(expect.arrayContaining(
      ["范围取消", "完成验证", "验证", "等待客户确认", "客户已签收", "已完成一半", "人手不足", "是否延期"]));
  });

  it("answers with what it has during an outage and does not keep asking", async () => {
    mock.docs.set("quarterTranslations/2027-q1", {});
    mock.down = true;
    expect(await translate("en")).toEqual({ texts: {}, pending: 4, failed: true });
    expect(await translate("en")).toEqual({ texts: {}, pending: 4, failed: true });
    expect(mock.asked).toHaveLength(4);
    mock.down = false;
    vi.setSystemTime(Date.now() + 61_000);
    expect((await translate("en")).pending).toBe(0);
  });

  it("still answers when the result cannot be stored", async () => {
    mock.storeDown = true;
    expect(Object.keys((await translate("en")).texts)).toHaveLength(4);
    await translate("en");
    expect(mock.asked).toHaveLength(4);
  });

  const finish = async () => {
    let last = await translate("en");
    for (let i = 0; i < 40 && last.pending; i++) last = await translate("en");
    return last;
  };

  it("splits a large quarter over small requests", async () => {
    mock.db = quarter({ reports: Array.from({ length: 30 }, (_, i) => ({ actual: i + "进展".repeat(700) })) });
    expect((await translate("en")).pending).toBeGreaterThan(0);
    const last = await finish();
    expect(last.pending).toBe(0);
    expect(Object.keys(last.texts)).toHaveLength(34);
    expect(new Set(mock.asked).size).toBe(mock.asked.length);
    expect(Math.max(...mock.requests.map((request) => request.join("").length))).toBeLessThanOrEqual(5000);
  });

  it("does not let one refused text hold up the others", async () => {
    mock.db = quarter({ reports: Array.from({ length: 60 }, (_, i) => ({ actual: (i === 3 ? "拒绝" : "进展") + i + "说明".repeat(100) })) });
    const last = await finish();
    expect(last.pending).toBe(0);
    expect(Object.keys(last.texts)).toHaveLength(63);
    // It rests for a while instead of being sent again with every visit.
    const asked = mock.asked.length;
    await translate("en");
    expect(mock.asked).toHaveLength(asked);
  });
});
