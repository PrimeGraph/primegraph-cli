export type CallbackPageKind = 'signed-in' | 'failed' | 'not-found';

interface PageText {
  title: string;
  text: string;
  tone: 'ok' | 'error';
  /** The path of the mark inside a 24 by 24 box. */
  mark: string;
}

const CHECK = 'M6 12.5l4 4 8-9';
const CROSS = 'M7 7l10 10M17 7L7 17';

const PAGES: Record<CallbackPageKind, PageText> = {
  'signed-in': {
    title: 'Signed in',
    text: 'The PrimeGraph CLI is signed in. You can close this tab and return to the terminal.',
    tone: 'ok',
    mark: CHECK,
  },
  failed: {
    title: 'Sign-in failed',
    text: 'Return to the terminal for the details.',
    tone: 'error',
    mark: CROSS,
  },
  'not-found': {
    title: 'Not found',
    text: 'This address only receives the sign-in.',
    tone: 'error',
    mark: CROSS,
  },
};

/** The PrimeGraph mark, drawn inline in one colour so the page references nothing. */
const LOGO = [
  '<svg class="logo" viewBox="0 0 100 100" fill="none" aria-hidden="true">',
  '<g stroke="#7c3aed" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">',
  '<path d="M50 10 84.64 30v40L50 90 15.36 70V30Z"/>',
  '<path d="M50 10 38 50M84.64 30 38 50M84.64 70 38 50M50 90 38 50M15.36 70 38 50M15.36 30 38 50"/>',
  '</g>',
  '<g fill="#7c3aed">',
  '<circle cx="50" cy="10" r="6"/><circle cx="84.64" cy="30" r="6"/>',
  '<circle cx="84.64" cy="70" r="6"/><circle cx="50" cy="90" r="6"/>',
  '<circle cx="15.36" cy="70" r="6"/><circle cx="15.36" cy="30" r="6"/>',
  '<circle cx="38" cy="50" r="6"/>',
  '</g>',
  '</svg>',
].join('');

/** The look of the PrimeGraph web app, whose authorization page the browser has just left. */
const STYLE = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
html, body { margin: 0; }
body { min-height: 100vh; background: #fafafa; color: #202124;
  font: 14px/1.5 Inter, Roboto, 'Helvetica Neue', sans-serif; }
header { display: flex; align-items: center; gap: 12px; height: 64px; padding: 8px 22px;
  font-size: 20px; font-weight: 600; white-space: nowrap; }
.logo { width: 28px; height: 28px; flex-shrink: 0; }
.page { display: flex; justify-content: center; padding: 32px; }
main { width: 100%; max-width: 480px; padding: 32px; background: #ffffff; border-radius: 12px;
  box-shadow: 0 2px 1px -1px rgba(0, 0, 0, 0.2), 0 1px 1px rgba(0, 0, 0, 0.14),
  0 1px 3px rgba(0, 0, 0, 0.12); }
h1 { margin: 0 0 24px; font-size: 24px; line-height: 1.334; font-weight: 400; }
.note { display: flex; align-items: flex-start; gap: 12px; margin: 0; padding: 12px 16px;
  border-radius: 12px; color: #3c4043; }
.note svg { width: 22px; height: 22px; flex-shrink: 0; fill: none; stroke: currentColor;
  stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
.ok { background: #e6f4ea; }
.ok svg { color: #1e8e3e; }
.error { background: #fce8e6; }
.error svg { color: #d93025; }
`
  .replace(/\s+/gu, ' ')
  .trim();

/** Drops the one-time code from the address bar and the history once the page is shown. */
const SCRIPT = "history.replaceState(null, '', location.pathname);";

/**
 * The page the browser lands on after the authorization. It is served by the CLI itself on the
 * loopback address, so it carries everything inline and loads nothing from the network.
 */
export function callbackPage(kind: CallbackPageKind): string {
  const { title, text, tone, mark } = PAGES[kind];

  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${title} · PrimeGraph</title>`,
    `<style>${STYLE}</style>`,
    '</head>',
    '<body>',
    `<header>${LOGO}PrimeGraph</header>`,
    '<div class="page">',
    '<main>',
    `<h1>${title}</h1>`,
    `<p class="note ${tone}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${mark}"/></svg>${text}</p>`,
    '</main>',
    '</div>',
    `<script>${SCRIPT}</script>`,
    '</body>',
    '</html>',
  ].join('\n');
}
