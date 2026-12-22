import { beforeEach, describe, expect, it, vi } from "vitest";
import { engineeringTargets } from "../engineering/team-targets";
vi.mock("../engineering/team-targets", async importOriginal => ({
  ...await importOriginal<typeof import("../engineering/team-targets")>(),
  engineeringTargets: vi.fn(async () => [])
}));
import { readAdminConfig } from "../admin/config";
import { authorizePublish, validateProgressPeriod } from "../admin/permissions";
import { teamQuarterConfig } from "../team-quarters";
import { writeAppLog } from "../app-log";
import { documentIdFromParts } from "../storage/document-ids";
import { commitFirestoreDocuments, readFirestoreDocument, readFirestoreDocumentWithMetadata, writeFirestoreDocument } from "../storage/firestore";
import { rollbackRevision, rollbackTeamVersion, publishDraft, readDraft, readStoredDraft, readPeriodRecords, updatePublishedRecordProgress, validatePeriodGraph, writeOwnerScopedDraft } from "./drafts";
import { reconcileDraftProgress, changeKrProgress, draftToRecords, recordsToDraft, filterDraftByOwner } from "./edit-types";
import { readSnapshotVersion, writeSnapshotVersion } from "./snapshot-versions";
import { readOkrSnapshotState, SnapshotConflictError, writeOkrSnapshot } from "./store";
import type { OkrRecord } from "./types";

// An in-memory Firestore that honours the two preconditions the period store
// relies on, so lock behaviour is exercised rather than stubbed.
const firestore = vi.hoisted(() => {
  class PreconditionError extends Error {}
  const docs = new Map<string, { value: unknown; updateTime: string }>();
  let clock = 0;
  return {
    docs,
    PreconditionError,
    put(path: string, value: unknown) {
      docs.set(path, { value, updateTime: `t${++clock}` });
    }
  };
});

vi.mock("../storage/mode", () => ({ isFirestoreStorageEnabled: () => true }));
vi.mock("../storage/firestore", () => ({
  FirestorePreconditionError: firestore.PreconditionError,
  commitFirestoreDocuments:vi.fn(),
  readFirestoreDocument: vi.fn(),
  readFirestoreDocumentWithMetadata: vi.fn(),
  writeFirestoreDocument: vi.fn(),
  listFirestoreCollection: vi.fn(async (collection: string, limit?: number) =>
    [...firestore.docs].filter(([path]) => path.startsWith(`${collection}/`)).slice(0, limit).map(([, doc]) => doc.value))
}));
vi.mock("../admin/config", () => ({ readAdminConfig: vi.fn() }));
vi.mock("../quarter-workspace", () => ({ getCalendar: async () => ({ periods: [
  { id: "2026-q3", source: "team", teamStatus: "active", hasBoard: true },
  { id: "2026-q4", source: "engineering", shortLabel: "2026 Q4" },
  { id: "2027-q1", source: "engineering", shortLabel: "2027 Q1" }
] }) }));
vi.mock("../app-log", () => ({ writeAppLog: vi.fn() }));
vi.mock("./snapshot-versions", () => ({ writeSnapshotVersion: vi.fn(), readSnapshotVersion: vi.fn() }));
vi.mock("./store", () => ({
  readOkrSnapshotState: vi.fn(),
  writeOkrSnapshot: vi.fn(),
  SnapshotConflictError: class SnapshotConflictError extends Error {}
}));

function configWithDefault(defaultPeriodId: string) {
  return {
    version: 2,
    revision: 1,
    defaultPeriodId,
    periods: ["2026-q4", "2026-q3", "2026-q2"].map((id) => ({
      id,
      label: id,
      labelEn: id,
      shortLabel: id,
      status: id === defaultPeriodId ? "active" : "planned"
    })),
    defaultTeam: "Software",
    teams: [
      { id: "software", name: "Software", aliases: [], owner: "Owner", parentTeam: "", color: "blue", enabled: true },
      { id: "hardware", name: "Hardware", aliases: [], owner: "Owner", parentTeam: "", color: "emerald", enabled: true }
    ],
    users: [],
    settings: { defaultLanguage: "zh", showEditLinks: true, allowProgressNotes: true, backupExportEnabled: true }
  };
}

function record(okr_id: string, parent_id: string, kr = "", team = "Software"): OkrRecord {
  return {
    okr_id,
    parent_id,
    level: "Team",
    team,
    objective: "Objective",
    kr,
    type: "Committed",
    owner: "Owner",
    baseline: "Baseline",
    target: "Target",
    actual: "",
    score: 0.4,
    confidence: "Green",
    dependencies: "",
    risks: "",
    decisions_needed: "",
    source_doc_url: "page-edit",
    last_update: new Date().toISOString().slice(0, 10)
  };
}

const periodPath = (periodId: string) => `okrPeriodSnapshots/${documentIdFromParts([periodId])}`;
const draftPath = (periodId: string, team: string) => `okrDrafts/${documentIdFromParts([periodId, team])}`;
const storedPeriod = (periodId: string) => firestore.docs.get(periodPath(periodId))?.value as { records: OkrRecord[] } | undefined;

const q3Records = [
  record("SW-O1", ""),
  record("SW-KR1", "SW-O1", "Ship the thing"),
  record("HW-O1", "", "", "Hardware"),
  record("HW-KR1", "HW-O1", "Build the board", "Hardware")
];

