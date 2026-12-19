import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { previewDir, previewEnabled, snapshotDir } from "./preview";

afterEach(() => vi.unstubAllEnvs());

it("only opens sample data for an explicit local development file preview", () => {
  vi.stubEnv("OKR_ENGINEERING_PREVIEW", "1");
  vi.stubEnv("OKR_STORAGE", "file");
  vi.stubEnv("K_SERVICE", "");
  vi.stubEnv("NODE_ENV", "production");
  expect(previewEnabled()).toBe(false);
  expect(snapshotDir).toThrow();
  vi.stubEnv("NODE_ENV", "development");
  expect(snapshotDir()).toBe(previewDir);
  vi.stubEnv("K_SERVICE", "test-service");
  expect(previewEnabled()).toBe(false);
  vi.stubEnv("K_SERVICE", "");
  vi.stubEnv("OKR_STORAGE", "firestore");
  expect(previewEnabled()).toBe(false);
});

it("excludes demo and file stores from the deployment context", () => {
  const docker = readFileSync(".dockerignore", "utf8").split(/\r?\n/);
  expect(docker).toEqual(expect.arrayContaining([".local-preview", "data", ".env", ".env.*"]));
  expect(readFileSync(".gitignore", "utf8")).toMatch(/^\.local-preview\/$/m);
});
