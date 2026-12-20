import { approvedOwner, decemberGrants } from "./december-grants";
import { activePeriod, isHandedOff, monthKey, type Entry, type Q4Plan } from "../../app/engineering/model";
import type { AdminConfig, AdminUser } from "../admin/config";
import type { UserAccess } from "../admin/permissions";
import { updateLocalizedText } from "../okr/bilingual";
import { createGoogleCloudTranslator } from "../okr/translation";
import { allowsProgressUpdates } from "../period-stages";
import { FirestorePreconditionError, readFirestoreDocumentWithMetadata, writeFirestoreDocument } from "../storage/firestore";
import { checkedEntry, checkPrevious, MonthError } from "./month-store";
import { engineeringLive } from "./preview";

const documentPath = "engineeringMonths/2026-q4";
const normalize = (value: string) => value.trim().toLowerCase();
const matches = (user: AdminUser, owner: string) =>
  [user.displayName, ...user.ownerAliases].some(name => normalize(name) === normalize(owner));

export function liveOwner(access: UserAccess, config: AdminConfig, data: Q4Plan): string {
  const period = config.periods.find(item => item.id === activePeriod);
  if (access.source === "admin-token") return "";
  if (!period) return approvedOwner(access,config,data,decemberGrants());
  if (!allowsProgressUpdates(period.status)) return "";
  const grants=decemberGrants();
  if(grants) return approvedOwner(access,config,data,grants);
  // Only configured identities can grant write access. Session names and partial matches are not aliases.
  const accounts = config.users.filter(user => normalize(user.email) === normalize(access.email));
  if (accounts.length !== 1 || !accounts[0].enabled) return "";
  const owners = new Set(data.groups.flatMap(group => group.rows.map(row => row.owner)));
  const names = [...owners].filter(owner => owner && owner !== "待确认" && matches(accounts[0], owner));
  if (names.length !== 1 || config.users.some(user => user !== accounts[0] && matches(user, names[0]))) return "";
  return names[0];
}

async function readDocument() {
  if (!engineeringLive()) throw new MonthError(404, "工程月报未启用");
  return readFirestoreDocumentWithMetadata<Pick<Q4Plan, "entries">>(documentPath);
}

function mergeMonths(data: Q4Plan, changes: Q4Plan["entries"]) {
  const entries = { ...data.entries };
  for (const { id } of data.groups.flatMap(group => group.rows)) {
    const key = monthKey(id, 12);
    if (!isHandedOff(data, id, 12) && changes[key]) entries[key] = changes[key];
  }
  return entries;
}

export async function readLiveMonths(data: Q4Plan) {
  const document = await readDocument();
  return mergeMonths(data, document?.value.entries ?? {});
}

type Submission = { period: string; simulated?: boolean; id: string; month: number; entry: Entry; previous: Entry | null };

export async function saveLiveMonth(access: UserAccess, config: AdminConfig, data: Q4Plan, body: Submission) {
  if (body?.period !== activePeriod || body.month !== 12) throw new MonthError(422, "仅开放 2026 Q4 的 12 月填报");
  if (body.simulated !== undefined && body.simulated !== false) throw new MonthError(422, "Q4 不接受模拟进展");
  if (isHandedOff(data, body.id, 12)) throw new MonthError(422, "该项目已移交 SA，暂不接受填报");
  const person = liveOwner(access, config, data);
  if (!person) throw new MonthError(403, "该账号当前无填报权限");
  const next: Entry = checkedEntry(data.groups, person, body.id, body.entry, body.previous);
  const key = monthKey(body.id, 12);
  const document = await readDocument();
  if (document && (!document.updateTime || !document.value.entries)) throw new MonthError(500, "月报版本异常，请联系管理员");
  const changes = document?.value.entries ?? {};
  const current = changes[key];
  checkPrevious(current, body.previous);
  // A language switch can make yesterday's translation today's source text.
  const existing = current?.note === next.note ? current.noteLocalized : undefined;
  const localized = await updateLocalizedText(next.note, existing, createGoogleCloudTranslator().translate);
  if (localized?.zh?.trim() && localized.en?.trim()) next.noteLocalized = localized;
  const entries = { ...changes, [key]: next };
  try {
    await writeFirestoreDocument(documentPath, { entries }, document ? { updateTime: document.updateTime } : { exists: false });
  } catch (error) {
    if (error instanceof FirestorePreconditionError) throw new MonthError(409, "月报已被更新，请刷新页面后重新核对");
    throw error;
  }
  return mergeMonths(data, entries);
}
