import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const read = name => readFileSync(name, "utf8");
const version = JSON.parse(read("package.json")).version;
const lock = JSON.parse(read("package-lock.json"));
const log = read("CHANGELOG.md").replaceAll("\r\n", "\n");
const tag = "v" + version;
assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
assert.equal(lock.version, version, "lockfile version");
assert.equal(lock.packages[""].version, version, "lockfile root version");
const sections = log.split(/^## /m).slice(1);
assert.match(sections[0], /^Unreleased\n/);
const [heading, ...notes] = sections[1].split("\n");
assert.equal(heading.split(" ")[0], tag, "latest CHANGELOG version");
assert.match(heading, /^v\d+\.\d+\.\d+ - \d{4}-\d{2}-\d{2}$/);
assert.equal(sections.filter(s => s.split(" ")[0] === tag).length, 1, "duplicate version");
assert.match(notes.join("\n"), /^- \S/m, "missing release notes");

const [mode, base] = process.argv.slice(2);
if (mode === "--base") {
  assert.match(base, /^[0-9a-f]{40}$/);
  const previous = JSON.parse(git("show", base + ":okr-transparency-app/package.json")).version;
  const files = git("diff", "--no-renames", "--name-only", base, "HEAD", "--", ".").split("\n");
  const product = files.some(f => f && !/^okr-transparency-app\/(docs\/|[^/]+\.md$|scripts\/check-release\.mjs$|src\/.*\.test\.tsx?$)/.test(f));
  if (version !== previous) {
    const diff = version.split(".").map((v, i) => Number(v) - Number(previous.split(".")[i]));
    assert.ok(diff.find(n => n !== 0) > 0, "version must increase");
    assert.equal(git("tag", "--list", tag), "", "version tag already exists");
  } else if (product) {
    const before = git("show", base + ":okr-transparency-app/CHANGELOG.md").split(/^## /m)[1];
    const entries = s => s.split(/\r?\n/).filter(line => /^- \S/.test(line));
    assert.ok(entries(sections[0]).some(line => !entries(before).includes(line)), "add a new Unreleased bullet or bump version");
  }
} else if (mode === "--release" || mode === "--prepare") {
  assert.equal(sections[0].trim(), "Unreleased", "move pending notes into the release");
  assert.equal(git("status", "--porcelain"), "", "use a clean checkout");
  const head = git("rev-parse", "HEAD");
  const remote = git("ls-remote", "origin", "refs/heads/main", "refs/tags/" + tag, "refs/tags/" + tag + "^{}");
  const refs = new Map(remote.split("\n").map(line => line.split("\t").reverse()));
  assert.equal(refs.get("refs/heads/main"), head, "main changed");
  const remoteTag = refs.get("refs/tags/" + tag + "^{}") ?? refs.get("refs/tags/" + tag);
  if (mode === "--release" || remoteTag) {
    assert.equal(remoteTag, head, "remote tag mismatch");
    assert.equal(git("rev-parse", "refs/tags/" + tag + "^{commit}"), head, "tag mismatch");
  }
} else {
  assert.equal(mode, undefined, "unknown check mode");
}
console.log(tag + " release checks passed");
