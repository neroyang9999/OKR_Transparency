// Enabled only by the loopback runner. Cloud Run never consumes test identities or files.
export function localRuntime() {
  return process.env.OKR_INTEGRATION === "loopback" && !process.env.K_SERVICE && !process.env.IAP_EXPECTED_AUDIENCE && (process.env.OKR_LAB_TEST === "1" ? ["38783","38784"] : ["38782"]).includes(process.env.OKR_LOCAL_PORT || "");
}
export const previewDatabase = () => process.env.OKR_LAB_TEST === "1" ? "validation" : "workspace";
