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
save("plan", plan);
save("q4-plan", report);
save("q1-en", dictionaryFor(plan));
save("q4-en", dictionaryFor(report));
save("manifest", {version: 1, periods: archive.map(q => q.period)});
