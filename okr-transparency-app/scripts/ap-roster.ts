import { syncApRoster } from "../src/lib/admin/sync-ap-roster";

async function run() {
  const bucket = process.env.OKR_ROSTER_BUCKET ?? "";
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error("Invalid bucket");
  const { google } = await import("googleapis");
  const auth = new google.auth.GoogleAuth({ scopes: ["https://www.googleapis.com/auth/devstorage.read_only"] });
  const { data } = await auth.request({
    url: `https://storage.googleapis.com/storage/v1/b/${bucket}/o/ap-rd%2Flatest.json?alt=media`,
    timeout: 20000
  });
  const summary = await syncApRoster(data, process.env.OKR_ROSTER_APPLY === "true");
  const { runId, fetchedAt, total, applied, additions, review } = summary;
  console.log(JSON.stringify({ runId, fetchedAt, total, applied, additions: additions.length, review: review.length }));
}

run().catch(error => {
  // API errors can contain request bodies. Only emit a bounded category.
  console.error("AP roster sync failed", error.name, error.response?.status ?? "");
  process.exitCode = 1;
});
