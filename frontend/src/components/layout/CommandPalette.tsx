import * as RD from '@radix-ui/react-dialog';
import {
  ArrowRight,
  CornerDownLeft,
  Search,
  SearchX,
  Settings,
  SlidersHorizontal,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { canSee, MAIN_NAV, routes } from '@/app/navigation';
import { SEARCH_MIN_LENGTH, useSearch } from '@/api/search';
import { openUserProfile, UserProfileHost } from '@/components/people/UserProfileDialog';
import { Avatar } from '@/components/ui/Avatar';
import { StatusBadge } from '@/components/ui/Badge';
import { Kbd } from '@/components/ui/Kbd';
import { Skeleton } from '@/components/ui/Skeleton';
import { Spinner } from '@/components/ui/Spinner';
import { cn } from '@/lib/cn';
import { useFocusReturn } from '@/lib/focusReturn';
import { useDebouncedValue, useHotkey } from '@/lib/hooks';
import { displayName } from '@/lib/user';
import { useCurrentUser } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import { useHistoryOverlay } from './useHistoryOverlay';
import { projectColor } from '@/lib/projectColor';

interface Item {
  id: string;
  group: 'navigation' | 'projects' | 'tasks' | 'users' | 'more';
  to: string;
  /** Runs instead of navigating to `to` (e.g. user results open the profile dialog). */
  onSelect?: () => void;
  node: ReactNode;
}

const LIMITS = { projects: 5, tasks: 6, users: 4 };

/** Global search palette (Cmd/Ctrl+K). Mounted once in the app shell. */
export function CommandPalette() {
  const { t } = useTranslation();
  const user = useCurrentUser();
  // The palette is a history entry (the phone's Back button closes it); the ui store only
  // carries "open it" requests from the top bar.
  const overlay = useHistoryOverlay('search');
  const open = overlay.open;
  const focusReturn = useFocusReturn(open);
  const requested = useUiStore((s) => s.commandOpen);
  useEffect(() => {
    if (!requested) return;
    useUiStore.getState().setCommandOpen(false);
    overlay.show();
  }, [requested, overlay]);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useHotkey('mod+k', (e) => {
    e.preventDefault();
    if (open) overlay.hide();
    else overlay.show();
  });

  // Start clean next time, however the palette was closed (Esc, Back, picking a result).
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) {
      setQuery('');
      setActive(0);
    }
  }

  const term = query.trim();
  const debounced = useDebouncedValue(term, 200);
  const searchable = debounced.length >= SEARCH_MIN_LENGTH;
  const search = useSearch({ q: debounced }, { enabled: open && searchable });
  const waiting = term.length >= SEARCH_MIN_LENGTH && (term !== debounced || search.isFetching);
  const results = searchable && term.length >= SEARCH_MIN_LENGTH ? search.data : undefined;

  const items = useMemo<Item[]>(() => {
    if (term.length < SEARCH_MIN_LENGTH) {
      const nav: Item[] = MAIN_NAV.filter((n) => canSee(n, user?.role)).map((n) => ({
        id: `nav-${n.to}`,
        group: 'navigation',
        to: n.to,
        node: (
          <>
            <n.icon className="text-muted size-4 shrink-0" />
            <span className="truncate">{t(`nav:${n.labelKey}`)}</span>
          </>
        ),
      }));
      nav.push({
        id: 'nav-settings',
        group: 'navigation',
        to: routes.settings(),
        node: (
          <>
            <Settings className="text-muted size-4 shrink-0" />
            <span className="truncate">{t('nav:settings')}</span>
          </>
        ),
      });
      nav.push({
        id: 'nav-search',
        group: 'navigation',
        to: routes.search(),
        node: (
          <>
            <SlidersHorizontal className="text-muted size-4 shrink-0" />
            <span className="truncate">{t('search:advanced')}</span>
          </>
        ),
      });
      return nav;
    }
    if (!results) return [];
    const out: Item[] = [];
    for (const p of results.projects.slice(0, LIMITS.projects)) {
      out.push({
        id: `p-${p.id}`,
        group: 'projects',
        to: routes.project(p.id),
        node: (
          <>
            <span
              aria-hidden
              className="size-2.5 shrink-0 rounded-[3px]"
              style={{ backgroundColor: projectColor(p.color) }}
            />
            <span className="min-w-0 flex-1 truncate">{p.name}</span>
            <span className="tabular text-faint shrink-0 text-xs">
              {p.progress.progress_percent}%
            </span>
          </>
        ),
      });
    }
    for (const task of results.tasks.slice(0, LIMITS.tasks)) {
      out.push({
        id: `t-${task.id}`,
        group: 'tasks',
        to: routes.task(task),
        node: (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate">{task.title}</span>
              <span className="text-faint block truncate text-xs">{task.project_name}</span>
            </span>
            <StatusBadge status={task.status} size="sm" />
          </>
        ),
      });
    }
    for (const u of results.users.slice(0, LIMITS.users)) {
      out.push({
        id: `u-${u.id}`,
        group: 'users',
        to: routes.search(u.username),
        onSelect: () => openUserProfile(u),
        node: (
          <>
            <Avatar user={u} size="sm" />
            <span className="min-w-0 flex-1 truncate">{displayName(u)}</span>
            <span className="text-faint shrink-0 truncate text-xs">@{u.username}</span>
          </>
        ),
      });
    }
    if (out.length > 0) {
      out.push({
        id: 'more',
        group: 'more',
        to: routes.search(term),
        node: (
          <>
            <Search className="text-muted size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{t('search:seeAll', { query: term })}</span>
            <ArrowRight className="text-faint size-4 shrink-0" />
          </>
        ),
      });
    }
    return out;
  }, [term, results, user?.role, t]);

  // Keep the highlighted row valid and visible.
  const activeIndex = Math.min(active, Math.max(0, items.length - 1));
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, items]);

  const close = () => overlay.hide();
  const go = (to: string) => overlay.go(to);
  const select = (item: Item) => {
    if (!item.onSelect) return go(item.to);
    close();
    item.onSelect();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(items.length ? (activeIndex + 1) % items.length : 0);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(items.length ? (activeIndex - 1 + items.length) % items.length : 0);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(Math.max(0, items.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const item = items[activeIndex];
      if (item) select(item);
      else if (term.length >= SEARCH_MIN_LENGTH) go(routes.search(term));
    }
  };

  const showEmpty = term.length >= SEARCH_MIN_LENGTH && !waiting && results && items.length === 0;
  const showSkeleton = term.length >= SEARCH_MIN_LENGTH && !results && !search.isError;
  let lastGroup: Item['group'] | null = null;

  return (
    <>
    <RD.Root
      open={open}
      onOpenChange={(next) => (next ? overlay.show() : overlay.hide())}
    >
      <RD.Portal>
        <RD.Overlay className="animate-fade-in bg-overlay fixed inset-0 z-50" />
        <RD.Content
          aria-describedby={undefined}
          onOpenAutoFocus={focusReturn.onOpen}
          onCloseAutoFocus={focusReturn.onClose}
          className="animate-pop-in border-line bg-surface fixed inset-x-0 top-0 z-50 mx-auto flex max-h-[100dvh] w-full flex-col overflow-hidden shadow-lg outline-none max-sm:h-[100dvh] sm:top-[12vh] sm:max-h-[min(70dvh,560px)] sm:max-w-xl sm:rounded-xl sm:border"
        >
          <RD.Title className="sr-only">{t('search:title')}</RD.Title>
          <div className="border-line flex h-14 shrink-0 items-center gap-3 border-b px-4 sm:h-12">
            {waiting ? (
              <Spinner className="text-faint" label={null} size={18} />
            ) : (
              <Search className="text-faint size-[18px] shrink-0" />
            )}
            <input
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              placeholder={t('search:placeholder')}
              role="combobox"
              aria-expanded
              aria-controls="command-results"
              aria-activedescendant={
                items[activeIndex] ? `cmd-${items[activeIndex].id}` : undefined
              }
              aria-autocomplete="list"
              aria-label={t('search:placeholder')}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
              className="text-ink placeholder:text-faint h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none"
            />
            <RD.Close className="touch-target text-muted hover:text-ink shrink-0 rounded-md px-1.5 text-xs font-medium">
              <span className="sm:hidden">{t('common:close')}</span>
              <Kbd className="max-sm:hidden">Esc</Kbd>
            </RD.Close>
          </div>

          <div
            ref={listRef}
            id="command-results"
            role="listbox"
            aria-label={t('search:title')}
            className="min-h-0 flex-1 overflow-y-auto p-1.5"
          >
            {search.isError && term.length >= SEARCH_MIN_LENGTH && (
              <p role="alert" className="text-danger-ink px-3 py-6 text-center text-sm">
                {t('search:failed')}
              </p>
            )}
            {showSkeleton && (
              <div aria-hidden className="flex flex-col gap-1 p-1.5">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-9 w-full" />
                ))}
              </div>
            )}
            {showEmpty && (
              <div className="flex flex-col items-center px-6 py-10 text-center">
                <SearchX aria-hidden className="text-faint mb-3 size-6" />
                <p className="text-ink text-sm font-semibold">
                  {t('search:noResults.title', { query: term })}
                </p>
                <p className="text-muted mt-1 max-w-sm text-[13px] text-pretty">
                  {t('search:noResults.text')}
                </p>
                <button
                  type="button"
                  onClick={() => go(routes.search(term))}
                  className="link mt-4 inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-[13px]"
                >
                  <SlidersHorizontal className="size-4" />
                  {t('search:advanced')}
                </button>
              </div>
            )}
            {term.length === 1 && (
              <p className="text-faint px-3 pt-2 pb-1 text-xs">{t('search:minChars')}</p>
            )}
            {items.map((item, index) => {
              const heading = item.group !== lastGroup && item.group !== 'more';
              const separator = item.group === 'more';
              lastGroup = item.group;
              return (
                <div key={item.id}>
                  {heading && (
                    <div
                      role="presentation"
                      className="text-2xs text-faint px-2.5 pt-2.5 pb-1 font-medium tracking-wide uppercase"
                    >
                      {t(`search:groups.${item.group}`)}
                    </div>
                  )}
                  {separator && <div role="presentation" className="bg-line mx-1 my-1.5 h-px" />}
                  <div
                    id={`cmd-${item.id}`}
                    role="option"
                    aria-selected={index === activeIndex}
                    data-index={index}
                    onPointerMove={() => index !== activeIndex && setActive(index)}
                    onClick={() => select(item)}
                    className={cn(
                      'text-ink flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-2.5 py-1.5 text-sm pointer-coarse:min-h-12',
                      index === activeIndex && 'bg-hover',
                    )}
                  >
                    {item.node}
                    {index === activeIndex && item.group !== 'more' && (
                      <CornerDownLeft
                        aria-hidden
                        className="text-faint size-3.5 shrink-0 max-sm:hidden"
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="border-line text-faint hidden shrink-0 items-center gap-4 border-t px-4 py-2 text-xs sm:flex">
            <span className="inline-flex items-center gap-1.5">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
              {t('search:hints.navigate')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Kbd>↵</Kbd>
              {t('search:hints.select')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Kbd>Esc</Kbd>
              {t('search:hints.close')}
            </span>
          </div>
        </RD.Content>
      </RD.Portal>
    </RD.Root>
    <UserProfileHost />
    </>
  );
}
