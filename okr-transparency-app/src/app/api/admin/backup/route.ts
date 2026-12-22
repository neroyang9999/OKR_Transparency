import {workspaceEnabled} from "@/lib/quarter-access";
import {teamQuarterConfig} from "@/lib/team-quarters";
import {organizationForQuarter} from "@/lib/team-organization";
import { NextResponse, type NextRequest } from "next/server";
import { readAdminConfig, readAdminEvents } from "@/lib/admin/config";
import { canManageAdmin, resolveRequestAccess } from "@/lib/admin/permissions";
import { readUserFeedback } from "@/lib/feedback";
import { readDraft, readPeriodRecords } from "@/lib/okr/drafts";
import { readProgressNotes } from "@/lib/okr/progress-notes";
import { listSnapshotVersions } from "@/lib/okr/snapshot-versions";
import { isFirestoreStorageEnabled } from "@/lib/storage/mode";
import { readFirestoreDocument } from "@/lib/storage/firestore";
import { readOkrSnapshot } from "@/lib/okr/store";

export async function GET(request: NextRequest) {
  const config = await readAdminConfig();
  const access = await resolveRequestAccess(request, config);
  if (!canManageAdmin(access)) return NextResponse.json({ error: "Admin session required" }, { status: 401 });
  if (!config.settings.backupExportEnabled) return NextResponse.json({ error: "Backup export is disabled" }, { status: 403 });

  const enabledTeams = config.teams.filter((team) => team.enabled);
  const teamPeriods = (await teamQuarterConfig(config)).periods;
  const [snapshot, notes, events, versions, feedback, periods, drafts] = await Promise.all([
    readOkrSnapshot(),
    readProgressNotes(),
    readAdminEvents(),
    listSnapshotVersions(200),
    readUserFeedback(),
    Promise.all(teamPeriods.map(async (period) => ({ periodId: period.id, records: await readPeriodRecords(period.id) ?? [] }))),
    Promise.all(teamPeriods.flatMap(period => {
      const effective = organizationForQuarter(config, period.id);
      const names = new Map(enabledTeams.map(t => [t.id, t.name]));
      for (const team of effective.teams) names.set(team.id, team.name);
      return [...names.values()].map(name => readDraft(name, period.id));
    }))
  ]);
  const engineeringMonths = isFirestoreStorageEnabled()
    ? { "2026-q4": await readFirestoreDocument("engineeringMonths/2026-q4") } : {};
  const planning=workspaceEnabled()?await (await import("@lab/store.mjs")).backupWorkspace():undefined
  const exportedAt = new Date().toISOString();

  return new NextResponse(JSON.stringify({ version: 1, exportedAt, config, snapshot, periods, drafts, notes, events, versions, feedback, engineeringMonths, planning }, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="okr-backup-${exportedAt.slice(0, 10)}.json"`
    }
  });
}
