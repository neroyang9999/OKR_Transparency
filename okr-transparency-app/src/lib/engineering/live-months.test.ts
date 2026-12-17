import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PUT } from "../../app/api/engineering/month/route";
import type { Q4Plan } from "../../app/engineering/model";
import type { AdminConfig, AdminUser } from "../admin/config";
import type { UserAccess } from "../admin/permissions";
import { FirestorePreconditionError, readFirestoreDocumentWithMetadata, writeFirestoreDocument } from "../storage/firestore";
import { liveOwner } from "./live-months";

const translate = vi.hoisted(() => vi.fn<(text: string, target: "zh" | "en") => Promise<string>>());
vi.mock("../okr/translation", () => ({ createGoogleCloudTranslator: () => ({ translate, warnings: [] }) }));
vi.mock("../storage/firestore", async original => ({
  ...await original<typeof import("../storage/firestore")>(),
  readFirestoreDocumentWithMetadata: vi.fn(), writeFirestoreDocument: vi.fn()
}));
vi.mock("./preview", () => ({
  engineeringLive: () => true, previewEnabled: () => false, previewDir: "preview", q4Plan: () => data
}));
vi.mock("../admin/page-access", () => ({ getPageAccess: async () => session }));
vi.mock("next/headers", () => ({ cookies: () => { throw new Error("No preview cookies in production"); } }));

const entry = { score: 71.5, note: "进展说明", flag: false };
const localized = { ...entry, noteLocalized: {
  zh: entry.note, en: "Progress update", zhOrigin: "manual", enOrigin: "machine", detectedLanguage: "zh"
} };
const past = { score: 0, note: "上月", flag: true };
const row = { title: "", short: "", goal: "", original: "", owner: "Sample One" };
const data: Q4Plan = {
  groups: [{ id: "group", cn: "", en: "", rows: [
    { ...row, id: "a" }, { ...row, id: "b", owner: "SampleTwo" }, { ...row, id: "c" }
  ] }],
  changes: { c: { kind: "移交", note: "" } },
  entries: { "a@10": past, "a@11": past }, references: {}, reports: {}, actuals: {}
};
const account: AdminUser = { email: "owner@example.com", displayName: "示例甲", role: "super_admin",
  enabled: true, teams: [], ownerAliases: [" sample ONE "] };
const access: UserAccess = { ...account, source: "iap" };
const session = { access: null as UserAccess | null, adminConfig: {} as AdminConfig };
const read = vi.mocked(readFirestoreDocumentWithMetadata);
const write = vi.mocked(writeFirestoreDocument);
const url = "https://example.com/api/engineering/month";
const get = (period = "2026-q4") => GET(new Request(url + "?period=" + period));
const put = (fields = {}) => PUT(new Request(url, {
  method: "PUT", headers: { cookie: "okr-q4-person=SampleTwo" },
  body: JSON.stringify({ period: "2026-q4", month: 12, id: "a", entry, previous: null, simulated: false, ...fields })
}));

