# Changelog

All notable product changes are recorded here. This project follows Semantic Versioning.

## Unreleased

- Let everyone in Engineering fill in at the same time. A draft is now saved on its own instead of together with everybody else's work, so typing no longer slows down submitting, and an open page only receives the quarters that changed. Existing drafts carry on. After a rollback, earlier versions show drafts as they were before the upgrade.

## v0.20.0 - 2026-12-30

- Point from every page of the quarter in progress to the one being planned, until that quarter starts. The site opens on the quarter in progress, which said nothing about the next one.
- Keep asking for plans that are missing once the quarter runs. Team leads see in its first month which team has not published OKRs of its own, and members without any OKR are told what they can write instead of that nothing is due.
- Drop the full-page button and the OKR ID from the details of a team OKR up to 2026 Q4. Its related items and the copied link open in the same drawer.
- Let people file monthly progress from their own page, for team and personal KRs, and come back to it afterwards. The team page links to it, and its "My tasks" include personal KRs in that team.

## v0.19.0 - 2026-12-25

- Give administrators an "Admin" button in the top bar of every page, and the admin console a way back.
- Tidy up the admin console: a slim header and navigation, a save bar that stays in view, one colour for what is selected, open feedback counted in the navigation, and sections that can be linked to. The log names who did what, in Chinese.
- Replace "配置 revision" in the advanced settings with who last changed the configuration and when, plus a "配置序号" explained as separate from the system version.

## v0.18.0 - 2026-12-24

- Store a quarter compressed once it comes close to the 1 MiB a Firestore document can hold, so that publishing and monthly updates keep working when everyone writes personal OKRs. Smaller quarters are stored as before. After the first compressed save, versions before this one can no longer open the quarter workspace, its other quarters included.
- Remind people on "My actions" of the last month of the quarter before while that quarter is closing, and open that month with one click.
- Count only a person's own KRs in every reminder about a missing month, also within a quarter. Whoever had the KR that month is asked, as on the administrators' reminder list. Contributors are not, but can still file and still see these KRs among their updates.

## v0.17.0 - 2026-12-24

- Take personal OKRs along when someone changes teams and is left with one, in this quarter and the next, including those written until the change applies. A KR a team wrote itself goes over completely when it is handed to another team, so its new lead can change it.
- Let the present lead, owner and members go on as before while a handover, a new lead, a merge or a new team is entered for a later month. The admin console shows what is entered for later months next to each team. It stays entered as the difference it makes, so people who join, leave or take over now do so in later months as well.
- Merge teams from the admin console, with the former lead staying in charge of the own KRs unless told otherwise. Teams that have the same KR can be merged, and each copy says where it came from. The organization drawer of the workspace is gone; its entries lead to the admin console.
- Keep a team form and the split wizard valid when someone files a report or changes another team in the meantime. Only a change to the same team asks to start over.
- Write in the history of a KR what a change did, before and after, and tell people on "My actions" when someone else changed a KR they own, contribute to or are aligned with.
- Turn checks that got in the way into hints: weights no longer have to add up to 100%, a KR with the same name as another one can be published, and rows that were never filled in are left out. A KR identical to a stopped one points to restoring it.
- Create the next quarter with one button instead of a year and a quarter to choose. Months that have not started say so and no longer offer a form.

## v0.16.1 - 2026-12-24

- Record why a save was refused, without names or OKR text, and send the owner a mail when the service fails, several saves are refused, a quarter gets too large or the account roster stops updating. A failure while creating or starting a quarter is no longer reported as an ordinary refusal.

## v0.16.0 - 2026-12-24