async function applyBatch(writes: Parameters<typeof commitFirestoreDocuments>[0]) {
  for (const {path,currentDocument} of writes) {
    const previous = firestore.docs.get(path);
    if (currentDocument?.exists === false && previous) throw new firestore.PreconditionError();
    if (currentDocument?.updateTime && currentDocument.updateTime !== previous?.updateTime) throw new firestore.PreconditionError();
  }
  writes.forEach(write => firestore.put(write.path,write.value));
  return [];
}
beforeEach(() => {
  vi.mocked(commitFirestoreDocuments).mockImplementation(applyBatch);
  vi.clearAllMocks();
  firestore.docs.clear();
  vi.mocked(readAdminConfig).mockResolvedValue(configWithDefault("2026-q3") as never);
  vi.mocked(readFirestoreDocumentWithMetadata).mockImplementation(async (path: string) => firestore.docs.get(path) as never ?? null);
  vi.mocked(readFirestoreDocument).mockImplementation(async (path: string) => firestore.docs.get(path)?.value as never ?? null);
  vi.mocked(writeFirestoreDocument).mockImplementation(async (path: string, value: Record<string, unknown>, options: { exists?: boolean; updateTime?: string } = {}) => {
    const existing = firestore.docs.get(path);
    if (options.exists === false && existing) throw new firestore.PreconditionError();
    if (options.updateTime && existing?.updateTime !== options.updateTime) throw new firestore.PreconditionError();
    firestore.put(path, value);
    return "" as never;
  });
  // `current` still holds Q3: nothing rewrites it when the default period moves.
  vi.mocked(readOkrSnapshotState).mockResolvedValue({
    snapshot: { version: 1, meta: {} as never, records: q3Records },
    revision: "rev-current"
  } as never);
  vi.mocked(writeOkrSnapshot).mockResolvedValue(undefined as never);
  vi.mocked(writeSnapshotVersion).mockResolvedValue({} as never);
  firestore.put(periodPath("2026-q3"), { periodId: "2026-q3", updatedAt: "2026-09-30T00:00:00.000Z", records: q3Records });
});

it("creates only the first saved team draft in a shared quarter and publishes into that quarter", async () => {
  const stored = await readAdminConfig();
  stored.periods = stored.periods.filter(p => p.id === "2026-q3");
  const id = "2027-q1";
  const config = await teamQuarterConfig(stored, id);
  const lead = { role: "team_leader" as const, teams: ["Hardware"], ownerAliases: ["Owner"],
    email: "lead@example.org", displayName: "Owner", source: "iap" as const };
  const scope = { objectiveScope: "team" as const, owner: "Owner", aliases: ["Owner"] };
  expect(authorizePublish(config, lead, "Hardware", id).ok).toBe(true);
  expect(authorizePublish(config, lead, "Software", id).ok).toBe(false);
  expect(authorizePublish(config, lead, "Hardware", "2026-q3").ok).toBe(false);
  expect(validateProgressPeriod(config, id).ok).toBe(false);
  expect(validateProgressPeriod(config, "2026-q4").ok).toBe(true);
  const before = new Map(firestore.docs);
  const draft = await readDraft("Hardware", id);
  expect(draft.objectives).toEqual([]);
  expect(firestore.docs).toEqual(before);
  draft.objectives = recordsToDraft([record("O1", "", "", "Hardware"), record("KR1", "O1", "New result", "Hardware")], "Hardware", id).objectives;
  draft.objectives[0].alignedToId = "ENG-2027-q1-O1";
  const saved = await writeOwnerScopedDraft(draft, scope);
  expect(firestore.docs.size).toBe(before.size + 1);
  expect(await readStoredDraft("Software", id, config)).toBeNull();
  expect(storedPeriod(id)).toBeUndefined();
  const targets = vi.mocked(engineeringTargets)
    .mockResolvedValueOnce([record("ENG-2026-q4-O1", "", "", "Engineering")])
    .mockResolvedValueOnce([record("ENG-2027-q1-O1", "", "", "Engineering")]);
  try {
    expect((await publishDraft("Hardware", id, scope.owner, scope, "Owner", saved.updatedAt)).errors.length).toBeGreaterThan(0);
    expect(storedPeriod(id)).toBeUndefined();
    expect((await publishDraft("Hardware", id, scope.owner, scope, "Owner", saved.updatedAt)).errors).toEqual([]);
    expect(targets).toHaveBeenCalledWith(id, false);
  } finally {
    targets.mockResolvedValue([]);
  }
  expect(storedPeriod(id)?.records[0].aligned_to_id).toBe("ENG-2027-q1-O1");
  expect(storedPeriod(id)?.records.map(row => row.okr_id)).toEqual(["O1", "KR1"]);
  expect(firestore.docs.get(periodPath("2026-q3"))).toEqual(before.get(periodPath("2026-q3")));
  expect(storedPeriod("2026-q4")).toBeUndefined();
});

it("validates cross-team links against the organization effective in the publishing quarter", async () => {
  const config = await readAdminConfig();
  config.organizationChanges = [{
    period:"2027-q1", team:{id:"new", name:"New team", color:"blue", lead:"lead@example.org", members:[]},
    retired:false, actor:"Admin", at:"2027-01-01", summary:"New team"
  }];
  const source = { ...record("A", "", "", "Hardware"), aligned_to_id:"B-KR" };
  const rows = [source, record("B", "", "", "New team"), record("B-KR", "B", "Result", "New team")];
  expect((await validatePeriodGraph("2027-q1", rows, [source])).errors).toEqual([]);
  expect((await validatePeriodGraph("2026-q4", rows, [source])).errors.join()).toContain("对齐目标不可用");
});

it("reads pending drafts without reloading config or seeding every missing team from the same snapshot", async () => {
  const config = configWithDefault("2026-q3");
  firestore.put(draftPath("2026-q3", "Software"), recordsToDraft(q3Records, "Software", "2026-q3"));
  const drafts = await Promise.all(config.teams.map(team => readStoredDraft(team.name, "2026-q3", config as never)));
  expect(drafts[0]?.team).toBe("Software");
  expect(drafts[1]).toBeNull();
  expect(readFirestoreDocument).toHaveBeenCalledTimes(2);
  expect(readAdminConfig).not.toHaveBeenCalled();
  expect(readFirestoreDocumentWithMetadata).not.toHaveBeenCalled();
});

