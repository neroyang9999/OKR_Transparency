import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({ authorized:vi.fn(), read:vi.fn() }));
vi.mock("@/lib/admin/config", () => ({
  readAdminConfig: async () => ({ periods:[{id:"q3"}],teams:[{name:"QA",enabled:true}],settings:{backupExportEnabled:true} }),
  readAdminEvents: async () => []
}));
vi.mock("@/lib/admin/permissions", () => ({ canManageAdmin:mocks.authorized, resolveRequestAccess:async () => ({}) }));
vi.mock("@/lib/feedback", () => ({readUserFeedback:async () => []}));
vi.mock("@/lib/okr/drafts", () => ({readDraft:async () => ({team:"QA"}), readPeriodRecords:async () => [{okr_id:"O"}]}));
vi.mock("@/lib/okr/progress-notes", () => ({readProgressNotes:async () => []}));
vi.mock("@/lib/okr/snapshot-versions", () => ({listSnapshotVersions:async () => []}));
vi.mock("@/lib/okr/store", () => ({readOkrSnapshot:async () => ({})}));
vi.mock("@/lib/storage/mode", () => ({isFirestoreStorageEnabled:() => true}));
vi.mock("@/lib/storage/firestore", () => ({readFirestoreDocument:mocks.read}));

it("only exports separate engineering month entries to admins and retains period data", async () => {
  const request = new NextRequest("http://localhost/api/admin/backup");
  mocks.authorized.mockReturnValueOnce(false).mockReturnValueOnce(true);
  expect((await GET(request)).status).toBe(401);
  expect(mocks.read).not.toHaveBeenCalled();
  const entries = {"KR-12":{score:0,note:"saved"}};
  mocks.read.mockResolvedValue({entries});
  const response = await GET(request);
  expect(mocks.read).toHaveBeenCalledWith("engineeringMonths/2026-q4");
  expect(await response.json()).toMatchObject({
    engineeringMonths:{"2026-q4":{entries}}, drafts:[{team:"QA"}],periods:[{periodId:"q3",records:[{okr_id:"O"}]}]
  });
});
