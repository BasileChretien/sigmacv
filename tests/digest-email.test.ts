import { beforeEach, describe, expect, it, vi } from "vitest";

// getEnv() needs the minimal valid env; AUTH_SECRET also keys the unsubscribe
// token HMAC. EMAIL_* make the mailer "configured" (transport is mocked below).
Object.assign(process.env, {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  AUTH_SECRET: "test-secret-test-secret-123",
  AUTH_URL: "https://cv.example.org",
  ORCID_CLIENT_ID: "APP-1",
  ORCID_CLIENT_SECRET: "secret",
  OPENALEX_MAILTO: "ci@example.org",
  EMAIL_SERVER: "smtp://user:pass@mail.example.org:587",
  EMAIL_FROM: "SigmaCV <no-reply@example.org>",
});

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  sendMail: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    user: {
      findMany: mocks.findMany,
      findUnique: mocks.findUnique,
      update: mocks.update,
      updateMany: mocks.updateMany,
    },
  },
}));
vi.mock("nodemailer", () => ({
  default: { createTransport: () => ({ sendMail: mocks.sendMail }) },
}));

import {
  DIGEST_MIN_INTERVAL_MS,
  DIGEST_TITLES_MAX,
  buildDigestContent,
  confirmContactEmailByToken,
  digestAddress,
  getDigestPrefs,
  requestContactEmail,
  sendDueDigests,
  setDigestOptIn,
  unsubscribeByToken,
} from "@/lib/email/digest";
import { buildConfirmToken } from "@/lib/email/confirmToken";
import { buildUnsubscribeToken, verifyUnsubscribeToken } from "@/lib/email/unsubscribeToken";
import { isMailerConfigured, sendMail } from "@/lib/email/mailer";
import { isAuthorizedInternalRequest, safeSecretEqual } from "@/lib/security/internalAuth";
import { CanonicalCvSchema, type CanonicalCv } from "@/lib/canonical/schema";
import { SUPPORTED_LOCALES } from "@/lib/i18n";

const NOW = new Date("2026-06-11T12:00:00.000Z");

/** A CV with one plain new paper, one flagged candidate and one older paper. */
function makeCv(locale = "en-US"): CanonicalCv {
  const item = (id: string, title: string, over: object = {}) => ({
    id,
    source: "openalex",
    sourceId: `https://openalex.org/${id}`,
    csl: { id, type: "article-journal", title },
    included: true,
    notMine: false,
    order: 0,
    authoredBySelf: true,
    selfNameVariants: [],
    meta: {},
    ...over,
  });
  return CanonicalCvSchema.parse({
    schemaVersion: 2,
    id: "cv1",
    owner: { orcid: "0000-0002-7483-2489", openAlexAuthorIds: [], displayName: "B C" },
    display: { locale },
    sections: [
      {
        id: "publications",
        type: "publications",
        title: "Publications",
        visible: true,
        order: 0,
        items: [
          item("W0", "An older paper"),
          item("W1", "A new paper"),
          item("W2", "Someone else's paper", {
            included: false,
            meta: { reviewFlag: "orcid-doi" },
          }),
        ],
      },
    ],
    provenance: { generatedAt: NOW.toISOString(), sources: ["openalex"] },
  });
}

const URLS = {
  editorUrl: "https://cv.example.org/cv",
  unsubscribeUrl: "https://cv.example.org/api/email/unsubscribe?token=t",
};

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.sendMail.mockResolvedValue({});
  mocks.update.mockResolvedValue({});
  mocks.updateMany.mockResolvedValue({ count: 1 });
});

describe("unsubscribe token", () => {
  it("round-trips and rejects tampering", () => {
    const token = buildUnsubscribeToken("user_123");
    expect(verifyUnsubscribeToken(token)).toBe("user_123");
    expect(verifyUnsubscribeToken(`${token}x`)).toBeNull(); // bad signature
    const [id, sig] = token.split(".") as [string, string];
    const otherId = Buffer.from("user_456", "utf8").toString("base64url");
    expect(verifyUnsubscribeToken(`${otherId}.${sig}`)).toBeNull(); // swapped user
    expect(verifyUnsubscribeToken(`${id}.`)).toBeNull();
  });

  it("rejects malformed input outright", () => {
    expect(verifyUnsubscribeToken(null)).toBeNull();
    expect(verifyUnsubscribeToken(42)).toBeNull();
    expect(verifyUnsubscribeToken("")).toBeNull();
    expect(verifyUnsubscribeToken("no-dot")).toBeNull();
    expect(verifyUnsubscribeToken(".sig-only")).toBeNull();
    expect(verifyUnsubscribeToken("x".repeat(600))).toBeNull(); // over the cap
    const longId = Buffer.from("u".repeat(200), "utf8").toString("base64url");
    expect(verifyUnsubscribeToken(`${longId}.abcd`)).toBeNull(); // userId too long
  });
});

