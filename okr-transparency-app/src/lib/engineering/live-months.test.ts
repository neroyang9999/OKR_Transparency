import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PUT } from "../../app/api/engineering/month/route";
import type { Q4Plan } from "../../app/engineering/model";
import type { AdminConfig, AdminUser } from "../admin/config";
import type { UserAccess } from "../admin/permissions";
import { commitFirestoreDocuments, FirestorePreconditionError, readFirestoreDocumentWithMetadata } from "../storage/firestore";
import type { DecemberGrants } from "./december-grants";
import { decemberAccess, decemberDue, liveOwner } from "./live-months";

const translate = vi.hoisted(() => vi.fn<(text: string, target: "zh" | "en") => Promise<string>>());
vi.mock("../okr/translation", () => ({ createGoogleCloudTranslator: () => ({ translate, warnings: [] }) }));
vi.mock("../storage/firestore", async original => ({
  ...await original<typeof import("../storage/firestore")>(),
  readFirestoreDocumentWithMetadata: vi.fn(), commitFirestoreDocuments: vi.fn()
}));
const roster = vi.hoisted(() => ({ grants: null as DecemberGrants | null }));
vi.mock("./december-grants", async original => ({
  ...await original<typeof import("./december-grants")>(), decemberGrants: () => roster.grants
}));
vi.mock("./preview", () => ({
  engineeringLive: () => true, previewEnabled: () => false, previewDir: "preview", q4Plan: () => data
}));
vi.mock("../admin/page-access", () => ({ getPageAccess: async () => session }));
vi.mock("next/headers", () => ({ cookies: () => { throw new Error("No preview cookies in production"); } }));