- Open every page on the month whose progress is due. During the first ten days of a month that is the month before, for filing, batches, acceptance, the meeting view and the counts, while plans, owners and teams are always today's. A KR that has just started says from when it is due, a report missed before a handover stays with the person who had the KR, and a form left open past the tenth keeps its month. Before, "My actions" and the meeting view moved on to the new month on its first day.
- Offer "Latest progress" next to the months on the alignment map, the statistics and the search as well, and use a month everywhere once it is picked.
- Show under each master KR how many KRs support it and how many of those are updated, personal ones included, with their latest result and its month one click away. The score stays the one its owner reports.
- Say how many KRs a mean covers when some have no score yet.
- Include members' personal KRs in the team lead's follow-up and in the list for reminders. The administrators' item about missing updates now opens a search that lists them all.
- Give team leads who are also a CTO, a VP or an administrator the follow-up list for all of Engineering.
- Keep the report for last month valid when a criterion is reworded, without new figures, before that report is in.

## v0.15.0 - 2026-12-23

- Let members align a personal OKR with the Engineering master, other teams' KRs and colleagues' personal KRs, with their own team listed first. An item that is stopped later no longer blocks saving the plan.
- Give every step a way back. Whoever may change a KR can stop and restore it, personal KRs included. A team lead can return a master KR claimed by mistake until it has progress. Administrators can correct, stop, restore and hand over anyone's personal KR.
- Treat the lead and members of Engineering as the CTO and VPs, kept in the admin console under organization. They publish the master, create and start quarters, and can lead master KRs themselves. Closing and archiving stay with administrators. A master KR handed to Engineering no longer falls back to unassigned.
- Publish a plan while others claim or hand over its KRs. Only fields changed on both sides ask which version to keep.
- Keep rights with whoever has a KR now, let stopped KRs follow their objective without holding up a plan, and stop offering them for claiming. Refuse changes without content, which could break the organization page.
- Point team leads to their team plan first, tell members what to write while a quarter is being planned, and list who has no personal OKR yet as an optional reminder.
- Remember each person's language. Links no longer carry one, so opening a colleague's link does not switch it, and the pages someone moves to stay in the language they chose. Browsers without any Chinese start in English.
- Show 2027 Q1 goals, criteria, progress and open issues in the reader's language, Chinese or English, with the original at hand. Claiming, handing over, planning, reporting and details are now fully in English too, including the reasons why something could not be saved. A KR typed again in its translated form is recognised as the same one.

## v0.14.1 - 2026-12-23

- Keep the very first character typed into a new monthly update. v0.14.0 was built but not deployed because of this.

## v0.14.0 - 2026-12-23

- Save workspace drafts after a short pause instead of on every keystroke, keep typing through lost connections and expired sign-ins, and offer a choice when two people changed the same draft. Publishing no longer fails because someone else published first.
- Let team leads and administrators file progress for an owner, with the record showing who filed it, and let the Engineering lead maintain the master plan. A closing quarter can still change who reports.
- Show personal OKRs to everyone in the workspace, count them in team statistics, and give company colleagues without an account the live quarter read-only instead of an outdated copy.
- Starting a quarter moves the previous one to closing, 2026 Q4 included. Pages open on the quarter in progress, and months left unreported stay visible. In 2026 Q4, My actions lists only the December updates due on the Engineering master.
- Keep organization changes working when someone has left or was just added, keep KR owners when a team is split, spread a team over existing teams, and let merged members move on.
- Rewording a KR keeps its reports. A real change of target asks for a review with the previous answer filled in.
- Show administrators what is still missing in the current quarter, with a reminder list to copy. Release builds now stop when private Engineering snapshots are incomplete.
- Keep a form open while colleagues save other things. When the same KR or team changed, close it and name who changed it instead of overwriting their version. Submitting progress no longer clears text typed meanwhile or in another tab.
- List only the December results still missing from the Engineering master in 2026 Q4 My Actions, and include them in the administrators' reminder list.

## v0.13.1 - 2026-12-22

- Show the whole quarter on one Engineering table with full acceptance criteria, month-by-month scores and reasons for missing results. Summarise KRs by status, offer team shortcuts only in quarters that had teams, and use a compact quarter menu with its phase inside the button.

## v0.13.0 - 2026-12-22

- Import the existing 2027 Q1 Engineering plan once, retain milestones and revision history, and let teams claim master KRs and report progress once across both views.

## v0.12.1 - 2026-12-22

- Isolate organization types from web dependencies so the standalone AP roster script compiles, and check that build in CI.

