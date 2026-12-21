// Social media embeds: X, Facebook, YouTube and Mastodon. (Bluesky posts have
// a block of their own.) They are saved as pub.leaflet.blocks.iframe blocks
// whose URL is the service's embed page, and the editor shows the post's own
// address, so this reads both forms and writes either.
//
// A frame's address is always rebuilt from the parts checked here, never
// taken from what someone pasted or what a shared record holds.

export type EmbedService = 'x' | 'facebook' | 'youtube' | 'mastodon';

export type SocialEmbed =
  | { service: 'x'; id: string; user?: string }
  | { service: 'facebook'; kind: 'post' | 'video' | 'reel'; href: string }
  | { service: 'youtube'; id: string; start?: number; short?: boolean }
  | { service: 'mastodon'; host: string; user: string; id: string };

export type ServiceInfo = {
  name: string;
  // The service and what is embedded, as in the menus.
  label: string;
  icon: string;
  placeholder: string;
  // What to say when a link isn't one we can embed.
  hint: string;
  // Loads without a click. Services that may track readers wait for one.
  auto: boolean;
  action: string;
};

export const SERVICES: Record<EmbedService, ServiceInfo> = {
  x: {
    name: 'X', label: 'X post', icon: 'fa-brands fa-x-twitter', auto: false, action: 'Load post',
    placeholder: 'https://x.com/…/status/…',
    hint: 'Use the link to a single post, like x.com/name/status/123.',
  },
  facebook: {
    name: 'Facebook', label: 'Facebook post', icon: 'fa-brands fa-facebook', auto: false, action: 'Load post',
    placeholder: 'https://www.facebook.com/…/posts/…',
    hint: 'Use the full address of a public post or video. Short links (facebook.com/share, fb.watch) don’t work here: open one, then copy the address it leads to.',
  },
  youtube: {
    name: 'YouTube', label: 'YouTube video', icon: 'fa-brands fa-youtube', auto: false, action: 'Load video',
    placeholder: 'https://www.youtube.com/watch?v=…',
    hint: 'Use the link to a single video, like youtube.com/watch?v=… or youtu.be/….',
  },
  mastodon: {
    name: 'Mastodon', label: 'Mastodon post', icon: 'fa-brands fa-mastodon', auto: true, action: 'Load post',
    placeholder: 'https://mastodon.social/@…/…',
    hint: 'Use the link to a public post on its own server, like mastodon.social/@name/123.',
  },
};
export const EMBED_SERVICES = Object.keys(SERVICES) as EmbedService[];
export const isEmbedService = (value: unknown): value is EmbedService => EMBED_SERVICES.includes(value as EmbedService);

const urlFrom = (value: string): URL | undefined => {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
    return url.username || url.password || url.port ? undefined : url;
  } catch { return undefined; }
};
// The hostname without the subdomains a service uses for its own site.
const hostOf = (url: URL, ...subdomains: string[]) => {
  const host = url.hostname.toLowerCase();
  const sub = ['www', ...subdomains].find((name) => host.startsWith(`${name}.`));
  return sub ? host.slice(sub.length + 1) : host;
};

// --- X ---
const X_ID = /^\d{1,20}$/;
const X_USER = /^[A-Za-z0-9_]{1,15}$/;
const parseX = (url: URL): SocialEmbed | undefined => {
  if (url.hostname === 'platform.twitter.com' && url.pathname === '/embed/Tweet.html') {
    const id = url.searchParams.get('id') || '';
    const user = url.searchParams.get('screen_name') || '';
    return X_ID.test(id) ? { service: 'x', id, ...(X_USER.test(user) ? { user } : {}) } : undefined;
  }
  if (!['x.com', 'twitter.com'].includes(hostOf(url, 'mobile'))) return undefined;
  const match = url.pathname.match(/^\/(?:i\/web|([A-Za-z0-9_]{1,15}))\/status(?:es)?\/(\d{1,20})(?:\/|$)/);
  if (!match) return undefined;
  return { service: 'x', id: match[2], ...(match[1] && match[1] !== 'i' ? { user: match[1] } : {}) };
};

