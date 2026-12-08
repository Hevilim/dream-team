# Desktop QA: bug log

Scope: desktop and laptop browsers (Chromium, Firefox, WebKit at 1280x720, 1440x900, 1920x1080 and
900x700), multi-user and cross-feature flows. Tested against the dev backend on `localhost:8000`
through a dev server on port 5182. Screenshots are in
`/private/tmp/claude-501/-Users-hevilim-Developer-dream-team/975557e0-8433-4e26-887a-327d8e5ec393/scratchpad/qa-desktop/`
(file name in the "Evidence" column).

Severity: blocker / major / minor / cosmetic.

## Fixed

| ID | Sev. | Where | Steps | Expected / actual | Evidence | Fix |
|---|---|---|---|---|---|---|
| D-01 | major | Register, login, "Try the demo" | Register a new account (or log in, or start the demo) | Expected a success message (AC-01). Actual: no toast at all in any browser. The toast was a per-call `mutate` callback, and the route guard unmounts the page as soon as the session is stored, so the callback never ran. | `ac01-fresh-dashboard.png` | `features/auth/{LoginPage,RegisterPage,DemoButton}.tsx` use `mutateAsync().then()`. Regression test `e2e/desktop/auth.spec.ts`. |
| D-02 | major | Every dialog, drawer, sheet, command palette | Open any dialog with the keyboard (New project, New task, Invite, a menu item such as Edit project, a task card with Enter, the search button), close it with Esc | Expected focus back on the control that opened it (NFR-18). Actual: focus dropped to `<body>`, keyboard users restart from the top of the page. Radix restores focus only to a `Dialog.Trigger`, and all dialogs here are opened by state. | focus audit output | New `lib/focusReturn.ts` (`useFocusReturn`) wired into `ui/Dialog`, `ui/Sheet`, `TaskDrawer`, `FilePreview`, `CommandPalette`. Regression test `e2e/desktop/focus.spec.ts`. |
| D-03 | minor | Board, `?task=` | Open `/app/projects/<id>/board?task=abc` | Expected "Task not found". Actual: "Couldn't load this. Some fields need attention. Check the form and try again." with a useless Try again (the API answers 422 for a non-UUID id). | script output | `TaskDrawer.tsx` treats 422 like 404. Test in `guards.spec.ts`. |
| D-04 | minor | Search page, command palette, every `q` filter | Paste a query longer than 100 characters | Expected results or "nothing found". Actual: "Couldn't load this. Some fields need attention. Check the form…" (API caps `q` at 100 and answers 422). | `search-long.png` | `api/client.ts` truncates `q` to 100 characters in `apiUrl`. Test in `guards.spec.ts`. |
| D-05 | minor | Admin users / projects / logs | Open `/app/admin/users?page=9999` (or delete the only row of the last page) | Expected the last page. Actual: "No users yet. Create the first account" and the pager reads "199,961-186 of 186 / 9999 / 10". | `admin-users-garbage.png` | `usePageInRange` in `features/admin/urlState.ts`, used by the three admin lists. Test in `admin.spec.ts`. |
| D-06 | minor | Notifications, two tabs of one user | Open two tabs, "Mark all as read" in the first | Expected the badge to clear in the second tab too. Actual: stays at the old number until the 60 s poll or a tab switch. | `xb2` output | `api/notifications.ts`: `BroadcastChannel` announces reads, other tabs refetch (`bindNotificationReadSync` in `realtime/handlers.ts`). Verified in Chromium, Firefox, WebKit; test in `realtime.spec.ts`. |
| D-07 | minor | Any screen, corrupted `localStorage` | Set `dt.auth` to `{"accessToken":123,"refreshToken":[],"user":"x"}` (or a string user) and open `/app` | Expected the login page. Actual: the app crashes into the 500 page (`avatarColor` reads `undefined.length`), and a reload does not help because the value persists. | script output | `stores/auth.ts` validates the stored shape. Test in `auth.spec.ts`. |
| D-08 | minor | Project / team pages when offline | Open a project page with the network down | Expected a "no connection" message. Actual: "500. Something went wrong. An unexpected error occurred" (blames the server). | `rb-offline-pm-_app_projects_*.png` | `QueryErrorPage` passes `offline` to `ServerErrorPage`, which shows the existing `network_error` text and no "500". Test in `errors.spec.ts`. |
| D-09 | minor | Toasts, ru / kk | Inspect with a screen reader in Russian or Kazakh | Expected localized names. Actual: the toast region is announced as "Notifications alt+T" and the close button as "Close toast" (English, sonner defaults). | i18n scan output | `app/providers.tsx` sets `containerAriaLabel` and `closeButtonAriaLabel`. |
| D-10 | minor | Language button (top bar, landing, auth) | Lighthouse / voice control "click EN" | Expected the accessible name to contain the visible text (WCAG 2.5.3). Actual: visible "EN", name "Change language: English". Same for the auth logo link ("Back to home page" vs visible "DreamTeam"). | `lh/*.json` | `LanguageSwitcher.tsx`, `AuthLayout.tsx`. Test in `auth.spec.ts`. |
| D-11 | minor | Landing, "Try it now" language buttons | Tab through the landing page with a screen reader | The real language buttons sit inside an `aria-hidden` panel (focusable but hidden from assistive tech; Lighthouse `aria-hidden-focus`). | `lh/landing-mobile.json` | `VisualPanel` got an `interactive` flag (`LandingPage.tsx`). |
| D-12 | cosmetic | Portfolio, Kazakh, 1440 px | Open the portfolio in Kazakh at 1440 px | The table is 16 px wider than its card, so the last header "Қатысушылар" is clipped and the table scrolls sideways. | `kk-portfolio.png` | Project name column is narrower below 1536 px (`PortfolioPage.tsx`). |
| D-13 | cosmetic | `already_assigned` error code | Assign a team twice through a screen that uses the shared `errorText` | No entry in the shared `errors.json`, so the generic "Something went wrong" would be shown. | n/a | Added `errors:codes.already_assigned` in en / ru / kk. |
| D-14 | cosmetic (code) | `useProjectMessages` typing | n/a | The hook returned `InfiniteData<Message[], unknown>` and the chat page cast it. | n/a | Explicit generics in `api/messages.ts`, cast removed from `ProjectChatPage.tsx`. |