## v0.12.0 - 2026-12-22

- Preview full and partial team splits or bulk KR handoffs, with explicit assignments and protection for archived periods and unsaved drafts.
- Manage quarter-effective team creation, renames, leads, membership and retirement with a change history and archived-quarter safeguards.
- List teams directly under Engineering from 2026 Q4, retire the Software group, and preserve the earlier reporting structure for historical quarters.

## v0.11.4 - 2026-12-22

- Let teams align objectives to same-quarter Engineering and other teams’ objectives or key results, with searchable targets and independent progress.

## v0.11.3 - 2026-12-21

- Keep the selected quarter across Engineering, My Actions, Team OKRs and Alignment. Show empty quarters without copying data, and let authorized editors start or resume a draft.
- Use the Engineering quarter menu beside the My Actions title and display its phase separately.
- Keep My Actions follow-ups and counts scoped to one quarter, simplify quarter labels to Planning, In progress and Archived, and remove the Engineering report shortcut.
- Show archived My Actions quarters as read-only KR history without follow-up, draft or publishing tasks.

## v0.11.2 - 2026-12-21

- Show full historical Engineering targets and translated monthly explanations alongside original reports while preserving all scores and disputed records.

## v0.11.1 - 2026-12-21

- Open the latest visible Engineering plan by default, show full bilingual Q4 criteria, preserve verified IAP identities for authorized December updates, and remove the master document and account-menu report shortcuts.

## v0.11.0 - 2026-12-20

- Keep drafts and reports in the selected quarter during slow, failed and repeated navigation.
- Share the quarter directory and lifecycle between administration and the existing OKR pages while preserving historical routes and scores.
- Support shared team results, monthly updates, issue resolution, personal objective inheritance and dated handoffs under verified account permissions.
- Restrict December backfill to individually approved results with no implicit change to legacy team permissions.

## v0.10.1 - 2026-12-20

- Update Next.js, Auth.js, image processing and CSS dependencies for security advisories. Use the same patched gaxios version for the Google API client and authentication library.

## v0.10.0 - 2026-12-20

- Preserve historical objective scores on text edits. Require an explicit choice for conflicting draft progress and reject outdated editors.
- Protect referenced goals and changes made after a deletion request. Commit the period snapshot, recovery point and draft or weekly note atomically in Firestore.
- Restore team goals separately from personal goals with a preview revision check and an undo point. Include Q4 engineering month entries in the admin backup.

- Separate personal and managed team drafts in My Actions. Explain current-roster counts, scope draft and weekly access, limit reads to relevant periods and goals, and carry matching quarters from Engineering.

- Reconcile check-ins before publishing and reject conflicting progress edits. Keep derived objective risks and scores in sync when published weights are available. Confirm risk removal and commit Firestore KR updates and weekly notes together.
- List unmatched published personal goals separately from the current team roster, without changing ownership or completion counts.

- Default My Actions to Follow-up, keep pending drafts separate and expand team publishing rosters on entry.

- Open identified OKR owners and team members in the personal OKR drawer without navigating away or clearing filters.

- Preview published personal OKRs in a side drawer and step through the team roster without leaving My Actions.

- Link member names and identified owners to published personal OKRs in the same team, quarter and language.

- Hide My KRs when all owned results need follow-up. Show leads team and member publication status by period.

- Combine overdue and at-risk KRs into one deduplicated follow-up filter in My Actions.

- Label unpublished drafts as “待发布” / “Pending publication” in My Actions.

- Refresh the Engineering board, team objectives and My Actions with grouped white cards, team avatars, percentage progress and task filters.
- Consolidate My Actions into one filterable task list with reporting coverage and team alignments available on demand. Open weekly updates on the selected KR when enabled.

## v0.9.2 - 2026-12-18

- Unify Engineering quarterly tables and show the latest submitted progress per KR.
- Keep native team editing and monthly meetings. Consolidate historical goals and results with details on demand.
- Limit selected archives to primary teams and exclude weekly estimates from closing scores.

## v0.9.1 - 2026-12-17

