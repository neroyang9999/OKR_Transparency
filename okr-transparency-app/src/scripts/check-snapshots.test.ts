import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

const required = ["manifest.json", "history.json", "history-progress.json", "plan.json", "q4-plan.json", "december-grants.json"];
const optional = ["history-english.json", "history-translations.json", "q1-en.json", "q4-en.json"];
let directory = "";

const write = (name: string, text = name === "december-grants.json" ? '{"grants":[{"account":"a","ids":["1"]}]}' : "{}") =>
  writeFileSync(path.join(directory, name), text);
const check = (target = directory) =>
  spawnSync(process.execPath, [path.resolve("scripts/check-snapshots.mjs"), target], { encoding: "utf8" });

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "okr-snapshots-"));
  [...required, ...optional].forEach((name) => write(name));
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

it("accepts a complete folder", () => {
  const result = check();
  expect(result.status).toBe(0);
  expect(result.stderr).toBe("");
});

it.each(required)("fails the build without %s", (name) => {
  rmSync(path.join(directory, name));
  const result = check();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`${name} is missing`);
});

it("fails when the whole folder was left out", () => {
  const result = check(path.join(directory, "absent"));
  expect(result.status).toBe(1);
  for (const name of required) expect(result.stderr).toContain(name);
});

it("only warns about missing translations", () => {
  optional.forEach((name) => rmSync(path.join(directory, name)));
  const result = check();
  expect(result.status).toBe(0);
  expect(result.stderr).toContain("q4-en.json");
});

it("fails on a damaged file and on an empty December list", () => {
  write("q4-en.json", "{");
  write("december-grants.json", '{"grants":[]}');
  const result = check();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("q4-en.json is not readable JSON");
  expect(result.stderr).toContain("december-grants.json grants nobody access");
});
