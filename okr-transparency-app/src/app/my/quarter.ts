import type { AdminPeriodStatus } from "@/lib/admin/config";
import { activePeriod, period as planningPeriod } from "../engineering/model";

type ActionQuarter = {
  id: string;
  source?: "team" | "engineering" | "workspace";
  status?: AdminPeriodStatus;
  teamStatus?: AdminPeriodStatus;
  hasBoard?: boolean;
};

export function actionQuarterCaption(row: ActionQuarter, english: boolean) {
  // A historical team can still accept updates after the quarter has ended.
  const status = row.source === "engineering" || row.hasBoard
    ? row.id === planningPeriod ? "setting" : row.id === activePeriod ? "active" : "locked"
    : row.teamStatus ?? row.status;
  if (status === "planned" || status === "setting") return english ? "Planning" : "计划";
  if (status === "active" || status === "closing") return english ? "In progress" : "进行中";
  return english ? "Archived" : "已归档";
}