- Show historical Engineering objectives, key results and criteria in the selected language with expandable originals.
- Translate new monthly updates on save. Preserve the author's text during editing, language changes and translation outages.

## v0.9.0 - 2026-12-17

- Add the Engineering board with quarterly plans, monthly comparisons, source links and a presentation mode. Keep archived reports read-only and flag missing or conflicting results.
- Use the four-item navigation, put search on the right and group team statistics with Team OKRs. Keep team and quarter selections when following links.
- Guard team and personal draft saves and publishing against missing records and stale revisions. Preserve unchanged owners and check-in dates.
- Refresh monthly meetings after check-ins, exclude transferred work from due counts and show comparable progress separately.

## v0.8.11 - 2026-12-17

- Show member and owner names in the selected language. Use existing English names or local pinyin when needed, and support searches across both spellings. Roster previews refresh display names without changing accounts, ownership or access.

## v0.8.10 - 2026-12-17

- My Actions skips personal KR entry reminders for super admins without an assigned team. Draft reviews and reminders for existing KRs stay visible.

## v0.8.9 - 2026-12-17

- Administrators can preview the AP engineering roster in Organization & Access. The daily job reads a scoped Portal export, excludes Solutions, and flags changes to existing accounts for review. New ordinary accounts require an explicit switch after the first preview week.
- Concurrent configuration writes now check the Firestore document version before saving.

## v0.8.8 - 2026-10-10

- Let a quarter close while the next one is drafted. Periods now move planned → drafting → in progress → closing → locked, and two can be open at once: one being drafted or closing next to the one in progress. Drafting takes OKR changes but no check-ins; closing takes check-ins and scores while its OKRs stay frozen; planned periods are shown to administrators only. Starting a period moves the one in progress into closing instead of locking it, so Q4 OKRs can be written and published while Q3 progress is still being finished. The overview, progress cards, My Actions, the KR entry page, search and the alignment map follow the stage of the period being viewed, and My Actions lists every open period.
- Read every period from its own snapshot. Switching the default period used to show the previous quarter's OKRs as the new one, seed its drafts from them, and copy every other team's old records into it on the first publish. A new period now starts empty, concurrent publishes and check-ins into any period are serialised on that period's own lock instead of overwriting each other, and detail links carry their period.

## v0.8.7 - 2026-09-03

- Stop prefetching every team, period and KR detail link on the overview page. One load fired 63 requests in 15 sequential waves over 6.6 seconds, 59 of them link prefetches the server answered in 6-41ms each -- the wait was round trips, not work, and the waves were spaced at the round-trip time to the region. Because the page navigates by query parameter, each team, period and detail panel is a separate payload, so the request count grew with the org and the OKR tree. The detail panels, team sidebar, period switcher, language toggle and edit button no longer prefetch: 44 prefetch requests on a seeded org drop to 10. Clicking one of those links now costs a single round trip for a payload under a kilobyte. The top navigation still prefetches.

## v0.8.6 - 2026-08-22

- Make the alignment view's connector lines move with the cards they join. The lines were re-routed at a handful of sampled moments while the cards glide continuously, so a line stayed put while its card was already halfway across and then jumped to catch up. A route also changed shape as two cards levelled out, and a near-level pair on the outermost channel held a flat run before kinking beside it — the map's first row did that for less than a pixel of height difference. Lines now follow the cards every frame and settle onto a straight line as a pair levels out.

## v0.8.5 - 2026-08-21

- Fold the alignment view's second-level column into one collapsible band per team. Seventeen Objectives laid out flat pushed a carrier group a thousand pixels below the root it aligns to; bands past two Objectives now start folded, a fold holds until it is clicked open, and a search still pulls its match into view.
- Bring a focused chain onto one row. Hovering or pinning a card floats the rest of its chain alongside it instead of only fading the others out, and a folded band the chain runs through opens itself, so the Objective arrives rather than a "3 Objectives collapsed" strip.
- Draw everything aligning into one Objective as a single line under a single arrowhead. The alignment edges landing on one card previously fanned out into as many near-parallel neighbours, with their arrowheads stacked on one point; arrowheads also now take the colour of the line they belong to instead of always rendering black.

