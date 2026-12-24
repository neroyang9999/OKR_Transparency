import { plainReason } from "@lab/messages.mjs";
import { writeAppLog } from "./app-log";

// Both come from the browser. Anything that does not look like a type or a quarter is left out.
const plain = (value: unknown) => (typeof value === "string" && /^[\w-]{1,20}$/.test(value) ? value : undefined);

/**
 * Records why a save was turned down, so that someone who is stuck can be helped.
 * Names, titles and texts stay out of the log: only reasons the app itself words are written.
 * deploy/monitoring counts these lines. It leaves out the codes "stale" and "draft-conflict", which
 * mean that someone else saved first: the page then loads the newer version and mostly saves again by itself.
 */
export async function logRefusal(request: { type?: unknown; period?: unknown }, messages: unknown[], code?: string) {
  const reasons = [...new Set(messages.map((message) => plainReason(String(message))))];
  // A log line that cannot be written must not turn an answer into a failure.
  await writeAppLog({
    level: "warn",
    scope: "workspace",
    event: "workspace.refused",
    message: reasons.join(" / "),
    details: { type: plain(request.type), period: plain(request.period), code, count: messages.length }
  }).catch(() => {});
}
