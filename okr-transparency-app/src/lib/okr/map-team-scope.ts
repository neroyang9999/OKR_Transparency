import type { AdminTeam } from "@/lib/admin/config";
import type { OkrRecord } from "./types";

const preferredTopLevelOrder = ["Software", "Hardware", "Advanced Technology", "AP OPS"];

export type MapTeamScope = {
  topLevelTeams: AdminTeam[];
  childTeams: AdminTeam[];
  selectedGroup?: string;
  selectedTeam?: string;
  focusTeam?: string;
  records: OkrRecord[];
};

export function buildMapTeamScope(teams: AdminTeam[], records: OkrRecord[], requestedTeam?: string): MapTeamScope {
  const enabledTeams = teams.filter((team) => team.enabled);
  const teamByName = new Map(enabledTeams.map((team) => [team.name, team]));
  const topLevelTeams = enabledTeams
    .filter((team) => !team.parentTeam)
    .sort((a, b) => teamRank(a.name) - teamRank(b.name) || a.name.localeCompare(b.name));
  const selectedTeam = requestedTeam && teamByName.has(requestedTeam) ? requestedTeam : undefined;
  const selectedConfig = selectedTeam ? teamByName.get(selectedTeam) : undefined;
  const selectedGroup = selectedConfig?.parentTeam || selectedConfig?.name;
  const childTeams = selectedGroup
    ? enabledTeams.filter((team) => team.parentTeam === selectedGroup)
    : [];
  const configuredRecords = records.filter((record) => teamByName.has(record.team));

  if (!selectedConfig) {
    return { topLevelTeams, childTeams, records: configuredRecords };
  }

  // Retain upstream objectives and their KRs even when the team filter crosses org boundaries.
  function withTargets(visible: OkrRecord[]) {
    const byId = new Map(configuredRecords.map(row => [row.okr_id, row]));
    const ids = new Set(visible.map(row => row.okr_id));
    for (const id of ids) {
      const row = byId.get(id);
      const target = row?.aligned_to_id && byId.get(row.aligned_to_id);
      if (target && target.objective_scope !== "member") ids.add(target.parent_id || target.okr_id);
    }
    return configuredRecords.filter(row => ids.has(row.okr_id) || (row.kr && ids.has(row.parent_id)));
  }

  if (!selectedConfig.parentTeam) {
    const visibleTeams = new Set([selectedConfig.name, ...collectDescendantNames(enabledTeams, selectedConfig.name)]);
    return {
      topLevelTeams,
      childTeams,
      selectedGroup,
      selectedTeam,
      records: withTargets(configuredRecords.filter((record) => visibleTeams.has(record.team)))
    };
  }

  const visibleTeams = new Set([selectedConfig.parentTeam, selectedConfig.name]);
  return {
    topLevelTeams,
    childTeams,
    selectedGroup,
    selectedTeam,
    focusTeam: selectedConfig.name,
    records: withTargets(configuredRecords.filter((record) => visibleTeams.has(record.team)))
  };
}

function collectDescendantNames(teams: AdminTeam[], parentName: string): string[] {
  const directChildren = teams.filter((team) => team.parentTeam === parentName);
  return directChildren.flatMap((team) => [team.name, ...collectDescendantNames(teams, team.name)]);
}

function teamRank(team: string) {
  const index = preferredTopLevelOrder.indexOf(team);
  return index === -1 ? preferredTopLevelOrder.length : index;
}
