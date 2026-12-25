// Every top-level collection the app writes. A new one belongs here, in the table in
// DATA_STRUCTURE.md, and in a decision about whether the scripts copy or clear it.
export const knownCollections = [
  "okrAdmin",
  "okrAdminEvents",
  "okrSnapshots",
  "okrPeriodSnapshots",
  "okrDrafts",
  "okrProgressNotes",
  "okrSnapshotVersions",
  "okrFeedback",
  "engineeringMonths",
  "quarterWorkspace",
  "quarterRevisions",
  "quarterDrafts",
  "quarterTranslations"
];

/** Throws before anything is read or written if the database holds data these scripts were not written for. */
export async function stopOnUnknownCollections(documentsUrl, accessToken, request = fetch) {
  const collections = [];
  let pageToken = "";
  do {
    const response = await request(`${documentsUrl}:listCollectionIds`, {
      method: "POST",
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ pageSize: 300, ...(pageToken ? { pageToken } : {}) })
    });
    if (!response.ok) throw new Error(`Firestore list collections failed: ${response.status} ${await response.text()}`);
    const body = await response.json();
    collections.push(...(body.collectionIds ?? []));
    pageToken = body.nextPageToken ?? "";
  } while (pageToken);

  const unknown = collections.filter((id) => !knownCollections.includes(id));
  if (unknown.length > 0) {
    throw new Error(`Stopped, nothing was changed. This script does not know these collections: ${unknown.join(", ")}. ` +
      "Decide what should happen to them, then add them to scripts/firestore-collections.mjs and DATA_STRUCTURE.md.");
  }
}
