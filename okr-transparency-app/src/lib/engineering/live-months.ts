import { approvedOwner, decemberGrants, grantedAccount } from "./december-grants";
import { activePeriod, isHandedOff, monthKey, type Entry, type Q4Plan } from "../../app/engineering/model";
import type { FiledEntry } from "../../app/engineering/monthly-model";
import type { AdminConfig, AdminUser } from "../admin/config";
import type { UserAccess } from "../admin/permissions";
import { updateLocalizedText } from "../okr/bilingual";
import { createGoogleCloudTranslator } from "../okr/translation";
import { allowsProgressUpdates } from "../period-stages";
import { commitFirestoreDocuments, FirestorePreconditionError, readFirestoreDocumentWithMetadata } from "../storage/firestore";
import { checkedEntry, checkPrevious, MonthError } from "./month-store";
import { engineeringLive } from "./preview";

const documentPath = "engineeringMonths/2026-q4";
const maxRetries = 3;
const normalize = (value: string) => value.trim().toLowerCase();
const matches = (user: AdminUser, owner: string) =>
  [user.displayName, ...user.ownerAliases].some(name => normalize(name) === normalize(owner));

function enabledAccount(access: UserAccess, config: AdminConfig) {
  const accounts = config.users.filter(user => normalize(user.email) === normalize(access.email));
  return accounts.length === 1 && accounts[0].enabled ? accounts[0] : null;
}

// Only configured identities can grant write access. Session names and partial matches are not aliases.
function configuredOwner(access: UserAccess, config: AdminConfig, data: Q4Plan): string {
  const account = enabledAccount(access, config);
  if (!account) return "";
  const owners = new Set(data.groups.flatMap(group => group.rows.map(row => row.owner)));
  const names = [...owners].filter(owner => owner && owner !== "待确认" && matches(account, owner));
  if (names.length !== 1 || config.users.some(user => user !== account && matches(user, names[0]))) return "";
  return names[0];
}

export function liveOwner(access: UserAccess, config: AdminConfig, data: Q4Plan): string {
  const period = config.periods.find(item => item.id === activePeriod);
  if (access.source === "admin-token") return "";
  if (!period) return approvedOwner(access,config,data,decemberGrants());
  if (!allowsProgressUpdates(period.status)) return "";
  const grants=decemberGrants();
  if(grants) return approvedOwner(access,config,data,grants);
  return configuredOwner(access, config, data);
}

/**
 * `person` is the owner this account files as. `all` lets an administrator file every
 * December KR on its owner's behalf, with or without a grant, until the quarter is locked.
 */
export function decemberAccess(access: UserAccess, config: AdminConfig, data: Q4Plan): { person: string; all: boolean } {
  const person = liveOwner(access, config, data);
  const period = config.periods.find(item => item.id === activePeriod);
  const all = access.source === "iap" && access.role === "super_admin" &&
    enabledAccount(access, config)?.role === "super_admin" && (!period || allowsProgressUpdates(period.status));
  return { person: person || (all ? configuredOwner(access, config, data) : ""), all };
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

/** What December still needs from this account. Null when it has nothing to file or the month is closed for it. */
export async function decemberDue(access: UserAccess, config: AdminConfig, data: Q4Plan) {
  const { person, all } = decemberAccess(access, config, data);
  const open = data.groups.flatMap(group => group.rows.map(kr => ({ ...kr, group: group.id + " " + group.cn })))
    .filter(kr => !isHandedOff(data, kr.id, 12) && (all || (!!person && kr.owner === person)));
  if (!open.length) return null;
  try {
    const entries = await readLiveMonths(data);
    const due = open.filter(kr => !entries[monthKey(kr.id, 12)]);
    const mine = due.filter(kr => !!person && kr.owner === person);
    return { mine, others: due.length - mine.length, failed: false };
  } catch {
    console.warn("December progress unavailable");
    return { mine: [], others: 0, failed: true };
  }
}

/** Every December KR nobody has filed yet, with who to remind. Empty once the quarter takes no more progress. */
export async function decemberMissing(config: AdminConfig, data: Q4Plan) {
  const period = config.periods.find(item => item.id === activePeriod);
  if (period && !allowsProgressUpdates(period.status)) return [];
  const entries = await readLiveMonths(data);
  const grants = decemberGrants();
  return data.groups.flatMap(group => group.rows)
    .filter(kr => !isHandedOff(data, kr.id, 12) && !entries[monthKey(kr.id, 12)])
    .map(kr => {
      const account = grantedAccount(config, kr.id, grants);
      return { owner: account?.displayName || kr.owner, email: account?.email ?? "", team: account?.teams[0] ?? "", id: kr.id, title: kr.title };
    });
}

type Submission = { period: string; simulated?: boolean; id: string; month: number; entry: Entry; previous: Entry | null };

async function readForUpdate(key: string, previous: Entry | null) {
  const document = await readDocument();
  if (document && (!document.updateTime || !document.value.entries)) throw new MonthError(500, "月报版本异常，请联系管理员");
  const changes = document?.value.entries ?? {};
  checkPrevious(changes[key], previous);
  return { document, changes };
}

export async function saveLiveMonth(access: UserAccess, config: AdminConfig, data: Q4Plan, body: Submission) {
  if (body?.period !== activePeriod || body.month !== 12) throw new MonthError(422, "仅开放 2026 Q4 的 12 月填报");
  if (body.simulated !== undefined && body.simulated !== false) throw new MonthError(422, "Q4 不接受模拟进展");
  if (isHandedOff(data, body.id, 12)) throw new MonthError(422, "该项目已移交 SA，暂不接受填报");
  const { person, all } = decemberAccess(access, config, data);
  if (!person && !all) throw new MonthError(403, "该账号当前无填报权限");
  const next: FiledEntry = checkedEntry(data.groups, all ? null : person, body.id, body.entry, body.previous);
  const owned = !!person && data.groups.some(group => group.rows.some(kr => kr.id === body.id && kr.owner === person));
  if (!owned) next.by = access.displayName;
  const key = monthKey(body.id, 12);
  let { document, changes } = await readForUpdate(key, body.previous);
  const current = changes[key];
  // A language switch can make yesterday's translation today's source text.
  const existing = current?.note === next.note ? current.noteLocalized : undefined;
  const localized = await updateLocalizedText(next.note, existing, createGoogleCloudTranslator().translate);
  if (localized?.zh?.trim() && localized.en?.trim()) next.noteLocalized = localized;
  // All December entries share one document, so a colleague saving another KR also moves its version.
  for (let retries = 0; ; retries++) {
    const entries = { ...changes, [key]: next };
    try {
      // A commit reports a stale version as a precondition error. A single-document PATCH answers 400 for it.
      await commitFirestoreDocuments([{ path: documentPath, value: { entries },
        currentDocument: document ? { updateTime: document.updateTime } : { exists: false } }]);
      return mergeMonths(data, entries);
    } catch (error) {
      if (!(error instanceof FirestorePreconditionError)) throw error;
      if (retries === maxRetries) throw new MonthError(503, "同时保存的人较多，请稍后再试");
    }
    ({ document, changes } = await readForUpdate(key, body.previous));
  }
}
