# Mobile QA: bug log

Exploratory testing of the frontend as a phone user. Devices: iPhone 13/14 (390x844), small
Android (360x740), tablet (820x1180), touch emulation, Chromium and WebKit (Playwright), all three
languages, both themes. Accounts: guest, fresh registration (no data), demo, project member
without manager rights, project manager, admin, plus a stress account (project with a
110-character name without spaces, 213 tasks, 31 members, HTML/emoji/RTL input).

Screenshots: `/private/tmp/claude-501/-Users-hevilim-Developer-dream-team/975557e0-8433-4e26-887a-327d8e5ec393/scratchpad/qa-mobile/`
(file names below are relative to it). Regression tests: `frontend/e2e/mobile/*.spec.ts`
(`npm run e2e`).

Severity: blocker / major / minor / cosmetic.

## Fixed

### M-01 (minor) Avatar initials built from punctuation and half an emoji
- Where: every avatar without a photo (`src/lib/user.ts`).
- Steps: register with the full name `<b>x</b> "'<script>alert(1)</script> 😀`, open the More sheet.
- Expected: letters. Actual: `<` plus a broken character (a split surrogate pair).
- Screenshot: `a1-cr-more-sheet.png`.
- Fix: initials take the first letter or digit of a word, by code point. Test: `layout.spec.ts`
  "avatar initials".

### M-02 (minor) Logging out fired a failing `POST /auth/refresh` (401)
- Where: More sheet / user menu > Log out (`src/api/auth.ts`).
- Steps: log out with the network tab open.
- Expected: one `POST /auth/logout`. Actual: the server closes the WebSocket with 4401 as soon as
  the session is revoked, the client answered with a token refresh that fails (console error,
  risk of a "session expired" path racing the logout redirect).
- Fix: the socket is closed before the logout request. Test: `shell.spec.ts` "logging out".

### M-03 (minor) Forgot password: confirmation screen showed the English default tab title
- Where: `/forgot-password` after submitting, in ru/kk.
- Expected: translated title. Actual: `DreamTeam: project management for student teams`.
- Fix: `AuthSuccess` sets the document title. Test: `errors.spec.ts` "forgot password".

### M-04 (minor) Malformed project/team id in the URL showed "500 Something went wrong"
- Where: `/app/projects/xyz/board` (API answers 422).
- Expected: the 404 page. Actual: the 500 page with "Reload the page", which can never help.
- Screenshot: `c1-iphone-en-light-demo-p-badid.png`.
- Fix: `QueryErrorPage` treats 422 on a page's main resource as not found. Test: `errors.spec.ts`.

### M-05 (minor) Tap targets under 36 px on touch screens
- Where: demo banner "Create an account" (20 px tall), show/hide password and clear-search
  buttons (32 px), "< Projects" back link in page headers (24 px), chat message menu (28 px).
- Fix: new `touch-hit` utility (grows the hit area to 44 px on coarse pointers without changing
  the layout) on the link-like ones; the in-field buttons are 40 px on touch.

### M-06 (major) Home dashboard: skeletons that never end when a request fails
- Where: `/app`, "Upcoming deadlines" card and the four summary tiles.
- Steps: make `GET /projects` (or `/tasks/mine`) answer 500, open the dashboard.
- Expected: an error with Retry, the rest of the page settles. Actual: the deadlines card (and
  the tiles when tasks fail) shimmer forever.
- Screenshot: `r1-F-home-projects-500.png`.
- Fix: the deadlines card renders from whatever loaded, the tiles are hidden when the tasks
  request failed (the card below shows the error and Retry). Test: `errors.spec.ts` "dashboard".

### M-07 (major) Tapping a tab during a network blip replaced the whole app with "500"
- Where: any first visit to a section (route chunks are lazy), offline or on flaky Wi-Fi.
- Steps: open `/app`, go offline, tap Projects.
- Expected: a connection message and a retry, or a silent retry. Actual: full-screen
  "500 Something went wrong. Your data is safe", no navigation.
- Screenshot: `r1-I-offline-projects.png`; after: `off-cr-offline-teams-chunk.png`.
- Fix: route chunks are retried twice (`src/app/router.tsx`), and a chunk that still cannot be
  loaded shows a "No connection" screen with "Try again" (new keys `errors:pages.offline.*`).
  Test: `errors.spec.ts` "a page whose code cannot be downloaded".

### M-08 (minor) Board: column counters wrapped digit by digit
- Where: board, phone column switcher, a column with 100+ tasks (also 2 digits in kk/ru).
- Actual: "200" rendered as "20 / 0", "12" as "1 / 2".
- Screenshot: `st-cr-android-board.png`.
- Fix: the counter no longer shrinks. Test: `layout.spec.ts` "three-digit column counters".

### M-09 (major) Phone Back button left the page (or the site) while a sheet was open
- Where: More sheet, search palette, notifications sheet, full-screen file preview.
- Steps: open the app from a link, tap More (or Search, the bell, a file), press Back.
- Expected: the overlay closes. Actual: the browser navigated to the previous page; when the
  app was the first entry (QR code!) the user left the site.
