import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { knownCollections, stopOnUnknownCollections } from "../../scripts/firestore-collections.mjs";

const url = "https://firestore.example/v1/projects/p/databases/(default)/documents";
const pages = (...bodies: object[]) => {
  const request = vi.fn();
  for (const body of bodies) request.mockResolvedValueOnce(new Response(JSON.stringify(body)));
  return request;
};

it("passes when every collection is known, reading all pages", async () => {
  const request = pages({ collectionIds: ["okrAdmin"], nextPageToken: "next" }, { collectionIds: ["quarterWorkspace"] });
  await expect(stopOnUnknownCollections(url, "token", request)).resolves.toBeUndefined();
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[0][0]).toBe(`${url}:listCollectionIds`);
  expect(JSON.parse(request.mock.calls[1][1].body)).toMatchObject({ pageToken: "next" });
});

it("stops and names a collection nobody has decided about", async () => {
  await expect(stopOnUnknownCollections(url, "token", pages({ collectionIds: ["okrAdmin", "newThing"] })))
    .rejects.toThrow(/nothing was changed.*newThing/);
});

it("stops when the collections cannot be listed", async () => {
  const request = vi.fn().mockResolvedValue(new Response("denied", { status: 403 }));
  await expect(stopOnUnknownCollections(url, "token", request)).rejects.toThrow("403 denied");
});

it("lists every collection the app writes", () => {
  const files = ["src", "local"].flatMap((root) => readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((name) => /\.(ts|tsx|js|jsx|mjs)$/.test(name) && !name.includes(".test."))
    .map((name) => path.join(root, name)));
  const used = new Set(files.flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/["'`]((?:okr[A-Z]|engineering[A-Z]|quarter[A-Z])\w*)\//g)].map((match) => match[1])));
  expect(used.size).toBeGreaterThan(8);
  expect([...used].filter((name) => !knownCollections.includes(name))).toEqual([]);
});
