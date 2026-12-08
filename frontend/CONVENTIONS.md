# Frontend conventions

Short and binding. If something here blocks you, change it in a PR — don't work around it.

## 1. Folder rules

- **Your code lives in `src/features/<your-feature>/`.** Put pages, components, hooks and zod
  schemas of the feature there (sub-folders are fine: `components/`, `hooks/`).
- **Shared code is read-only by default**: `src/api`, `src/realtime`, `src/components/ui`,
  `src/components/layout`, `src/app`, `src/lib`, `src/stores`, `src/styles`. Need a change there?
  Keep it small, generic and backwards compatible, and mention it in the PR — two other people
  build on the same files.
- A feature never imports from another feature's folder. Shared pieces move to `components/` or
  `lib/`. (Exceptions that already exist: `features/errors/ErrorPages` and
  `features/projects/ProjectLayout#useProjectContext` may be imported.)
- Imports use the `@/` alias (`@/api`, `@/components/ui`, `@/lib/format`). No `../../..`.
- Files: `PascalCase.tsx` for components, `camelCase.ts` for everything else. One page per file,
  **default export**, named `<Something>Page`.

## 2. Adding a page

All routes of the product already exist in `src/app/router.tsx` and point at placeholder files —
**replace the placeholder's body; normally you don't touch the router.**

```tsx
// src/features/teams/TeamsPage.tsx
export default function TeamsPage() {
  const { t } = useTranslation();
  const teams = useTeams();

  return (
    <Page>                                   {/* gutters + max width; width="full" for boards/tables */}
      <PageHeader
        title={t('nav:teams')}               {/* also sets document.title */}
        actions={<Button variant="primary" leftIcon={<Plus />}>{t('teams:create')}</Button>}
      />
      {teams.isPending ? (
        <LoadingRegion><SkeletonCards /></LoadingRegion>
      ) : teams.isError ? (
        <ErrorState error={teams.error} onRetry={() => void teams.refetch()} />
      ) : teams.data.length === 0 ? (
        <EmptyState icon={<UsersRound />} title={t('teams:empty.title')}
                    description={t('teams:empty.text')} action={…} />
      ) : (
        <TeamGrid teams={teams.data} />
      )}
    </Page>
  );
}
```

- Pages inside a layout (`ProjectLayout`, `SettingsLayout`, `AdminLayout`) render **only their
  content** — the layout already provides `<Page>`, the header and the tabs.
- Project tab pages get the project from the layout:
  `const { project, canManage } = useProjectContext();`
- If the page's main resource fails to load: `return <QueryErrorPage error={query.error} />`
  (shows 404 / 403 / 500 as appropriate).
- Build links with `routes` from `@/app/navigation` (`routes.project(id, 'board')`,
  `routes.task(task)`, `routes.team(id)`), not string literals. The board opens a task from
  `?task=<id>` — notifications and search link there.
- A new route (rare): add it to `appRoutes` with `page(() => import('…'))`, a path helper in
  `routes`, and a `nav` label.

## 3. Data: API hooks

Everything in the contract is already wrapped. **Import from `@/api`; never call `fetch`.**

```ts
import { useProjects, useCreateTask, useMoveTask, qk, isApiError, type Task } from '@/api';
```

| Area | Queries | Mutations |
|---|---|---|
| auth | `useSessions` | `useLogin` `useRegister` `useDemoLogin` `useLogout` `useForgotPassword` `useResetPassword` `useRevokeSession` |
| users | `useMe` `useUserSearch(q)` `useUser(id)` | `useUpdateMe` `useUploadAvatar` `useDeleteAvatar` `useChangePassword` |
| teams | `useTeams` `useTeam(id)` `useTeamInvitations(id)` `useMyInvitations` | `useCreateTeam` `useUpdateTeam(id)` `useDeleteTeam` `useInviteToTeam(id)` `useCancelInvitation(id)` `useSetTeamMemberRole(id)` `useRemoveTeamMember(id)` `useAcceptInvitation` `useRejectInvitation` |
| projects | `useProjects(status?)` `useProject(id)` `useProjectMembers(id)` `useProjectTeams(id)` `useProjectDashboard(id)` | `useCreateProject` `useUpdateProject(id)` `useDeleteProject` `useAddProjectMember(id)` `useSetProjectMemberRole(id)` `useRemoveProjectMember(id)` `useAssignTeamToProject(id)` `useUnassignTeamFromProject(id)` |
| tasks | `useProjectTasks(id, filters)` `useMyTasks(filters)` `useTask(id)` | `useCreateTask(projectId)` `useBulkCreateTasks(projectId)` `useUpdateTask` `useMoveTask` `useDeleteTask` |
| files | `useProjectFiles(id)` | `useUploadFile(id)` (progress) `useDownloadFile` `useDeleteFile(id)` · `validateFile(file)` |
| messages | `useProjectMessages(id)` (infinite; `flattenMessages(data)`) | `useSendMessage(id)` `useDeleteMessage(id)` |
| notifications | `useNotifications` `useUnreadCount` | `useMarkNotificationRead` `useMarkAllNotificationsRead` |
| search | `useSearch(params)` | |
| portfolio | `usePortfolio` | |
| admin | `useAdminStats` `useAdminUsers(params)` `useAdminProjects(params)` `useAdminLogs(params)` `useAdminLogActions` `useAdminPasswordResets` | `useAdminCreateUser` `useAdminUpdateUser` `useAdminDeleteUser` `useAdminResetUserPassword` `useExportLogs` |
| AI | `useAiUsage` `useAiReport(projectId)` | `useAiPlan(id)` `useGenerateAiReport(id)` `useSummarizeChat(id)` `useAiTaskDraft(id)` · `useAiChat(id)` (streaming conversation) |

