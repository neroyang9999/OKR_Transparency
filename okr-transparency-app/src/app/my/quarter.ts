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

export function actionQuarterCaption(row: ActionQuarter, english: boolean) {
  // Closing decides whether goals can still change, so it is not shown as in progress.
  if (quarterStatusOf(row) === "closing") return english ? "Closing" : "收尾中";
  const stage = actionQuarterStage(row);
  if (stage === "planning") return english ? "Planning" : "计划";
  if (stage === "active") return english ? "In progress" : "进行中";
  return english ? "Archived" : "已归档";
}
