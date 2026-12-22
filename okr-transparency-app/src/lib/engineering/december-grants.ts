import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { activePeriod, isHandedOff, type Q4Plan } from "../../app/engineering/model";
import type { UserAccess } from "../admin/permissions";
import type { AdminConfig } from "../admin/config";

type Grant = { account: string; ids: string[] };
export type DecemberGrants = { period: string; month: number; grants: Grant[] };

// This private, revision-scoped roster never travels in a client payload or in Git.
export function decemberGrants(): DecemberGrants | null {
  if (!process.env.K_SERVICE || !process.env.IAP_EXPECTED_AUDIENCE) return null;
  try {
    return JSON.parse(readFileSync(join(/* turbopackIgnore: true */ process.cwd(), "engineering-snapshots", "december-grants.json"), "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

const accountKey = (email: string) => createHash("sha256").update(email.trim().toLowerCase()).digest("hex");

/** The account that was approved to file one KR. */
export function grantedAccount(config: AdminConfig, id: string, approval: DecemberGrants | null) {
  const key = approval?.grants.find(item => item.ids.includes(id))?.account;
  return key ? config.users.find(user => user.enabled && accountKey(user.email) === key) : undefined;
}

export function approvedOwner(access: UserAccess, config: AdminConfig, plan: Q4Plan, approval: DecemberGrants | null): string {
  if (access.source !== "iap" || !approval || approval.period !== activePeriod || approval.month !== 12) return "";
  const email = access.email.trim().toLowerCase();
  if (!email) return "";
  const key = accountKey(email);
  const grants = approval.grants.filter(item => item.account === key);
  if (grants.length !== 1) return "";
  const [grant] = grants;
  const accounts = config.users.filter(u => u.email.trim().toLowerCase() === email);
  if (accounts.length !== 1 || !accounts[0].enabled) return "";
  const rows = plan.groups.flatMap(g => g.rows).filter(r => !isHandedOff(plan, r.id, 12));
  const allowed = rows.filter(r => grant.ids.includes(r.id));
  const owner = allowed[0]?.owner;
  if (!owner || owner === '待确认' || allowed.length !== grant.ids.length || allowed.some(r => r.owner !== owner)) return "";
  if (rows.some(r => r.owner === owner && !grant.ids.includes(r.id))) return "";
  if (approval.grants.some(other => other !== grant && other.ids.some(id => grant.ids.includes(id)))) return "";
  return owner;
}
