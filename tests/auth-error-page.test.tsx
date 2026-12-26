import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), language: "en", warn: vi.fn() }));
vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/app/auth-actions", () => ({ signInWithOrcid: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "accept-language": mocks.language }),
}));
vi.mock("@/lib/log", () => ({ logger: { error: vi.fn(), warn: mocks.warn, info: vi.fn() } }));

import AuthErrorPage, { generateMetadata } from "@/app/auth/error/page";
import { localeFromAcceptLanguage } from "@/lib/i18n/acceptLanguage";
import { landingStrings } from "@/lib/i18n/landing";

const page = async (error?: string) =>
  renderToStaticMarkup(await AuthErrorPage({ searchParams: Promise.resolve({ error }) }));

beforeEach(() => {
  mocks.language = "en";
  mocks.auth.mockReset().mockResolvedValue(null);
  mocks.warn.mockClear();
});

describe("/auth/error", () => {
  it("offers the ORCID sign-in itself, not a trip back to the homepage", async () => {
    const html = await page("Configuration");
    expect(html).toContain("<form");
    expect(html).toContain("Sign in with ORCID");
    expect(html).toContain("15 minutes");
    expect(html).not.toContain("misconfigured");
  });

  it("tells a visitor who is signed in after all, and opens their CV", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "u1" } });
    const html = await page("Configuration");
    expect(html).toContain("You are already signed in.");
    expect(html).toContain('href="/cv"');
    expect((await generateMetadata()).title).toBe("You are already signed in.");
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain("<form");
  });

  it("still renders if the session lookup throws", async () => {
    mocks.auth.mockRejectedValue(new Error("unexpected"));
    expect(await page("Configuration")).toContain("Sign in with ORCID");
    expect(mocks.warn).toHaveBeenCalledOnce();
  });

  it("speaks the browser's language", async () => {
    mocks.language = "fr-CA,fr;q=0.9,en;q=0.8";
    const html = await page("Configuration");
    expect(html).toContain('lang="fr-FR"');
    expect(html).toContain(landingStrings("fr-FR").signInOrcid);
    expect((await generateMetadata()).title).toBe("Problème de connexion");
  });

  it("never echoes an unknown code", async () => {
    const html = await page("probe-code-42");
    expect(html).not.toContain("probe-code-42");
    expect(html).toContain("Something went wrong while signing in.");
  });
});

describe("localeFromAcceptLanguage", () => {
  it.each([
    ["ja", "ja-JP"],
    ["pt-PT,pt;q=0.9", "pt-BR"],
    ["nl,de;q=0.5,fr;q=0.7", "fr-FR"],
    ["fr;q=0,es", "es-ES"],
    ["nl", "en-US"],
    ["*", "en-US"],
    ["", "en-US"],
    [null, "en-US"],
    [undefined, "en-US"],
  ])("reads %j as %s", (header, locale) => {
    expect(localeFromAcceptLanguage(header)).toBe(locale);
  });
});
