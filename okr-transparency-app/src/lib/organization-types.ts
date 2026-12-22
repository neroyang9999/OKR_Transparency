export type RosterTeam = { id: string; name: string; color: string; lead: string; members: string[] };
export type OrganizationChange = {
  period: string; team: RosterTeam; retired: boolean; actor: string; at: string; summary: string;
  handoff?: { only: boolean; from: string; destinations: { teamId: string; ids: string[] }[] };
};
