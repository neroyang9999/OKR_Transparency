// Run by the Dockerfile before the build. The app treats a missing snapshot as "feature off" or
// fails on the first request, so an incomplete folder has to be caught here.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const required = {
  "manifest.json": "the Engineering pages are switched off",
  "history.json": "the quarter list and the quarter workspace fail to load",
  "history-progress.json": "the monthly scores of archived quarters disappear",
  "plan.json": "the original 2027 Q1 plan cannot be read",
  "q4-plan.json": "2026 Q4 cannot be read",
  // Not written by package-engineering-snapshots.mjs. Drop it once 2026 Q4 is locked for good.
  "december-grants.json": "owners cannot file their December 2026 progress"
};
const optional = ["history-english.json", "history-translations.json", "q1-en.json", "q4-en.json"];

const directory = path.resolve(process.argv[2] ?? "engineering-snapshots");
const problems = [];
const read = (name) => {
  try {
    return JSON.parse(readFileSync(path.join(directory, name), "utf8"));
  } catch {
    problems.push(`${name} is not readable JSON`);
  }
};

for (const [name, effect] of Object.entries(required)) {
  if (existsSync(path.join(directory, name))) {
    const value = read(name);
    if (name === "december-grants.json" && value && !value.grants?.length) problems.push(`${name} grants nobody access: ${effect}`);
  } else problems.push(`${name} is missing: ${effect}`);
}
for (const name of optional) {
  if (existsSync(path.join(directory, name))) read(name);
  else console.warn(`Warning: ${name} is missing, so its text appears in the original language only.`);
}

if (problems.length > 0) {
  console.error(`Incomplete Engineering snapshots in ${directory}`);
  for (const problem of problems) console.error(`- ${problem}`);
  console.error("Copy the verified folder of the last release, or see docs/RELEASE_CLOUD_RUN.md section 3.");
  process.exit(1);
}
console.log("Engineering snapshots are complete");
