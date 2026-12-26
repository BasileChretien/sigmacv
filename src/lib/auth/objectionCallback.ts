import { objectionDonePath } from "./objection";
import { OBJECTION_PROVIDER_ID } from "./objectionProvider";

const ERROR_PAGE = "/auth/error";

/**
 * Where an objection's round trip goes next: Auth.js's own target, unless that is
 * the sign-in error page. Auth.js has one error page for every provider and does
 * not say which one failed, and there an objector would be told to sign in (which
 * creates the account `/object` promises not to create) or, holding a session,
 * that all is well. A failed objection gets its own "couldn't record it" page.
 */
export function objectionTarget(location: string): string {
  // The base only lets a relative address be parsed; it is never returned.
  return new URL(location, "http://relative.invalid").pathname === ERROR_PAGE
    ? objectionDonePath("failed")
    : location;
}

/** {@link objectionTarget} for the answer to the return from ORCID; any other
 *  request, and the cookies of a response replaced, pass through. */
export function rerouteFailedObjection(request: Request, response: Response): Response {
  if (!new URL(request.url).pathname.endsWith(`/callback/${OBJECTION_PROVIDER_ID}`)) {
    return response;
  }
  const location = response.headers.get("Location");
  if (!location) return response;
  const target = objectionTarget(location);
  if (target === location) return response;
  const headers = new Headers(response.headers);
  headers.set("Location", new URL(target, new URL(location, request.url)).toString());
  return new Response(null, { status: response.status, headers });
}
