import { describe, expect, it } from "vitest";

Object.assign(process.env, {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  AUTH_SECRET: "test-secret-test-secret-123",
  ORCID_CLIENT_ID: "APP-1",
  ORCID_CLIENT_SECRET: "secret",
  OPENALEX_MAILTO: "ci@example.org",
});

import {
  CONFIRM_TOKEN_TTL_MS,
  buildConfirmToken,
  confirmTokenUserId,
  verifyConfirmToken,
} from "@/lib/email/confirmToken";
import { buildUnsubscribeToken, verifyUnsubscribeToken } from "@/lib/email/unsubscribeToken";

const NOW = Date.parse("2026-06-12T12:00:00.000Z");

describe("confirm token", () => {
  const EMAIL = "me@lab.example";
  const token = buildConfirmToken("u1", EMAIL, NOW);

  it("confirms its own address within the TTL, and names its account", () => {
    expect(confirmTokenUserId(token)).toBe("u1");
    expect(verifyConfirmToken(token, EMAIL, NOW)).toBe(true);
    expect(verifyConfirmToken(token, EMAIL, NOW + CONFIRM_TOKEN_TTL_MS - 1000)).toBe(true);
  });

  it("does not carry the address: a URL ends up in logs", () => {
    const decoded = token.split(".").map((p) => Buffer.from(p, "base64url").toString("utf8"));
    expect([token, ...decoded].join(" ")).not.toContain("lab.example");
  });

  it("expires after the TTL — a confirmation must be a fresh act", () => {
    expect(verifyConfirmToken(token, EMAIL, NOW + CONFIRM_TOKEN_TTL_MS + 1000)).toBe(false);
  });

  it("rejects another address, another account, a later expiry or a changed signature", () => {
    const [id, expiry, sig] = token.split(".") as [string, string, string];
    const other = Buffer.from("u2", "utf8").toString("base64url");
    expect(verifyConfirmToken(token, "attacker@evil.example", NOW)).toBe(false);
    expect(verifyConfirmToken(`${other}.${expiry}.${sig}`, EMAIL, NOW)).toBe(false);
    expect(verifyConfirmToken(`${id}.${Number(expiry) + 1}.${sig}`, EMAIL, NOW)).toBe(false);
    expect(verifyConfirmToken(`${id}.soon.${sig}`, EMAIL, NOW)).toBe(false);
    expect(verifyConfirmToken(`${id}.${expiry}.${sig}x`, EMAIL, NOW)).toBe(false);
    expect(verifyConfirmToken(`${id}.${expiry}.`, EMAIL, NOW)).toBe(false);
  });

  it("rejects malformed input outright", () => {
    const longId = Buffer.from("u".repeat(200), "utf8").toString("base64url");
    for (const bad of [null, 42, "", "no-dot", "a.b", ".1.sig", "x".repeat(600), `${longId}.1.s`]) {
      expect(confirmTokenUserId(bad)).toBeNull();
      expect(verifyConfirmToken(bad, EMAIL, NOW)).toBe(false);
    }
  });

  it("is purpose-separated from the unsubscribe token in BOTH directions", () => {
    expect(verifyConfirmToken(buildUnsubscribeToken("u1"), EMAIL, NOW)).toBe(false);
    expect(verifyUnsubscribeToken(token)).toBeNull();
  });
});