// --- YouTube ---
const YT_ID = /^[A-Za-z0-9_-]{11}$/;
// "90", "90s" or "1h2m3s", in seconds.
const seconds = (value: string | null): number | undefined => {
  const match = value?.match(/^(?:(\d{1,3})h)?(?:(\d{1,4})m)?(?:(\d{1,6})s?)?$/);
  if (!match) return undefined;
  const total = Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
  return total > 0 ? total : undefined;
};
const parseYouTube = (url: URL): SocialEmbed | undefined => {
  const host = hostOf(url, 'm', 'music');
  const path = url.pathname;
  let id = '';
  let short = false;
  if (host === 'youtu.be') id = path.split('/')[1] || '';
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const match = path.match(/^\/(shorts|live|embed|v)\/([^/]+)/);
    if (match) { id = match[2]; short = match[1] === 'shorts'; } else if (/^\/watch\/?$/.test(path)) id = url.searchParams.get('v') || '';
  }
  // A playlist's or a channel's live embed page has a word where the video goes.
  if (!YT_ID.test(id) || id === 'videoseries' || id === 'live_stream') return undefined;
  const start = seconds(url.searchParams.get('start') || url.searchParams.get('t'));
  return { service: 'youtube', id, ...(start ? { start } : {}), ...(short ? { short } : {}) };
};

// --- Facebook ---
// Its plugin takes the post's address. Only the parts that say which post it
// is are kept, which drops the tracking parameters from copied links.
const parseFacebook = (url: URL): SocialEmbed | undefined => {
  if (hostOf(url, 'm', 'web', 'mbasic') !== 'facebook.com') return undefined;
  const path = url.pathname.replace(/\/+$/, '');
  if (path === '/plugins/post.php' || path === '/plugins/video.php') {
    const target = urlFrom(url.searchParams.get('href') || '');
    return target && !target.pathname.startsWith('/plugins/') ? parseFacebook(target) : undefined;
  }
  const make = (kind: 'post' | 'video' | 'reel', rest: string, params: string[] = []): SocialEmbed | undefined => {
    const query = new URLSearchParams();
    for (const name of params) {
      const value = url.searchParams.get(name);
      if (!value || !/^[A-Za-z0-9.]+$/.test(value)) return undefined;
      query.set(name, value);
    }
    return { service: 'facebook', kind, href: `https://www.facebook.com${rest}${params.length ? `?${query}` : ''}` };
  };
  if (/^\/reel\/\d+$/.test(path)) return make('reel', `${path}/`);
  if (path === '/watch') return make('video', '/watch/', ['v']);
  if (/^\/[^/]+\/videos\/(?:[^/]+\/)?\d+$/.test(path)) return make('video', `${path}/`);
  if (/^\/(?:groups\/)?[^/]+\/(?:posts|permalink)\/(?:[^/]+\/)?[A-Za-z0-9]+$/.test(path)) return make('post', path);
  if (/^\/[^/]+\/photos\/(?:[^/]+\/)?\d+$/.test(path)) return make('post', path);
  if (path === '/permalink.php' || path === '/story.php') return make('post', '/permalink.php', ['story_fbid', 'id']);
  if (path === '/photo.php' || path === '/photo') return make('post', '/photo.php', ['fbid']);
  return undefined;
};

// --- Mastodon ---
// Any server can run it, so a post's address can't be told from another
// site's by its host. Only an address ending in /embed is taken as Mastodon
// on sight; others are when the person says so, or the server confirms it.
const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;
const mastodonParts = (url: URL): (SocialEmbed & { service: 'mastodon'; embed: boolean }) | undefined => {
  const match = url.pathname.match(/^\/(?:@([A-Za-z0-9_.-]+)|users\/([A-Za-z0-9_.-]+)\/statuses)\/(\d{1,20})(\/embed)?\/?$/);
  const host = url.hostname.toLowerCase();
  if (!match || !DOMAIN.test(host)) return undefined;
  return { service: 'mastodon', host, user: match[1] || match[2], id: match[3], embed: Boolean(match[4]) };
};
export function mastodonFrom(value: string): (SocialEmbed & { service: 'mastodon' }) | undefined {
  const url = urlFrom(value);
  const parts = url && mastodonParts(url);
  return parts && { service: 'mastodon', host: parts.host, user: parts.user, id: parts.id };
}

