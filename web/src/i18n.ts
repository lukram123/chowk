// English, Kannada and Tamil. Every fixed piece of text on screen comes from t(); text people type
// (shop names, offers, addresses) is shown as typed.
//
// The choice is kept on the phone. Without a saved choice, a phone set to Kannada or Tamil
// starts in that language and everything else starts in English. Switching reloads the page, so every screen is
// built again in the new language.
import { en, type MessageKey } from './messages/en';
import { kn } from './messages/kn';
import { ta } from './messages/ta';

export type Lang = 'en' | 'kn' | 'ta';

/** The languages offered, each named in its own script. */
export const LANGUAGES: ReadonlyArray<{ code: Lang; name: string }> = [
  { code: 'en', name: 'English' },
  { code: 'kn', name: 'ಕನ್ನಡ' },
  { code: 'ta', name: 'தமிழ்' },
];

const DICTIONARIES: Record<Lang, Record<MessageKey, string>> = { en, kn, ta };

function isLang(value: unknown): value is Lang {
  return value === 'en' || value === 'kn' || value === 'ta';
}
export type { MessageKey };

const STORAGE_KEY = 'chowk-lang';
let current: Lang | null = null;

function detect(): Lang {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (isLang(saved)) return saved;
  } catch {
    // Private mode: fall through to the phone's language.
  }
  try {
    for (const l of navigator.languages ?? []) {
      const code = l.toLowerCase().slice(0, 2);
      if (code === 'kn' || code === 'ta') return code;
    }
  } catch {
    // No navigator (tests).
  }
  return 'en';
}

/** The language in use. English where there is no browser (tests and scripts). */
export function lang(): Lang {
  current ??= typeof window === 'undefined' ? 'en' : detect();
  return current;
}

/** For tests only. */
export function setLangForTests(value: Lang): void {
  current = value;
}

/** Text for `key` in the current language, with {name} placeholders filled from `vars`. */
export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  const text: string = DICTIONARIES[lang()][key] ?? en[key];
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

/** Saves the choice and rebuilds the page in that language. */
export function switchLang(value: Lang): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, value);
  } catch {
    // Not saved: the switch still applies to this page.
  }
  current = value;
  window.location.reload();
}

/** Marks the page's language so screen readers and fonts pick the right one. */
export function applyDocumentLang(): void {
  document.documentElement.lang = lang() === 'en' ? 'en-IN' : lang();
}

/** Locale for dates and times. */
export function locale(): string {
  return `${lang()}-IN`;
}

const CATEGORY_KEYS: Record<string, MessageKey> = {
  Food: 'cat.food',
  Grocery: 'cat.grocery',
  Fashion: 'cat.fashion',
  Salon: 'cat.salon',
  Electronics: 'cat.electronics',
  Fitness: 'cat.fitness',
  Other: 'cat.other',
};

/** A shop category as shown. Categories are stored in English (CATEGORIES); others show as stored. */
export function categoryLabel(category: string): string {
  const key = CATEGORY_KEYS[category];
  return key ? t(key) : category;
}