## Open

| ID | Sev. | Where | Steps | Expected / actual | Why open |
|---|---|---|---|---|---|
| D-20 | minor | Global role change while logged in | Admin changes a user's role while that user has the app open | Expected the sidebar (Portfolio / Admin links) to follow at once. Actual: the links change only after the next `/users/me` refetch (tab switch or reload). The API enforces the new role immediately (403), so this is only stale navigation. | Needs a push event (`user.updated`) from the backend, or polling; not a local fix. |
| D-21 | minor | Create / edit dialogs with typed text | Type into New project / New task, press Esc or click outside | Nothing happens (dismissal is blocked while the form is dirty), yet Cancel and the X discard without asking. Inconsistent, and Esc "does nothing" with no hint. | Design decision of the form dialogs; changing it touches every form. |
| D-22 | minor | Settings, profile form | Change a field, click another settings tab | The change is lost without a warning. | Needs a navigation blocker; left for the feature owner. |
| D-23 | minor | Task drawer after closing a confirm | Open a task, click Delete, press Esc, press Esc again | The second Esc closes the tooltip of the now-focused Delete button, a third one closes the drawer. | Radix tooltip owns one Escape; harmless, noted. |
| D-24 | minor | File preview, PDF | Click inside the PDF, then press Esc or the arrow keys | Keys go to the browser's PDF viewer inside the iframe; the lightbox does not react (the X button still works). | Browser limitation: key events of the PDF plugin frame cannot be observed. Flagged by the files developer too. |
| D-25 | cosmetic | File preview | Someone deletes the file you are previewing | The preview closes without any message (the task drawer says "deleted by someone else" in the same situation). | Needs a new string in three languages in a feature that is being extended now. |
| D-26 | cosmetic | Admin lists, search page | Go to page 3 of a list (or type in the search box), press Back | Back leaves the list instead of returning to page 2: pagination and filters replace the history entry. | Deliberate ("typing does not spam the history"); pagination could push instead. |
| D-27 | cosmetic | Dates | Compare the project overview ("Dec 22, 2026") with the board and dashboard ("22 Dec") | Two English date styles in one product. | `formatDate` (Intl, en-US) vs `formatDay` (date-fns); restyling beyond a bug fix. |
| D-28 | cosmetic | Search filters, Russian | Open the search page in Russian | "Любой приори…" is truncated in the priority select. | Fixed-width selects; visual pass is in progress elsewhere. |
| D-29 | cosmetic | AI assistant markdown | Answer contains `[link](javascript:alert(1))` | The unsafe link is dropped (good) but a stray "link)" remains. | Only with hostile model output. |
| D-30 | cosmetic | Em dashes in visible text | Open the showcase project list | "BIS final exam — DreamTeam platform" / "DreamTeam — платформа для студенческих команд": project names from the backend seed still contain an em dash. The locale files and components have none. | Backend seed data (`backend/app/seed.py`). |

## Backend (reported, not changed)

| ID | Endpoint | Request | Response | Expected |
|---|---|---|---|---|
| B-01 | `GET /search?q=отчет` | task titled "Собрать итоговый отчёт" exists | no results | Russian users type "е" for "ё": fold ё to е on both sides of the match. |
| B-02 | `GET /admin/logs` | any | `description` is English prose ("Successful login", "Role of 'x' changed from member to manager") | NFR-15: the log text is shown as is in the Russian and Kazakh admin UI. Return structured data (action + params) or localize. |
| B-03 | `POST /auth/register` | `username` and `email` both taken | 409 with `email_taken` only | Report both fields, otherwise the user fixes one and gets the second error on the next submit. |
| B-04 | `POST /users/me/password` | `new_password` equal to `current_password` | 204 | Reject (`invalid_value`), or accept knowingly. |
| B-05 | `GET /projects/zzz`, `/tasks/zzz`, `/teams/zzz` | non-UUID id | 422 `validation_error` with `fields.project_id` | 404 `not_found` would match "a resource the caller may not see returns 404"; the frontend now maps it. |
| B-06 | `/ai/usage` | right after a streamed chat | counter may lag; an aborted stream seems not to be metered | Reported by the AI developer, not re-verified here (AI calls were mocked). |
| B-07 | Seed data | n/a | project names with an em dash | Owner's rule: no em or en dashes in visible text. |
