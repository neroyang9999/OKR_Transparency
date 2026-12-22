import { activePeriod, period as planningPeriod } from "../../app/engineering/model";
import { latestReport } from "../../app/engineering/latest-report";
import type { OkrRecord } from "../okr/types";
import { engineeringLive, plan, q4Plan } from "./preview";
import { projectMaster } from "./projection";
import { readLiveMonths } from "./live-months";

// The master is a read-only reference. Only aligned_to_id belongs in the team snapshot.
export async function engineeringTargets(period: string, progress = true): Promise<OkrRecord[]> {
  if ((period !== activePeriod && period !== planningPeriod) || !engineeringLive()) return [];
  const prefix = `ENG-${period}-`;
  if (period === planningPeriod) return projectMaster(plan().groups, prefix, () => undefined);
  const data = q4Plan();
  // Monthly reporting can be unavailable while the read-only goal catalog is still valid.
  if (progress) {
    try {
      data.entries = await readLiveMonths(data);
    } catch {
      console.warn("Engineering monthly progress unavailable for alignment");
      progress = false;
    }
  }
  return projectMaster(data.groups, prefix, id => progress ? latestReport(data, id)?.entry : undefined);
}

export function referencesMaster(rows: OkrRecord[]) {
  return rows.some(row => row.aligned_to_id?.startsWith("ENG-"));
}
