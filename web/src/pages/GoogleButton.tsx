import { useEffect, useRef, useState } from 'react';

const SCRIPT_URL = 'https://accounts.google.com/gsi/client';

interface GoogleId {
  initialize(options: { client_id: string; callback: (answer: { credential: string }) => void }): void;
  renderButton(parent: HTMLElement, options: { theme: string; size: string; locale: string }): void;
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

let loading: Promise<void> | undefined;

/** Loaded on the account page only, so Google learns nothing about people who do not sign in. */
function loadGoogle(): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      loading = undefined;
      reject(new Error('Google sign-in did not load'));
    };
    document.head.append(script);
  });
  return loading;
}

export function GoogleButton({ clientId, onCredential }: { clientId: string; onCredential: (credential: string) => void }) {
  const holder = useRef<HTMLDivElement>(null);
  const receive = useRef(onCredential);
  receive.current = onCredential;
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    loadGoogle().then(() => {
      if (!current || !holder.current) return;
      window.google?.accounts.id.initialize({ client_id: clientId, callback: ({ credential }) => receive.current(credential) });
      window.google?.accounts.id.renderButton(holder.current, { theme: 'outline', size: 'large', locale: 'vi' });
    }).catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [clientId]);
  if (failed) return <p role="alert" className="text-sm text-red-700">Không tải được nút đăng nhập của Google. Kiểm tra mạng rồi mở lại trang này.</p>;
  return <div ref={holder} className="min-h-11" />;
}