describe("internal auth helper", () => {
  it("compares secrets in constant time without length leaks", () => {
    expect(safeSecretEqual("abc", "abc")).toBe(true);
    expect(safeSecretEqual("abc", "abd")).toBe(false);
    expect(safeSecretEqual("abc", "abcd")).toBe(false);
    expect(safeSecretEqual("", "")).toBe(true);
  });

  it("accepts the Bearer header and the optional fallback header", () => {
    const bearer = new Request("http://x", { headers: { authorization: "Bearer s3cret" } });
    expect(isAuthorizedInternalRequest(bearer, "s3cret")).toBe(true);
    expect(isAuthorizedInternalRequest(bearer, "other")).toBe(false);
    const fallback = new Request("http://x", { headers: { "x-resync-secret": "s3cret" } });
    expect(isAuthorizedInternalRequest(fallback, "s3cret", "x-resync-secret")).toBe(true);
    expect(isAuthorizedInternalRequest(fallback, "s3cret")).toBe(false); // no fallback allowed
    expect(isAuthorizedInternalRequest(new Request("http://x"), "s3cret")).toBe(false);
  });
});

describe("mailer", () => {
  it("is configured by the test env and sends with one-click unsubscribe headers", async () => {
    expect(isMailerConfigured()).toBe(true);
    const ok = await sendMail({
      to: "a@example.org",
      subject: "S",
      text: "T",
      unsubscribeUrl: "https://cv.example.org/api/email/unsubscribe?token=t",
    });
    expect(ok).toBe(true);
    const arg = mocks.sendMail.mock.calls[0]![0] as Record<string, unknown>;
    expect(arg.to).toBe("a@example.org");
    expect(arg.list).toMatchObject({ unsubscribe: { url: expect.stringContaining("token=t") } });
    expect(arg.headers).toMatchObject({ "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
  });

  it("fails soft when the transport throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.sendMail.mockRejectedValue(new Error("550"));
    expect(await sendMail({ to: "a@example.org", subject: "S", text: "T" })).toBe(false);
  });
});

describe("buildDigestContent", () => {
  it("lists what was added as information, and only counts what waits for a decision", () => {
    const { subject, text } = buildDigestContent({
      findings: { added: ["A new paper", "Another"], toReview: 1 },
      locale: "en-US",
      ...URLS,
    });
    expect(subject).toBe("SigmaCV: new entries found for your CV (3)");
    expect(text).toContain("Added to your CV automatically, nothing to do: 2\n  – A new paper");
    expect(text).toContain("Waiting for your decision: 1");
    expect(text).toContain("Decide on them in the editor:\nhttps://cv.example.org/cv");
    expect(text).toContain("token=t");
  });

  it("asks for nothing when every new entry is sound", () => {
    const { text } = buildDigestContent({
      findings: { added: ["A new paper"], toReview: 0 },
      locale: "en-US",
      ...URLS,
    });
    expect(text).not.toMatch(/decision|decide|review|confirm|check them/i);
    expect(text).toContain("Open your CV in the editor:");
  });

  it("caps the titles, and skips blank ones", () => {
    const added = Array.from({ length: DIGEST_TITLES_MAX + 3 }, (_, i) => `Paper ${i}`);
    const { text } = buildDigestContent({
      findings: { added, toReview: 0 },
      locale: "en-US",
      ...URLS,
    });
    expect(text).toContain(`Paper ${DIGEST_TITLES_MAX - 1}`);
    expect(text).not.toContain(`Paper ${DIGEST_TITLES_MAX}`);
    expect(text).toContain("…and 3 more");
    const blank = buildDigestContent({
      findings: { added: [""], toReview: 0 },
      locale: "en-US",
      ...URLS,
    });
    expect(blank.text).not.toContain("  – ");
    expect(blank.text).not.toContain("…and");
  });

  it("links the public page only when the CV is published and something was added", () => {
    const publicUrl = "https://cv.example.org/p/jane-doe";
    const build = (added: string[], toReview: number, url?: string) =>
      buildDigestContent({
        findings: { added, toReview },
        locale: "en-US",
        ...URLS,
        publicUrl: url,
      }).text;
    expect(build(["A"], 0, publicUrl)).toContain(publicUrl);
    expect(build([], 1, publicUrl)).not.toContain(publicUrl);
    expect(build(["A"], 0)).not.toContain("/p/");
  });

  it("never mentions the research study, in any language", () => {
    for (const locale of SUPPORTED_LOCALES) {
      const { subject, text } = buildDigestContent({
        findings: { added: ["A"], toReview: 1 },
        locale,
        ...URLS,
      });
      expect(subject + text, locale).not.toMatch(
        /research|study|participa|2026-0310|étude|estudio|Studie|研究|연구|исследован/i,
      );
    }
  });
});

describe("digestAddress", () => {
  it("prefers a CONFIRMED contact email, falls back to the login email", () => {
    const verified = new Date("2026-06-12T00:00:00.000Z");
    expect(
      digestAddress({
        email: "login@x.org",
        contactEmail: "me@y.org",
        contactEmailVerifiedAt: verified,
      }),
    ).toBe("me@y.org");
    // Unconfirmed contact email is NEVER used (double opt-in).
    expect(
      digestAddress({
        email: "login@x.org",
        contactEmail: "me@y.org",
        contactEmailVerifiedAt: null,
      }),
    ).toBe("login@x.org");
    expect(
      digestAddress({ email: null, contactEmail: "me@y.org", contactEmailVerifiedAt: null }),
    ).toBeNull();
    expect(
      digestAddress({ email: null, contactEmail: null, contactEmailVerifiedAt: null }),
    ).toBeNull();
  });
});

describe("sendDueDigests", () => {
  const baseUser = {
    id: "u1",
    email: "a@example.org" as string | null,
    contactEmail: null as string | null,
    contactEmailVerifiedAt: null as Date | null,
    digestPendingIds: ["W1", "W2"],
    cv: {
      document: makeCv("fr-FR") as unknown,
      published: false,
      publicSlug: null as string | null,
    },
  };
  const sentMail = () =>
    mocks.sendMail.mock.calls[0]![0] as { to: string; subject: string; text: string };

  beforeEach(() => mocks.findUnique.mockResolvedValue({ digestPendingIds: ["W1", "W2"] }));

  it("asks only for opted-in owners with findings, past the monthly floor", async () => {
    mocks.findMany.mockResolvedValue([]);
    expect((await sendDueDigests({ now: NOW })).considered).toBe(0);
    expect((mocks.findMany.mock.calls[0]![0] as { where: unknown }).where).toEqual({
      digestOptIn: true,
      digestPendingIds: { isEmpty: false },
      OR: [
        { digestSentAt: null },
        { digestSentAt: { lte: new Date(NOW.getTime() - DIGEST_MIN_INTERVAL_MS) } },
      ],
    });
    expect(mocks.sendMail).not.toHaveBeenCalled();
  });

  it("sends in the CV's language, stamps the send and empties what it announced", async () => {
    mocks.findMany.mockResolvedValue([baseUser]);
    const summary = await sendDueDigests({ now: NOW });
    expect(summary).toEqual({
      configured: true,
      considered: 1,
      sent: 1,
      notDue: 0,
      noAddress: 0,
      failed: 0,
    });
    const mail = sentMail();
    expect(mail.to).toBe("a@example.org");
    expect(mail.subject).toBe("SigmaCV : nouvelles entrées trouvées pour votre CV (2)");
    expect(mail.text).toContain("A new paper");
    expect(mail.text).not.toContain("Someone else's paper");
    expect(mail.text).not.toContain("An older paper");
    expect(mail.text).toContain("&lang=fr-FR");
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", digestOptIn: true },
      data: { digestSentAt: NOW, digestPendingIds: [] },
    });
  });

  it("keeps a finding recorded while the mail was going out", async () => {
    mocks.findMany.mockResolvedValue([baseUser]);
    mocks.findUnique.mockResolvedValue({ digestPendingIds: ["W1", "W2", "W9"] });
    await sendDueDigests({ now: NOW });
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", digestOptIn: true },
      data: { digestSentAt: NOW, digestPendingIds: ["W9"] },
    });
    // One write does both: the stamp alone is only for an owner who opted out.
    expect(mocks.updateMany).toHaveBeenCalledTimes(1);
  });

  it("writes no list back for an owner who opted out while the mail was going out", async () => {
    mocks.findMany.mockResolvedValue([baseUser]);
    mocks.findUnique.mockResolvedValue({ digestPendingIds: ["W1", "W2", "W9"] });
    // The opt-out landed after the read: the write asking for an opted-in owner
    // matches no row.
    mocks.updateMany.mockImplementation((arg: { where: { digestOptIn?: boolean } }) =>
      Promise.resolve({ count: arg.where.digestOptIn ? 0 : 1 }),
    );
    expect((await sendDueDigests({ now: NOW })).sent).toBe(1);
    expect(mocks.updateMany).toHaveBeenLastCalledWith({
      where: { id: "u1" },
      data: { digestSentAt: NOW },
    });
  });

  it("survives an account deleted while the mail was going out", async () => {
    mocks.findMany.mockResolvedValue([baseUser]);
    mocks.findUnique.mockResolvedValue(null);
    expect((await sendDueDigests({ now: NOW })).sent).toBe(1);
  });

  it("sends nothing when the findings are gone, or the CV is missing or unreadable", async () => {
    mocks.findMany.mockResolvedValue([
      { ...baseUser, digestPendingIds: ["gone"] },
      { ...baseUser, id: "u2", cv: null },
      { ...baseUser, id: "u3", cv: { ...baseUser.cv, document: { nonsense: true } } },
    ]);
    expect(await sendDueDigests({ now: NOW })).toMatchObject({ sent: 0, notDue: 3 });
    expect(mocks.sendMail).not.toHaveBeenCalled();
  });

  it("surfaces the public page URL when the CV is published", async () => {
    mocks.findMany.mockResolvedValue([
      { ...baseUser, cv: { ...baseUser.cv, published: true, publicSlug: "jane-doe" } },
    ]);
    await sendDueDigests({ now: NOW });
    expect(sentMail().text).toContain("https://cv.example.org/p/jane-doe");
  });

  it("delivers to a CONFIRMED contact email and counts addressless opt-ins", async () => {
    mocks.findMany.mockResolvedValue([
      {
        ...baseUser,
        email: null, // ORCID sign-in: no login email…
        contactEmail: "me@lab.example",
        contactEmailVerifiedAt: new Date("2026-06-01T00:00:00.000Z"), // …but a confirmed contact
      },
      { ...baseUser, id: "u2", email: null }, // opted in, nowhere to send
      { ...baseUser, id: "u3", email: null, contactEmail: "pending@lab.example" }, // unconfirmed
    ]);
    const summary = await sendDueDigests({ now: NOW });
    expect(summary.sent).toBe(1);
    expect(summary.noAddress).toBe(2);
    expect(sentMail().to).toBe("me@lab.example");
  });

  it("stamps nothing when the send fails (retries next run)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.findMany.mockResolvedValue([baseUser]);
    mocks.sendMail.mockRejectedValue(new Error("smtp down"));
    expect(await sendDueDigests({ now: NOW })).toMatchObject({ failed: 1, sent: 0 });
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("reports unconfigured (and queries nothing) without SMTP env", async () => {
    const prevServer = process.env.EMAIL_SERVER;
    delete process.env.EMAIL_SERVER;
    // env is parsed per getEnv() call against process.env — reset module cache.
    vi.resetModules();
    const { sendDueDigests: fresh } = await import("@/lib/email/digest");
    const summary = await fresh({ now: NOW });
    expect(summary.configured).toBe(false);
    expect(summary.sent).toBe(0);
    expect(mocks.findMany).not.toHaveBeenCalled();
    process.env.EMAIL_SERVER = prevServer;
    vi.resetModules();
  });
});

