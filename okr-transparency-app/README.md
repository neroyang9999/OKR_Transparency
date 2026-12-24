# Engineering OKR Operating App

Internal Engineering OKR operating system for drafting, publishing, alignment, weekly progress, attention review, and safe team-scoped rollback.

[更新和发布流程](docs/RELEASE_CLOUD_RUN.md) · [生产台账](docs/RELEASES.md) · [功能变更](CHANGELOG.md) · [数据结构、备份与恢复](DATA_STRUCTURE.md)

## Which System Owns Which Quarter

Three systems run side by side. **`local/` (imported as `@lab`) is production code**, despite its name.

| System | Code | Quarters |
| --- | --- | --- |
| Quarter workspace | `local/` | 2027 Q1 onwards: master plan, team and personal OKRs, monthly reports, organization |
| Engineering reports | `src/lib/engineering`, `src/app/engineering` | The master plan up to 2026 Q4; only December 2026 still takes reports |
| Team OKRs | `src/lib/okr`, `src/components/okr-*` | Team and personal OKRs up to 2026 Q4 |

New features go into the quarter workspace only. The two older systems get fixes only. The sections on page editing, data entry and progress notes below describe the team OKR system.

## Local Development

```powershell
npm install
npm run dev
```

Open `http://localhost:3000`.

For the local page-editing prototype on Windows, you can also run:

```powershell
.\start-local.cmd
```

Then open `http://127.0.0.1:3001/?mode=edit&team=Software`.

## Version and Change Management

The project follows Semantic Versioning (`major.minor.patch`). `package.json` is the single source of truth for the application version; the UI reads the version from it directly, and `package-lock.json` must stay synchronized.

Every user-facing change must first be added under `Unreleased` in `CHANGELOG.md`. For a release:

1. Choose the SemVer increment: patch for compatible fixes, minor for compatible features, major for breaking changes.
2. Update `package.json` and `package-lock.json` to the same version.
3. Move the relevant `Unreleased` entries into a dated `vX.Y.Z` section.
4. Run `npm test`, `npm run lint`, and `npm run build` before merging into `main`.
5. Use a release commit such as `Release vX.Y.Z`; create and push a matching Git tag only when the release is deployed.

## Authentication and Permissions

In the quarter workspace, the lead and the members of Engineering itself are the CTO and the VPs. They publish the master plan, create and start quarters, and can own master KRs. Team leads run their team's plan, and members their personal OKRs. Administrators can also change, stop, restore and hand over anyone's OKRs, manage accounts and the organization, and close or archive quarters.

All OKRs, personal ones included, are visible to everyone with access to the app. JSON APIs, feedback submission, editing, publishing, rollback, and admin configuration require authentication.

Google OAuth is the normal identity source. Configure:

- `AUTH_SECRET`
- `AUTH_GOOGLE_ID`
- `AUTH_GOOGLE_SECRET`
- `OKR_ALLOWED_GOOGLE_DOMAINS` (defaults to `unitxlabs.com`)

Google OAuth callback URL:

`http://localhost:3000/api/auth/callback/google`

While Google OAuth is not configured, local development can use the credentials fallback. In non-production, the default fallback is `admin` / `1234`; set `OKR_LOCAL_ADMIN_USERNAME` and `OKR_LOCAL_ADMIN_PASSWORD` to override it. Production Cloud Run uses IAP as the required identity boundary.

Google sign-in is accepted when the email matches `OKR_ALLOWED_GOOGLE_DOMAINS` or an enabled user in the admin config. The admin backend stores role rules in `data/okr-admin-config.json` for local file storage and `okrAdmin/config` for Firestore storage:

Accounts in `OKR_ALLOWED_GOOGLE_DOMAINS` that are not present in the admin config receive read-only access. They can browse OKRs but have no team membership, owner aliases, edit, publish, progress-update, or admin permissions. Explicitly disabled accounts remain blocked.

- `super_admin`: all admin, edit, publish, and rollback permissions.
- `team_leader`: edit and publish assigned teams.
- `user`: edit only OKR/KR records whose owner matches one of their `ownerAliases`.

The quarter workspace takes team leads and members from its own organization, not from these fields. There, team leads and administrators may file progress on behalf of an owner, and the CTO and VPs may file on master KRs.