- Plain functions exist too (`projectsApi.get(id)`, `tasksApi.move(…)`, `streamAiChat(…)`) for
  the rare case a hook doesn't fit.
- Types for every contract shape: `@/api` (`Task`, `Project`, `Dashboard`, `AiPlan`, …).
- **Query keys only through `qk`** (`qk.projects.tasks(id)`); the hierarchy is documented in
  `src/api/keys.ts`. The mutations above already update / invalidate the right caches — add your
  own `invalidateQueries` only for something they can't know about.
- Debounce search input with `useDebouncedValue(value, 250)` from `@/lib/hooks`.

### Errors

Every failure is an `ApiError { status, code, message, fields }`.

```ts
onError: (err) => {
  if (!applyFieldErrors(err, form.setError)) toastError(err);   // field errors → form, rest → toast
}
```

- `errorText(err)` → localised message for `err.code` (never show `err.message` or raw text).
- `applyFieldErrors(err, setError, { rename, known })` maps `fields` (and `email_taken` /
  `username_taken`) onto react-hook-form fields.
- `<FormField error={errors.name?.message}>` translates field codes itself.

### Forms

react-hook-form + zod. **Validation messages are contract field codes**, not sentences:

```ts
const schema = z.object({
  name: z.string().trim().min(1, 'required').min(2, 'too_short').max(120, 'too_long'),
  start_date: z.string().min(1, 'required'),
  deadline: z.string().min(1, 'required'),
}).refine((v) => v.deadline >= v.start_date, { path: ['deadline'], message: 'deadline_before_start' });
```

`FormField name="…"` looks up `errors:fieldSpecific.<name>.<code>` first, then
`errors:fields.<code>` — add a field-specific wording when the generic one is too vague.
See `features/auth/*` for complete examples.

### Optimistic updates

Use them where the user expects instant feedback (moving a card, changing a status, ticking a
notification). Pattern — reference implementations: `useMoveTask`, `useUpdateTask` in
`src/api/tasks.ts`:

1. `onMutate`: `await qc.cancelQueries(key)`, snapshot, `qc.setQueriesData(…)` with the new state,
   return `{ snapshot }`.
2. `onError`: restore the snapshot and `toastError(err)`.
3. `onSuccess` / `onSettled`: write the server answer into the cache or invalidate.

For everything else (create / delete / rename) a pending button + toast is enough.

### Realtime

The socket connects in the app shell and already patches the cache for every contract event
(messages appended, tasks upserted, files, notifications + unread count, project refetch,
presence). **Screens that use the hooks are live without extra code.** For side effects:

```ts
useRealtimeEvent('message.new', ({ project_id, message }) => { /* scroll to bottom */ });
const online = useOnlineUserIds(projectId);        // presence
const status = useRealtimeStatus();                // 'open' | 'reconnecting' | …
```

## 4. Translations

- **No user-visible string in code.** Not in JSX, not in `aria-label`, `placeholder`, `title`,
  toasts or zod messages. (`/kitchen-sink` is the only exception.)
- One namespace per feature: create `src/i18n/locales/{en,ru,kk}/<feature>.json` — the file name
  is the namespace, nothing to register. Use it as `t('teams:create')`.
- Already there — reuse before adding: `common` (buttons, status / priority / role / health
  labels, time, counts, pagination), `nav` (section and tab names), `errors`, `notifications`,
  `search`, `auth`, `landing`.
- Write all three languages in the same commit; `npm run i18n:check` must pass. Russian needs
  `_one / _few / _many / _other`, English and Kazakh `_one / _other`.
