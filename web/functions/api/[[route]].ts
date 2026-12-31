import { handleApi } from '../../server/api.ts';
import type { Env } from '../../server/http.ts';

export const onRequest: PagesFunction<Env> = ({ request, env, waitUntil }) => handleApi(request, env, waitUntil);
