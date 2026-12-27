// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const track = vi.hoisted(() => vi.fn());
vi.mock("@/app/auth-actions", () => ({ signInWithOrcid: vi.fn() }));
vi.mock("@/components/PreviewWorkspace", () => ({ default: () => <p>workspace</p> }));
vi.mock("@/lib/analytics/track", () => ({ trackEvent: track }));

import PreviewBuilder from "@/components/PreviewBuilder";
import { t } from "@/lib/i18n";
import { previewStrings } from "@/lib/i18n/preview";

const stream = (event: unknown) => new Response(`${JSON.stringify(event)}\n`);
const fetchMock = vi.fn();
beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("says the server is busy, not that a source failed, and tries again on request", async () => {
  fetchMock
    .mockResolvedValueOnce(stream({ type: "done", status: "busy" }))
    .mockResolvedValueOnce(stream({ type: "done", status: "ok", name: "A", html: "<p>", cv: {} }));
  render(
    <PreviewBuilder
      orcid="0000-0002-1825-0097"
      locale="fr-FR"
      availableStyles={[]}
      publishedPath={null}
    />,
  );
  const s = previewStrings("fr-FR");
  expect(await screen.findByText(s.busyHeading)).toBeTruthy();
  expect(screen.getByText(s.busyBody)).toBeTruthy();
  // Reported from an effect, which can run after the text is on screen.
  await waitFor(() => expect(track).toHaveBeenCalledWith("Preview", { outcome: "busy" }));
  fireEvent.click(screen.getByText(t("fr-FR", "syncRetry")));
  expect(await screen.findByText("workspace")).toBeTruthy();
});
