# Brief shared by all frontend wave-2 developers

DreamTeam (project management for student teams; university final-exam project demoed live, audience opens it on phones
via QR) has a finished v1 frontend in `frontend/` and a finished, tested backend v2. Five developers now build the v2
features in parallel. Quality bar: a real product people would choose to use, not a feature checklist.

Read before coding:
1. `frontend/CONVENTIONS.md`, `docs/design.md` (the visual identity: paper, ink, one highlighter-yellow accent, Unbounded
   headings; follow it exactly, do not invent colours), `frontend/README.md`.
2. `docs/api-contract-v2.md` including the "Implementation notes" section at its end (it lists where the backend deviates
   from the text above it; the notes win), and `docs/api-contract.md` for v1. Backend dev server: `http://localhost:8000`
   (version 2.0.0, seeded with v2 showcase data; Swagger at `/api/v1/docs` is the final authority on shapes). Use
   "Try the demo" (`POST /auth/demo`) for a sandbox manager account; admin and showcase accounts are in `backend/.env`
   (`ADMIN_*`, `SHOWCASE_PASSWORD`; usernames aliya (global manager), daniyar, timur, kamila, ruslan, emma).
3. The existing screens next to the ones you extend, so yours look and behave like the same product.

Rules (several people edit this working tree at the same time: five feature developers and two QA engineers):
- Stay inside the areas assigned to you. Shared files (`src/components/ui/*`, `src/api/types.ts`, `src/api/keys.ts`,
  `src/realtime/*`, `src/i18n/index.ts`, `src/app/router.tsx`, `src/app/navigation.ts`, `package.json`, `vite.config.ts`):
  small additive edits only; re-read the file right before editing; never reformat, rename or revert others' changes.
- API layer: put your endpoints, hooks AND your new types in your own module file(s) under `src/api/` (named in your
  task). Only extend an existing shared shape (Task, Message, Project, User, FileItem) if your task says you own it.
  WebSocket: add handlers for your events additively in the realtime dispatcher.
- i18n: your own namespace files in en/ru/kk (named in your task); no hard-coded visible strings. Russian natural,
  Kazakh correct Cyrillic. **No long dashes (— or –) in any visible text**; where grammar needs a dash use " - ".
  `npm run i18n:check` enforces this and key parity.
- Visible text must read as written by a person on the team: plain, specific, no marketing fluff, no emoji as decoration.
- Dev server: `PORT=<your port> VITE_API_URL=/api/v1 npx vite --port <your port> --strictPort --bypass-lock` in
  `frontend/`. Stop it when done.
- Every screen: skeletons, designed empty state, error state with retry, toasts, confirm for destructive actions,
  optimistic updates where it makes the UI instant, keyboard accessible, both themes, usable at 360 px (dialogs become
  bottom sheets, tables become cards), long ru/kk strings fit. Mirror permissions from the contract in the UI and handle
  403/404 gracefully. Real-time events must update open screens without a refresh and without clobbering in-progress input.
- AI calls cost money: develop against Playwright route mocks and make only a few real calls at the end.
- Verify with Playwright against the real backend (two simultaneous sessions for anything collaborative), screenshots at
  1440 px and 390 px, light and dark, en plus ru or kk; look at them and fix what is off. Save them under
  `/private/tmp/claude-501/-Users-hevilim-Developer-dream-team/975557e0-8433-4e26-887a-327d8e5ec393/scratchpad/v2-<yourname>/`.
  Add a few Playwright e2e tests for your main flows under `frontend/e2e/` (a config and `npm run e2e` exist or are
  being created by QA; reuse them, tests must create their own data via the API and not be flaky).
- Finish with `npm run typecheck`, `npm run lint`, `npm run i18n:check`, `npm run build` passing (if a failure is in
  someone else's in-progress file, wait and retry; report if it persists; do not fix their code).
- Do not commit. Do not edit `backend/` (report backend bugs precisely: endpoint, request, response, expected).

Final report (concise): what you built, what you verified and how, 6-8 screenshot paths worth opening, backend/contract
problems, known gaps.