## v0.8.4 - 2026-08-21

- Stop pre-selecting an upper-level alignment target in a member's editor. Adding an Objective, opening the editor, and paste import no longer fill in the team's first Objective, so an alignment is only ever recorded when the member picks one. Alignments already published are unaffected.

## v0.8.3 - 2026-08-21

- Restore upper-level alignment for members: the picker matched candidates against the configured team owner label while publishing records the resolved owner display name, so every team with a configured leader offered its members no alignment target at all.
- Keep a leader's personal OKR out of the alignment targets offered to their team members.
- Show the resolved team owner in the alignment view group headers, matching the name every other view already shows.

## v0.8.2 - 2026-08-17

- Keep personal-scope OKRs out of the team overview and calculate team health from the records actually shown.
- Add Chinese guidance for Type and Confidence choices while preserving the existing stored values and publishing flow.

## v0.8.1 - 2026-08-14

- Publish the PR18 launch-hardening release and align the repository version with production.

## v0.7.11 - 2026-08-13

- Rebuild the OKR alignment view as three fixed columns (top-level team, second-level team, individual carrier group) carrying a single kind of edge, each routed through its own vertical channel.
- Scale the alignment canvas with the screen: columns fill the available width, and past a 1900px baseline cards, gaps, and type scale up together instead of leaving the map at laptop size on a large monitor.
- Compact the rows above the alignment canvas on short viewports, so a scaled 1080p laptop gains 84px of canvas and no longer scrolls the page to show it.
- Render the navigation bar identically on every route, and align the account, sign-in, and language controls with the navigation type size.

## v0.7.10 - 2026-08-12

- Hide the large unaligned-objectives warning list while preserving alignment data, summary metrics, map nodes, and publishing behavior.
- Add a paste-to-draft assistant that recognizes Objective/KR hierarchy, preserves the full pasted text, previews corrections, and supports append or confirmed replacement without auto-publishing.

## v0.7.9 - 2026-08-12

- Redesign My Action Center around a prioritized update, risk, alignment, and review inbox, with clear owner-mapping guidance.
- Add a permission-aware KR entry page that routes members and management roles into the correct editor scope.
- Hide weekly progress entry points, history, overdue actions, and stale-update health warnings when weekly progress is disabled, while preserving existing progress data and APIs.
- Hide empty optional OKR detail fields while preserving populated historical and weekly-update values.

## v0.7.7 - 2026-08-11

- Separate team and member Objectives with explicit scope and owner-email fields so refilling one scope cannot overwrite the other.
- Center each visual child group around its parent, indent child teams without changing organization ownership, and prevent nodes in shared columns from overlapping.
- Show member Objectives after their team Objective, collapsed by default, and keep zoom controls fixed to the lower-left viewport while the map is dragged.
- Allow explicitly enabled local credentials to remain on the same origin for stable local production-mode testing.

## v0.7.6 - 2026-08-11

- Keep each Objective under its configured organization hierarchy in the alignment map, while rendering explicit OKR alignment as a separate dashed arrow and leaving unaligned Objectives in their owning team.

## v0.7.5 - 2026-08-11

- Retry machine translation when source text is unchanged but the target-language value is missing.
- Log Cloud Translation failures without exposing OKR content and show editors that the original was saved without a translation.

## v0.7.4 - 2026-08-11

- Enforce same-team Objective/KR parent relationships and reject missing, duplicate, or self-aligned draft IDs before publishing.
- Build the active-period snapshot and period view from one candidate record set, and clear optional cross-team alignment when its target is removed.
- Add a dry-run-first Firestore OKR reset command with raw backup and post-delete verification.

## v0.7.2 - 2026-08-10