// The embed an address stands for, whether it's the post's own address or the
// service's embed page. Mastodon only when it's certain (see above), unless
// `service` says that's what the person chose.
export function socialEmbedFrom(value: string, service?: string): SocialEmbed | undefined {
  const url = urlFrom(value);
  if (!url) return undefined;
  const known = parseX(url) || parseYouTube(url) || parseFacebook(url);
  if (known) return known;
  return service === 'mastodon' || mastodonParts(url)?.embed ? mastodonFrom(value) : undefined;
}

// The post's own address: what the editor shows, and what exports link to.
export function postUrl(embed: SocialEmbed): string {
  switch (embed.service) {
    case 'x': return `https://x.com/${embed.user || 'i'}/status/${embed.id}`;
    case 'facebook': return embed.href;
    case 'youtube': return embed.short
      ? `https://www.youtube.com/shorts/${embed.id}`
      : `https://www.youtube.com/watch?v=${embed.id}${embed.start ? `&t=${embed.start}s` : ''}`;
    case 'mastodon': return `https://${embed.host}/@${embed.user}/${embed.id}`;
  }
}

// The service's embed page: what the block is saved with. X's has no place
// for the author's name, so it rides along as a parameter X ignores.
export function embedUrl(embed: SocialEmbed): string {
  switch (embed.service) {
    case 'x': return `https://platform.twitter.com/embed/Tweet.html?id=${embed.id}${embed.user ? `&screen_name=${embed.user}` : ''}`;
    case 'facebook': return `https://www.facebook.com/plugins/${embed.kind === 'post' ? 'post' : 'video'}.php?href=${encodeURIComponent(embed.href)}`;
    case 'youtube': return `https://www.youtube-nocookie.com/embed/${embed.id}${embed.start ? `?start=${embed.start}` : ''}`;
    case 'mastodon': return `${postUrl(embed)}/embed`;
  }
}

// What the frame loads: the embed page, set up for where it's shown.
export function frameUrl(embed: SocialEmbed, options: { dark?: boolean; width?: number } = {}): string {
  if (embed.service === 'x') return `https://platform.twitter.com/embed/Tweet.html?id=${embed.id}&dnt=true&theme=${options.dark ? 'dark' : 'light'}`;
  if (embed.service === 'facebook') {
    // The plugin draws at a fixed width, between 350 and 750.
    const width = Math.round(Math.min(500, Math.max(350, options.width || 500)));
    return `${embedUrl(embed)}&show_text=${embed.kind === 'post'}&width=${width}`;
  }
  return embedUrl(embed);
}

// Width over height, for embeds that are videos; the rest size themselves.
export function videoRatio(embed: SocialEmbed): { width: number; height: number } | undefined {
  if (embed.service === 'youtube') return embed.short ? { width: 9, height: 16 } : { width: 16, height: 9 };
  if (embed.service === 'facebook' && embed.kind !== 'post') return embed.kind === 'reel' ? { width: 9, height: 16 } : { width: 16, height: 9 };
  return undefined;
}

// An iframe block, read as a social embed: only one saved by embedUrl. A
// website embed with settings of its own (a title, other parameters) stays as
// it was, so nothing is lost when it's saved again. A YouTube Short's embed page is
// the same as any video's, so its tall shape is what tells it apart.
export function socialEmbedFromBlock(block: { url?: unknown; title?: unknown; aspectRatio?: unknown }): SocialEmbed | undefined {
  const embed = typeof block.url === 'string' ? socialEmbedFrom(block.url) : undefined;
  if (!embed || embedUrl(embed) !== block.url || block.title !== SERVICES[embed.service].label) return undefined;
  if (embed.service !== 'youtube') return embed;
  const ratio = block.aspectRatio as { width?: unknown; height?: unknown } | undefined;
  return Number(ratio?.height) > Number(ratio?.width) ? { ...embed, short: true } : embed;
}

export const BSKY_POST_LINK = /^https?:\/\/(?:www\.)?bsky\.app\/profile\/[^/\s]+\/post\/[a-zA-Z0-9._~:-]+\/?(?:[?#]\S*)?$/;