describe("live Engineering monthly reports", () => {
  beforeEach(() => {
    read.mockReset().mockResolvedValue(null);
    write.mockReset();
    translate.mockReset().mockResolvedValue(localized.noteLocalized.en);
    session.access = access;
    session.adminConfig = { periods: [{ id: "2026-q4", status: "active" }], users: [account] } as AdminConfig;
  });

  it("requires a signed-in person and only reads Q4", async () => {
    for (const user of [null, { ...access, source: "admin-token" as const }]) {
      session.access = user;
      expect((await get()).status).toBe(401);
      expect((await put()).status).toBe(401);
    }
    session.access = access;
    expect((await get("2027-q1")).status).toBe(422);
    expect(translate).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it("shows the original reports without a Q4 period or December document and refuses writes", async () => {
    session.adminConfig.periods[0].id = "2026-q3";
    expect(liveOwner(access, session.adminConfig, data)).toBe("");
    const response = await get();
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ entries: data.entries });
    expect((await put()).status).toBe(403);
    expect(write).not.toHaveBeenCalled();
  });

  it("limits changes visible to any signed-in reader to current, non-transferred December rows", async () => {
    session.adminConfig.users = [];
    read.mockResolvedValue({ value: { entries: { "b@12": entry, "a@10": entry, "c@12": entry, "x@12": entry } }, updateTime: "v1" });
    expect(await (await get()).json()).toEqual({ entries: { ...data.entries, "b@12": entry } });
    expect((await put()).status).toBe(403);
    expect(write).not.toHaveBeenCalled();
  });

  it("requires a unique configured full name or alias in both directions, even for admins", async () => {
    const other = { ...account, email: "other@example.com" };
    for (const users of [
      [{ ...account, enabled: false }], [{ ...account, ownerAliases: ["Sample"] }],
      [account, other], [account, { ...other, enabled: false }],
      [{ ...account, ownerAliases: ["Sample One", "SampleTwo"] }]
    ]) {
      session.adminConfig.users = users;
      expect((await put()).status).toBe(403);
    }
    session.adminConfig.users = [{ ...account, displayName: "Sample One", ownerAliases: [] }];
    expect(liveOwner(access, session.adminConfig, data)).toBe("Sample One");
    expect((await put({ id: "b", person: "SampleTwo", owner: "SampleTwo" })).status).toBe(403);
    session.adminConfig.periods[0].status = "locked";
    expect((await put()).status).toBe(403);
    expect(translate).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it("rejects simulations, handoffs, invalid periods and invalid submissions before writing", async () => {
    for (const bad of [
      { period: "2027-q1" }, { simulated: true }, { month: 10 }, { month: 11 }, { id: "c" },
      { previous: undefined }, { entry: { ...entry, score: 101 } }, { entry: { ...entry, note: " " } }
    ]) expect((await put(bad)).status).toBe(422);
    expect(translate).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it("translates the trimmed Chinese note on the server and discards client translations", async () => {
    const response = await put({ entry: { ...entry, note: " 进展说明 ", owner: "SampleTwo",
      noteLocalized: { zh: entry.note, en: "Forged", enOrigin: "manual" } } });
    expect(translate).toHaveBeenCalledExactlyOnceWith(entry.note, "en");
    expect(await response.json()).toEqual({ entries: { ...data.entries, "a@12": localized } });
    expect(read).toHaveBeenCalledWith("engineeringMonths/2026-q4");
    expect(write).toHaveBeenCalledExactlyOnceWith("engineeringMonths/2026-q4", { entries: { "a@12": localized } }, { exists: false });
  });

  it("reuses the stored translation for a score or discussion change, even with a forged previous translation", async () => {
    read.mockResolvedValue({ value: { entries: { "a@12": localized } }, updateTime: "v1" });
    const previous = { ...entry, noteLocalized: { zh: entry.note, en: "Forged" } };
    const response = await put({ previous, entry: { ...previous, score: 80, flag: true } });
    expect(translate).not.toHaveBeenCalled();
    expect((await response.json()).entries["a@12"]).toEqual({ ...localized, score: 80, flag: true });
  });

  it("translates an English edit back to Chinese even when the new note matches the old translation", async () => {
    read.mockResolvedValue({ value: { entries: { "a@12": localized } }, updateTime: "v1" });
    translate.mockResolvedValueOnce("进度更新");
    const note = localized.noteLocalized.en;
    const response = await put({ previous: localized, entry: { ...localized, note } });
    expect(translate).toHaveBeenCalledExactlyOnceWith(note, "zh");
    expect((await response.json()).entries["a@12"]).toEqual({ ...entry, note, noteLocalized: {
      en: note, zh: "进度更新", enOrigin: "manual", zhOrigin: "machine", detectedLanguage: "en"
    } });
  });

  it("saves only the original on failure, drops stale translations and retries on the next submission", async () => {
    read.mockResolvedValue({ value: { entries: { "a@12": localized } }, updateTime: "v1" });
    translate.mockRejectedValueOnce(new Error("Unavailable")).mockResolvedValueOnce("").mockResolvedValueOnce("Verified");
    const changed = { ...entry, note: "已验证" };
    const response = await put({ previous: localized, entry: changed });
    expect((await response.json()).entries["a@12"]).toEqual(changed);
    expect(write).toHaveBeenCalledExactlyOnceWith("engineeringMonths/2026-q4",
      { entries: { "a@12": changed } }, { updateTime: "v1" });
    read.mockResolvedValue({ value: { entries: { "a@12": changed } }, updateTime: "v2" });
    expect((await (await get()).json()).entries["a@12"]).toEqual(changed);
    expect(translate).toHaveBeenCalledTimes(1);
    const retry = { previous: changed, entry: changed };
    expect((await (await put(retry)).json()).entries["a@12"]).toEqual(changed);
    expect((await (await put(retry)).json()).entries["a@12"].noteLocalized).toMatchObject({ zh: "已验证", en: "Verified" });
    expect(translate).toHaveBeenCalledTimes(3);
  });

  it("checks the previous value and the Firestore version and preserves other owners' data", async () => {
    session.adminConfig.periods[0].status = "closing";
    const value = { entries: { "a@12": past, "b@12": past } };
    read.mockResolvedValue({ value, updateTime: "v1" });
    expect((await put()).status).toBe(409);
    expect(translate).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect((await put({ previous: past })).status).toBe(200);
    expect(write).toHaveBeenCalledExactlyOnceWith("engineeringMonths/2026-q4",
      { entries: { "a@12": localized, "b@12": past } }, { updateTime: "v1" });
    write.mockRejectedValueOnce(new FirestorePreconditionError());
    expect((await put({ previous: past })).status).toBe(409);
    read.mockResolvedValue({ value, updateTime: "" });
    expect((await put({ previous: past })).status).toBe(500);
    expect(write).toHaveBeenCalledTimes(2);
  });
});