`OKR_ADMIN_TOKEN` remains available as a break-glass fallback for API calls. In production, keep it in Secret Manager and leave the token UI hidden unless `NEXT_PUBLIC_ENABLE_ADMIN_TOKEN_LOGIN=true` is intentionally set.

For the Cloud Run deployment, Identity-Aware Proxy (IAP) protects the whole app first. The app verifies the signed `X-Goog-IAP-JWT-Assertion` issuer, audience, algorithm, expiry, subject, and email before mapping that identity to the admin-role config. The unsigned IAP email header is never trusted.

Admin configuration must retain at least two enabled system administrators with valid email addresses. A signed-in administrator cannot delete, disable, or demote their own account; the admin-token break-glass path may be used only to bootstrap two real administrator accounts.

## Admin Operating Console

`/admin` is organized around five administrator jobs:

- Runtime status: the current quarter and what needs attention. Once the workspace holds a quarter, this means master KRs without a team, updates missing for the month being reported, personal OKRs included (with a reminder list to copy), and KRs whose owner's account is disabled.
- Periods: open a quarter for drafting, start it, close it, and lock it. Starting a quarter moves the previous one to closing; locking it afterwards is a manual step.
- Organization and access: maintain teams and members by quarter and month, merge and split teams, hand over KRs, and manage account roles and effective permissions.
- User feedback: review and search authenticated feedback with its submitter, source page, and timestamp.
- Audit and recovery: filter events, compare a saved team version with current records, roll back a scoped version, and export a full backup.

Admin configuration is normalized to v2 when read. Legacy JSON remains readable and is only rewritten after an administrator explicitly saves. v2 uses one period state (`planned`, `setting`, `active`, `closing`, or `locked`), removes the unused legacy permission list, and adds a revision number so stale admin saves are rejected instead of silently overwriting newer configuration.

## My Action Center

`/my` is the signed-in user's focused operating view for one selected quarter. From 2027 Q1 it opens the quarter workspace; the rest of this section describes earlier quarters. It derives four lists from existing OKR, progress-note, draft, owner, and permission data:

- My KRs: published KRs whose owner matches the user's configured aliases.
- Update due: owned KRs with no record or parent-Objective progress activity for more than seven days.
- Risks and decisions: owned KRs that are Yellow/Red or contain risk or decision-needed context.
- Review queue: unpublished team drafts inside a team leader's or system administrator's publish scope.

What a period asks for depends on its stage: update-due and risk items appear only while it takes check-ins (in progress or closing), review items only while it takes OKR changes (drafting or in progress), and a period taking OKRs in which the user owns nothing asks them to add their KRs.

The action center does not maintain a second task model. Its links open the existing member-scoped editor, team draft editor, and OKR detail pages.

## Storage

`OKR_STORAGE` controls persistence:

- `file`: local `data/*.json`; default for local development.
- `firestore`: Google Firestore Native mode; default on Cloud Run when `K_SERVICE` is set.