describe("scoped drafts retain every unremoved objective and KR", () => {
  const scope = { objectiveScope: "team" as const, owner: "Lead", aliases: ["Lead"] };
  const period = "2026-q3";
  const team = "Software";
  const legacy = (id: string, owner: string) => [
    { ...record(id, ""), owner },
    ...[1, 2, 3].map(i => ({ ...record(id + "-KR" + i, id, "Result " + i), owner }))
  ];
  const legacyRows = [...legacy("A", "Lead"), ...legacy("B", "Lead"), ...legacy("C", "Other")];
  const memberRows = legacy("D", "Lead").map(r => ({
    ...r, objective_scope: "member" as const, owner_email: "lead@example.com"
  }));
  function seed() {
    const records = [...legacyRows,...memberRows,record("HW", "", "", "Hardware")];
    firestore.put(periodPath(period), { periodId:period,updatedAt:"2026-09-30T00:00:00.000Z",records,authoritative:true });
    const draft = recordsToDraft(records,team,period);
    firestore.put(draftPath(period,team),draft);
    return draft;
  }
  const visible = async () => filterDraftByOwner(await readDraft(team,period),scope.aliases,scope.owner,scope);

  it.each(["ENG-2026-q3-O", "ENG-2026-q3-K", "HW"])("publishes and reopens %s without copying upstream records", async target => {
    seed();
    vi.mocked(engineeringTargets).mockResolvedValue([
      record("ENG-2026-q3-O", "", "", "Engineering"),
      record("ENG-2026-q3-K", "ENG-2026-q3-O", "Metric", "Engineering")
    ]);
    const draft = await visible();
    draft.objectives[0].alignedToId = target;
    await writeOwnerScopedDraft(draft, scope);
    expect((await visible()).objectives[0].alignedToId).toBe(target);
    const result = await publishDraft(team,period,scope.owner,scope);
    expect(result.errors).toEqual([]);
    const rows = storedPeriod(period)!.records;
    expect(rows.find(r => r.okr_id === "A")?.aligned_to_id).toBe(target);
    expect(rows.some(r => r.team === "Engineering")).toBe(false);
    expect(recordsToDraft(rows, team, period).objectives.find(o => o.id === "A")?.alignedToId).toBe(target);
    expect((await visible()).objectives.find(o => o.id === "A")?.alignedToId).toBe(target);
    vi.mocked(engineeringTargets).mockResolvedValue([]);
  });

  it("publishes a link to another team's KR without modifying its progress", async () => {
    seed();
    const upstream = record("HW-K", "HW", "Hardware result", "Hardware");
    const records = [...storedPeriod(period)!.records, upstream];
    firestore.put(periodPath(period), {periodId:period,records,authoritative:true});
    const draft = await visible();
    draft.objectives[0].alignedToId = upstream.okr_id;
    await writeOwnerScopedDraft(draft, scope);
    expect((await publishDraft(team,period,scope.owner,scope)).errors).toEqual([]);
    const published = storedPeriod(period)!.records;
    expect(published.find(r => r.okr_id === "A")?.aligned_to_id).toBe("HW-K");
    expect(published.find(r => r.okr_id === "HW-K")).toMatchObject(upstream);
  });

  it("blocks cross-team cycles through a key result", async () => {
    seed();
    const records = storedPeriod(period)!.records.map(row => row.okr_id === "HW" ? {...row, aligned_to_id:"A-KR1"} : row);
    firestore.put(periodPath(period), {periodId:period,records,authoritative:true});
    const draft = await visible();
    draft.objectives[0].alignedToId = "HW";
    await writeOwnerScopedDraft(draft,scope);
    expect((await publishDraft(team,period,scope.owner,scope)).errors.join()).toContain("cycle");
    expect(commitFirestoreDocuments).not.toHaveBeenCalled();
  });

  it.each(["D", "ENG-2027-q1-K", "B"])("rejects private, wrong-quarter or same-team target %s", async target => {
    seed();
    const draft = await visible();
    draft.objectives[0].alignedToId = target;
    await writeOwnerScopedDraft(draft,scope);
    expect((await publishDraft(team,period,scope.owner,scope)).errors.length).toBeGreaterThan(0);
    expect(commitFirestoreDocuments).not.toHaveBeenCalled();
  });

  it("round-trips 3 legacy team goals and 9 KRs without taking over the third owner or personal records", async () => {
    seed();
    const draft = await visible();
    expect(draft.objectives.map(o=>o.id)).toEqual(["A","B","C"]);
    expect(draft.objectives[2].owner).toBe("Other");
    draft.objectives[0].keyResults[0].title = "Updated";
    await writeOwnerScopedDraft(draft,scope);
    const saved = await readDraft(team,period);
    expect(saved.objectives).toHaveLength(4);
    const result = await publishDraft(team,period,scope.owner,scope);
    expect(result.errors).toEqual([]);
    const published = storedPeriod(period)!.records;
    expect(published).toHaveLength(17);
    for (const row of [...legacyRows,...memberRows]) {
      expect(published.find(r=>r.okr_id===row.okr_id)).toMatchObject({owner:row.owner, parent_id:row.parent_id});
    }
    expect(published.find(r=>r.okr_id==="A-KR1")?.kr).toBe("Updated");
    expect(published.find(r=>r.okr_id==="D")?.objective_scope).toBe("member");
  });

  it("rejects an incomplete team save without explicit deletion intent", async () => {
    seed();
    const partial = await visible();
    partial.objectives = partial.objectives.slice(0,2);
    await expect(writeOwnerScopedDraft(partial,scope)).rejects.toThrow();
    const incomplete = await visible();
    incomplete.objectives[0].keyResults.pop();
    await expect(writeOwnerScopedDraft(incomplete,scope)).rejects.toThrow();
    expect((await readDraft(team,period)).objectives).toHaveLength(4);
    expect(vi.mocked(writeFirestoreDocument)).not.toHaveBeenCalled();
  });

  it("keeps records missing from an old partial draft through publish", async () => {
    const draft = seed();
    draft.objectives = draft.objectives.filter(o=>o.id!=="C");
    firestore.put(draftPath(period,team),draft);
    const result = await publishDraft(team,period,scope.owner,scope);
    expect(result.errors).toEqual([]);
    expect(storedPeriod(period)!.records.filter(r=>r.okr_id.startsWith("C"))).toHaveLength(4);
  });

  it("deletes only explicitly removed rows on publish, including after re-opening and saving", async () => {
    seed();
    const draft = await visible();
    const removed = draft.objectives.splice(1,1)[0];
    draft.removedIds = [removed.id,...removed.keyResults.map(kr=>kr.id)];
    await writeOwnerScopedDraft(draft,scope);
    await writeOwnerScopedDraft(await visible(),scope);
    const result = await publishDraft(team,period,scope.owner,scope);
    expect(result.errors).toEqual([]);
    const rows = storedPeriod(period)!.records;
    expect(rows).toHaveLength(13);
    expect(rows.filter(r=>r.okr_id.startsWith("B"))).toHaveLength(0);
    expect(rows.filter(r=>r.okr_id.startsWith("C"))).toHaveLength(4);
    expect(rows.filter(r=>r.okr_id.startsWith("D"))).toHaveLength(4);
  });

  it("refuses deleting a KR after a new check-in, even after reopening", async () => {
    seed();
    const draft = await visible();
    draft.removedIds = [draft.objectives[0].keyResults.pop()!.id];
    draft.objectives[0].keyResults.forEach(kr => kr.weight = 50);
    await writeOwnerScopedDraft(draft,scope);
    await updatePublishedRecordProgress({team, periodId:period, recordId:"A-KR3",progress:90,actor:"Owner"});
    await writeOwnerScopedDraft(await visible(),scope);
    await expect(publishDraft(team,period,scope.owner,scope)).rejects.toThrow(/删除/);
    expect(storedPeriod(period)!.records.find(row => row.okr_id === "A-KR3")?.score).toBe(.9);
  });

  it("aborts the snapshot, draft and restore point together if a publish fails", async () => {
    seed();
    const edited = await visible();
    edited.objectives[0].title = "Proposed";
    await writeOwnerScopedDraft(edited,scope);
    const before = structuredClone(firestore.docs);
    vi.mocked(commitFirestoreDocuments).mockRejectedValueOnce(new Error("version unavailable"));
    await expect(publishDraft(team,period,scope.owner,scope)).rejects.toThrow("version unavailable");
    expect(firestore.docs).toEqual(before);
    const [batch] = vi.mocked(commitFirestoreDocuments).mock.calls[0];
    expect(batch.map(w => w.path.split("/")[0])).toEqual(["okrPeriodSnapshots","okrSnapshotVersions","okrDrafts"]);
    expect(batch[2].currentDocument?.updateTime).toBeTruthy();
  });

  it("restores only team goals, refreshes the editor and saves an undo point", async () => {
    seed();
    const original = await readPeriodRecords(period) ?? [];
    const revision = rollbackRevision(original.filter(row => row.team === team && row.objective_scope === "team"));
    const records = original.map(r => r.okr_id === "D-KR1" ? {...r,score:0.05} : {...r, objective:"Restored"});
    vi.mocked(readSnapshotVersion).mockResolvedValue({id:"version",team,periodId:period,actor:"Tester",createdAt:"",records});
    await expect(rollbackTeamVersion("version","stale","Admin")).rejects.toThrow(/预览/);
    await rollbackTeamVersion("version",revision,"Admin");
    expect(storedPeriod(period)!.records.find(r => r.okr_id === "D-KR1")?.score).toBe(.4);
    expect((await visible()).objectives[0].title).toBe("Restored");
    expect([...firestore.docs.keys()].filter(p => p.startsWith("okrSnapshotVersions/"))).toHaveLength(1);
    await publishDraft(team,period,scope.owner,scope);
    expect(storedPeriod(period)!.records.find(r => r.okr_id === "A")?.objective).toBe("Restored");
  });

  it("refuses rollback over an unpublished team draft", async () => {
    seed();
    const before = await readPeriodRecords(period) ?? [];
    const revision = rollbackRevision(before.filter(r => r.team === team && r.objective_scope === "team"));
    vi.mocked(readSnapshotVersion).mockResolvedValue({id:"version",team,periodId:period,actor:"Tester",createdAt:"",records:before});
    await writeOwnerScopedDraft(await visible(),scope);
    await expect(rollbackTeamVersion("version",revision,"Admin")).rejects.toThrow(/草稿/);
    expect(commitFirestoreDocuments).not.toHaveBeenCalled();
  });

  it("does not remove a new external alignment added after the draft was saved", async () => {
    seed();
    const draft = await visible();
    draft.removedIds = [draft.objectives[0].keyResults.pop()!.id];
    draft.objectives[0].keyResults.forEach(kr => kr.weight = 50);
    await writeOwnerScopedDraft(draft,scope);
    const records = storedPeriod(period)!.records.map(row => row.okr_id === "HW" ? {...row, aligned_to_id:"A-KR3"} : row);
    firestore.put(periodPath(period), {periodId:period,records,authoritative:true});
    const result = await publishDraft(team,period,scope.owner,scope);
    expect(result.errors.join()).toContain("Hardware");
    expect(commitFirestoreDocuments).not.toHaveBeenCalled();
    expect(storedPeriod(period)!.records).toEqual(records);
  });

  it("rejects a concurrent draft change in the publication batch without altering the period", async () => {
    seed();
    const before = structuredClone(storedPeriod(period));
    vi.mocked(commitFirestoreDocuments).mockImplementationOnce(async writes => {
      const path = draftPath(period,team);
      firestore.put(path, { ...await readDraft(team,period), updatedAt:"2027-01-01" });
      return applyBatch(writes);
    });
    await expect(publishDraft(team,period,scope.owner,scope)).rejects.toThrow(/Draft changed/);
    expect(storedPeriod(period)).toEqual(before);
    expect((await readDraft(team,period)).updatedAt).toBe("2027-01-01");
    expect([...firestore.docs.keys()].some(path => path.startsWith("okrSnapshotVersions/"))).toBe(false);
  });

  it("rejects a stale editor after a newer save", async () => {
    seed();
    const stale = await visible();
    const current = await visible();
    current.objectives[0].title = "New title";
    await writeOwnerScopedDraft(current,scope);
    await expect(writeOwnerScopedDraft(stale,scope)).rejects.toThrow();
    expect((await visible()).objectives[0].title).toBe("New title");
  });

  it("does not let a team draft claim or remove a member's IDs", async () => {
    seed();
    const draft = await visible();
    draft.removedIds = ["D", "D-KR1"];
    await writeOwnerScopedDraft(draft,scope);
    const current = await visible();
    current.objectives[0].keyResults[0].id = "D-KR1";
    current.removedIds = ["A-KR1"];
    await expect(writeOwnerScopedDraft(current,scope)).rejects.toThrow(/another owner/);
    await publishDraft(team,period,scope.owner,scope);
    expect(storedPeriod(period)!.records.filter(row=>row.objective_scope==="member")).toHaveLength(4);
  });

  it("uses the member email even when their display name changed", async () => {
    seed();
    const member = { objectiveScope:"member" as const, ownerEmail:"LEAD@example.com", owner:"Renamed", aliases:["Renamed"] };
    const mine = filterDraftByOwner(await readDraft(team,period),member.aliases,member.owner,member);
    expect(mine.objectives.map(o=>o.id)).toEqual(["D"]);
    await writeOwnerScopedDraft(mine,member);
    await publishDraft(team,period,member.owner,member);
    expect((await visible()).objectives.map(o=>o.id)).toEqual(["A","B","C"]);
    expect(storedPeriod(period)!.records.filter(row=>row.team===team)).toHaveLength(16);
  });
});

