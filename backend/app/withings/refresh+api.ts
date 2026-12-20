import { handleTokenRequest } from '../../lib/withings';

/** POST { refresh_token } → nuovi token Withings. */
export function POST(request: Request): Promise<Response> {
  return handleTokenRequest(request, 'refresh', process.env);
}
