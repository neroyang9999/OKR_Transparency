import { getOkrQualityStats } from "../okr/graph-validation";
import type { OkrRecord } from "../okr/types";
import type { AdminConfig, AdminEvent, AdminPeriod, AdminPeriodStatus } from "./config";
import { isOpenPeriod, periodStageLabel } from "../period-stages";
import { quarterStatusOf, type ActionQuarter } from "../../app/my/quarter";

export type AdminAttentionItem = {
  id: string;
  level: "critical" | "warning" | "info";
  title: string;
  description: string;
  destination: "periods" | "organization" | "recovery";
  /** A page outside the console where the problem is fixed. */
  href?: string;
};

/** A calendar row. Summaries stored by older builds have no `unassigned`, which means unknown rather than 0. */
export type AdminQuarter = ActionQuarter & { shortLabel: string; unassigned?: number };

/** What the workspace quarter in progress still waits for, as returned by /api/admin/pending. */
export type PendingUpdates = {
  period: string;
  /** 1 to 3 within the quarter. */
  month: number;
  calendarMonth: number;
  stage: string;
  unassigned: number;
  inactiveOwners: number;
  /** The KRs behind `inactiveOwners`. */
  inactive?: { id: string; title: string; owner: string }[];
  items: PendingItem[];
  /** Other quarters that still wait for their last month, December 2026 on the Engineering master included. */
  closing?: { period: string; calendarMonth: number; items: PendingItem[] }[];
};
type PendingItem = { owner: string; email: string; team: string; id: string; title: string; personal?: boolean };
const openReports = (pending: PendingUpdates) => [...pending.closing ?? [], pending].filter((quarter) => quarter.items.length > 0);

export type AdminRuntimeSummary = {
  activePeriodId: string;
  enabledTeamCount: number;
  publishedTeamCount: number;
  lastPublishAt: string;
  quality: ReturnType<typeof getOkrQualityStats>;
  attention: AdminAttentionItem[];
};

export function getAdminRuntimeSummary(
  config: AdminConfig,
  events: AdminEvent[],
  records: OkrRecord[],
  quarters: AdminQuarter[] = [],
  pending?: PendingUpdates | null
): AdminRuntimeSummary {
  const enabledTeams = config.teams.filter((team) => team.enabled);
  const publishedTeams = new Set(records.map((record) => record.team));
  const measuredQuality = getOkrQualityStats(records);
  const quality = config.settings.allowProgressNotes
    ? measuredQuality
    : { ...measuredQuality, staleCount: 0 };
  const attention: AdminAttentionItem[] = [];
  const workspace = quarters.filter((quarter) => quarter.source === "workspace");
  const openPeriods = (workspace.length
    ? quarters.map((quarter) => ({ shortLabel: quarter.shortLabel, status: quarterStatusOf(quarter) }))
    : config.periods).filter((period) => isOpenPeriod(period.status));
  const enabledAdmins = config.users.filter((user) => user.enabled && user.role === "super_admin");
  const unpublished = enabledTeams.filter((team) => !publishedTeams.has(team.name));
  const failedEvents = events.filter((event) => event.status === "error");

  if (openPeriods.length === 0) {
    attention.push({ id: "no-open-period", level: "critical", title: "没有开放的周期", description: "填写、发布和进展更新都会被阻止。", destination: "periods" });
  }
  if (openPeriods.length > 2) {
    attention.push({
      id: "too-many-open-periods",
      level: "warning",
      title: `${openPeriods.length} 个周期同时开放`,
      description: `${openPeriods.map((period) => `${period.shortLabel}（${periodStageLabel(period.status, "zh")}）`).join("、")}。检查收尾完成的周期是否忘了锁定。`,
      destination: "periods"
    });
  }
  if (enabledAdmins.length < 2) {
    attention.push({ id: "single-admin", level: "warning", title: "系统管理员少于 2 人", description: "建议至少保留两名启用的系统管理员，避免单点失效。", destination: "organization" });
  }
  // The records belong to a quarter of the old settings, so once the workspace runs nobody can act on them.
  if (workspace.length) attention.push(...workspaceAttention(workspace, pending));
  if (!workspace.length && unpublished.length > 0) {
    attention.push({ id: "unpublished-teams", level: "warning", title: `${unpublished.length} 个团队尚未发布`, description: unpublished.slice(0, 4).map((team) => team.name).join("、"), destination: "organization" });
  }
  if (!workspace.length && quality.missingOwnerCount > 0) {
    attention.push({ id: "missing-owners", level: "critical", title: `${quality.missingOwnerCount} 个 KR 缺少负责人`, description: "发布前需要补齐 KR owner。", destination: "organization" });
  }
  if (!workspace.length && quality.staleCount > 0) {
    attention.push({ id: "stale-krs", level: "warning", title: `${quality.staleCount} 个 KR 超过 14 天未更新`, description: "需要提醒对应负责人完成周更新。", destination: "organization" });
  }
  if (failedEvents.length > 0) {
    attention.push({ id: "failed-events", level: "critical", title: `${failedEvents.length} 个失败操作需要检查`, description: failedEvents[0]?.message ?? "查看审计记录了解原因。", destination: "recovery" });
  }

  return {
    activePeriodId: config.defaultPeriodId,
    enabledTeamCount: enabledTeams.length,
    publishedTeamCount: enabledTeams.filter((team) => publishedTeams.has(team.name)).length,
    lastPublishAt: events.find((event) => event.type === "publish" && event.status === "ok")?.createdAt ?? "",
    quality,
    attention
  };
}

