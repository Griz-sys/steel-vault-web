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