The quarter workspace and the December 2026 reports exist only in Firestore. Every collection, who writes it, and whether a script may delete it is listed in [DATA_STRUCTURE.md, section 13](DATA_STRUCTURE.md#13-firestore-集合一览).

Point-in-time recovery (7 days) and a daily backup (kept for 14 days) were enabled on 2026-12-22 for the production `(default)` database. [Section 14](DATA_STRUCTURE.md#14-备份与恢复) explains how to restore into a separate database. The full export in the admin console is a readable copy; nothing can import it.

Production has run on Firestore since the July 2026 cutover, so this is history rather than a
step to perform -- `deploy/scripts/provisioning/okr_migrate_data.sh` is the run that did it.
To seed a *new* environment from local JSON state:

```powershell
$env:OKR_STORAGE = "firestore"
$env:FIRESTORE_PROJECT_ID = "<gcp-project-id>"
npm run migrate:firestore
```

## Page Editing

Authorized users can add `mode=edit` to the overview page to edit OKRs directly in the browser. Drafts and published snapshots are saved through the configured storage backend.

## Data Entry

OKRs are created and maintained directly in the browser page editor. The app no longer imports OKRs from Google Docs or CSV files.

Drafts are saved first. Publishing writes normalized OKR records into the selected period's snapshot, which is where every page and API reads that period from. A period nobody has published into is empty, and its drafts start blank. Rollback restores a selected team-and-period version without changing other teams.

Objective, KR, risk, and decision text supports Chinese and English versions. The editor detects the language actually entered instead of assuming it from the page language, keeps acronym-only values unchanged, and generates the other language through Cloud Translation when running on GCP. Machine translations can be edited and are never overwritten after a user changes them. Translation failure never blocks saving the original text.

Publishing validates the complete candidate graph before any public data changes. Structural Objective/KR relationships use `parent_id`; cross-team alignment uses `aligned_to_id`. Every publish stores a team-and-period version. Each period snapshot carries its own optimistic lock: a publish or progress update that loses a race re-reads the period and retries, and is rejected rather than overwriting newer data if it keeps losing.

After a change to the default period lands, the same records are copied to `okrSnapshots/current`, stamped with the period. That copy exists so rolling back to a build that still reads it shows current data; a failed copy is logged and does not fail the change. Builds up to v0.8.7 treated an unstamped `current` as the default period's source of truth and could lose a concurrent update in its period snapshot, so until a period snapshot is first written by a newer build (which marks it `authoritative`), the default period is read from an unstamped `current`. Structural parents must be Objectives in the same team. When a republished parent team removes an alignment target, child-team Objectives are kept but their optional `aligned_to_id` is cleared with a warning (`ON DELETE SET NULL`).

The older team OKRs in production can be inspected and reset without touching admin configuration, users, feedback, or audit events. This is not a full reset: the quarter workspace (2027 Q1 onwards) and the December 2026 reports are left as they are.

```powershell
npm run reset:firestore-okrs -- --project=knowledge-base-496322
npm run reset:firestore-okrs -- --project=knowledge-base-496322 --write --confirm=DELETE_PRODUCTION_OKR_DATA
```

The first command is always read-only. The write command backs up the raw Firestore documents under `data/firestore-reset-backups/`, deletes only OKR snapshots, period snapshots, drafts, progress notes, snapshot versions, and the legacy rollback snapshot, then verifies that none remain. It stops before doing anything if the database holds a collection missing from `scripts/firestore-collections.mjs`.

KR publishing requires a title and owner. Baseline, target, dependency, risk, and decision fields remain compatible with historical snapshots but are optional; detail views show them only when they contain data. Weekly KR updates can change actual value, progress, confidence, risk, next steps, and an evidence link in one action.

Local data repair and migration commands:

```powershell
npm run repair:okr-graph
npm run repair:okr-graph -- --write
npm run migrate:alignment-edges
npm run migrate:alignment-edges -- --write
```

Both write modes preserve the previous JSON files under `data/repair-backups/`.

## Cloud Run Deployment

The production deployment target is the `knowledge-base-496322` GCP project:

- Project ID: `knowledge-base-496322`
- Runtime: Cloud Run
- Image registry: Artifact Registry `unitx-internal`
- Auth boundary: IAP, default `domain:unitxlabs.com`
- Storage: Firestore
- Bilingual content: Cloud Translation Advanced using the Cloud Run service identity

Releasing a new version follows **`docs/RELEASE_CLOUD_RUN.md`**: Cloud Build produces an image,
Cloud Run takes it as a candidate revision at 0% traffic, and traffic shifts only after the
candidate has been checked. Nothing else is needed to ship.

Custom-domain setup, DNS ownership handoff, certificate verification, and agent stop conditions
are documented in **`docs/CUSTOM_DOMAIN_SETUP_RUNBOOK.md`**.

The infrastructure itself was created by the gcloud scripts in
`deploy/scripts/provisioning/`, which are the only record of how it was set up.
`okr_finish_prod.sh` is the one that produced the configuration running today.

To see which version is live: `gcloud run services describe okr-transparency-app
--project=knowledge-base-496322 --region=us-west1 --format='value(status.traffic)'`.

`deploy/scripts/push-image.ps1` builds and pushes an image with local Docker. It is a one-off
alternative that skips the Cloud Build dependency cache, so releases should use the runbook.
