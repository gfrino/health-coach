import { callbackRedirect } from '../../lib/withings';

/** Redirect URI registrato su Withings: rimanda codice e stato all'app AlbA. */
export function GET(request: Request): Response {
  return new Response(null, {
    status: 302,
    headers: { Location: callbackRedirect(request.url), 'Cache-Control': 'no-store' },
  });
}
