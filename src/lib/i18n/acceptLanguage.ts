import { DEFAULT_UI_LOCALE, SUPPORTED_LOCALES, localeLanguageCode, type Locale } from "./index";

/** Entries read from the header: a browser sends a handful, so a longer list is not one. */
const MAX_ENTRIES = 20;

/**
 * The interface language a browser asks for, from its `Accept-Language` header.
 * Matches on the language alone (`fr-CA` reads as French) in the visitor's own
 * order of preference, and falls back to English.
 *
 * For pages reached by a redirect, which carry no language in their address.
 */
export function localeFromAcceptLanguage(header: string | null | undefined): Locale {
  const wanted = (header ?? "")
    .split(",", MAX_ENTRIES)
    .map((entry) => {
      const [tag = "", ...params] = entry.trim().split(";");
      const q = params.map((p) => /^\s*q=([\d.]+)\s*$/i.exec(p)?.[1]).find(Boolean);
      return { language: tag.trim().split("-")[0]!.toLowerCase(), q: q ? Number(q) : 1 };
    })
    .filter(({ language, q }) => language !== "" && q > 0)
    .sort((a, b) => b.q - a.q);
  for (const { language } of wanted) {
    const match = SUPPORTED_LOCALES.find((l) => localeLanguageCode(l) === language);
    if (match) return match;
  }
  return DEFAULT_UI_LOCALE;
}