function workspaceAttention(workspace: AdminQuarter[], pending?: PendingUpdates | null) {
  const items: AdminAttentionItem[] = [];
  for (const quarter of workspace.filter((row) => isOpenPeriod(row.status))) {
    const unassigned = quarter.unassigned ?? (pending?.period === quarter.id ? pending.unassigned : 0);
    if (unassigned > 0) items.push({
      id: `unassigned-${quarter.id}`,
      level: quarter.status === "setting" ? "warning" : "critical",
      title: `${quarter.shortLabel} 有 ${unassigned} 条总表 KR 未分配团队`,
      description: "没有主责团队的 KR 没有负责人，也不会计入待更新。",
      destination: "periods",
      href: `/engineering?period=${quarter.id}`
    });
  }
  if (!pending) return items;
  const label = workspace.find((row) => row.id === pending.period)?.shortLabel ?? pending.period;
  for (const quarter of openReports(pending)) {
    const owners = [...new Set(quarter.items.map((item) => item.owner))];
    items.push({
      id: `missing-updates-${quarter.period}`,
      level: "warning",
      title: `${quarter.period.toUpperCase().replace("-", " ")} · ${quarter.calendarMonth} 月有 ${quarter.items.length} 条 KR 未更新`,
      description: `${owners.slice(0, 4).join("、")}${owners.length > 4 ? ` 等 ${owners.length} 人` : ""}`,
      destination: "periods",
      // Team and personal KRs are missing as well, and only the search lists all of them.
      href: workspace.some((row) => row.id === quarter.period)
        ? `/search?period=${quarter.period}&tab=monthly&month=${quarter.calendarMonth}&status=due`
        : `/engineering?period=${quarter.period}&tab=monthly&month=${quarter.calendarMonth}`
    });
  }
  if (pending.inactiveOwners > 0) items.push({
    id: "inactive-owners",
    level: "warning",
    title: `${label} 有 ${pending.inactiveOwners} 条 KR 的负责人账号已停用`,
    description: `${(pending.inactive ?? []).slice(0, 3).map((kr) => `${kr.title}（${kr.owner}）`).join("、") || "请更换负责人"}。打开后点「交接负责人」，或由团队负责人、管理员代填。`,
    destination: "organization",
    ...(pending.inactive?.length ? { href: `/engineering?period=${pending.period}&detail=${encodeURIComponent(pending.inactive[0].id)}` } : {})
  });
  return items;
}

/** Plain text for a chat message, in one block per person so that a block can also be sent on its own. */
export function pendingListText(pending: PendingUpdates, origin: string) {
  return openReports(pending).map((quarter) => {
    const query = new URLSearchParams({ period: quarter.period, month: String(quarter.calendarMonth) });
    const people = new Map<string, PendingItem[]>();
    for (const item of quarter.items) {
      const key = item.email || item.owner;
      people.set(key, [...people.get(key) ?? [], item]);
    }
    return [
      `${quarter.period.toUpperCase().replace("-", " ")} · ${quarter.calendarMonth} 月进展待更新，共 ${quarter.items.length} 条`,
      ...[...people.values()].map((items) => [
        `${[items[0].owner, items[0].email].filter(Boolean).join(" ")} · ${items.length} 条`,
        ...items.map((item) => `- ${item.personal ? "个人 · " : ""}${item.title.replace(/\s+/g, " ").trim()}`),
        `填写：${origin}/my?${query}`
      ].join("\n"))
    ].join("\n\n");
  }).join("\n\n");
}

