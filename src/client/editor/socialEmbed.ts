import { draftEscapeHtml as esc } from '../html.ts';
import {
  frameUrl, postUrl, SERVICES, socialEmbedFrom, videoRatio, type SocialEmbed,
} from '../../shared/embeds.ts';

// Social posts on the page, shared by the editor's blocks, the preview, the
// version viewer and shared documents. X, Facebook and YouTube show a card
// and load nothing from the service until someone clicks; Mastodon and
// Bluesky load straight away. The frames are plain iframes, not the services'
// scripts, which the page's Content-Security-Policy blocks.

const MIN_HEIGHT = 60;
const MAX_HEIGHT = 3000;
const BSKY_ORIGIN = 'https://embed.bsky.app';

// Frames that say how tall their post is. One listener serves them all.
type Sized = { origin: string; read: (data: unknown) => unknown };
const sized = new Map<HTMLIFrameElement, Sized>();
let listening = false;
const listen = () => {
  if (listening) return;
  listening = true;
  window.addEventListener('message', (event) => {
    for (const [frame, { origin, read }] of sized) {
      if (frame.contentWindow !== event.source || !event.source) continue;
      if (event.origin !== origin) return;
      const height = Number(read(event.data));
      if (height > 0) frame.style.height = `${Math.ceil(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, height)))}px`;
      return;
    }
  });
};
const autoSize = (frame: HTMLIFrameElement, spec: Sized) => {
  listen();
  // Previews are redrawn often; let go of frames that have left the page.
  for (const known of sized.keys()) if (!known.isConnected) sized.delete(known);
  // Added once the caller has put it on the page, so the next sweep keeps it.
  queueMicrotask(() => sized.set(frame, spec));
};

const xHeight = (data: unknown) => {
  const message = (data as { 'twttr.embed'?: { method?: unknown; params?: Array<{ height?: unknown }> } } | null)?.['twttr.embed'];
  return message?.method === 'twttr.private.resize' ? message.params?.[0]?.height : undefined;
};
const mastodonHeight = (data: unknown) => {
  const message = data as { type?: unknown; height?: unknown } | null;
  return message?.type === 'setHeight' ? message.height : undefined;
};
const bskyHeight = (data: unknown) => (data as { height?: unknown } | null)?.height;

const darkNow = () => {
  const theme = document.documentElement.dataset.theme;
  return theme ? theme === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
};

export function socialFrame(embed: SocialEmbed, options: { width?: number; height?: number | null } = {}): HTMLIFrameElement {
  const frame = document.createElement('iframe');
  frame.className = 'social-embed__frame';
  frame.title = SERVICES[embed.service].label;
  // Its own origin's storage and links that open in a tab, but it can't
  // navigate this page. YouTube refuses to play without a referrer.
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation');
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.allow = 'fullscreen; encrypted-media; picture-in-picture';
  frame.allowFullscreen = true;
  const src = frameUrl(embed, { dark: darkNow(), width: options.width });
  const ratio = videoRatio(embed);
  if (options.height) frame.style.height = `${options.height}px`;
  else if (ratio) {
    frame.style.aspectRatio = `${ratio.width} / ${ratio.height}`;
    if (ratio.height > ratio.width) frame.classList.add('is-tall');
  }
  if (embed.service === 'x') autoSize(frame, { origin: 'https://platform.twitter.com', read: xHeight });
  if (embed.service === 'mastodon') {
    autoSize(frame, { origin: new URL(src).origin, read: mastodonHeight });
    // A Mastodon post says how tall it is only when asked, and may answer
    // before its text and pictures are in, so ask again as it settles. (It
    // never answers with less than its current height, so it can't shrink.)
    const ask = () => { if (frame.isConnected) frame.contentWindow?.postMessage({ type: 'setHeight', id: 1 }, new URL(src).origin); };
    frame.addEventListener('load', () => [0, 500, 1500, 4000, 8000].forEach((delay) => window.setTimeout(ask, delay)));
    frame.loading = 'lazy';
  }
  frame.src = src;
  return frame;
}

export function bskyFrame(uri: string): HTMLIFrameElement | undefined {
  const match = uri.match(/^at:\/\/(did:[^/]+)\/app\.bsky\.feed\.post\/([^/]+)$/);
  if (!match) return undefined;
  const frame = document.createElement('iframe');
  frame.className = 'prose-bsky-embed__frame';
  frame.title = 'Embedded Bluesky post';
  frame.setAttribute('scrolling', 'no');
  frame.loading = 'lazy';
  frame.src = `${BSKY_ORIGIN}/embed/${match[1]}/app.bsky.feed.post/${match[2]}?colorMode=system&id=ccbsky`;
  autoSize(frame, { origin: BSKY_ORIGIN, read: bskyHeight });
  return frame;
}

// Fill a social embed's figure (see socialEmbedHtml in preview.ts). Its text
// stays in the page after the post loads: comments on shared documents are
// placed by the text around them.
export function hydrateSocialEmbed(figure: HTMLElement) {
  const embed = socialEmbedFrom(figure.dataset.socialEmbed || '', figure.dataset.socialService);
  const slot = figure.querySelector<HTMLElement>('[data-social-frame]');
  if (!embed || !slot || slot.childElementCount) return;
  const height = Number(figure.dataset.socialHeight) || null;
  const load = () => {
    slot.replaceChildren(socialFrame(embed, { width: figure.clientWidth, height }));
    figure.classList.add('is-loaded');
  };
  if (SERVICES[embed.service].auto) load();
  else figure.querySelector('[data-social-load]')?.addEventListener('click', load);
}

export function hydrateEmbeds(root: ParentNode) {
  const all = <T extends Element>(selector: string) => [
    ...(root instanceof Element && root.matches(selector) ? [root as unknown as T] : []),
    ...root.querySelectorAll<T>(selector),
  ];
  all<HTMLElement>('[data-social-embed]').forEach(hydrateSocialEmbed);
  all<HTMLIFrameElement>('iframe[data-bluesky-id]').forEach((frame) => autoSize(frame, { origin: BSKY_ORIGIN, read: bskyHeight }));
}

// The card itself, for the editor's block.
export function socialCard(embed: SocialEmbed, height?: number | null): HTMLElement {
  const holder = document.createElement('div');
  holder.innerHTML = socialEmbedHtml(embed, height);
  return holder.firstElementChild as HTMLElement;
}

export function socialEmbedHtml(embed: SocialEmbed, height?: number | null): string {
  const info = SERVICES[embed.service];
  const url = postUrl(embed);
  const shown = url.replace(/^https:\/\/(?:www\.)?/, '');
  return `<figure class="social-embed social-embed--${embed.service}${info.auto ? ' social-embed--auto' : ''}" data-social-embed="${esc(url)}" data-social-service="${embed.service}"${height ? ` data-social-height="${Math.round(height)}"` : ''}>`
    + `<div class="social-embed__card"><i class="${info.icon}" aria-hidden="true"></i>`
    + `<span class="social-embed__text"><strong>${esc(info.label)}</strong> <a href="${esc(url)}" target="_blank" rel="noopener">${esc(shown)}</a></span>`
    + (info.auto ? '' : `<button type="button" class="social-embed__load" data-social-load title="Loading it lets ${esc(info.name)} know you’re here">${esc(info.action)}</button>`)
    + '</div><div class="social-embed__slot" data-social-frame></div></figure>';
}
