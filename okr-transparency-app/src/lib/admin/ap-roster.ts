import type { AdminConfig, AdminUser } from "./config";

type Person = {
  id: string;
  name: string;
  email: string;
  departmentId: string;
  tpm: boolean;
  eligible: boolean;
};

type Feed = {
  version: 1;
  scope: "ap-rd";
  runId: number;
  fetchedAt: string;
  people: Person[];
  departedIds: string[];
};

export type RosterSummary = {
  runId: number;
  fetchedAt: string;
  applied: boolean;
  total: number;
  additions: { email: string; name: string; team: string }[];
  review: { email: string; reason: string }[];
};

export type RosterState = {
  summary: RosterSummary;
  // Observed identities are for matching only. They never confer access.
  identities: { id: string; email: string; name?: string }[];
};

const departmentTeams = new Map([
  ["616818", "Application Team"],
  ["542802", "QA Team"],
  ["663344", "System & Infra Team"],
  ["542799", "System & Infra Team"],
  ["1321289", "Algorithm Team"],
  ["715072", "Hardware"],
  ["652324", "AP OPS"]
]);
const root = "542791";
const normalized = (s: string) => s.trim().toLowerCase();

function isId(id: unknown) {
  return typeof id === "string" && /^[\w-]{1,80}$/.test(id) && !/^(0|none|null|undefined)$/i.test(id);
}

function validateFeed(data: unknown, now: Date): asserts data is Feed {
  const f = data as Feed;
  if (f?.version !== 1 || f.scope !== "ap-rd" || !Number.isSafeInteger(f.runId) || f.runId < 1 ||
    !Array.isArray(f.people) || !f.people.length || !Array.isArray(f.departedIds)) {
    throw new Error("Invalid AP roster");
  }
  const fetched = Date.parse(f.fetchedAt);
  const shanghaiDay = (ms: number) => Math.floor((ms + 8 * 3600000) / 86400000);
  if (!Number.isFinite(fetched) || !f.fetchedAt.endsWith("Z") || fetched > now.getTime() ||
    shanghaiDay(fetched) !== shanghaiDay(now.getTime())) throw new Error("No current AP roster");

  const ids = new Set(f.departedIds);
  const emails = new Set<string>();
  if (ids.size !== f.departedIds.length || f.departedIds.some(id => !isId(id))) throw new Error("Invalid departure IDs");
  for (const p of f.people) {
    if (!isId(p?.id) || ids.has(p.id) || typeof p.name !== "string" || !p.name.trim() ||
      typeof p.email !== "string" || !/^[^@\s]+@unitxlabs\.com$/.test(p.email) ||
      p.email !== normalized(p.email) || emails.has(p.email) || typeof p.eligible !== "boolean" ||
      typeof p.tpm !== "boolean" || (p.departmentId !== root && (p.tpm || !departmentTeams.has(p.departmentId)))) {
      throw new Error("Duplicate, invalid or out-of-scope AP roster entry");
    }
    ids.add(p.id);
    emails.add(p.email);
  }
}

// Only propose new ordinary accounts. Transfers, departures and manual overrides
// stay with the administrator, including when an old email is re-used.
export function planRoster(config: AdminConfig, data: unknown, previous: RosterState | null, now: Date): RosterState {
  validateFeed(data, now);
  if (previous && (data.runId < previous.summary.runId ||
    Date.parse(data.fetchedAt) < Date.parse(previous.summary.fetchedAt) ||
    data.people.length < previous.summary.total * 0.9)) throw new Error("Old or incomplete AP roster");

  const summary: RosterSummary = {
    runId: data.runId, fetchedAt: data.fetchedAt, total: data.people.length, applied: false, additions: [], review: []
  };
  const identities = new Map((previous?.identities ?? []).map(x => [x.id, x.email]));
  const displayNames = new Map<string, string>();
  const knownEmails = new Map([...identities].map(([id, email]) => [email, id]));
  const current = new Set(data.people.map(p => p.id));
  const users = new Map(config.users.map(u => [normalized(u.email), u]));
  const aliases = new Set(config.users.flatMap(u => [u.displayName, u.email, ...u.ownerAliases]).map(normalized));
  for (const p of data.people) {
    const { id, email } = p;
    const name = p.name.trim();
    const team = p.tpm ? "TPM Team" : departmentTeams.get(p.departmentId);
    const user = users.get(email);
    const review = (reason: string) => summary.review.push({ email, reason });
    if ((identities.has(id) && identities.get(id) !== email) || (knownEmails.has(email) && knownEmails.get(email) !== id)) {
      review("人员标识与原邮箱不一致，核实换邮箱或返聘");
      continue;
    }
    if (user) {
      identities.set(id, email);
      if (user.enabled) displayNames.set(id, name);
      if (!user.enabled) review("已有停用账号，核实后手工处理");
      else if (team && !user.teams.includes(team) && !user.leaderTeams?.includes(team)) {
        review("核实团队归属或调岗，名册对应 " + team);
      }
      continue;
    }
    if (identities.has(id)) review("曾有关联账号，请核实后再创建");
    else if (!p.eligible) review("用工类型需确认");
    else if (!team || !config.teams.some(t => t.enabled && t.name === team)) review("直属或目标团队未配置");
    else if (aliases.has(normalized(name)) || aliases.has(email) ||
      data.people.some(other => other.id !== id && normalized(other.name) === normalized(name))) {
      review("姓名或邮箱存在别名冲突");
    } else {
      summary.additions.push({ email, name, team });
    }
  }
  for (const [id, email] of identities) {
    if (current.has(id) || !users.get(email)?.enabled) continue;
    const reason = data.departedIds.includes(id) ? "Moka 标记离职，请确认后停用并交接 OKR" : "名册缺席，核实是否调出或数据不全";
    summary.review.push({ email, reason });
  }
  return {
    summary,
    identities: Array.from(identities, ([id, email]) =>
      displayNames.has(id) ? { id, email, name: displayNames.get(id) } : { id, email })
  };
}

export function newMembers(summary: RosterSummary): AdminUser[] {
  return summary.additions.map(({ email, name, team }) => ({
    email, displayName: name, teams: [team], role: "user", enabled: true, ownerAliases: [name, email]
  }));
}
