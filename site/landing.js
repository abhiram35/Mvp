// Theme switcher for the landing page. The page works without it (Defuse is the default).
(() => {
  'use strict';
  const NOTES = {
    protocol: ['Protocol', 'light and clean, with bold tournament-poster headings.'],
    defuse: ['Defuse', 'dark and tactical, with sharp condensed headings.'],
    ronin: ['Ronin', 'deep black and red, with brush-like serif headings.'],
  };
  const BG = { protocol: '#EEE9E0', defuse: '#1A1C1A', ronin: '#0F0D0C' };
  const KEY = 'vinq-site-theme';
  const root = document.documentElement;
  const group = document.getElementById('theme-switch');
  const note = document.getElementById('theme-note');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!group || !note) return;

  const apply = (id, save) => {
    if (!Object.prototype.hasOwnProperty.call(NOTES, id)) return;
    root.setAttribute('data-theme', id);
    if (meta) meta.setAttribute('content', BG[id]);
    for (const button of group.querySelectorAll('button[data-theme-id]')) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-theme-id') === id));
    }
    const strong = document.createElement('strong');
    strong.textContent = `${NOTES[id][0]}:`;
    note.replaceChildren(strong, document.createTextNode(` ${NOTES[id][1]}`));
    if (save) {
      try {
        localStorage.setItem(KEY, id);
      } catch {
        // Storage can be blocked; the theme still applies for this visit.
      }
    }
  };

  group.hidden = false;
  group.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-theme-id]');
    if (button) apply(button.getAttribute('data-theme-id'), true);
  });

  let saved = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    saved = null;
  }
  if (saved) apply(saved, false);
})();
