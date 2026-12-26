import { NextResponse } from "next/server";
import { DEFAULT_UI_LOCALE, SUPPORTED_LOCALES, type Locale } from "@/lib/i18n";

/**
 * The tiny self-contained page a mailed link lands on (unsubscribe, address
 * confirmation). No session and no script. `body` is one of our own strings,
 * never request input. `no-referrer` keeps the token out of the next request.
 */
export function emailLinkPage(body: string, status: number, locale: Locale): NextResponse {
  const html = `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>SigmaCV</title><style>body{font-family:system-ui,sans-serif;max-width:36rem;margin:4rem auto;padding:0 1rem;color:#1f2430}a{color:#1f4fd8}</style></head><body><h1>SigmaCV</h1><p>${body}</p><p><a href="/">sigmacv.org</a></p></body></html>`;
  return new NextResponse(html, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "referrer-policy": "no-referrer" },
  });
}

/** The `lang` a mailed link carries (unknown or absent: en-US). The value comes
 *  from our own list, never from the request, as it is written into the page. */
export function linkLocale(url: URL): Locale {
  const asked = url.searchParams.get("lang");
  return SUPPORTED_LOCALES.find((locale) => locale === asked) ?? DEFAULT_UI_LOCALE;
}
