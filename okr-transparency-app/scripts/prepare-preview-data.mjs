import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = path.join(root, "data");
const target = path.join(root, ".local-preview", "data");
if (process.env.K_SERVICE || !existsSync(path.join(root, ".local-preview", "plan.json"))) {
  throw new Error("需要本机工程总表预览数据");
}

// Keep edits, progress and reviews made during a preview across restarts.
mkdirSync(target, { recursive: true });
for (const name of ["okr-period-snapshots.json", "okr-drafts.json", "okr-progress-notes.json"]) {
  if (!existsSync(path.join(target, name))) copyFileSync(path.join(source, name), path.join(target, name));
}
const configFile = path.join(target, "okr-admin-config.json");
if (!existsSync(configFile)) {
  const config = JSON.parse(readFileSync(path.join(source, "okr-admin-config.json"), "utf8"));
  config.users.push({
    email: "preview@example.invalid", displayName: "Application Lead", role: "team_leader",
    teams: ["Application Team"], ownerAliases: ["Application Lead"], enabled: true
  });
  writeFileSync(configFile, JSON.stringify(config, null, 2), { flag: "wx" });
}
