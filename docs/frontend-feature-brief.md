# Brief shared by all frontend feature developers

You are one of four developers building screens of **DreamTeam** (project management for student teams; a university
final-exam project demoed live — the audience opens it on their phones via QR code) in `frontend/`, in parallel, on top
of a finished foundation. Quality bar: a real, polished product (Linear / Height level of care), not a CRUD demo.

Read before coding:
1. `frontend/CONVENTIONS.md` and `frontend/README.md` — folder rules, API hooks inventory, UI kit, i18n rules. Follow them.
2. `docs/api-contract.md` — the API (v1). Backend dev server: `http://localhost:8000` (Swagger at `/api/v1/docs`). It is
   real and seeded: use `POST /auth/demo` ("Try the demo") for a sandbox manager account; admin and showcase credentials
   are in `backend/.env` (`ADMIN_*`, `SHOWCASE_PASSWORD`; showcase usernames are in `backend/app/seed*.py`).
3. Look at how the existing landing page, auth pages and shell are built before designing your screens, so yours match.
4. `docs/api-contract-v2.md` describes extensions that are coming later (rich tasks, chat upgrades, notes…). Do NOT build
   them now, but keep your components open to them (e.g. the task drawer will gain subtasks/comments tabs).

Working rules (four people share this working tree at the same time):
- Stay inside the feature folders assigned to you. Put feature-specific components in your feature folder.
- Shared files (`src/components/ui/*`, `src/api/*`, `src/i18n/index.ts`, `src/app/router.tsx`, `package.json`): only small,
  additive, backwards-compatible edits; re-read the file right before editing; never reformat or rename. If the API layer
  is missing something or wrong against the real backend, fix it minimally there. New dependency only if truly needed.
- Translations: create your own namespace JSON files (named in your task) in en/ru/kk and register them; never hard-code
  user-visible strings. Russian must be natural, Kazakh correct (Cyrillic). `npm run i18n:check` must pass.
- Run your own dev server on your assigned port: `PORT=<port> VITE_API_URL=/api/v1 npm run dev` (Vite proxies `/api` to
  the backend, so no CORS issue). Do not use port 5173. Stop it when you finish.
- Every screen: loading skeletons, designed empty state, error state with retry, success toasts, confirm dialogs for
  destructive actions, optimistic updates where it makes the UI feel instant, keyboard accessible, both themes,
  fully usable at 360 px wide (tables become cards, dialogs become bottom sheets), nothing clipped in ru/kk.
- Permissions in the UI mirror the contract (hide or disable what the user may not do, with a tooltip why), but never
  rely on it — handle 403/404 gracefully.
- Verify in a real browser with Playwright (already installed in `frontend/`): drive the real flows against the real
  backend, take screenshots at 1440 px and 390 px, light and dark, at least one in ru and one in kk, **look at them**
  and fix what is off. Save screenshots under the scratchpad dir
  `/private/tmp/claude-501/-Users-hevilim-Developer-dream-team/975557e0-8433-4e26-887a-327d8e5ec393/scratchpad/shots-<yourname>/`.
- At the end `npm run typecheck`, `npm run lint`, `npm run i18n:check` and `npm run build` must pass (others are editing
  too — if a failure is in someone else's files, wait a minute and retry; report it if it persists; do not "fix" their code).
- Do not commit. Do not touch `backend/` (report backend bugs/contract mismatches precisely in your final report
  instead: endpoint, what you sent, what came back, what the contract says).

Final report (concise): what you built (routes/components), what you verified and how, screenshot paths worth opening,
backend/contract problems found, known gaps.
