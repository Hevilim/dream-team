# DreamTeam — frontend

Web client of DreamTeam, a project-management platform for student teams (kanban board, teams,
files, chat, dashboards, AI helpers). English / Russian / Kazakh, light and dark themes, built
mobile-first.

**Working on a feature? Read [CONVENTIONS.md](./CONVENTIONS.md) first.**
The API this client talks to is specified in [`../docs/api-contract.md`](../docs/api-contract.md).

## Stack

Vite 8 · React 19 · TypeScript (strict) · Tailwind CSS v4 · React Router 7 (BrowserRouter) ·
TanStack Query v5 · Zustand · i18next · react-hook-form + zod · Radix UI primitives ·
lucide-react · @dnd-kit · Recharts · sonner · date-fns.

## Getting started

```bash
npm install
npm run dev            # http://localhost:5173 (expects the API at http://localhost:8000/api/v1)
```

| Script | What it does |
|---|---|
| `npm run dev` | Dev server on port 5173 |
| `npm run build` | Type-check + production build into `dist/` |
| `npm run preview` | Serve the production build on port 4173 |
| `npm run typecheck` | `tsc -b --noEmit` |
| `npm run lint` | ESLint |
| `npm run format` | Prettier (with Tailwind class sorting) |
| `npm run i18n:check` | Fails if the en / ru / kk key sets differ |
| `npm run check` | typecheck + lint + i18n:check — run before every push |
| `npm run screenshots -- <dir>` | Playwright screenshots of the public pages (dev server must run) |
| `npm run e2e:smoke -- <dir>` | End-to-end smoke test against a running backend + dev server |
| `npm run icons` | Regenerates the PNG icons and `og.png` in `public/` |

The Playwright scripts need the browser once: `npx playwright install chromium`.

## Configuration

| Variable | File | Value |
|---|---|---|
| `VITE_API_URL` | `.env.development` | `http://localhost:8000/api/v1` |
| `VITE_API_URL` | `.env.production` | `https://dreamteam.92-242-190-5.sslip.io/api/v1` |

The WebSocket URL is derived from it (`http→ws`, `https→wss`, + `/ws`) in `src/lib/env.ts`.
Both env files contain only this public URL and are committed (see `.gitignore`); put personal
overrides in `.env.local`.

## Deployment

`npm run build` produces a static site in `dist/`. The app uses `BrowserRouter`, so the host must
serve `index.html` for unknown paths:

- Netlify / Cloudflare Pages: `public/_redirects` (`/* /index.html 200`) is copied into `dist/`.
- Vercel: `vercel.json` rewrite.
- nginx: `try_files $uri /index.html;`

`/kitchen-sink` (UI kit gallery) exists only in development builds.

## Project layout

```
src/
  api/          typed client, contract types, endpoint functions, TanStack Query hooks, query keys
  realtime/     WebSocket client → query cache, presence store, useRealtimeEvent
  stores/       Zustand: auth (tokens + user), ui (theme, sidebar, command palette)
  i18n/         i18next setup, language registry, locales/<lang>/<namespace>.json
  lib/          cn, env, format (dates / numbers / bytes), hooks, storage, user helpers
  styles/       index.css — design tokens (light + dark) and Tailwind theme
  components/
    ui/         the UI kit (import from '@/components/ui')
    layout/     app shell: sidebar, top bar, mobile tab bar, notifications, search palette, Page
    brand/      logo, highlighter stroke (Marker)
  app/          router, route guards, providers, navigation config (routes helper)
  features/     one folder per product area — this is where feature work happens
    auth/ landing/ errors/           (built)
    dashboard/ projects/ tasks/ teams/ search/ profile/ portfolio/ admin/   (placeholders)
    dev/                             (kitchen sink)
scripts/        i18n-check, screenshots, e2e smoke test, icon generator
```

## Routes

| Path | File | Access |
|---|---|---|
| `/` | `features/landing/LandingPage` | guests (logged-in users → `/app`) |
| `/login`, `/register` | `features/auth/*` | guests only |
| `/forgot-password`, `/reset-password?token=` | `features/auth/*` | everyone |
| `/app` | `features/dashboard/DashboardPage` | authenticated |
| `/app/projects` | `features/projects/ProjectsPage` | authenticated |
| `/app/projects/:projectId/{overview,board,files,chat,members,ai}` | `features/projects/ProjectLayout` + `Project*Page` | project access (API answers 404 otherwise) |
| `/app/tasks` | `features/tasks/MyTasksPage` | authenticated |
| `/app/teams`, `/app/teams/:teamId`, `/app/invitations` | `features/teams/*` | authenticated |
| `/app/search?q=` | `features/search/SearchPage` | authenticated |
| `/app/settings/{profile,security,preferences}` | `features/profile/*` | authenticated |
| `/app/portfolio` | `features/portfolio/PortfolioPage` | global `manager` / `admin` |
| `/app/admin/{overview,users,projects,logs,password-resets}` | `features/admin/*` | global `admin` |
| `/kitchen-sink` | `features/dev/KitchenSinkPage` | development only |

Unknown paths render the 404 page; a role mismatch renders the 403 page; render errors are caught
by the router `errorElement` and a top-level error boundary (500 page).

## Internationalisation

- Languages are registered in `src/i18n/languages.ts`; translations live in
  `src/i18n/locales/<lang>/<namespace>.json` (the file name is the namespace).
- English is bundled; other languages are loaded on demand as one chunk per language.
- Detection order: the logged-in user's stored language → the saved choice (`localStorage`) →
  the browser language → English. Switching is instant, persisted, updates `<html lang>` and, when
  logged in, is saved with `PATCH /users/me`.
- Dates, numbers, relative times and byte sizes go through `src/lib/format.ts` (date-fns locales +
  `Intl`). Plurals use i18next suffixes (`_one`, `_few`, `_many`, `_other`) following each
  language's CLDR rules.

### Adding a language (NFR-32)

No application code changes are needed beyond the registry:

1. Copy `src/i18n/locales/en` to `src/i18n/locales/<code>` and translate the JSON values
   (keep `index.ts` as is). Provide the plural forms your language needs — `npm run i18n:check`
   tells you which.
2. Add one entry to `LANGUAGES` in `src/i18n/languages.ts` (label, short label, `Intl` tag and the
   date-fns locale) and one loader line in `src/i18n/index.ts` (`loaders`).
3. Add the code to the `Lang` union in `src/api/types.ts` (the backend must accept it as
   `user.language` too).
4. Run `npm run i18n:check` and `npm run screenshots` and look at the result — long strings are
   where layouts break.

The language switchers, detection, formatting and plural handling pick the new language up
automatically.

## Design system in one paragraph

"Marker on paper": warm paper surfaces, near-black ink for text and primary buttons, and one
accent, highlighter yellow (logo tile, one highlighted phrase per heading, selected states, AI
marks). No gradients and no violet. Tokens are CSS variables in `src/styles/index.css`, exposed as
Tailwind colours (`bg-surface`, `text-muted`, `border-line`, `bg-brand`, `bg-accent`, …) with a
dark theme under `[data-theme='dark']`. Body face: Inter Variable; display face: Unbounded
Variable plus `Unbounded KZ`, a small companion font with the Kazakh letters Unbounded lacks
(ә ғ қ ң ө ұ ү һ), built by `scripts/build-kk-font.py`. Full description: `../docs/design.md`.