describe("publication after weekly check-ins", () => {
  const periodId = "2026-q3";
  const team = "Software";
  const scope = { owner: "Owner", aliases: ["Owner"], objectiveScope: "team" as const };
  const checkIn = {team, periodId, recordId: "SW-KR1", progress: 97, actual: "new", confidence: "Yellow" as const, risks: "live", actor: "Owner"};
  function seed() {
    const records = q3Records.map(row => row.kr ? {...row, score:0.88, actual:"old", risks:"old", localized:{risks:{en:"stale"}}} : row);
    firestore.put(periodPath(periodId), {periodId, records, authoritative:true});
    const draft = recordsToDraft(records, team, periodId);
    firestore.put(draftPath(periodId, team),draft);
    return draft;
  }
  const live = () => storedPeriod(periodId)!.records.find(r => r.okr_id === checkIn.recordId)!;

  it("preserves a legacy 58% aggregate on a title-only republish with 53% implied by draft weights", async () => {
    const draft = seed();
    const root = draft.objectives[0];
    const template = root.keyResults[0];
    root.keyResults = [50,78.8,30].map((progress, i) => ({
      ...template, id:"SW-KR" + (i + 1), weight:[33.3,33.3,33.4][i], progress
    }));
    const records = draftToRecords(draft);
    records[0].score = 0.58;
    for (const row of records) delete row.kr_weight;
    firestore.put(periodPath(periodId), { periodId, records, authoritative:true });
    root.title = "Renamed";
    firestore.put(draftPath(periodId, team),draft);
    await publishDraft(team,periodId,scope.owner,scope);
    expect(storedPeriod(periodId)!.records[0].score).toBe(0.58);
    const again = await readDraft(team,periodId);
    again.objectives[0].keyResults[0] = changeKrProgress(again.objectives[0].keyResults[0],100);
    await writeOwnerScopedDraft(again, scope);
    await publishDraft(team,periodId,scope.owner,scope);
    expect(storedPeriod(periodId)!.records[0].score).toBe(0.70);
  });

  it("keeps legacy pending edits until the owner explicitly resolves them", async () => {
    const draft = seed();
    draft.objectives[0].status = "draft";
    draft.objectives[0].keyResults[0].progress = 100;
    firestore.put(draftPath(periodId, team), draft);
    const opened = reconcileDraftProgress(draft, storedPeriod(periodId)!.records);
    expect(opened.unresolved).toEqual(["SW-KR1"]);
    await expect(writeOwnerScopedDraft(opened.draft,scope)).rejects.toThrow(/进度/);
    await expect(publishDraft(team,periodId,scope.owner,scope)).rejects.toThrow(/进度/);
    expect((await readDraft(team,periodId)).objectives[0].keyResults[0].progress).toBe(100);
    const kr = opened.draft.objectives[0].keyResults[0];
    opened.draft.objectives[0].keyResults[0] = changeKrProgress(kr,100);
    await writeOwnerScopedDraft(opened.draft,scope);
    await publishDraft(team,periodId,scope.owner,scope);
    expect(live().score).toBe(1);
  });

  it("supports accepting the published value for a zero or blank legacy draft", async () => {
    const draft = seed();
    draft.objectives[0].status = "draft";
    draft.objectives[0].keyResults[0].progress = 0;
    firestore.put(draftPath(periodId, team),draft);
    const editor = reconcileDraftProgress(draft, storedPeriod(periodId)!.records);
    expect(editor.differences["SW-KR1"]).toBe(0);
    const kr = editor.draft.objectives[0].keyResults[0];
    editor.draft.objectives[0].keyResults[0] = changeKrProgress(kr, kr.progress);
    await writeOwnerScopedDraft(editor.draft,scope);
    await publishDraft(team,periodId,scope.owner,scope);
    expect(live().score).toBe(.88);
  });

  it("updates single-KR progress and derived risk immediately, including explicit clears", async () => {
    const records = q3Records.map(row => ({ ...row, risks: "old" }));
    firestore.put(periodPath(periodId), { periodId, records, authoritative: true });
    await updatePublishedRecordProgress(checkIn);
    const parent = () => storedPeriod(periodId)!.records.find(row => row.okr_id === "SW-O1");
    expect(parent()).toMatchObject({ score: 0.97, risks: "live" });
    await updatePublishedRecordProgress({ ...checkIn, risks: "", progress: null });
    expect(parent()).toMatchObject({ score: null, risks: "" });
  });

  it("uses published KR weights without borrowing unpublished draft edits", async () => {
    const draft = seed();
    const [first] = draft.objectives[0].keyResults;
    first.weight = 80;
    draft.objectives[0].keyResults.push({ ...first, id: "SW-KR2", weight: 20, progress: 50 });
    const records = draftToRecords(draft);
    firestore.put(periodPath(periodId), { periodId, records, authoritative: true });
    await updatePublishedRecordProgress({ ...checkIn, progress: 100 });
    const updated = storedPeriod(periodId)!.records;
    expect(updated.find(row => row.okr_id === "SW-O1")?.score).toBe(0.9);
    expect(recordsToDraft(updated, team, periodId).objectives[0].keyResults.map(kr => kr.weight)).toEqual([80, 20]);
  });

  it("does not invent weights or overwrite independent risks on legacy objectives", async () => {
    const records = [...q3Records, record("SW-KR2", "SW-O1", "Other")];
    records[0] = { ...records[0], risks: "independent" };
    firestore.put(periodPath(periodId), { periodId, records, authoritative: true });
    await updatePublishedRecordProgress(checkIn);
    expect(storedPeriod(periodId)!.records[0]).toMatchObject({ score: 0.4, risks: "independent" });
  });

  it("remembers the original progress until the user reverts the change", () => {
    const kr = seed().objectives[0].keyResults[0];
    const edited = changeKrProgress(changeKrProgress(kr, null), 0);
    expect(edited.progressEdit).toEqual({ from: 88 });
    expect(changeKrProgress(edited, 88).progressEdit).toBeUndefined();
  });

  it("commits the note and snapshot together or neither when the batch fails", async () => {
    seed();
    const note = {team, periodId, objectiveId:"SW-KR1", weekStart:"2026-09-21", updatedAt:"2026-09-25", updatedBy:"Owner",
      summary:"Weekly", status:"Yellow" as const, risks:"live", nextSteps:"", actual:"new", progress:97,evidenceUrl:""};
    vi.mocked(commitFirestoreDocuments).mockRejectedValueOnce(new Error("unavailable"));
    await expect(updatePublishedRecordProgress({...checkIn,note})).rejects.toThrow("unavailable");
    expect(commitFirestoreDocuments).toHaveBeenCalledWith([
      expect.objectContaining({path:periodPath(periodId), currentDocument:{updateTime:expect.any(String)}}),
      expect.objectContaining({path:expect.stringMatching(/^okrSnapshotVersions\//),currentDocument:{exists:false}}),
      expect.objectContaining({path:expect.stringMatching(/^okrProgressNotes\//), value:note})
    ]);
    expect(live().score).toBe(0.88);
    expect(writeFirestoreDocument).not.toHaveBeenCalled();
    expect(writeSnapshotVersion).not.toHaveBeenCalled();
  });

  it("detects competing same-week summaries and leaves the previous note and score intact", async () => {
    seed();
    const note = {team, periodId, objectiveId:"SW-KR1", weekStart:"2026-09-21", updatedAt:"2026-09-25T00:00:00.000Z", updatedBy:"Owner",
      summary:"Original", status:"Yellow" as const, risks:"live", nextSteps:"", actual:"new", progress:97,evidenceUrl:""};
    await updatePublishedRecordProgress({...checkIn,note,previousNoteAt:null});
    await expect(updatePublishedRecordProgress({...checkIn, note:{...note,summary:"Lost change"}, previousNoteAt:null})).rejects.toBeInstanceOf(SnapshotConflictError);
    expect(commitFirestoreDocuments).toHaveBeenCalledTimes(1);
    const stored = [...firestore.docs].find(([key])=>key.startsWith("okrProgressNotes/"));
    expect(stored?.[1].value).toMatchObject({summary:"Original"});
    await updatePublishedRecordProgress({...checkIn,note:{...note,summary:"Reviewed"},previousNoteAt:note.updatedAt});
    expect(vi.mocked(commitFirestoreDocuments).mock.calls[1][0][2].currentDocument?.updateTime).toBeTruthy();
  });

  it("rejects an outdated weekly form rather than overwriting new progress", async () => {
    seed();
    const expected = live();
    await updatePublishedRecordProgress(checkIn);
    await expect(updatePublishedRecordProgress({...checkIn,expected,risks:"",progress:10})).rejects.toBeInstanceOf(SnapshotConflictError);
    expect(live()).toMatchObject({score:0.97,risks:"live"});
  });

  it("retains weekly fields when an already open editor changes only the title", async () => {
    const draft = seed();
    await updatePublishedRecordProgress(checkIn);
    draft.objectives[0].title = "Renamed";
    await writeOwnerScopedDraft(draft, scope);
    await publishDraft(team,periodId,scope.owner,scope);
    expect(live()).toMatchObject({objective:"Renamed",score:0.97, actual:"new",confidence:"Yellow",risks:"live"});
    expect(live().localized?.risks).toBeFalsy();
    expect(storedPeriod(periodId)!.records.find(r => r.okr_id === "SW-O1")).toMatchObject({score:0.97,risks:"live"});
    expect((await readDraft(team,periodId)).objectives[0].keyResults[0]).toMatchObject({progress:97,actual:"new",risks:"live"});
  });

  it("honours a deliberate zero, consumes its edit marker and keeps a later check-in", async () => {
    const draft = seed();
    Object.assign(draft.objectives[0].keyResults[0], {progress:0,progressEdit:{from:88}});
    await writeOwnerScopedDraft(draft,scope);
    await publishDraft(team,periodId,scope.owner,scope);
    expect(live().score).toBe(0);
    expect((await readDraft(team, periodId)).objectives[0].keyResults[0].progressEdit).toBeFalsy();
    await updatePublishedRecordProgress(checkIn);
    await publishDraft(team,periodId,scope.owner,scope);
    expect(live().score).toBe(0.97);
  });

  it("rejects a competing progress edit and leaves both versions intact", async () => {
    const draft = seed();
    Object.assign(draft.objectives[0].keyResults[0], {progress:90,progressEdit:{from:88}});
    await writeOwnerScopedDraft(draft,scope);
    await updatePublishedRecordProgress(checkIn);
    await expect(publishDraft(team,periodId,scope.owner,scope)).rejects.toThrow(/进度/);
    expect(live().score).toBe(0.97);
    expect((await readDraft(team,periodId)).objectives[0].keyResults[0].progress).toBe(90);
  });

  it("rebuilds the merge on a snapshot retry, including explicitly cleared values", async () => {
    seed();
    vi.mocked(commitFirestoreDocuments).mockImplementationOnce(async () => {
      const records = storedPeriod(periodId)!.records.map(row => row.okr_id === checkIn.recordId
        ? {...row, score:null, actual:"", risks:"",localized:undefined} : row);
      firestore.put(periodPath(periodId), {periodId, records, authoritative:true});
      throw new firestore.PreconditionError();
    });
    await publishDraft(team,periodId,scope.owner,scope);
    expect(live()).toMatchObject({score:null, actual:"",risks:""});
  });
});

describe("periods are isolated from each other", () => {
  it("starts a new period's draft blank even once it is the default", async () => {
    vi.mocked(readAdminConfig).mockResolvedValue(configWithDefault("2026-q4") as never);

    const draft = await readDraft("Software", "2026-q4");

    expect(draft.objectives).toEqual([]);
    expect(await readPeriodRecords("2026-q4")).toBeNull();
  });

  it("publishes into a new period without carrying other teams' records from another period", async () => {
    vi.mocked(readAdminConfig).mockResolvedValue(configWithDefault("2026-q4") as never);
    const q4Records = [record("SW-Q4-O1", ""), record("SW-Q4-KR1", "SW-Q4-O1", "Ship the next thing")];
    firestore.put(draftPath("2026-q4", "Software"), recordsToDraft(q4Records, "Software", "2026-q4"));

    const result = await publishDraft("Software", "2026-q4");

    expect(result.errors).toEqual([]);
    expect(storedPeriod("2026-q4")?.records.map((item) => item.okr_id).sort()).toEqual(["SW-Q4-KR1", "SW-Q4-O1"]);
    expect(storedPeriod("2026-q3")?.records).toHaveLength(q3Records.length);
    expect(vi.mocked(commitFirestoreDocuments).mock.calls[0][0][0].currentDocument).toEqual({ exists: false });
  });

  it("keeps updating a period's progress after another period becomes the default", async () => {
    vi.mocked(readAdminConfig).mockResolvedValue(configWithDefault("2026-q4") as never);

    await updatePublishedRecordProgress({ periodId: "2026-q3", team: "Software", recordId: "SW-KR1", progress: 80, actor: "Reviewer" });

    expect(storedPeriod("2026-q3")?.records.find((item) => item.okr_id === "SW-KR1")?.score).toBe(0.8);
    expect(writeOkrSnapshot).not.toHaveBeenCalled();
  });

  it("reads a legacy deployment's default period from current only while no period snapshot exists", async () => {
    firestore.docs.clear();

    expect(await readPeriodRecords("2026-q3")).toHaveLength(q3Records.length);
    expect(await readPeriodRecords("2026-q2")).toBeNull();

    firestore.put(periodPath("2026-q2"), { periodId: "2026-q2", updatedAt: "2026-06-30T00:00:00.000Z", records: [] });

    expect(await readPeriodRecords("2026-q3")).toBeNull();
  });
});

describe("taking over from a build that kept current as the default period's source of truth", () => {
  const scoreOf = (records: OkrRecord[] | null | undefined, okrId: string) => records?.find((item) => item.okr_id === okrId)?.score;
  // The old build rewrote the period snapshot after `current` without a lock,
  // so a concurrent check-in could survive only in `current`.
  const currentWithLostCheckIn = (meta: object = {}) => ({
    snapshot: { version: 1, meta, records: q3Records.map((item) => item.okr_id === "SW-KR1" ? { ...item, score: 0.9 } : item) },
    revision: "rev-current"
  });

  it("reads the default period from the old build's current until this build writes the period", async () => {
    vi.mocked(readOkrSnapshotState).mockResolvedValue(currentWithLostCheckIn() as never);

    expect(scoreOf(await readPeriodRecords("2026-q3"), "SW-KR1")).toBe(0.9);

    await updatePublishedRecordProgress({ periodId: "2026-q3", team: "Hardware", recordId: "HW-KR1", progress: 70, actor: "Reviewer" });

    expect(scoreOf(storedPeriod("2026-q3")?.records, "SW-KR1")).toBe(0.9);
    expect(scoreOf(storedPeriod("2026-q3")?.records, "HW-KR1")).toBe(0.7);
    // From here the period snapshot is the source; a stale unstamped `current` no longer wins.
    vi.mocked(readOkrSnapshotState).mockResolvedValue({ snapshot: { version: 1, meta: {}, records: q3Records }, revision: "rev-old" } as never);
    expect(scoreOf(await readPeriodRecords("2026-q3"), "SW-KR1")).toBe(0.9);
  });

  it("ignores a current that this build stamped as its mirror", async () => {
    vi.mocked(readOkrSnapshotState).mockResolvedValue(currentWithLostCheckIn({ periodId: "2026-q3" }) as never);

    expect(scoreOf(await readPeriodRecords("2026-q3"), "SW-KR1")).toBe(0.4);
  });

  it("never applies current to a period that is not the default", async () => {
    vi.mocked(readAdminConfig).mockResolvedValue(configWithDefault("2026-q4") as never);
    vi.mocked(readOkrSnapshotState).mockResolvedValue(currentWithLostCheckIn() as never);

    expect(scoreOf(await readPeriodRecords("2026-q3"), "SW-KR1")).toBe(0.4);
    expect(await readPeriodRecords("2026-q4")).toBeNull();
  });
});

describe("the current snapshot mirror", () => {
  const input = { periodId: "2026-q3", team: "Software", recordId: "SW-KR1", progress: 60, actor: "Reviewer" };

  it("follows the default period without taking a lock, stamped with its period", async () => {
    await updatePublishedRecordProgress(input);

    expect(writeOkrSnapshot).toHaveBeenCalledTimes(1);
    const [mirror, expectedRevision] = vi.mocked(writeOkrSnapshot).mock.calls[0];
    expect(expectedRevision).toBeUndefined();
    expect(mirror.meta.periodId).toBe("2026-q3");
    expect(mirror.records).toEqual(storedPeriod("2026-q3")?.records);
  });

  it("does not fail a change that already landed when the mirror write fails", async () => {
    vi.mocked(writeOkrSnapshot).mockRejectedValue(new Error("Firestore write failed: 503"));
    vi.mocked(writeAppLog).mockRejectedValueOnce(new Error("logger unavailable"));

    await expect(updatePublishedRecordProgress(input)).resolves.toBeUndefined();

    expect(storedPeriod("2026-q3")?.records.find((item) => item.okr_id === "SW-KR1")?.score).toBe(0.6);
    expect(writeAppLog).toHaveBeenCalledWith(expect.objectContaining({ event: "current_snapshot_mirror_failed" }));
  });
});

describe("progress updates under period snapshot contention", () => {
  const input = { periodId: "2026-q3", team: "Software", recordId: "SW-KR1", progress: 60, actor: "Reviewer" };
  const periodWrites = () => vi.mocked(commitFirestoreDocuments).mock.calls.map(([writes]) => writes[0]);

  function loseRaces(count: number) {
    let lost = 0;
    vi.mocked(commitFirestoreDocuments).mockImplementation(async writes => {
      const path = writes[0].path;
      if (path === periodPath("2026-q3") && lost < count) {
        lost += 1;
        // Another writer lands first, moving the document's update time on.
        firestore.put(path, firestore.docs.get(path)?.value);
        throw new firestore.PreconditionError();
      }
      return applyBatch(writes);
    });
  }

  it("re-reads and retries when another writer wins the race", async () => {
    loseRaces(1);

    await expect(updatePublishedRecordProgress(input)).resolves.toBeUndefined();

    const [lost, landed] = periodWrites().map(write => write.currentDocument);
    expect(periodWrites()).toHaveLength(2);
    expect(landed).toEqual({ updateTime: expect.any(String) });
    expect(landed).not.toEqual(lost);
    expect([...firestore.docs.keys()].filter(path => path.startsWith("okrSnapshotVersions/"))).toHaveLength(1);
  });

  it("gives up after the retry budget so a permanently contended period still surfaces", async () => {
    loseRaces(Infinity);

    await expect(updatePublishedRecordProgress(input)).rejects.toBeInstanceOf(SnapshotConflictError);

    expect(periodWrites()).toHaveLength(6);
    expect(writeSnapshotVersion).not.toHaveBeenCalled();
  });

  it("atomically records a single restore point in the winning attempt", async () => {
    loseRaces(1);

    await updatePublishedRecordProgress(input);

    const [versions] = [...firestore.docs].filter(([path]) => path.startsWith("okrSnapshotVersions/"));
    expect(versions[1].value).toMatchObject({team: "Software",records: [expect.anything(),expect.objectContaining({score:0.4})]});
    expect(writeSnapshotVersion).not.toHaveBeenCalled();
  });

  it("does not retry errors that are not write conflicts", async () => {
    vi.mocked(commitFirestoreDocuments).mockRejectedValueOnce(new Error("Firestore write failed: 503"));

    await expect(updatePublishedRecordProgress(input)).rejects.toThrow("503");

    expect(periodWrites()).toHaveLength(1);
  });
});
