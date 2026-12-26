import { objectionDonePath } from "./objection";
import { OBJECTION_PROVIDER_ID } from "./objectionProvider";

/**
 * Where an objection's round trip goes next: Auth.js's own target, unless that
 * reports a failure. Auth.js sends a failure to the error page or, when the person
 * declined at ORCID, to the sign-in page (here the homepage), always with an
 * `error` parameter and never saying which provider it was. On those pages an
 * objector would be told to sign in (which creates the account `/object` promises
 * not to create), that all is well, or nothing at all. A failed objection gets its
 * own "couldn't record it" page.
 */
export function objectionTarget(location: string): string {
  // The base only lets a relative address be parsed; it is never returned.
  const { searchParams } = new URL(location, "http://relative.invalid");
  return searchParams.has("error") ? objectionDonePath("failed") : location;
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
