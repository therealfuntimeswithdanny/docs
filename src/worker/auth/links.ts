// Which Google or GitHub account belongs to which DID. The namespace is shared
// with Coffee & Code, whose keys are google-signup:<email> and github-signup:<id>.
export type Provider = 'google' | 'github';

export interface ProviderProfile {
  provider: Provider;
  id: string; // Google `sub` or GitHub numeric id: never changes
  email: string; // verified by the provider, lower case
  name?: string;
  login?: string; // GitHub username
  picture?: string;
}

export type Link = { did: string; handle: string };

const emailKey = (email: string) => `google-signup:${email}`;
const idKey = (p: ProviderProfile) => (p.provider === 'google' ? `google-sub:${p.id}` : `github-signup:${p.id}`);

export async function findLink(links: KVNamespace, p: ProviderProfile): Promise<Link | undefined> {
  const byId = await links.get<Link>(idKey(p), 'json');
  if (byId?.did) return byId;
  if (p.provider !== 'google') return undefined;
  // Coffee & Code records Google accounts by email. Upgrade to the stable id.
  const byEmail = await links.get<Link>(emailKey(p.email), 'json');
  if (!byEmail?.did) return undefined;
  await links.put(idKey(p), JSON.stringify(byEmail));
  return byEmail;
}

export async function saveLink(links: KVNamespace, p: ProviderProfile, link: Link) {
  const value = JSON.stringify({ did: link.did, handle: link.handle });
  await links.put(idKey(p), value);
  // Also write the email key so Coffee & Code recognises the account. Never
  // overwrite an existing one.
  if (p.provider === 'google' && !(await links.get(emailKey(p.email)))) await links.put(emailKey(p.email), value);
}
