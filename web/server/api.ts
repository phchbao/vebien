import { accountOf, deleteAccount, signIn, signOut, type Account } from './accounts.ts';
import { AI_ROUTES } from './ai/routes.ts';
import { cleanUpAi } from './ai/usage.ts';
import { deleteDesign, getDesign, listDesigns, putDesign } from './designs.ts';
import { checkOrigin, HttpError, json, type Env } from './http.ts';
import { cleanUp, getPicture, putPicture } from './pictures.ts';

type OwnerRoute = (request: Request, account: Account, id: string, env: Env) => Promise<Response>;

/** Every route here gets the session's account and nothing else to select data by. */
const OWNER_ROUTES: Record<string, OwnerRoute> = {
  'DELETE account': (_request, account, _id, env) => deleteAccount(account, env),
  'GET designs': (_request, account, _id, env) => listDesigns(account, env),
  'GET designs/:id': (_request, account, id, env) => getDesign(account, id, env),
  'PUT designs/:id': putDesign,
  'DELETE designs/:id': deleteDesign,
  'GET pictures/:id': (_request, account, id, env) => getPicture(account, id, env),
  'PUT pictures/:id': putPicture,
};

type WaitUntil = (work: Promise<unknown>) => void;

const find = <T>(routes: Record<string, T>, route: string) => (Object.hasOwn(routes, route) ? routes[route] : undefined);

async function answer(request: Request, env: Env, waitUntil: WaitUntil): Promise<Response> {
  const [resource = '', id = '', ...rest] = new URL(request.url).pathname.replace(/^\/api\//, '').split('/');
  const route = `${request.method} ${resource}${id && '/:id'}`;
  if (request.method !== 'GET') checkOrigin(request, env);
  if (rest.length > 0) throw new HttpError(404, 'not-found');
  switch (route) {
    case 'GET me': return json({ account: await accountOf(request, env), googleClientId: env.GOOGLE_CLIENT_ID || null });
    case 'POST session': return signIn(request, env);
    case 'DELETE session': return signOut(request, env);
  }
  const ai = find(AI_ROUTES, `${request.method} ${resource}/${id}`);
  if (ai) return ai({ request, env, waitUntil });
  const handler = find(OWNER_ROUTES, route);
  if (!handler) throw new HttpError(404, 'not-found');
  const account = await accountOf(request, env);
  // A device names the account whose designs it holds, so they never end up in another one after a switch.
  const expected = request.headers.get('X-Account');
  if (!account || (expected && expected !== account.id)) throw new HttpError(401, 'signed-out');
  return handler(request, account, id, env);
}

export async function handleApi(request: Request, env: Env, waitUntil: WaitUntil): Promise<Response> {
  try {
    const response = await answer(request, env, waitUntil);
    if (request.method !== 'GET' || request.url.endsWith('/api/me')) waitUntil(Promise.all([cleanUp(env), cleanUpAi(env)]));
    return response;
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.code, ...error.details }, error.status);
    console.error('api', request.method, error instanceof Error ? error.message : 'unknown error');
    return json({ error: 'server' }, 500);
  }
}
