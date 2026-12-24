import { plainReason } from "@lab/messages.mjs";
import { writeAppLog } from "./app-log";

const short = (value: unknown) => (typeof value === "string" ? value.slice(0, 40) : undefined);

/**
 * Records why a save was turned down, so that someone who is stuck can be helped.
 * Names, titles and texts stay out of the log: only reasons the app itself words are written.
 */
export async function logRefusal(request: { type?: unknown; period?: unknown }, messages: unknown[], code?: string) {
  const reasons = [...new Set(messages.map((message) => plainReason(String(message))))];
  // A log line that cannot be written must not turn an answer into a failure.
  await writeAppLog({
    level: "warn",
    scope: "workspace",
    event: "workspace.refused",
    message: reasons.join(" / "),
    details: { type: short(request.type), period: short(request.period), code, count: messages.length }
  }).catch(() => {});
}
