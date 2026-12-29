// Sign-up, Google and GitHub, and linking (see util.ts for how it fits together).
import { Hono } from 'hono';
import { invite } from './invite.ts';
import { link } from './link.ts';
import { configured } from './providers.ts';
import { signup } from './signup.ts';
import { social } from './social.ts';
import { type App, HANDOFF_COOKIE, onPreview, sameOrigin, takeJsonCookie } from './util.ts';

export const auth = new Hono<App>();

// Only for these paths: mounted at /, a '*' here would cover the whole app.
for (const path of ['/api/*', '/auth/*']) {
  auth.use(path, async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'same-origin');
    c.header('X-Content-Type-Options', 'nosniff');
  });
}

// Which of the buttons the sign-in page should show.
auth.get('/api/auth/options', (c) => c.json({
  create: Boolean(c.env.AUTH_KV),
  google: !onPreview(c) && configured(c.env, 'google'),
  github: !onPreview(c) && configured(c.env, 'github'),
}));

// The account to sign in to, once: after Google, GitHub or sign-up.
auth.post('/api/auth/handoff', (c) => {
  if (!sameOrigin(c)) return c.json({ error: 'Forbidden.' }, 403);
  const handoff = takeJsonCookie<{ did: string; next: string; authType: string }>(c, HANDOFF_COOKIE);
  return handoff ? c.json(handoff) : c.json({ error: 'That sign-in expired. Try again.' }, 404);
});

auth.route('/', invite);
auth.route('/', social);
auth.route('/', signup);
auth.route('/', link);
