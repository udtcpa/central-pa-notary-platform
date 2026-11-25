import { useEffect } from 'react';

interface TurnstileApi {
  render: (
    element: HTMLElement,
    options: { sitekey: string; callback: (token: string) => void },
  ) => string;
  reset: (id?: string) => void;
  remove: (id: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export function TurnstileGate({
  siteKey,
  onToken,
  failed,
}: {
  siteKey: string;
  onToken: (token: string) => void;
  failed?: boolean;
}) {
  useEffect(() => {
    const host = document.getElementById('cpn-turnstile');
    if (!host || !siteKey || !window.turnstile) return;
    const id = window.turnstile.render(host, { sitekey: siteKey, callback: onToken });
    if (failed) window.turnstile.reset(id);
    return () => window.turnstile?.remove(id);
  }, [failed, onToken, siteKey]);

  useEffect(() => {
    if (!siteKey || window.turnstile) return;
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
    script.async = true;
    document.head.append(script);
  }, [siteKey]);

  return <div id="cpn-turnstile" />;
}
