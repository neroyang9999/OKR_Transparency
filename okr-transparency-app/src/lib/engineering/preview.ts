import {localRuntime} from "../local-runtime";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Plan, Q4Plan } from "../../app/engineering/model";
import { isFirestoreStorageEnabled } from "../storage/mode";

export const previewDir = path.join(process.cwd(), ".local-preview");
const snapshots = path.join(/* turbopackIgnore: true */ process.cwd(), "engineering-snapshots");

// This switch only enables the authenticated board. Never replace the native
// account, datastore or team snapshots with local preview data in Cloud Run.
export function engineeringLive() {
  return localRuntime() || process.env.NODE_ENV === "production" && !!process.env.K_SERVICE &&
    !!process.env.IAP_EXPECTED_AUDIENCE?.trim() && isFirestoreStorageEnabled() &&
    existsSync(path.join(snapshots, "manifest.json"));
}

export function snapshotDir() {
  if (localRuntime() || previewEnabled()) return previewDir;
  if (engineeringLive()) return snapshots;
  throw new Error("Engineering snapshots unavailable");
}

export function englishCopy(english: boolean, quarter: "q1" | "q4" = "q1") {
  if (!english || (!previewEnabled() && !engineeringLive())) return {};
  try {
    const filename = previewEnabled() ? "engineering-en.json" : quarter + "-en.json";
    return { translations: JSON.parse(readFileSync(path.join(snapshotDir(), filename), "utf8")) as Record<string, string> };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}
export function previewEnabled() {
  return process.env.NODE_ENV === "development" && process.env.OKR_STORAGE === "file" &&
    process.env.OKR_ENGINEERING_PREVIEW === "1" && !process.env.K_SERVICE;
}
export function plan(): Plan {
  const result = JSON.parse(readFileSync(path.join(snapshotDir(), "plan.json"), "utf8")) as Plan;
  return previewEnabled() ? result : { ...result, entries: {}, teams: [] };
}

export function q4Plan(): Q4Plan {
  return JSON.parse(readFileSync(path.join(snapshotDir(), "q4-plan.json"), "utf8")) as Q4Plan;
}
