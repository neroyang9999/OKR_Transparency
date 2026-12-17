import "./prepare-preview-data.mjs";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
const root=fileURLToPath(new URL("../",import.meta.url));
const env = {
  ...process.env,
  NODE_ENV: "development",
  NEXT_TELEMETRY_DISABLED: "1",
  OKR_STORAGE: "file",
  OKR_ENGINEERING_PREVIEW: "1",
  OKR_DEV_BYPASS_AUTH: "true",
  OKR_DEV_USER_EMAIL: "preview@example.invalid",
  OKR_ALLOWED_GOOGLE_DOMAINS: "example.invalid",
  AUTH_SECRET: randomBytes(32).toString("hex"),
  IAP_EXPECTED_AUDIENCE:"",
  AUTH_URL:"http://127.0.0.1:4180",
  NEXTAUTH_URL:"http://127.0.0.1:4180"
};
if (env.K_SERVICE) throw new Error("Local preview only");
const server=spawn(process.execPath,["node_modules/next/dist/bin/next","dev","--hostname","127.0.0.1","--port","4180"],{cwd:root,env,stdio:"inherit"});
server.on("exit",code=>{process.exitCode=code??1;});