describe("opt-in helpers", () => {
  it("getDigestPrefs zeroes for an unknown user and maps verification", async () => {
    mocks.findUnique.mockResolvedValue(null);
    expect(await getDigestPrefs("nobody")).toEqual({
      optIn: false,
      contactEmail: null,
      contactEmailVerified: false,
      accountEmail: null,
    });
    mocks.findUnique.mockResolvedValue({
      digestOptIn: true,
      contactEmail: "me@lab.example",
      contactEmailVerifiedAt: new Date("2026-06-01T00:00:00.000Z"),
      email: "login@x.org",
    });
    expect(await getDigestPrefs("u1")).toEqual({
      optIn: true,
      contactEmail: "me@lab.example",
      contactEmailVerified: true,
      accountEmail: "login@x.org",
    });
    // A pending (unverified) address reports verified: false.
    mocks.findUnique.mockResolvedValue({
      digestOptIn: true,
      contactEmail: "me@lab.example",
      contactEmailVerifiedAt: null,
      email: null,
    });
    expect((await getDigestPrefs("u1")).contactEmailVerified).toBe(false);
  });

  it("setDigestOptIn writes the flag", async () => {
    await setDigestOptIn("u1", true);
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { digestOptIn: true, digestPendingIds: [], digestKnownIds: [] },
    });
  });

  it("unsubscribeByToken flips the flag for a valid token only", async () => {
    expect(await unsubscribeByToken("garbage")).toBe(false);
    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(await unsubscribeByToken(buildUnsubscribeToken("u1"))).toBe(true);
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { digestOptIn: false, digestPendingIds: [], digestKnownIds: [] },
    });
  });
});

