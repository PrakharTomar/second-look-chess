// Second Look: tells us when the app breaks: the error, the version and the page name. Nothing about you
// or your games, at most five a visit, and Settings can turn it off. License: GPL-3.0-or-later.
export const APP_VERSION = '2.0.0';
let left = 5; const seen = new Set();
export function watchErrors({ base, enabled, page }) {
  const send = (message, stack) => {
    message = String(message || '').slice(0, 500);
    if (!message || !enabled() || left <= 0 || seen.has(message) || /^Script error|ResizeObserver loop/.test(message) || /^(localhost|127\.)/.test(location.hostname)) return;
    seen.add(message); left--;
    fetch(base() + '/api/error', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message, stack: String(stack || '').slice(0, 4000), version: APP_VERSION, page: page() }), keepalive: true, credentials: 'omit' }).catch(() => {});
  };
  addEventListener('error', e => send(e.message, e.error && e.error.stack));
  addEventListener('unhandledrejection', e => send(e.reason && (e.reason.message || e.reason), e.reason && e.reason.stack));
}