/** Every move changes what people can do, so the confirmation spells that out. `outgoing` names what it moves to closing. */
export function periodMoveConfirmation(period: Pick<AdminPeriod, "shortLabel" | "status">, to: AdminPeriodStatus, outgoing = "") {
  const name = period.shortLabel;
  switch (to) {
    case "setting":
      return `开放 ${name} 制定？所有人都能看到这个周期并开始填写、发布 OKR，但还不能更新进展。`;
    case "active": {
      const closing = outgoing ? `${outgoing} 将转为收尾中：仍可更新进展和打分，但不能再修改 OKR 内容。` : "";
      return (period.status === "closing"
        ? `把 ${name} 退回进行中？OKR 内容和进展都会重新开放编辑。`
        : `启动 ${name}？它会成为大家默认看到的周期，OKR 和进展都可以编辑。`) + closing;
    }
    case "planned":
      return `把 ${name} 撤回为计划？普通用户将看不到这个周期，已填写的草稿会保留。`;
    case "closing":
      return period.status === "locked"
        ? `重新开放 ${name} 的收尾？成员可以再次更新进展，OKR 内容仍然冻结。`
        : `${name} 进入收尾？之后不能再修改 OKR 内容，只能更新进展和打分。`;
    case "locked":
      return `锁定 ${name}？锁定后所有人都不能再修改它的 OKR 和进展。`;
  }
}

/** The same question for a calendar quarter: starting one also closes the quarter in progress, wherever that is kept. */
export function quarterMoveConfirmation(row: AdminQuarter, to: AdminPeriodStatus, quarters: AdminQuarter[]) {
  const outgoing = quarters.filter((quarter) => quarter.id < row.id && quarterStatusOf(quarter) === "active");
  const question = periodMoveConfirmation({ shortLabel: row.shortLabel, status: quarterStatusOf(row) ?? "locked" }, to,
    to === "active" ? outgoing.map((quarter) => quarter.shortLabel).join("、") : "");
  return to === "active" && row.unassigned
    ? `${question}\n\n还有 ${row.unassigned} 条总表 KR 未分配团队，建议先分配再启动。`
    : question;
}

const configParts: Record<string, string> = { periods: "周期", teams: "团队", "users and access": "成员与权限", "system settings": "系统设置" };

/** The audit log stores short English messages. Anything unknown, such as an error or a team change, is shown as stored. */
export function adminEventText({ message, details = [] }: Pick<AdminEvent, "message" | "details">) {
  if (details.length > 0 && message === `Updated ${details.join(", ")}`) return `修改了${details.map((part) => configParts[part] ?? part).join("、")}`;
  if (message === "Saved admin configuration") return "保存配置，内容无变化";
  if (message === "Admin login") return "登录管理后台";
  if (message === "Invalid admin token") return "管理员 Token 不正确";
  return message
    .replace(/^Published (.+) (\S+)$/, "发布 $1 · $2")
    .replace(/^Completed feedback /, "完成反馈 ")
    .replace(/^Reopened feedback /, "重新打开反馈 ")
    .replace(/^Deleted feedback /, "删除反馈 ");
}

/** The latest change of the settings or of a quarter's stage. Handled feedback is logged under the same type. */
export function lastConfigSave(events: AdminEvent[]) {
  return events.find((event) => event.type === "config.update" && event.status === "ok" && !/^(Completed|Reopened|Deleted) feedback /.test(event.message));
}

export type VersionRecordChange = {
  id: string;
  label: string;
  kind: "restore" | "remove" | "change";
  fields: string[];
};

export function diffVersionRecords(current: OkrRecord[], target: OkrRecord[]) {
  const currentById = new Map(current.map((record) => [record.okr_id, record]));
  const targetById = new Map(target.map((record) => [record.okr_id, record]));
  const changes: VersionRecordChange[] = [];

  target.forEach((record) => {
    const existing = currentById.get(record.okr_id);
    if (!existing) {
      changes.push({ id: record.okr_id, label: record.kr || record.objective || record.okr_id, kind: "restore", fields: [] });
      return;
    }
    const fields = comparableFields.filter((field) => existing[field] !== record[field]);
    if (fields.length > 0) changes.push({ id: record.okr_id, label: record.kr || record.objective || record.okr_id, kind: "change", fields });
  });

  current.forEach((record) => {
    if (!targetById.has(record.okr_id)) {
      changes.push({ id: record.okr_id, label: record.kr || record.objective || record.okr_id, kind: "remove", fields: [] });
    }
  });

  return {
    changes,
    restoreCount: changes.filter((change) => change.kind === "restore").length,
    removeCount: changes.filter((change) => change.kind === "remove").length,
    changeCount: changes.filter((change) => change.kind === "change").length
  };
}

const comparableFields: Array<keyof OkrRecord> = [
  "objective",
  "kr",
  "owner",
  "baseline",
  "target",
  "actual",
  "score",
  "confidence",
  "risks",
  "decisions_needed",
  "aligned_to_id"
];
