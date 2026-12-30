import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { cache } from "react";
import { auth } from "@/auth";
import { signInWithOrcid } from "@/app/auth-actions";
import "@/components/landing/home.css";
import AuthErrorPing from "@/components/AuthErrorPing";
import SignInButton from "@/components/SignInButton";
import type { Locale } from "@/lib/i18n";
import { localeFromAcceptLanguage } from "@/lib/i18n/acceptLanguage";
import { landingStrings } from "@/lib/i18n/landing";
import { logger } from "@/lib/log";

/**
 * Sign-in error page (Auth.js `pages.error`). Auth.js redirects here with
 * `?error=<code>` when an OAuth/email flow fails (provider down, state mismatch,
 * user-denied, expired link…). We map the known codes to friendly, branded copy
 * and offer a clear way forward — instead of Auth.js's bare default error screen.
 *
 * "Configuration" is Auth.js's code for every failure it will not name, and here
 * that covers a round trip to ORCID that took longer than the 15 minutes its
 * state cookie lives, a callback address opened a second time, and ORCID being
 * out of reach. Two things follow: the retry signs in from this page, in one click, and a visitor whose
 * first round trip did succeed is told they are signed in, not that it failed.
 *
 * Conventions matched to the rest of the app:
 *  - The redirect here carries no language, so the copy follows the browser's
 *    Accept-Language; `lang` is declared on the wrapper like the localized
 *    marketing components.
 *  - `noindex` — an error URL must never be crawled or surfaced in search.
 *  - Accessible: a single <h1>, the message carries `role="alert"`.
 *
 * Security: we render only our own mapped copy keyed off a whitelisted code. The
 * raw `?error` value is never echoed into the DOM, so it cannot leak provider
 * internals or be used for reflected injection.
 */

export async function generateMetadata(): Promise<Metadata> {
  const e = landingStrings(await visitorLocale()).authError;
  return {
    title: (await isSignedIn()) ? e.alreadySignedIn : e.metaTitle,
    // An error URL should never be indexed or followed.
    robots: { index: false, follow: false },
  };
}

type ErrorCode = keyof ReturnType<typeof landingStrings>["authError"]["messages"];

/**
 * Auth.js surfaces several error codes; map each to one of our copy buckets.
 * Anything unrecognised falls through to "Default". Kept as a lookup (not a
 * passthrough) so an arbitrary query value can never select arbitrary copy.
 */
function resolveCode(raw: string | undefined): ErrorCode {
  switch (raw) {
    case "Configuration":
      return "Configuration";
    case "AccessDenied":
      return "AccessDenied";
    case "Verification":
      return "Verification";
    // Provider-initiation failures (reaching the IdP, building the request).
    case "OAuthSignin":
    case "EmailSignin":
    case "Signin":
      return "OAuthSignin";
    // Callback-stage failures (state mismatch, token exchange, account link).
    case "OAuthCallback":
    case "OAuthAccountNotLinked":
    case "Callback":
    case "OAuthCreateAccount":
    case "EmailCreateAccount":
    case "SessionRequired":
      return "OAuthCallback";
    default:
      return "Default";
  }
}

type SearchParams = { searchParams: Promise<{ error?: string | string[] }> };

async function visitorLocale(): Promise<Locale> {
  return localeFromAcceptLanguage((await headers()).get("accept-language"));
}

/**
 * Whether the visitor holds a session, asked once per request. Auth.js answers a
 * database failure with "no session" by itself; whatever else it may throw must
 * not break the error page either.
 */
const isSignedIn = cache(async (): Promise<boolean> => {
  try {
    return !!(await auth())?.user;
  } catch (err) {
    logger.warn("auth.error_page_session_failed", { err });
    return false;
  }
});

export default async function AuthErrorPage({ searchParams }: SearchParams) {
  const loc = await visitorLocale();
  const s = landingStrings(loc);
  const e = s.authError;

  const { error } = await searchParams;
  const raw = Array.isArray(error) ? error[0] : error;
  const code = resolveCode(raw);
  const signedIn = await isSignedIn();

  return (
    <div className="hp2 hp2-auth-page" lang={loc}>
      <main className="hp2-auth-card" id="hp2-main">
        <AuthErrorPing code={code} />
        <span className="hp2-brand-mark hp2-auth-mark" aria-hidden="true">
          Σ
        </span>
        <h1 className="hp2-auth-title">{signedIn ? e.alreadySignedIn : e.metaTitle}</h1>
        {signedIn ? (
          <div className="hp2-auth-actions">
            <Link className="hp2-btn hp2-btn-primary hp2-auth-btn" href="/cv">
              {e.openCv}
            </Link>
          </div>
        ) : (
          <>
            <p className="hp2-auth-intro">{e.intro}</p>
            <p className="hp2-auth-msg" role="alert">
              {e.messages[code]}
            </p>
            <div className="hp2-auth-actions">
              <form action={signInWithOrcid}>
                <SignInButton
                  method="orcid"
                  className="hp2-btn hp2-btn-primary hp2-auth-btn"
                  pendingLabel={s.signingIn}
                >
                  {s.signInOrcid}
                </SignInButton>
              </form>
              <Link className="hp2-auth-link" href="/">
                {e.backHome}
              </Link>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