- Fix: these overlays are history entries now (`useHistoryOverlay` / `useHistoryValue` in
  `src/components/layout/useHistoryOverlay.ts`): Back closes them, links inside replace the
  overlay entry so no dead entries stay behind. Tests: `shell.spec.ts`, `files.spec.ts`.
- Not covered: ordinary form dialogs, see O-01.

### M-10 (major) List view of the board broke at 360 px in Russian
- Where: project > Board > List, ru (and partly kk), 360 px.
- Actual: "Доска / Список" switcher wrapped letter by letter ("Доск" / "а"), the sort direction
  button stuck out of the screen and the whole page scrolled sideways (380 px wide).
- Screenshot: `frontend/test-results` run of `layout.spec.ts`; after: `fix-list-ru.png`, `fix-list-kk.png`.
- Fix: `Segmented` options never wrap inside a word, both toolbars wrap as rows.
  Test: `layout.spec.ts` "no sideways scrolling".

### M-11 (minor) AI planner: review toolbar wider than a 360 px screen
- Where: project > AI > Planner after a plan is drafted, ru.
- Actual: "Добавить задачу" + "Отказаться от плана" did not wrap, the page became 373 px wide.
- Screenshot: `ai-cr-planner-result.png`.
- Fix: the button group wraps. Test: `layout.spec.ts` "AI plan review fits the screen".

### M-12 (major) Tablet: pages with a table scrolled sideways by 276 px
- Where: project > Members at 820 px (any `Table` wider than its card).
- Cause: visually hidden labels (`sr-only`, absolutely positioned) inside the horizontally
  scrolled table escaped the scroller and widened the document.
- Screenshot: `c2-tablet-ru-light-demo-p-members.png`.
- Fix: the table scroller is a positioning context (`src/components/ui/Table.tsx`).
  Test: `layout.spec.ts` "tablet".

### M-13 (minor) Empty file upload failed with a generic "Upload failed. Try again."
- Where: project > Files, a 0-byte file (the API answers 422; retrying can never work).
- Fix: rejected on the client with "The file is empty." (`files:upload.empty`). Test: `files.spec.ts`.

### M-14 (minor) Admin lists: after "Next page" the reader stayed at the bottom of the list
- Where: Admin > Users / Projects / Activity log on a phone (20 cards per page).
- Fix: the pager scrolls to the top after switching (`src/components/ui/Pagination.tsx`).

### M-15 (minor) Active tab scrolled out of sight in the phone tab bars
- Where: project workspace (Members, AI), Admin (Password resets) on a phone: the tab bar scrolls
  sideways, and after opening the last tabs or a deep link the active tab stayed off screen, so
  nothing showed which section you were in.
- Screenshot: `mb-cr-role-changed.png`, `ad3-resets.png`.
- Fix: `NavTabs` scrolls the active tab into view (`src/components/ui/Tabs.tsx`).

### M-16 (major) A server that accepts the request but never answers left skeletons forever
- Where: every screen. Seen for real when the dev backend lost its worker for ten minutes during
  this session: pages shimmered endlessly and buttons span with no way out.
- Fix: the API client gives up after 15 s without response headers (120 s for AI endpoints) and
  reports a network error, so the normal error state with "Try again" appears
  (`src/api/client.ts`). Slow downloads and uploads are not limited.
  Test: `errors.spec.ts` "a server that never answers".

## Open

### O-01 (minor) Back button while a form dialog / confirm dialog / chat summary is open
- Back navigates to the previous page (the dialog and its input are gone). The create-project,
  create-task and task drawers already use the URL and close on Back; the shell overlays and the
  file preview were fixed in M-09. Doing the same generically inside `Dialog` / `Sheet` is risky
  two days before the demo: a close triggered by navigation and a close triggered by Back must
  never both pop history. Left for after the demo.

### O-02 (minor) Upload progress rows disappear when leaving the Files tab mid-upload
- The upload continues and the file appears, but the progress row is gone when you come back
  (queue state lives in the page). Known to the tab's developer. Needs the queue moved to a
  store; not a local fix.

### O-03 (cosmetic) Tab title flashes the default English title while a lazy tab loads
- e.g. project > AI > Planner for a moment shows "DreamTeam: project management for student
  teams". `useDocumentTitle` restores the previous title on unmount.

### O-04 (cosmetic) Toast close button is announced as "Close toast" in ru/kk
- The label comes from the sonner library default. Screen readers only.

### O-05 (cosmetic) Paused mutation while offline shows an endless button spinner
- Creating a team with no connection: the button spins until the connection returns, then the
  request is sent and succeeds. No data loss, but no "you are offline" hint either.

### O-06 (cosmetic) Board column switcher truncates long status names at 360 px in kk
- "Басталм…", "Орында…" in the three-way switcher; the full name is in the column header below.

## Backend

- B-01 Seed / showcase data still contains long dashes in project names and descriptions
  ("Campus Navigator — mobile app prototype", "Human–Computer Interaction", "BIS final exam —
  DreamTeam platform", "DreamTeam — платформа для студенческих команд"). Visible to admin and the
  showcase accounts. The demo sandbox content is clean.
- B-02 `GET /projects/{id}` and `GET /teams/{id}` with a non-UUID id answer 422
  `validation_error`; the contract says an invisible resource is 404. Worked around in M-04.
