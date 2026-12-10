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
    text: 'You can close this tab and return to the terminal.',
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

const STYLE = `
:root { color-scheme: light dark; --bg: #f6f6f7; --card: #ffffff; --ink: #18181b; --muted: #6b6b76;
  --line: #e6e6ea; --ok: #5b3fe4; --ok-soft: #efecfd; --error: #c8321e; --error-soft: #fcecea; }
@media (prefers-color-scheme: dark) {
  :root { --bg: #111114; --card: #1b1b20; --ink: #f4f4f6; --muted: #a0a0ad; --line: #2c2c34;
    --ok: #a594ff; --ok-soft: #2a2550; --error: #ff8a78; --error-soft: #47211c; }
}
* { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
body { display: grid; place-items: center; padding: 24px; background: var(--bg); color: var(--ink);
  font: 16px/1.5 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
main { width: 100%; max-width: 400px; padding: 40px 32px 32px; text-align: center;
  background: var(--card); border: 1px solid var(--line); border-radius: 20px;
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.06); }
.mark { display: grid; place-items: center; width: 64px; height: 64px; margin: 0 auto 20px;
  border-radius: 50%; }
.mark svg { width: 32px; height: 32px; fill: none; stroke: currentColor; stroke-width: 2.4;
  stroke-linecap: round; stroke-linejoin: round; }
.ok { color: var(--ok); background: var(--ok-soft); }
.error { color: var(--error); background: var(--error-soft); }
h1 { margin: 0 0 8px; font-size: 24px; line-height: 1.25; font-weight: 650; }
p { margin: 0; color: var(--muted); }
footer { margin-top: 28px; padding-top: 20px; border-top: 1px solid var(--line); color: var(--muted);
  font-size: 13px; letter-spacing: 0.02em; }
footer b { color: var(--ink); font-weight: 650; }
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
    '<main>',
    `<div class="mark ${tone}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${mark}"/></svg></div>`,
    `<h1>${title}</h1>`,
    `<p>${text}</p>`,
    '<footer><b>PrimeGraph</b> CLI</footer>',
    '</main>',
    `<script>${SCRIPT}</script>`,
    '</body>',
    '</html>',
  ].join('\n');
}
