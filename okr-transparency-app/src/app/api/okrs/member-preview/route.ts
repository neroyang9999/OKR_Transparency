import type { NextRequest } from "next/server";
import { requireApiAccess } from "../../../../lib/admin/api-access";
import { loadPersonNames } from "../../../../lib/admin/person-names";
import { requestLanguage } from "../../../../lib/request-language";
import { periodsForViewer } from "../../../../lib/period-stages";
import { readPeriodRecords } from "../../../../lib/okr/drafts";
import { isFirestoreStorageEnabled } from "../../../../lib/storage/mode";
import { readProgressNotesForObjective, readProgressNotesInPeriod } from "../../../../lib/okr/progress-notes";
import { memberScopedRecords } from "../../../../lib/okr/owner-scope";
import { previewObjectives, type MemberPreview } from "../../../../lib/okr/member-preview";

export async function GET(request: NextRequest) {
  const auth = await requireApiAccess(request);
  if (!auth.ok) return auth.response;
  const { config, access } = auth;
  const query = request.nextUrl.searchParams;
  const team = query.get("team");
  const email = query.get("member")?.trim().toLowerCase();
  const period = periodsForViewer(config, access.role).find(p => p.id === query.get("period"));
  const user = config.users.find(u => u.enabled && u.email.toLowerCase() === email);
  if (!period || !team || !email || !user?.teams.includes(team) || !config.teams.some(t => t.enabled && t.name === team)) {
    return new Response(null, {status:404});
  }

  const lang = await requestLanguage(query.get("lang") ?? undefined, config.settings.defaultLanguage);
  const [records, names] = await Promise.all([readPeriodRecords(period.id, config), loadPersonNames(config)]);
  const personal = memberScopedRecords((records ?? []).filter(row => row.team === team), user.email);
  const objectives = personal.filter(row => !row.kr);
  const notes = !config.settings.allowProgressNotes || !objectives.length ? [] : isFirestoreStorageEnabled()
    ? (await Promise.all(objectives.map(row => readProgressNotesForObjective(team, period.id, row.okr_id, { config })))).flat()
    : await readProgressNotesInPeriod(period.id, { config });
  const result: MemberPreview = {
    name: names.user(user)[lang], team, period: period.shortLabel,
    objectives: previewObjectives(personal, notes, period.id, lang)
  };
  return Response.json(result, {headers: {"Cache-Control":"private, no-store"}});
}
