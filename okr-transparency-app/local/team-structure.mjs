// Initial cutover for installations predating the organization change log.
export const firstEngineeringChange = {
  period: "2026-q4", summary: "撤销 Software，原下属团队改为直属 Engineering"
}
export function directEngineering(period) {
  return /^\d{4}-q[1-4]$/.test(period) && period >= firstEngineeringChange.period
}

export function isSoftware(name) {
  return name?.trim().toLowerCase() === 'software'
}

export function engineeringRoster(teams) {
  return teams.filter(t => !isSoftware(t.name)).map(t => t.id === 'eng' ? t : {...t, parent:'eng'})
}
