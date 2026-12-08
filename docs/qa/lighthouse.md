# Lighthouse and performance sanity (desktop QA)

Production build (`npm run build`) served with `npx vite preview --port 5183`, Lighthouse run with
`npx lighthouse <url> [--preset=desktop]` in headless Chromium on the development laptop while
other builds and test runs were going on, so the timing numbers are pessimistic.

## Scores

| Page | Preset | Performance | Accessibility | Best practices | SEO | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|---|---|
| `/` (landing) | mobile | 76 | 96 | 100 | 100 | 0.9 s | 0.9 s | 1,220 ms | 0 |
| `/` (landing) | desktop | 99 | 96 | 100 | 100 | 0.2 s | 0.8 s | 0 ms | 0 |
| `/login` | mobile | 88 | 100 | 100 | 100 | 0.9 s | 4.0 s | 10 ms | 0 |
| `/login` | desktop | 100 | 100 | 100 | 100 | 0.2 s | 0.8 s | 0 ms | 0 |

These runs were taken before the fixes below. The two accessibility findings on the landing page
(96) are fixed in the source; the scores were not re-measured because the shared tree did not
type-check at the end of the session (another developer's in-progress file), so a fresh production
build was not possible.

## Fixed (cheap wins)

- `label-content-name-mismatch`: the language button showed "EN" but was named "Change language:
  English"; the auth logo link showed "DreamTeam" but was named "Back to home page". Both names now
  contain the visible text (`LanguageSwitcher.tsx`, `AuthLayout.tsx`).
- `aria-hidden-focus`: the "Try it now" language buttons on the landing page sat inside an
  `aria-hidden` panel (`LandingPage.tsx`).

## Reported, not changed

- **Mobile landing TBT 1.2 s**: a single long main-thread task while the app boots under the 4x CPU
  throttle; desktop is 0 ms. Worth re-measuring on a quiet machine before acting on it.
- **Mobile login LCP 4.0 s**: the LCP element is a paragraph at the bottom of the form that renders
  only after the JavaScript has loaded (simulated slow 4G). The page has no server-rendered shell.
- **Unused JavaScript, about 130 to 140 KiB** on both pages: `ui-vendor` (111 KB gzip) and `react`
  (95 KB gzip) are loaded in full. The landing and login pages use only a small part of `ui-vendor`
  (Radix, forms, toasts); splitting that chunk further would help the first visit.
- **Render-blocking CSS** (23 KB gzip, estimated saving 120 to 290 ms): normal for a single
  stylesheet; could be inlined as critical CSS.
- **Back/forward cache**: Lighthouse reports one failure reason on both pages (not investigated).
- `og:image` is a relative URL (`/og.png`); social networks need an absolute one. Needs the final
  domain.

## Bundle (gzip, from `vite build`)

| Chunk | Size | Loaded on |
|---|---|---|
| `charts` (Recharts) | 118 KB | lazily, only on pages with charts |
| `ui-vendor` | 114 KB | every page |
| `react` | 98 KB | every page |
| `kit` (UI kit) | 46 KB | every page |
| `i18n` | 34 KB | every page |
| `ru` / `kk` locale | 27 KB / 25 KB | only for that language |
| `icons` | 12 KB | every page |
| CSS | 23 KB | every page |
| Largest page chunks | AI page 12 KB, board 9 KB, app shell 8 KB | per route |

First load of the landing page: 24 requests, about 490 KB transferred (two variable fonts account
for roughly 120 KB). No layout shift on either page (CLS 0); fonts are self-hosted `woff2`.

## API response times (AC-42, NFR-01)

Measured from the same machine against the dev backend: `/projects` 71 ms, project dashboard
72 ms, project tasks 61 ms, `/tasks/mine` 34 ms, `/search` 75 ms, `/notifications` 30 ms,
`/teams` 78 ms. All far below the 2-second requirement.