- Translate meaning, not words; avoid gendered past-tense verbs in Russian
  («Вас добавили…», not «добавил(а)»). Kazakh nouns stay singular after numbers.
- Never concatenate translated fragments — use interpolation (`{{name}}`) or `<Trans>`.
- Dates / numbers / sizes: `formatDate`, `formatDay`, `formatDateTime`, `formatRelative`,
  `formatNumber`, `formatPercent`, `formatBytes` from `@/lib/format` (or `useFormat()`).
  Never `toLocaleString()` or hand-built dates. Numbers in stats get the `tabular` class.
- Names: `displayName(user)` from `@/lib/user`.

## 5. UI kit (`@/components/ui`)

Look at `/kitchen-sink` (dev server) before building anything visual.

| Need | Use |
|---|---|
| Actions | `Button` (variants `primary` `secondary` `soft` `ghost` `danger` `link`; `loading`, `leftIcon`, `asChild` for links) · `IconButton` (requires `label`) |
| Text input | `Input` · `PasswordInput` · `Textarea` · `SearchInput` · `DatePicker` (value `YYYY-MM-DD`) |
| Choice | `Select` · `Checkbox` · `Switch` · `Segmented` |
| Form row | `FormField` (label, hint, translated error, a11y wiring) · `Alert` (form-level message) |
| Overlays | `Dialog` · `ConfirmDialog` / `useConfirm()` · `Sheet` (side drawer / bottom sheet) · `DropdownMenu*` · `Popover*` · `Tooltip` |
| Navigation | `Tabs*` (in-page) · `NavTabs` / `NavTab` (route tabs) · `Pagination` |
| Status | `StatusBadge` · `StatusDot` · `PriorityBadge` · `RoleBadge` · `HealthBadge` · `Badge` |
| People | `Avatar` (image or coloured initials, `online`) · `AvatarStack` |
| Progress | `ProgressBar` (`marker` = expected) · `SegmentedProgress` · `ProgressRing` |
| Containers | `Card` · `CardHeader` · `StatCard` · `Table` (cards on mobile) · `PageHeader` |
| States | `Skeleton` `SkeletonText` `SkeletonList` `SkeletonCards` `LoadingRegion` · `EmptyState` · `ErrorState` · `Spinner` (buttons / inline only) |
| Misc | `Kbd` · `toast` (sonner) |

Layout helpers: `Page`, `FeaturePlaceholder` (`@/components/layout/Page`), `LanguageSwitcher`,
`ThemeToggle`. Icons: `lucide-react` only, 16 px in buttons and rows.

### Styling

- The identity is "marker on paper": warm paper surfaces, ink text, ink primary buttons, and one
  accent, highlighter yellow. The full description with hex values is in `docs/design.md`.
- Tailwind utilities with the **design tokens** (`src/styles/index.css`):

  | Group | Tokens | Notes |
  |---|---|---|
  | Surfaces | `bg-canvas` (page) `bg-surface` (cards) `bg-subtle` `bg-hover` | warm paper in light, charcoal in dark |
  | Lines | `border-line` `border-line-strong` · `border-ink` only for the few "bold" frames | hairlines |
  | Text | `text-ink` `text-muted` `text-faint` | all AA on every surface |
  | Primary | `bg-brand` + `text-on-brand` (`hover:bg-brand-hover`) | ink on paper; inverted in dark |
  | Selected | `bg-brand-soft` + `text-brand-ink` | pale highlighter: active nav item, picked row, chip |
  | Accent | `bg-accent` + `text-on-accent`, `bg-accent-soft` + `text-accent-ink` | the highlighter yellow |
  | Focus | global ink outline; text controls add `focus:ring-3 focus:ring-halo` | the yellow halo |
  | Semantic | `*-success-*` `*-warning-*` `*-danger-*` `*-info-*` `*-neutral-*` (`-soft` background, `-ink` text, `-solid` fill) | see below |

  No hex colours, no Tailwind palette colours (`bg-blue-500`), no `dark:` colour overrides:
  tokens switch themes for you. Project colours from the API are the one inline-style exception,
  and they go through `projectColor()` from `@/lib/projectColor`.
- **Status colours are fixed**: not done = neutral, in progress = blue (`info`), done = green
  (`success`); priority low = neutral, medium = orange (`warning`), high = red (`danger`);
  deadlines soon = orange, overdue = red. Yellow never means a status, and no status is yellow,
  so the brand accent and "in progress" cannot be confused. Charts follow the same mapping;
  single-series charts use `var(--brand)` (ink).