describe("contact-email flow (double opt-in)", () => {
  it("setting an address stores it PENDING and mails the confirmation link", async () => {
    const result = await requestContactEmail("u1", "me@lab.example", "fr-FR");
    expect(result.confirmationSent).toBe(true);
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { contactEmail: "me@lab.example", contactEmailVerifiedAt: null },
    });
    const mail = mocks.sendMail.mock.calls[0]![0] as { to: string; subject: string; text: string };
    expect(mail.to).toBe("me@lab.example");
    expect(mail.subject).toContain("confirmez"); // CV-locale (fr) confirmation copy
    expect(mail.text).toContain("https://cv.example.org/api/email/confirm?token=");
    expect(mail.text).toContain("&lang=fr-FR");
    expect(mail.text).not.toContain("lab.example"); // the address is not in the link
  });

  it("asking again for an address already confirmed does not undo it", async () => {
    mocks.findUnique.mockResolvedValue({
      contactEmail: "me@lab.example",
      contactEmailVerifiedAt: new Date("2026-06-01T00:00:00.000Z"),
    });
    expect(await requestContactEmail("u1", "me@lab.example", "en-US")).toEqual({
      confirmationSent: false,
      verified: true,
    });
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.sendMail).not.toHaveBeenCalled();
  });

  it('clearing with "" wipes both fields and sends nothing', async () => {
    const result = await requestContactEmail("u1", "", "en-US");
    expect(result.confirmationSent).toBe(false);
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { contactEmail: null, contactEmailVerifiedAt: null },
    });
    expect(mocks.sendMail).not.toHaveBeenCalled();
  });

  it("confirms only while the token's address is still the pending one", async () => {
    mocks.findUnique.mockResolvedValue({ contactEmail: "me@lab.example" });
    const token = buildConfirmToken("u1", "me@lab.example");
    expect(await confirmContactEmailByToken(token)).toBe(true);
    const arg = mocks.updateMany.mock.calls[0]![0] as {
      where: { id: string; contactEmail: string };
      data: { contactEmailVerifiedAt: Date };
    };
    expect(arg.where).toEqual({ id: "u1", contactEmail: "me@lab.example" });
    expect(arg.data.contactEmailVerifiedAt).toBeInstanceOf(Date);
    // The user has since changed or removed the address, or is gone.
    mocks.updateMany.mockClear();
    for (const row of [{ contactEmail: "new@lab.example" }, { contactEmail: null }, null]) {
      mocks.findUnique.mockResolvedValue(row);
      expect(await confirmContactEmailByToken(token)).toBe(false);
    }
    expect(mocks.updateMany).not.toHaveBeenCalled();
    // …or changed it between the read and the write: updateMany matches nothing.
    mocks.findUnique.mockResolvedValue({ contactEmail: "me@lab.example" });
    mocks.updateMany.mockResolvedValue({ count: 0 });
    expect(await confirmContactEmailByToken(token)).toBe(false);
    // Garbage and CROSS-PURPOSE tokens never reach the database.
    mocks.updateMany.mockClear();
    mocks.findUnique.mockClear();
    expect(await confirmContactEmailByToken("garbage")).toBe(false);
    expect(await confirmContactEmailByToken(buildUnsubscribeToken("u1"))).toBe(false);
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });
});
