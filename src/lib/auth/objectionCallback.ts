import { objectionDonePath } from "./objection";
import { OBJECTION_PROVIDER_ID } from "./objectionProvider";

const ERROR_PAGE = "/auth/error";

/**
 * Send a failed `/object` round trip to the objection's own "couldn't record it"
 * page instead of the sign-in error page. Auth.js has one error page for every
 * provider and does not say which one failed, and there an objector would be
 * told to sign in (which creates the account `/object` promises not to create)
 * or, holding a session, that all is well. Everything else passes through, as do
 * the cookies of the response replaced.
 */
export function rerouteFailedObjection(request: Request, response: Response): Response {
  const url = new URL(request.url);
  if (!url.pathname.endsWith(`/callback/${OBJECTION_PROVIDER_ID}`)) return response;
  const location = response.headers.get("Location");
  if (!location) return response;
  const target = new URL(location, url);
  if (target.pathname !== ERROR_PAGE) return response;
  const headers = new Headers(response.headers);
  headers.set("Location", new URL(objectionDonePath("failed"), target).toString());
  return new Response(null, { status: response.status, headers });
}
