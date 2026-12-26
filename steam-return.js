// Hands the Steam sign-in result to the Vinq app. The steam-link function sends the browser here as
// steam-return.html#to=<vinq://steam-linked?...>. Only vinq://steam-linked URLs are opened.
(() => {
  'use strict';
  const ALLOWED = /^vinq:\/\/steam-linked(\?[A-Za-z0-9=&%._-]*)?$/;
  const raw = new URLSearchParams(location.hash.slice(1)).get('to') || '';
  // Keep the one-time code out of the browser history.
  try {
    history.replaceState(null, '', location.pathname);
  } catch {
    // ignore
  }
  if (!ALLOWED.test(raw)) return;

  document.getElementById('bad').hidden = true;
  document.getElementById('ok').hidden = false;
  document.getElementById('open').setAttribute('href', raw);
  // Try once by itself; if the browser blocks it, the button works (a tap is always allowed).
  location.href = raw;
})();
