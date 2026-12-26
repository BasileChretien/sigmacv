// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import AccountControls from "@/components/AccountControls";

afterEach(cleanup);

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
  vi.stubGlobal("fetch", fetchMock);
});

describe("digest contact-email field (gated behind the Email-updates toggle)", () => {
  it("is hidden while the toggle is off and appears when switched on", () => {
    render(<AccountControls digestOptIn={false} locale="en-US" />);
    expect(screen.queryByLabelText("Send digests to")).toBeNull();
    fireEvent.click(screen.getByLabelText("Email updates"));
    expect(screen.getByLabelText("Send digests to")).toBeTruthy();
    // No address anywhere yet → the explanatory hint shows.
    expect(screen.getByText("Add an email address to receive digests.")).toBeTruthy();
  });

  it("shows the account-email fallback notice when one exists", () => {
    render(<AccountControls digestOptIn={true} accountEmail="login@uni.example" locale="en-US" />);
    expect(
      screen.getByText("Digests will go to your account email (login@uni.example)."),
    ).toBeTruthy();
  });

  it("saving an address POSTs it and flips the status to pending", async () => {
    render(<AccountControls digestOptIn={true} locale="en-US" />);
    fireEvent.change(screen.getByLabelText("Send digests to"), {
      target: { value: "me@lab.example" },
    });
    fireEvent.click(screen.getByText("Confirm address"));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/account/contact-email",
      expect.objectContaining({ method: "POST" }),
    );
    const body = JSON.parse(
      (
        fetchMock.mock.calls.find((c) =>
          String(c[0]).includes("/api/account/contact-email"),
        )![1] as {
          body: string;
        }
      ).body,
    ) as {
      email: string;
      locale: string;
    };
    expect(body).toEqual({ email: "me@lab.example", locale: "en-US" });
    expect(
      await screen.findByText("Confirmation sent — check that inbox and click the link."),
    ).toBeTruthy();
  });

  it("a verified address shows as confirmed", () => {
    render(
      <AccountControls
        digestOptIn={true}
        digestContactEmail="me@lab.example"
        digestContactEmailVerified={true}
        locale="en-US"
      />,
    );
    expect((screen.getByLabelText("Send digests to") as HTMLInputElement).value).toBe(
      "me@lab.example",
    );
    expect(screen.getByText("Confirmed")).toBeTruthy();
  });
});

describe("the address field tells the truth about the confirmation", () => {
  it("does not claim a confirmation was sent when it was not", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, confirmationSent: false }),
    });
    render(<AccountControls digestOptIn={true} locale="en-US" />);
    fireEvent.change(screen.getByLabelText("Send digests to"), {
      target: { value: "me@lab.example" },
    });
    fireEvent.click(screen.getByText("Confirm address"));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText(/Confirmation sent/)).toBeNull();
  });

  it("can send an unconfirmed address its link again", () => {
    render(
      <AccountControls digestOptIn={true} digestContactEmail="me@lab.example" locale="en-US" />,
    );
    const button = screen.getByText("Confirm address") as HTMLButtonElement;
    expect(button.disabled).toBe(false);
  });

  it("states the terms beside the checkbox, not only on hover", () => {
    render(<AccountControls locale="en-US" />);
    expect(screen.getByText(/at most once a month/)).toBeTruthy();
    expect((screen.getByLabelText("Email updates") as HTMLInputElement).checked).toBe(false);
  });

  it("reports the stored address even when its confirmation could not be sent", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, confirmationSent: false, verified: false }),
    });
    const onDigestChange = vi.fn();
    render(
      <AccountControls
        digestOptIn={true}
        digestContactEmail="old@lab.example"
        digestContactEmailVerified={true}
        onDigestChange={onDigestChange}
        locale="en-US"
      />,
    );
    fireEvent.change(screen.getByLabelText("Send digests to"), {
      target: { value: "new@lab.example" },
    });
    fireEvent.click(screen.getByText("Confirm address"));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(onDigestChange).toHaveBeenCalledWith({
      optIn: true,
      contactEmail: "new@lab.example",
      contactEmailVerified: false,
    });
  });

  it("learns that the address was confirmed from the mailbox meanwhile", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, confirmationSent: false, verified: true }),
    });
    render(
      <AccountControls digestOptIn={true} digestContactEmail="me@lab.example" locale="en-US" />,
    );
    fireEvent.click(screen.getByText("Confirm address"));
    expect(await screen.findByText("Confirmed")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
