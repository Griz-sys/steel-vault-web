# Changes – 2026-01-11

## Technical
- Admin creation: ensured Client PM creation works end-to-end and removed placeholder overlay
  - Updated AddClientPM dialog to auto-generate a temporary password and load clients on open
    - src/app/dashboard/admin/creation/AddClientPMDialog.jsx
  - Added robust error handling and removed the stray "Client PM Dialog Placeholder" overlay
    - src/app/dashboard/admin/creation/page.tsx
- Admin creation: filtered Client PM dropdown by selected client when adding/editing projects
  - Reload project-related lists whenever the dialog opens and carry clientId on Client PM rows
  - Cleared stale Client PM selection when client changes and filtered options accordingly
    - src/app/dashboard/admin/creation/AddProjectDialog.jsx
- Admin creation: preserved and reloaded client folder structure on edit
  - Expanded /api/clients GET to return configuration, ccListData, folderStructure, companyName, notes
    - src/app/api/clients/route.js
  - Hydrated clientStore.folderStructure from the selected client and auto-opened the folder UI on edit
  - Reset folder structure for brand new clients so it doesn’t leak from previous edits
    - src/app/dashboard/admin/creation/AddClientDialog.jsx
- API: fixed Next.js 15 params handling warning for client PATCH/DELETE
  - Updated dynamic route handlers to await context before reading params.id
    - src/app/api/clients/[id]/route.js
- Publish Drawing: made all uploads use explicit Browse buttons for better hosted-browser compatibility
  - Excel upload
    - Switched visible control to a button that programmatically clicks a hidden file input
    - Kept existing parse-excel job enqueue + polling logic; Attach .xls File still uses parsed rows
  - PDF drawings upload
    - Same hidden-input + Browse button pattern, plus validation for required pre-steps
  - Extras & 3D model attachments
    - Applied the same hidden-input + Browse button pattern to both upload controls
    - Kept existing state wiring so attachments appear exactly as before
  - File: src/app/components/ProjectComponent/PublishDrawing.jsx

## Non-technical / Behavioural
- Clarified why the "Attach" button could stay disabled on the hosted site:
  - Pre-conditions (Client → Project → Package → Project No) must be satisfied before enabling uploads.
  - Excel Attach only enables after the parse-excel background job succeeds and returns rows.
- Improved UX and debuggability around hosted issues:
  - Added alerts for Excel parse job failures and timeouts instead of silently leaving the UI unchanged.
  - Standardized all upload interactions around a consistent Browse + Attach pattern to avoid browser quirks.
- Ensured admin edit flows feel consistent:
  - Editing a client now always shows current folder structure and configuration, making iterative tweaks safer.
  - Project creation/editing now only shows Client PMs that belong to the selected client, reducing selection errors.

# Changes – 2026-07-07

## Technical
- Document log: restricted the "published drawings" table to transmittal ZIP uploads only
  - Filtered to `logType === 'TRANSMITTAL'`, excluding per-file uploads, `DRAWING_PUBLISH` summary logs, and admin/employee uploads
    - src/app/components/ProjectComponent/viewPublishedDrawing.jsx
- Publish Drawing flow: automatic reset of in-progress submittal state
  - Closing the publish-result modal after a successful publish now clears the drawing store and navigates back to the Publish Drawing page
    - src/app/components/ProjectComponent/TransmittalForm.jsx (`handleClosePublishModal`)
  - Added a global watcher mounted in the dashboard layout: navigating to any page outside the publish-drawing flow now resets the drawing store, so re-entering the flow later always starts clean
    - src/app/components/DrawingStoreResetWatcher.jsx (new)
    - src/app/dashboard/layout.jsx
- Revision conflict detection: re-uploading the same revision as the last published one is now flagged instead of silently accepted
  - Same-revision case now sets a "Revision 'X' has already been uploaded" conflict (shown with the existing yellow drg-conflict highlighting) instead of returning early with no warning, for both letter and numeric revisions and the DB-comparison fallback path
    - src/app/components/ProjectComponent/PublishDrawing.jsx
