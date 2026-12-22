import { promises as fs } from "node:fs";
import path from "node:path";
import { activePeriod, isHandedOff, monthKey, period as previewPeriod, type Entry, type Group } from "../../app/engineering/model";
import { plan, previewDir, previewEnabled, q4Plan } from "./preview";

export class MonthError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type Months = Record<string, Entry>;

const q1File = path.join(previewDir, "months.json");
const q4File = path.join(previewDir, "q4-december.json");

async function readChanges(file: string): Promise<Months> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

export async function readMonths(): Promise<Months> {
  if (!previewEnabled()) throw new MonthError(404, "本地预览未启用");
  return { ...plan().entries, ...await readChanges(q1File) };
}

export function localQ4Plan() {
  try {
    return q4Plan();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function readQ4Months(reports = localQ4Plan()): Promise<Months> {
  if (!previewEnabled()) throw new MonthError(404, "本地预览未启用");
  if (!reports) return {};
  // October and November always come from the original monthly reports.
  const changes = await readChanges(q4File);
  for (const id of Object.keys(reports.changes)) {
    if (isHandedOff(reports, id, 12)) delete changes[monthKey(id, 12)];
  }
  return { ...changes, ...reports.entries };
}

function isEntry(entry: Entry | null): entry is Entry {
  return !!entry && Number.isFinite(entry.score) && entry.score >= 0 && entry.score <= 100 &&
    Number.isInteger(entry.score * 10) && typeof entry.note === "string" &&
    entry.note.length <= 200 && typeof entry.flag === "boolean";
}

/** Pass null as the person when an administrator files for whoever owns the KR. */
export function checkedEntry(groups: Group[], person: string | null, id: string, entry: Entry, previous: Entry | null) {
  const kr = groups.flatMap(group => group.rows).find(row => row.id === id);
  if (!kr) throw new MonthError(404, "未找到本季度的关键结果");
  if (person !== null && (!kr.owner || kr.owner === "待确认" || person !== kr.owner)) {
    throw new MonthError(403, "仅该 KR 的负责人可更新进展");
  }
  if (!isEntry(entry) || (previous !== null && !isEntry(previous))) {
    throw new MonthError(422, "请检查月份、完成度（0–100，最多一位小数）和进展说明（最多 200 字）");
  }
  const next = { score: entry.score, note: entry.note.trim(), flag: entry.flag };
  if (!next.note) throw new MonthError(422, "请用一句话说明本月进展");
  return next;
}

export function checkPrevious(current: Entry | undefined, previous: Entry | null) {
  if (current?.score !== previous?.score || current?.note !== previous?.note || current?.flag !== previous?.flag) {
    throw new MonthError(409, "该月进展已被更新，请刷新页面后重新核对");
  }
}

export function previewDefaultOwner(groups: Group[]) {
  return groups[1]?.rows.find(row => row.owner && row.owner !== "待确认")?.owner ?? "";
}

// Only the local preview server writes this file. Read, compare and replace in the same queue.
let pending = Promise.resolve();

export async function saveMonth(person: string | undefined, id: string, month: number, entry: Entry, previous: Entry | null, periodId = previewPeriod) {
  if (!previewEnabled()) throw new MonthError(404, "本地预览未启用");
  const q4 = periodId === activePeriod;
  if (q4 && month !== 12) throw new MonthError(422, "2026 Q4 仅开放 12 月填报，10 月和 11 月月报只读");
  if (!q4 && (periodId !== previewPeriod || ![1, 2, 3].includes(month))) throw new MonthError(422, "请检查季度和月份");
  const reports = q4 ? localQ4Plan() : null;
  const source = q4 ? reports : plan();
  if (!source) throw new MonthError(404, "本机尚未载入 Q4 月报");
  if (reports && isHandedOff(reports, id, month)) throw new MonthError(422, "该项目已移交 SA，替代目标待确认，暂不接受填报");
  const owner = person ?? (q4 ? source.groups[0]?.rows[0]?.owner ?? "" : previewDefaultOwner(source.groups));
  const next = checkedEntry(source.groups, owner, id, entry, previous);
  const key = monthKey(id, month);
  const file = q4 ? q4File : q1File;
  const operation = pending.then(async () => {
    const changes = await readChanges(file);
    checkPrevious(changes[key] ?? source.entries[key], previous);
    changes[key] = next;
    await fs.mkdir(previewDir, { recursive: true });
    const temp = file + "." + process.pid + ".tmp";
    await fs.writeFile(temp, JSON.stringify(changes, null, 2), "utf8");
    await fs.rename(temp, file);
  });
  pending = operation.catch(() => {});
  return operation;
}