- Rename Integration Team / Integration Lead to System Team / System Leader and Platform Team / Platform Lead to Infra Team / Infra Leader without changing personnel assignments.
- Allow unconfigured `@unitxlabs.com` accounts to browse OKRs with no edit, publish, progress-update, or administration permissions.
- Show newly added members at the top of the admin member list, select them immediately, clear active search filters, and scroll them into view.
- Render the main OKR overview at 90% density on laptop-height desktop viewports while leaving mobile, large-screen, and admin layouts unchanged.
- Drive the alignment-map navigation from the configured organization hierarchy, remove obsolete teams, and add Software child-team views.
- Make baseline, target, KR confidence, risk, and decision details optional so simple OKRs can be published without advanced fields.

## v0.7.1 - 2026-07-15

- Use the verified company IAP identity throughout the online app without triggering a second Google OAuth login.
- Turn administrator feedback records into a two-state work queue with pending and completed filters.
- Allow system administrators to complete, reopen, and permanently delete feedback with confirmation and audit records.

## v0.7.0 - 2026-07-14

- Add a bilingual My Action Center that collects the signed-in user's owned KRs, updates overdue by more than seven days, and open risk or decision context.
- Add a team-scoped review queue for team leaders and system administrators with direct links to existing draft and progress editing flows.
- Preserve per-Objective draft and published status so review items clear after publishing and owner-scoped edits do not mark unrelated Objectives as draft.

## v0.6.2 - 2026-07-14

- Enforce team scope when team leaders or contributors update owner-scoped drafts and progress records.
- Verify signed IAP JWT identity claims and configure Cloud Run to fail closed when IAP authentication is enabled.
- Require two enabled system administrators and prevent administrators from deleting, disabling, or demoting themselves.

## v0.6.1 - 2026-07-14

- Add a persistent feedback entry point across user pages with bilingual submission UI and automatic page context.
- Store authenticated user feedback in local JSON or Firestore and restrict the feedback list to system administrators.
- Add a searchable user-feedback section to the admin console and include feedback in full backup exports.

## v0.6.0 - 2026-07-14

- Redesign the admin area as an OKR operating console with four task-oriented sections: runtime status, periods, organization and access, and audit and recovery.
- Replace passive configuration counts with actionable operational attention items and published-team/data-quality status.
- Add AdminConfig v2 read-time migration, a single period state, stable team IDs, configuration revisions, conflict rejection, and domain-specific audit summaries.
- Replace raw parent/color/role fields with structured controls, effective-access previews, account deactivation, and guarded permanent deletion.
- Add version impact previews before team-and-period rollback and expose storage/version information as read-only system context.

## v0.5.0 - 2026-07-14

- Separate structural Objective/KR relationships from cross-team alignment and repair legacy orphan records.
- Validate the complete OKR graph, required KR metrics, weights, ownership, and non-green risk context before publishing.
- Remove the hard-coded quarter and use admin-configured periods throughout the application.
- Add team-and-period snapshot versions, scoped rollback, and optimistic concurrency protection.
- Unify weekly KR updates with actual value, progress, confidence, risk, next steps, and evidence links.
- Add data-quality warnings, team search, destructive-action confirmations, and full JSON backup export.
- Validate admin periods, teams, users, references, and hierarchy cycles before saving configuration.
- Add deterministic repair and alignment migration commands with preserved local backups.

## v0.4.0 - 2026-06-24

- Add browser-based Objective and KR editing with draft and publish workflows.
- Add normalized publish safeguards and weighted Objective progress calculation.
- Add snapshot rollback data, period snapshots, and admin event history.
- Display the application version in the main navigation.

## v0.3.0 - 2026-06-17

- Add Google OAuth login with Auth.js.
- Add role-based permissions for `super_admin`, `team_leader`, and `user`.
- Keep OKR pages publicly visible while restricting edit, publish, sync, rollback, and admin configuration writes.
- Add admin user and role configuration with teams and owner aliases.
- Gate edit UI and write APIs through shared authorization helpers.

## v0.2.0 - 2026-06-17

- Limit OKR progress and weight inputs to 0-100.
- Derive Owner from the selected team instead of manual entry.
- Calculate Objective progress from weighted KR progress.
- Exit edit mode automatically after a successful publish.
- Add server-side draft and publish safeguards for normalized OKR data.
