import { isDeepStrictEqual } from "node:util";
import { readAdminConfig, validateAdminConfig, writeAdminConfig } from "./config";
import { newMembers, planRoster, type RosterState } from "./ap-roster";
import { readFirestoreDocumentWithMetadata, writeFirestoreDocument } from "../storage/firestore";
import { isFirestoreStorageEnabled } from "../storage/mode";

const documentPath = "okrAdmin/apRoster";

type StoredRoster = RosterState & { previewStartedAt: string };

export async function syncApRoster(data: unknown, apply: boolean, now = new Date()) {
  if (!isFirestoreStorageEnabled()) throw new Error("AP roster requires Firestore");
  const before = await readFirestoreDocumentWithMetadata<StoredRoster>(documentPath);
  if (before && !before.updateTime) throw new Error("Missing roster revision");

  const config = await readAdminConfig();
  if (validateAdminConfig(config).length) throw new Error("Invalid OKR configuration");
  const state = planRoster(config, data, before?.value ?? null, now);
  const { summary } = state;
  const previous = before?.value;
  // A batch can only be applied once, but admins can fix OKR accounts between previews.
  if (apply && previous?.summary.runId === summary.runId) return previous.summary;

  const previewStartedAt = previous?.previewStartedAt ?? now.toISOString();
  if (apply) {
    if (!(now.getTime() - Date.parse(previewStartedAt) >= 7 * 86400000)) throw new Error("AP preview week not complete");
    const users = newMembers(summary);
    if (users.length) {
      const next = { ...config, users: [...config.users, ...users] };
      if (validateAdminConfig(next).length) throw new Error("Invalid AP roster update");
      await writeAdminConfig(next, "AP roster sync", config.revision);
      state.identities = planRoster(next, data, previous ?? null, now).identities;
    }
    summary.applied = true;
  }

  const nextRoster = { ...state, previewStartedAt };
  if (isDeepStrictEqual(previous, nextRoster)) return summary;
  await writeFirestoreDocument(documentPath, nextRoster,
    before ? { updateTime: before.updateTime } : { exists: false });
  return summary;
}
