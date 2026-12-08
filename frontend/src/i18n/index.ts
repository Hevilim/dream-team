import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { Lang } from '@/api/types';
import { storage, STORAGE_KEYS } from '@/lib/storage';
import { useAuthStore } from '@/stores/auth';
import { DEFAULT_LANGUAGE, isLang, LANGUAGE_CODES } from './languages';
import en from './locales/en';

type Bundle = Record<string, Record<string, unknown>>;

/** English ships in the main bundle (it is the fallback); other languages load on demand. */
const loaders: Record<string, () => Promise<{ default: Bundle }>> = {
  ru: () => import('./locales/ru'),
  kk: () => import('./locales/kk'),
};

const loaded = new Set<string>(['en']);

async function ensureLoaded(lang: Lang): Promise<void> {
  if (loaded.has(lang)) return;
  const load = loaders[lang];
  if (!load) return;
  const bundle = (await load()).default;
  for (const [ns, resources] of Object.entries(bundle)) {
    i18n.addResourceBundle(lang, ns, resources, true, true);
  }
  loaded.add(lang);
}

/** Detection order: stored user preference → saved choice → browser language → English. */
export function detectLanguage(): Lang {
  const userLang = useAuthStore.getState().user?.language;
  if (isLang(userLang)) return userLang;
  const saved = storage.get(STORAGE_KEYS.lang);
  if (isLang(saved)) return saved;
  const candidates =
    typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]);
  for (const tag of candidates) {
    const base = tag.toLowerCase().split('-')[0];
    if (isLang(base)) return base;
  }
  return DEFAULT_LANGUAGE;
}

function applyToDocument(lang: Lang) {
  document.documentElement.lang = lang;
}

/**
 * Switch the interface language: instant, persisted locally. Saving it to the
 * user's profile is done by `useLanguage().setLanguage` (components/layout).
 */
export async function changeLanguage(lang: Lang): Promise<void> {
  await ensureLoaded(lang);
  await i18n.changeLanguage(lang);
  storage.set(STORAGE_KEYS.lang, lang);
  applyToDocument(lang);
}

export function currentLanguage(): Lang {
  return isLang(i18n.language) ? i18n.language : DEFAULT_LANGUAGE;
}

/** Call once before rendering. Resolves when the initial language is ready. */
export async function initI18n(): Promise<void> {
  const lang = detectLanguage();
  await i18n.use(initReactI18next).init({
    resources: { en },
    lng: 'en',
    fallbackLng: DEFAULT_LANGUAGE,
    supportedLngs: LANGUAGE_CODES,
    ns: Object.keys(en),
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    returnNull: false,
    react: { useSuspense: false },
  });
  if (lang !== 'en') {
    await ensureLoaded(lang).catch(() => undefined);
    if (loaded.has(lang)) await i18n.changeLanguage(lang);
  }
  applyToDocument(currentLanguage());

  // A login in this or another tab brings the account's stored language with it.
  useAuthStore.subscribe((state, prev) => {
    const next = state.user?.language;
    if (isLang(next) && next !== prev.user?.language && next !== i18n.language) {
      void changeLanguage(next);
    }
  });
}

export default i18n;
