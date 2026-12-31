const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
/** Unless the person has something to click, an answer takes a few seconds. */
const PATIENCE_MS = 30_000;

interface Turnstile {
  render(parent: HTMLElement, options: Record<string, unknown>): string;
  remove(id: string): void;
}
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

export class HumanCheckError extends Error {}

let loading: Promise<void> | undefined;

/** Loaded only when someone without an account uses AI. */
function loadScript(): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    const fail = () => {
      script.remove();
      loading = undefined;
      reject(new HumanCheckError('script'));
    };
    const timer = setTimeout(fail, PATIENCE_MS);
    script.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    script.onerror = () => {
      clearTimeout(timer);
      fail();
    };
    document.head.append(script);
  });
  return loading;
}

/** A one-time proof of being human. Usually invisible; otherwise a box appears in `holder`. */
export async function humanToken(siteKey: string, holder: HTMLElement): Promise<string> {
  await loadScript();
  const { turnstile } = window;
  if (!turnstile) throw new HumanCheckError('script');
  const place = document.createElement('div');
  holder.append(place);
  let id = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      const fail = () => {
        reject(new HumanCheckError('refused'));
        return true;
      };
      timer = setTimeout(fail, PATIENCE_MS);
      id = turnstile.render(place, { sitekey: siteKey, language: 'vi', appearance: 'interaction-only', callback: resolve, 'before-interactive-callback': () => clearTimeout(timer), 'error-callback': fail, 'timeout-callback': fail, 'unsupported-callback': fail });
    });
  } finally {
    clearTimeout(timer);
    if (id) turnstile.remove(id);
    place.remove();
  }
}
