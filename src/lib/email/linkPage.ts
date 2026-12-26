import { NextResponse } from "next/server";
import { asLocale } from "@/lib/i18n";

/**
 * The tiny self-contained page a mailed link lands on (unsubscribe, address
 * confirmation). No session and no script. `body` is one of our own strings,
 * never request input. `no-referrer` keeps the token out of the next request.
 */
export function emailLinkPage(body: string, status: number, locale: string): NextResponse {
  const html = `<!doctype html><html lang="${asLocale(locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>SigmaCV</title><style>body{font-family:system-ui,sans-serif;max-width:36rem;margin:4rem auto;padding:0 1rem;color:#1f2430}a{color:#1f4fd8}</style></head><body><h1>SigmaCV</h1><p>${body}</p><p><a href="/">sigmacv.org</a></p></body></html>`;
  return new NextResponse(html, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "referrer-policy": "no-referrer" },
  });
}

/** The `lang` a mailed link carries (unknown or absent: en-US). */
export function linkLocale(url: URL): string {
  return asLocale(url.searchParams.get("lang") ?? undefined);
}
