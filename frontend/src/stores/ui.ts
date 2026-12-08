import { create } from 'zustand';
import { storage, STORAGE_KEYS } from '@/lib/storage';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

interface UiState {
  theme: ThemePreference;
  resolvedTheme: ResolvedTheme;
  setTheme: (theme: ThemePreference) => void;
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
}

const systemDark = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;

const resolve = (pref: ThemePreference): ResolvedTheme =>
  pref === 'system' ? (systemDark() ? 'dark' : 'light') : pref;

function apply(resolved: ResolvedTheme) {
  const root = document.documentElement;
  // Suppress transitions for one frame so the whole page switches at once.
  root.style.setProperty('transition', 'none');
  root.dataset.theme = resolved;
  document
    .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    .forEach((m) => m.setAttribute('content', resolved === 'dark' ? '#100e17' : '#faf9f7'));
  requestAnimationFrame(() => root.style.removeProperty('transition'));
}

const savedTheme = (storage.get(STORAGE_KEYS.theme) as ThemePreference | null) ?? 'system';

export const useUiStore = create<UiState>((set, get) => ({
  theme: savedTheme,
  resolvedTheme: resolve(savedTheme),
  setTheme: (theme) => {
    storage.set(STORAGE_KEYS.theme, theme);
    const resolvedTheme = resolve(theme);
    apply(resolvedTheme);
    set({ theme, resolvedTheme });
  },
  sidebarCollapsed: storage.get(STORAGE_KEYS.sidebar) === '1',
  toggleSidebar: () => {
    const next = !get().sidebarCollapsed;
    storage.set(STORAGE_KEYS.sidebar, next ? '1' : '0');
    set({ sidebarCollapsed: next });
  },
  commandOpen: false,
  setCommandOpen: (commandOpen) => set({ commandOpen }),
}));

if (typeof window !== 'undefined') {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    const { theme } = useUiStore.getState();
    if (theme === 'system') {
      const resolvedTheme = resolve('system');
      apply(resolvedTheme);
      useUiStore.setState({ resolvedTheme });
    }
  });
}
