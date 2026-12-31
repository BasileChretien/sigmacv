import type { EmbedEntry } from "@/lib/cv/embedCache";

/**
 * Responses of the embed route (`/p/[slug]/embed`). Unlike every other public
 * response, these may be shown inside another site's page, so they carry a
 * `frame-ancestors` list instead of `X-Frame-Options: DENY` (next.config.ts
 * leaves this path out of its site-wide DENY). The document still runs no
 * script, submits no form and loads nothing from outside itself.
 */

const DOCUMENT_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";

/**
 * The embed never appears in search results as a page of its own (`noindex`).
 * When the owner allowed indexing, its content may still be indexed as part of
 * the page that shows it (`indexifembedded`); when they did not, it may not.
 */
function embedRobotsTag(indexable: boolean): string {
  return indexable ? "noindex, indexifembedded" : "noindex, nofollow";
}

/** A rendered embed, frameable by the sites the owner allowed. */
export function embedResponse(entry: EmbedEntry): Response {
  return new Response(entry.html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `${DOCUMENT_CSP}; frame-ancestors ${entry.frameAncestors}; base-uri 'none'; form-action 'none'`,
      "X-Robots-Tag": embedRobotsTag(entry.indexable),
      // The visitor's browser may keep it for a minute; nothing shared caches it.
      "Cache-Control": "private, max-age=60",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

const NOTICE_CSS =
  "body{margin:0;padding:12px 16px;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;font-size:14px;line-height:1.5;color:#5d646f}";

const NOTICE_TEXT = {
  404: "This content is not available.",
  429: "Too many requests. Please try again in a moment.",
  503: "This content is temporarily unavailable. Please try again in a moment.",
} as const;

/**
 * What a framing page shows when there is no embed to serve (no such CV, not
 * published, embedding off, no such section), the limit was hit, or its
 * citations cannot be formatted in time: one neutral line instead of a browser
 * error. It names no one and links nowhere, so it may be framed by any https site.
 */
export function embedNoticeResponse(
  status: 404 | 429 | 503,
  extraHeaders: Record<string, string> = {},
): Response {
  const text = NOTICE_TEXT[status];
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>SigmaCV</title><style>${NOTICE_CSS}</style></head><body><p>${text}</p></body></html>`;
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self' https:; base-uri 'none'; form-action 'none'`,
      "X-Robots-Tag": "noindex, nofollow",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      ...extraHeaders,
    },
  });
}