- **Yellow is a highlighter, not a paint bucket.** Allowed: the logo tile, one `<Marker>` phrase
  per heading, the selected state (`brand-soft`), the AI signifier (`AiMark`, the `ai-icon`
  class on a Sparkles icon), ticked list bullets, the focus halo, text selection. Not allowed:
  yellow text on a light surface, yellow buttons, large yellow panels, gradients of any kind.
  No violet / purple / indigo anywhere.
- Links are ink with an underline: the `link` class (or `<Button variant="link">`).
- Spacing on the 4 px grid; radii `rounded-md` (controls) / `rounded-xl` (cards); hairline
  borders instead of shadows; shadows only on overlays.
- Merge classes with `cn()` from `@/lib/cn`.
- Mobile first: design at 360 px, then `sm:` `md:` `lg:`. The sidebar appears at `md` (768 px);
  below it there is a bottom tab bar (keep 72 px free at the bottom — `<main>` already does).
  Touch targets ≥ 44 px (kit controls handle it; for custom ones add `touch-target`).
- Motion: 150–200 ms, the kit's `animate-*` tokens; `prefers-reduced-motion` is handled globally.

### Typography

- **Inter** (`font-sans`) is the UI and body face. Everything the user reads or types is Inter.
- **Unbounded** (`font-display`) is the display face: the wordmark, landing headlines, page
  titles (every `<h1>` gets it automatically), big stat numbers, dialog / sheet titles,
  page-level empty-state titles, auth headings, error codes. Add it elsewhere with the
  `font-display` class; never use it for body text, labels, buttons, table cells or anything
  under 15 px (the `sticker` chip is the one exception).
- Unbounded is wide and heavy. Use `font-semibold` (600; the wordmark is 700), keep the built-in
  tight tracking, and size it about 10-15 % smaller than you would size Inter. `h1`-`h3` wrap
  with `text-wrap: balance`; never hyphenate. Check long Russian and Kazakh headings at 360 px.
- `<h2>` / `<h3>` (card and section titles) stay in Inter semibold unless they carry
  `font-display` on purpose.
- Kazakh: Unbounded itself has no ә ғ қ ң ө ұ ү һ. They come from `Unbounded KZ`
  (`src/assets/fonts/unbounded-kz.woff2`, built by `scripts/build-kk-font.py` from Unbounded's
  own outlines) and are picked up automatically through `font-display`.

### Brand details (cheap, consistent, rare)

| Detail | How | Where |
|---|---|---|
| Highlighter stroke | `<Marker>` from `@/components/brand/Marker`; in translations `<hl>…</hl>` + `<Trans components={{ hl: <Marker /> }} />` | one phrase per display heading |
| Logo | `<Logo />`, `<LogoMark />` (`mono` for one colour) | never redraw it |
| Sticker | `sticker` class + padding and size | a key number, a numbered label |
| Dotted paper | `paper-dots` class | landing hero / closing block, auth side panel only |
| AI | `<AiMark />` tile, `ai-icon` on the Sparkles icon of an AI action | nothing else is "AI yellow" |

## 6. Do / don't

**Do**

- Handle **loading (skeleton), empty (EmptyState with a next step), error (ErrorState + retry)**
  for every query — see the page template above.
- **Toast on success** of every create / update / delete / upload / invite (NFR-17):
  `toast.success(t('…'))`; errors via `toastError(err)` or field errors.
- **Confirm destructive actions** (AC-20 / AC-26) with `useConfirm()`:
  ```ts
  const ok = await confirm({
    title: t('projects:delete.title', { name }),
    description: t('projects:delete.text'),
    onConfirm: () => deleteProject.mutateAsync(id),
  });
  if (ok) toast.success(t('projects:delete.done'));
  ```
- Hide what the user may not do (`canManage`, `hasRole(user, 'manager')`, `task.assignee?.id ===
  me.id`) — and still handle the 403 the server returns (AC-39).
- Keep everything keyboard reachable: real `<button>` / `<a>`, Radix primitives for anything that
  opens, visible focus, labels on icon buttons (NFR-18).
- Check your screen at 360 px, in dark theme, in Russian and Kazakh (strings are ~30 % longer) —
  `truncate` / `min-w-0` on flex children, no fixed widths for text.
- Run `npm run check` before pushing.

**Don't**

- Hard-code strings, colours, API URLs or query keys.
- Call `fetch` / `localStorage` / `WebSocket` directly (use `@/api`, `@/lib/storage`, `@/realtime`).
- Use spinners for page content, `alert()` / `confirm()`, emoji as icons, or new UI libraries.
- Show `err.message`, status codes or stack traces to users (AC-44).
- Store server data in Zustand or `useState` copies — the query cache is the source of truth.
- Edit another feature's folder or reformat shared files.
