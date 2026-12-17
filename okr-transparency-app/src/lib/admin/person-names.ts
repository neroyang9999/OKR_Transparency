import { pinyin } from "pinyin-pro";
import type { OkrRecord } from "../okr/types";
import type { PersonName } from "../person-names";
import { readFirestoreDocument } from "../storage/firestore";
import { isFirestoreStorageEnabled } from "../storage/mode";
import type { RosterState } from "./ap-roster";
import type { AdminConfig, AdminUser } from "./config";

const normalize = (text: string) => text.trim().toLowerCase();
const han = /\p{Script=Han}/u;
const compoundSurname = /^(欧阳|司马|上官|诸葛|夏侯|东方|尉迟|皇甫|慕容|令狐|公孙|司徒|宇文|南宫|长孙|端木|独孤|司空|西门)/;
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function romanize(text: string) {
  if (!han.test(text)) return "";
  const syllables = pinyin(text, { type: "array", toneType: "none", surname: "head", v: true });
  if (!/^\p{Script=Han}{2,4}$/u.test(text)) return syllables.map(capitalize).join(" ").replace(/\s+/g, " ").trim();
  const split = compoundSurname.test(text) && text.length > 2 ? 2 : 1;
  return [syllables.slice(split), syllables.slice(0, split)].map(part => capitalize(part.join(""))).join(" ");
}

function displayNames(original: string, source: string): PersonName {
  const chinese = [source, original].find(s => han.test(s)) ?? "";
  const latin = [original, source].find(s => s && !han.test(s) && !s.includes("@")) ?? "";
  const preferred = latin.replace(/(^|[\s(-])([a-z]+)(?=$|[\s)-])/g, (_, separator, word) => separator + capitalize(word));
  const spelling = romanize(chinese);
  const en = preferred || spelling || original;
  return { zh: chinese || en, en, ...(spelling && spelling !== en ? { pinyin: spelling } : {}) };
}

// Display and search only. Never append a localized name to authorization aliases.
export function buildPersonNames(users: AdminUser[], identities: RosterState["identities"]) {
  const source = new Map(identities.map(row => [normalize(row.email), row.name?.trim() ?? ""]));
  const byEmail = new Map<string, PersonName>();
  const byOwner = new Map<string, PersonName | null>();
  for (const u of users) {
    const email = normalize(u.email);
    const pair = displayNames(u.displayName.trim(), u.enabled ? source.get(email) ?? "" : "");
    if (u.enabled) byEmail.set(email, pair);
    for (const label of [u.displayName, ...u.ownerAliases, pair.zh, pair.en]) {
      const key = normalize(label);
      if (!key) continue;
      if (!u.enabled || (byOwner.has(key) && byOwner.get(key) !== pair)) byOwner.set(key, null);
      else byOwner.set(key, pair);
    }
  }
  const original = (value: string) => ({ zh: value, en: value });
  const user = (u: AdminUser) => byEmail.get(normalize(u.email)) ?? original(u.displayName);
  const owner = (value: string) => byEmail.get(normalize(value)) ?? byOwner.get(normalize(value)) ?? original(value);
  function record(row: Pick<OkrRecord, "owner" | "owner_email" | "objective_scope" | "kr">) {
    // A KR can have a different owner from the Objective whose email it inherits.
    if (!row.kr && row.objective_scope === "member" && row.owner_email) {
      return byEmail.get(normalize(row.owner_email)) ?? original(row.owner);
    }
    return owner(row.owner);
  }
  return { user, owner, record };
}

export async function loadPersonNames(config: AdminConfig) {
  if (isFirestoreStorageEnabled()) {
    try {
      const roster = await readFirestoreDocument<RosterState>("okrAdmin/apRoster");
      return buildPersonNames(config.users, roster?.identities ?? []);
    } catch {
      // A roster outage must not make published OKRs unavailable.
    }
  }
  return buildPersonNames(config.users, []);
}