- Transmittal email: editable TO field + CC picker for multiple Client PMs
  - TO field changed from read-only text to removable chips (auto-fetched TL + Client PM emails), so any recipient can be excluded from a given submittal
  - Added a "+ Add Client PM to CC" dropdown listing every Client PM for the project's client (excluding whoever's already in TO), toggled in/out of the CC field
    - src/app/components/ProjectComponent/TransmittalForm.jsx
- Multiple Client PMs per project (was previously a single `Project.clientPm` value)
  - Added `ProjectClientPM` join table (projectId + userId) with cascade delete on both sides; kept the legacy `Project.clientPm` column in sync (first assigned PM) for backward compatibility; migrated all existing single assignments into the join table
    - prisma/schema.prisma, prisma/migrations/20260703061513_add_project_client_pm_join_table
  - `/api/projects` (GET/POST) and `/api/projects/[id]` (GET/PATCH) now read/write the full `clientPMs` array via `clientPmIds`
    - src/app/api/projects/route.js, src/app/api/projects/[id]/route.js
  - `/api/rfi` visibility filter and "new RFI" email notification now cover every assigned PM, not just one
    - src/app/api/rfi/route.js
  - Admin project dialog: Client PM field changed from a single `<select>` to a multi-select checklist
    - src/app/dashboard/admin/creation/AddProjectDialog.jsx
  - New shared helper for reading single/multi Client PM data consistently across the app
    - src/lib/clientPmUtils.js (new)
  - Project visibility for Client PM users (Dashboard, design-drawing pages, Client RFI page) now checks membership in the full PM list instead of a single equality check
    - src/app/components/HomeComponent/Dashboard.jsx, src/app/clients/design-drawing/page.jsx, src/app/components/ClientComponent/DesignDrawing.jsx, src/app/components/ProjectComponent/rfi/ClientRFIPage.jsx
  - Submittal email TO field and PDF/Excel "FABRICATOR CO-ORDINATOR" header now include every assigned PM (name list / all emails) instead of one
    - src/app/components/ProjectComponent/TransmittalForm.jsx, src/app/dashboard/documentlog/[id]/page.jsx, src/app/dashboard/complete-log/page.jsx
- Document log: "View All Files" searchable popup + exact file↔ZIP linking
  - Added a button that opens a searchable list of every individual file published for a project (drawing no, revision, and which transmittal ZIP it was sent in)
    - src/app/dashboard/documentlog/[id]/page.jsx
  - Added `ProjectDrawing.documentLogId` (nullable FK to `DocumentLog`, `ON DELETE SET NULL`) so a file's exact ZIP is recorded, not just approximated
    - prisma/schema.prisma, prisma/migrations/20260703075252_add_document_log_link_to_project_drawing
  - The ZIP-upload background job now stamps `documentLogId` onto the exact `ProjectDrawing` rows bundled into it, server-side, in the same job that creates the `DocumentLog` record (no separate client-side call, so it can't be skipped by a stale browser bundle)
    - src/lib/jobs/uploadJob.js, src/lib/uploadToS3.ts, src/app/api/upload/route.js, src/app/components/ProjectComponent/TransmittalForm.jsx
  - Fixed a matching bug where untrimmed whitespace in revision values (e.g. `"  A   "` vs stored `"A"`) caused the link to silently match zero rows; both `drgNo` and `revision` are now trimmed before matching
    - src/lib/jobs/uploadJob.js
  - Files published before this change fall back to a best-effort match (same submittal package, closest transmittal date), visually marked with `~` to distinguish from an exact link

## Non-technical / Behavioural
- The "published drawings" list now only shows actual submitted transmittal ZIPs, not every internal upload/log entry — much less noise.
- Publishing a transmittal now leaves no residue: closing the success popup (or navigating away entirely) always returns you to a clean Publish Drawing page for the next submittal.
- Re-uploading a drawing revision that's already been published is now caught and flagged, instead of quietly passing through unnoticed.
- You can now remove the TL or a Client PM from the TO list before sending a submittal email, and add any of the client's other PMs to CC.
- A project can now be assigned to multiple Client PMs: all of them see the project on their dashboard, and all of them receive submittal emails.
- The document log has a new "View All Files" search popup, and — going forward — it shows exactly which ZIP each file was sent in, not just a best guess.
