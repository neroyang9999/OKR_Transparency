// Run only from a clean release export. Keep source data out of the repository,
// web root, client bundles and development database.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const source = process.argv[2];
assert(source && path.isAbsolute(source), "Pass the absolute path of the reviewed snapshot directory");
const target = path.resolve("engineering-snapshots");
const load = file => JSON.parse(readFileSync(path.join(source, file + ".json"), "utf8"));
const save = (file, value) => writeFileSync(path.join(target, file + ".json"), JSON.stringify(value), {flag:"wx"});
const {groups, changes} = load("plan");
const plan = {groups, changes, teams: [], entries: {}};
const {groups: reportGroups, entries, changes: revisions, references, reports, actuals} = load("q4-plan");
const report = {groups:reportGroups, entries, changes:revisions, references, reports, actuals};
const keys = reportGroups.flatMap(g => g.rows.flatMap(row => [row.id + "@10", row.id + "@11"]));
assert(keys.length > 0 && groups.length > 0);
assert.deepEqual(Object.keys(entries).sort(), keys.sort(), "Only the two published reports may be packaged");
assert.deepEqual(Object.keys(actuals).sort(), keys.sort());
const archive = load("history");
const progress = load("history-progress");
const translations = load("history-translations");
const wording = new Set();
for (const quarter of archive) for (const team of quarter.teams) for (const objective of team.objectives) {
  for (const text of [objective.title, ...objective.results.map(row => row.text)]) {
    const counterpart = translations[text]?.trim();
    assert(counterpart && /\p{Script=Han}/u.test(counterpart) !== /\p{Script=Han}/u.test(text),
      "Missing bilingual plan text in " + quarter.period);
    wording.add(text);
  }
  for (const row of objective.results) {
    if (row.actual) wording.add(row.actual);
    if (row.variance) wording.add(row.variance);
  }
}
for (const quarter of Object.values(progress)) for (const team of quarter.teams) for (const item of team.items) {
  if (item.goal) wording.add(item.goal);
  for (const entry of item.entries) {
    if (!entry) continue;
    if (entry.target) wording.add(entry.target);
    for (const record of [entry, entry.conflict]) {
      if (record?.actual) wording.add(record.actual);
      if (!record?.analysis) continue;
      assert(translations[record.analysis]?.trim(), "Missing historical variance translation");
      wording.add(record.analysis);
    }
  }
}
for (const text of Object.values(actuals)) wording.add(text);
const english = load("engineering-en");
const dictionaryFor = data => {
  const strings = new Set();
  JSON.stringify(data, (_, value) => {
    if (typeof value === "string") strings.add(value);
    return value;
  });
  return Object.fromEntries(Object.entries(english).filter(([key]) => strings.has(key)));
};
assert(archive.every(q => Array.isArray(q.teams) && q.period !== "2027-q1"));
assert(Object.keys(progress).every(id => archive.some(q => q.period === id)));
mkdirSync(target);
save("history", archive);
save("history-progress", progress);
save("history-english", load("history-english"));
save("history-translations", Object.fromEntries(Object.entries(translations).filter(([key]) => wording.has(key))));
save("plan", plan);
save("q4-plan", report);
save("q1-en", dictionaryFor(plan));
save("q4-en", dictionaryFor(report));
save("manifest", {version: 1, periods: archive.map(q => q.period)});
