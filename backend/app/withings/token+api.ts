import { handleTokenRequest } from '../../lib/withings';

/** POST { code } → token Withings (il client_secret resta sul server). */
export function POST(request: Request): Promise<Response> {
  return handleTokenRequest(request, 'code', process.env);
}
