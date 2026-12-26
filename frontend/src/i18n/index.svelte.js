import ta from './ta.js';

/**
 * English and Tamil (add-tamil-and-driver-mode), without a library. The English text is the key, so a text without
 * a Tamil entry shows in English, never blank. "{name}" in a text is replaced by values.name.
 *
 * The Tamil texts are a DRAFT until a native speaker has checked them (docs/26-tamil-review.md); the app says so
 * while Tamil is chosen.
 */
const STORAGE_KEY = 'bell.language';
export const LANGUAGES = { en: 'English', ta: 'தமிழ்' };

function stored() {
  try {
    const value = globalThis.localStorage?.getItem(STORAGE_KEY);
    return value in LANGUAGES ? value : 'en';
  } catch {
    return 'en';
  }
}

export const language = $state({ current: stored() });

const fill = (template, values) =>
  values ? template.replace(/\{(\w+)\}/g, (whole, name) => (name in values ? String(values[name]) : whole)) : template;

/** The text in the chosen language. Reading language.current makes every use update when the language changes. */
export function t(text, values) {
  return fill(language.current === 'ta' ? (ta[text] ?? text) : text, values);
}

/**
 * Set when the language is changed before logging in: the login then saves it to the account. Otherwise the
 * account's language is used after the login.
 */
export const languageChoice = { beforeLogin: false };

/** Chooses the language on this device; the account keeps it too once the person is logged in. */
export function setLanguage(code) {
  if (!(code in LANGUAGES)) return;
  language.current = code;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, code);
  } catch {
    // Private browsing: the choice lasts until the page is closed.
  }
  if (globalThis.document) document.documentElement.lang = code;
}

/** Dates and times in the chosen language's format; digits stay Western. */
export const locale = () => (language.current === 'ta' ? 'ta-IN' : 'en-IN');
