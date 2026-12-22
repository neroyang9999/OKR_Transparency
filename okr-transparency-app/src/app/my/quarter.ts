import type { AdminPeriodStatus } from "@/lib/admin/config";
import { activePeriod, period as planningPeriod } from "../engineering/model";

export type ActionQuarter = {
  id: string;
  source?: "team" | "engineering" | "workspace";
  status?: AdminPeriodStatus;
  teamStatus?: AdminPeriodStatus;
  hasBoard?: boolean;
};

export function actionQuarterStage(row: ActionQuarter): "planning" | "active" | "archived" {
  // Legacy team write access does not reopen an archived quarter in My Actions.
  const status = row.source === "engineering" || row.hasBoard
    ? row.id === planningPeriod ? "setting" : row.id === activePeriod ? "active" : "locked"
    : row.teamStatus ?? row.status;
  if (status === "planned" || status === "setting") return "planning";
  if (status === "active" || status === "closing") return "active";
  return "archived";
}

export function actionQuarterCaption(row: ActionQuarter, english: boolean) {
  const stage = actionQuarterStage(row);
  if (stage === "planning") return english ? "Planning" : "计划";
  if (stage === "active") return english ? "In progress" : "进行中";
  return english ? "Archived" : "已归档";
}
