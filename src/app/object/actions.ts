"use server";

import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import { objectionDonePath } from "@/lib/auth/objection";
import { objectionTarget } from "@/lib/auth/objectionCallback";
import { OBJECTION_DONE_PATH, OBJECTION_PROVIDER_ID } from "@/lib/auth/objectionProvider";
import { logger } from "@/lib/log";

/**
 * The `/object` page's single consent action: send the visitor to ORCID through
 * the objection provider. Clicking the clearly labelled button IS the consent
 * (nothing is pre-ticked; nothing happens before the click). Auth.js's signIn
 * callback records the objection on the way back and aborts the sign-in, so no
 * account or session is ever created; the visitor lands on /object/done, also
 * when ORCID cannot be reached to begin with.
 */
export async function objectWithOrcid(): Promise<void> {
  redirect(await orcidAddress());
}

/** Auth.js reports a start that failed as an error address or by throwing. */
async function orcidAddress(): Promise<string> {
  try {
    const next: string = await signIn(OBJECTION_PROVIDER_ID, {
      redirectTo: OBJECTION_DONE_PATH,
      redirect: false,
    });
    return objectionTarget(next);
  } catch (err) {
    logger.error("objection.start_failed", { err });
    return objectionDonePath("failed");
  }
}
