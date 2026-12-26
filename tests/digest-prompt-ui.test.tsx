// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import DigestPrompt, { DIGEST_PROMPT_DISMISS_KEY } from "@/components/DigestPrompt";
import { SUPPORTED_LOCALES } from "@/lib/i18n";
import { digestPromptStrings } from "@/lib/i18n/digestPrompt";
import { workspaceUi } from "@/lib/i18n/workspaceUi";

afterEach(cleanup);
const fetchMock = vi.fn();
beforeEach(() => {
  window.localStorage.clear();
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
  vi.stubGlobal("fetch", fetchMock);
});

const OFF = { optIn: false, contactEmail: null, contactEmailVerified: false };
function setup(over: Partial<Parameters<typeof DigestPrompt>[0]> = {}) {
  const onSettingsChange = vi.fn();
  const onDismissed = vi.fn();
  const props = {
    settings: OFF,
    accountEmail: null,
    locale: "en-US",
    suppressed: false,
    yielding: false,
    onSettingsChange,
    onDismissed,
    ...over,
  };
  return { ...render(<DigestPrompt {...props} />), props, onSettingsChange, onDismissed };
}

describe("DigestPrompt", () => {
  it("asks plainly: the terms are stated, nothing is ticked, both answers look alike", () => {
    setup();
    expect(screen.getByText(workspaceUi("en-US").dgHint)).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
    const [yes, no] = screen.getAllByRole("button");
    expect(yes!.className).toBe(no!.className);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("No sends nothing and is remembered", () => {
    const { onDismissed, onSettingsChange } = setup();
    fireEvent.click(screen.getByText("No, thanks"));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onSettingsChange).not.toHaveBeenCalled();
    expect(onDismissed).toHaveBeenCalled();
    expect(window.localStorage.getItem(DIGEST_PROMPT_DISMISS_KEY)).toBe("1");
  });

  it("Yes turns the updates on, then asks for an address even once the queue moved on", async () => {
    const { onSettingsChange, onDismissed, rerender, props } = setup();
    fireEvent.click(screen.getByText("Email me"));
    await waitFor(() => expect(onSettingsChange).toHaveBeenCalledWith({ ...OFF, optIn: true }));
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/account/digest");
    rerender(<DigestPrompt {...props} settings={{ ...OFF, optIn: true }} suppressed />);
    fireEvent.change(screen.getByLabelText("Send digests to"), {
      target: { value: "me@lab.example" },
    });
    fireEvent.click(screen.getByText("Confirm address"));
    await waitFor(() =>
      expect(onSettingsChange).toHaveBeenLastCalledWith({
        optIn: true,
        contactEmail: "me@lab.example",
        contactEmailVerified: false,
      }),
    );
    fireEvent.click(screen.getByText("Close"));
    expect(onDismissed).toHaveBeenCalled();
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("goes away when the updates are turned off again in the account menu", async () => {
    const { rerender, props } = setup();
    fireEvent.click(screen.getByText("Email me"));
    rerender(<DigestPrompt {...props} settings={{ ...OFF, optIn: true }} suppressed />);
    expect(await screen.findByText(/Email updates are on/)).toBeTruthy();
    rerender(<DigestPrompt {...props} settings={OFF} suppressed />);
    expect(screen.queryByText(/Email updates are on/)).toBeNull();
  });

  it("says so when the choice could not be saved", async () => {
    fetchMock.mockResolvedValue({ ok: false });
    const { onSettingsChange } = setup();
    fireEvent.click(screen.getByText("Email me"));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(onSettingsChange).not.toHaveBeenCalled();
  });

  it("stays away while another prompt has the turn", () => {
    setup({ suppressed: true });
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("has its copy in all ten languages", () => {
    expect(SUPPORTED_LOCALES).toHaveLength(10);
    for (const locale of SUPPORTED_LOCALES) {
      for (const value of Object.values(digestPromptStrings(locale))) {
        expect(value.length, locale).toBeGreaterThan(0);
      }
    }
  });
});
