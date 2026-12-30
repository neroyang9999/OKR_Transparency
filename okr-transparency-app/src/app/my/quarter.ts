import type { AdminPeriodStatus } from "@/lib/admin/config";
import { activePeriod, period as planningPeriod } from "../engineering/model";

export type ActionQuarter = {
  id: string;
  source?: "team" | "engineering" | "workspace";
  status?: AdminPeriodStatus;
  teamStatus?: AdminPeriodStatus;
  hasBoard?: boolean;
};

/** The stage a quarter is really in, wherever it is kept. */
export function quarterStatusOf(row: ActionQuarter): AdminPeriodStatus | undefined {
  if (row.source !== "engineering" && !row.hasBoard) return row.teamStatus ?? row.status;
  // Quarters with an Engineering archive are read-only, except the last one
  // before the workspace. It runs until the admin config says otherwise.
  if (row.id === planningPeriod) return "setting";
  return row.id === activePeriod ? row.teamStatus ?? "active" : "locked";
}

export function actionQuarterStage(row: ActionQuarter): "planning" | "active" | "archived" {
  const status = quarterStatusOf(row);
  if (status === "planned" || status === "setting") return "planning";
  if (status === "active" || status === "closing") return "active";
  return "archived";
}

/**
 * The quarter whose OKRs can already be written while the site still opens on the one before the workspace.
 * `shown` is the quarter on screen. Archived quarters are looked up on purpose and stay as they are.
 */
export function quarterToPlan(periods: ActionQuarter[], shown?: string | null) {
  const row = shown ? periods.find(p => p.id === shown) : undefined;
  if (row && (row.source === "workspace" || actionQuarterStage(row) !== "active")) return undefined;
  const own = periods.filter(p => p.source === "workspace");
  // Once a workspace quarter has started, the site opens there by itself.
  if (own.some(p => p.status !== "setting")) return undefined;
  return own.sort((a, b) => a.id.localeCompare(b.id))[0];
}

export function actionQuarterCaption(row: ActionQuarter, english: boolean) {
  // Closing decides whether goals can still change, so it is not shown as in progress.
  if (quarterStatusOf(row) === "closing") return english ? "Closing" : "收尾中";
  const stage = actionQuarterStage(row);
  if (stage === "planning") return english ? "Planning" : "计划";
  if (stage === "active") return english ? "In progress" : "进行中";
  return english ? "Archived" : "已归档";
}