const entry = { score: 71.5, note: "进展说明", flag: false };
const localized = { ...entry, noteLocalized: {
  zh: entry.note, en: "Progress update", zhOrigin: "manual" as const, enOrigin: "machine" as const, detectedLanguage: "zh" as const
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
const account: AdminUser = { email: "owner@example.com", displayName: "示例甲", role: "user",
  enabled: true, teams: [], ownerAliases: [" sample ONE "] };
const access: UserAccess = { ...account, source: "iap" };
const session = { access: null as UserAccess | null, adminConfig: {} as AdminConfig };
const read = vi.mocked(readFirestoreDocumentWithMetadata);
const write = vi.mocked(commitFirestoreDocuments);
const saved = (entries: Q4Plan["entries"], currentDocument: object) =>
  [{ path: "engineeringMonths/2026-q4", value: { entries }, currentDocument }];
const url = "https://example.com/api/engineering/month";
const get = (period = "2026-q4") => GET(new Request(url + "?period=" + period));
const put = (fields = {}) => PUT(new Request(url, {
  method: "PUT", headers: { cookie: "okr-q4-person=SampleTwo" },
  body: JSON.stringify({ period: "2026-q4", month: 12, id: "a", entry, previous: null, simulated: false, ...fields })
}));

describe("live Engineering monthly reports", () => {
  beforeEach(() => {
    read.mockReset().mockResolvedValue(null);
    write.mockReset().mockResolvedValue([]);
    roster.grants = null;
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

  it("requires a unique configured full name or alias in both directions", async () => {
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
    expect(write).toHaveBeenCalledExactlyOnceWith(saved({ "a@12": localized }, { exists: false }));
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
    expect(write).toHaveBeenCalledExactlyOnceWith(saved({ "a@12": changed }, { updateTime: "v1" }));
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
    expect(write).toHaveBeenCalledExactlyOnceWith(saved({ "a@12": localized, "b@12": past }, { updateTime: "v1" }));
    read.mockResolvedValue({ value, updateTime: "" });
    expect((await put({ previous: past })).status).toBe(500);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("saves over a colleague's change to another KR without translating again", async () => {
    read.mockResolvedValueOnce({ value: { entries: { "a@12": past } }, updateTime: "v1" })
      .mockResolvedValueOnce({ value: { entries: { "a@12": past, "b@12": entry } }, updateTime: "v2" });
    write.mockRejectedValueOnce(new FirestorePreconditionError());
    const response = await put({ previous: past });
    expect(response.status).toBe(200);
    expect((await response.json()).entries).toMatchObject({ "a@12": localized, "b@12": entry });
    expect(write.mock.calls.map(([updates]) => updates)).toEqual([
      saved({ "a@12": localized }, { updateTime: "v1" }),
      saved({ "a@12": localized, "b@12": entry }, { updateTime: "v2" })
    ]);
    expect(translate).toHaveBeenCalledTimes(1);
  });

  it("reports a conflict only when the same KR changed, and gives up after three retries", async () => {
    read.mockResolvedValueOnce(null).mockResolvedValueOnce({ value: { entries: { "a@12": past } }, updateTime: "v2" });
    write.mockRejectedValue(new FirestorePreconditionError());
    expect((await put()).status).toBe(409);
    expect(write).toHaveBeenCalledTimes(1);
    write.mockClear();
    translate.mockClear();
    expect((await put()).status).toBe(503);
    expect(write).toHaveBeenCalledTimes(4);
    expect(translate).toHaveBeenCalledTimes(1);
  });
});

describe("December entries filed by an administrator", () => {
  const admin: AdminUser = { ...account, email: "admin@example.com", displayName: "Sample Admin", role: "super_admin", ownerAliases: [] };
  const adminAccess: UserAccess = { ...admin, source: "iap" };
  const roster12: DecemberGrants = { period: "2026-q4", month: 12, grants: [{ account: "someone-else", ids: ["a"] }] };

  beforeEach(() => {
    read.mockReset().mockResolvedValue(null);
    write.mockReset().mockResolvedValue([]);
    translate.mockReset().mockResolvedValue(localized.noteLocalized.en);
    roster.grants = roster12;
    session.access = adminAccess;
    session.adminConfig = { periods: [{ id: "2026-q4", status: "active" }], users: [account, admin] } as AdminConfig;
  });

  it("files any KR for its owner without a grant and records who filed it", async () => {
    for (const id of ["a", "b"]) {
      const response = await put({ id, entry: { ...entry, by: "Forged" } });
      expect(response.status).toBe(200);
      expect((await response.json()).entries[id + "@12"]).toEqual({ ...localized, by: "Sample Admin" });
    }
    session.adminConfig.periods = [];
    expect((await put({ id: "b" })).status).toBe(200);
    expect((await put({ id: "c" })).status).toBe(422);
    expect((await put({ id: "missing" })).status).toBe(404);
  });

  it("lets the owner correct a filed entry and then drops the filer's name", async () => {
    const filed = { ...localized, by: "Sample Admin" };
    read.mockResolvedValue({ value: { entries: { "a@12": filed } }, updateTime: "v1" });
    session.access = access;
    roster.grants = null;
    const response = await put({ previous: filed, entry: { ...filed, score: 80 } });
    expect((await response.json()).entries["a@12"]).toEqual({ ...localized, score: 80 });
  });

  it("does not mark an administrator's own KR", async () => {
    session.adminConfig.users = [{ ...admin, ownerAliases: ["SampleTwo"] }];
    expect((await (await put({ id: "b" })).json()).entries["b@12"]).toEqual(localized);
    expect(decemberAccess(adminAccess, session.adminConfig, data)).toEqual({ person: "SampleTwo", all: true });
  });

  it("refuses everyone once the quarter is locked", async () => {
    session.adminConfig.periods[0].status = "closing";
    expect((await put()).status).toBe(200);
    write.mockClear();
    for (const status of ["locked", "setting", "planned"] as const) {
      session.adminConfig.periods[0].status = status;
      expect((await put()).status).toBe(403);
      expect(await decemberDue(adminAccess, session.adminConfig, data)).toBeNull();
    }
    expect(write).not.toHaveBeenCalled();
  });

  it("needs a verified identity and an enabled administrator account", async () => {
    const none = { person: "", all: false };
    for (const source of ["google", "admin-token"] as const) {
      expect(decemberAccess({ ...adminAccess, source }, session.adminConfig, data)).toEqual(none);
    }
    for (const users of [[], [{ ...admin, enabled: false }], [{ ...admin, role: "team_leader" as const }], [admin, admin]]) {
      session.adminConfig.users = users;
      expect((await put()).status).toBe(403);
    }
    session.adminConfig.users = [account, admin];
    session.access = access;
    expect((await put({ id: "a" })).status).toBe(403);
    expect(write).not.toHaveBeenCalled();
  });

  it("lists what is left, separating an administrator's own KRs from everyone else's", async () => {
    const { adminConfig } = session;
    const ids = (due: Awaited<ReturnType<typeof decemberDue>>) => due && { mine: due.mine.map(kr => kr.id), others: due.others, failed: due.failed };
    expect(ids(await decemberDue(adminAccess, adminConfig, data))).toEqual({ mine: [], others: 2, failed: false });
    expect(await decemberDue(access, adminConfig, data)).toBeNull();
    roster.grants = null;
    expect(ids(await decemberDue(access, adminConfig, data))).toEqual({ mine: ["a"], others: 0, failed: false });
    read.mockResolvedValue({ value: { entries: { "a@12": entry } }, updateTime: "v1" });
    expect(ids(await decemberDue(access, adminConfig, data))).toEqual({ mine: [], others: 0, failed: false });
    expect(ids(await decemberDue(adminAccess, adminConfig, data))).toEqual({ mine: [], others: 1, failed: false });
    read.mockRejectedValue(new Error("Unavailable"));
    expect(ids(await decemberDue(access, adminConfig, data))).toEqual({ mine: [], others: 0, failed: true });
  });
});
