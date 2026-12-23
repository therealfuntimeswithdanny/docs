// Talking to Google and GitHub: where to send someone, and who came back.
import type { Provider, ProviderProfile } from './links.ts';
import { appOrigin, type AuthEnv, base64url, sha256, USER_AGENT } from './util.ts';

export const configured = (env: AuthEnv, provider: Provider) =>
  Boolean(env.AUTH_KV && env.LINKS && (provider === 'google'
    ? env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    : env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET));

const redirectUri = (env: AuthEnv, provider: Provider) => `${appOrigin(env)}/auth/${provider}/callback`;

export async function authorizeUrl(env: AuthEnv, provider: Provider, state: string, verifier: string): Promise<string> {
  const common = { redirect_uri: redirectUri(env, provider), state };
  if (provider === 'google') {
    return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      ...common,
      client_id: env.GOOGLE_CLIENT_ID!,
      response_type: 'code',
      scope: 'openid email profile',
      code_challenge: base64url(await sha256(verifier)),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    })}`;
  }
  return `https://github.com/login/oauth/authorize?${new URLSearchParams({
    ...common,
    client_id: env.GITHUB_CLIENT_ID!,
    scope: 'read:user user:email',
  })}`;
}

async function googleProfile(env: AuthEnv, code: string, verifier: string): Promise<ProviderProfile> {
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID!,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: redirectUri(env, 'google'),
      grant_type: 'authorization_code',
      code_verifier: verifier,
    }).toString(),
  });
  if (!tokenRes.ok) throw new Error(`Google token exchange ${tokenRes.status}`);
  const { access_token } = (await tokenRes.json()) as { access_token?: string };
  const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${access_token}` },
  });
  if (!infoRes.ok) throw new Error(`Google userinfo ${infoRes.status}`);
  const info = (await infoRes.json()) as {
    sub?: string; email?: string; email_verified?: boolean | string; name?: string; picture?: string;
  };
  if (!info.sub || !info.email || String(info.email_verified) !== 'true') {
    throw new Error('Google did not return a verified email');
  }
  return { provider: 'google', id: info.sub, email: info.email.toLowerCase(), name: info.name, picture: info.picture };
}

async function githubProfile(env: AuthEnv, code: string): Promise<ProviderProfile> {
  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: redirectUri(env, 'github'),
    }),
  });
  const { access_token } = (await tokenRes.json()) as { access_token?: string };
  if (!access_token) throw new Error('GitHub did not return an access token');

  const headers = { Accept: 'application/vnd.github+json', Authorization: `Bearer ${access_token}`, 'User-Agent': USER_AGENT };
  const [userRes, emailsRes] = await Promise.all([
    fetch('https://api.github.com/user', { headers }),
    fetch('https://api.github.com/user/emails', { headers }),
  ]);
  if (!userRes.ok || !emailsRes.ok) throw new Error('GitHub profile request failed');
  const user = (await userRes.json()) as { id?: number; login?: string; name?: string; avatar_url?: string };
  const emails = (await emailsRes.json()) as { email: string; primary: boolean; verified: boolean }[];
  const verified = emails.filter((e) => e.verified);
  const email = (verified.find((e) => e.primary) ?? verified[0])?.email;
  if (!user.id || !user.login || !email) throw new Error('GitHub did not return a verified email');
  return {
    provider: 'github', id: String(user.id), email: email.toLowerCase(),
    name: user.name || undefined, login: user.login, picture: user.avatar_url,
  };
}

/** The verified profile behind a callback's code. The token is then dropped. */
export const readProfile = (env: AuthEnv, provider: Provider, code: string, verifier: string) =>
  (provider === 'google' ? googleProfile(env, code, verifier) : githubProfile(env, code));
