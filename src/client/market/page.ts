import type { OAuthSession } from '@atproto/oauth-client-browser';
import { hasDriveAccess, loadProfile, type Profile } from '../auth.ts';
import { confirmDialog, toast } from '../dialog.ts';
import { loadSettings } from '../features.ts';
import { button, el, icon } from '../groups/ui.ts';
import { pageText } from '../pageText.ts';
import { loginPath } from '../routes.ts';
import { DocsStore, errorMessage } from '../store.ts';
import { emptyThumb, TEMPLATE_FILES } from '../templates/view.ts';
import { cdnBlobUrl } from '../../shared/cdn.ts';
import { isDid, isSort, likeKey, MARKET_PATH, type MarketHidden, type MarketQuery, type MarketTemplate } from '../../shared/market.ts';
import { CATEGORIES } from '../../shared/listing.ts';
import { fetchSharedTemplate, sharedTemplatePath, type SharedTemplate, TEMPLATE_KINDS, type TemplateKind } from '../../shared/templates.ts';
import { hiddenTemplates, listTemplates, queryOf, setHidden, tellMarket } from './api.ts';
import { type LikeState, showLike, toggleLike } from './likes.ts';

// The template marketplace, at /app/marketplace: everyone's public templates,
// to search and filter without signing in. What's being looked at is in the
// address, so it can be linked to. Cards link to the template's own page, which
// is where it's used. Each one's picture is drawn here from the template itself,
// read from its author's account once the card is nearly in view.
//
// With ?review=1, whoever runs the site can hide templates and their authors.

const TYPING_MS = 250;
const categoryName = (id: string) => CATEGORIES[id as keyof typeof CATEGORIES] ?? '';

export function queryFrom(search: string): MarketQuery {
  const params = new URLSearchParams(search);
  const kind = params.get('kind') ?? '', category = params.get('category') ?? '', by = params.get('by'), sort = params.get('sort');
  return {
    q: (params.get('q') ?? '').slice(0, 200),
    kind: Object.hasOwn(TEMPLATE_KINDS, kind) ? kind as TemplateKind : undefined,
    category: Object.hasOwn(CATEGORIES, category) ? category : '',
    tag: (params.get('tag') ?? '').toLowerCase().slice(0, 100),
    by: isDid(by) ? by : '',
    sort: isSort(sort) ? sort : 'popular',
  };
}

export async function mountMarket({ root, session }: { root: HTMLElement; session?: OAuthSession }) {
  const $ = <T extends HTMLElement = HTMLElement>(name: string) => root.querySelector<T>(`[data-market-${name}]`)!;
  const grid = $('grid'), status = $('status'), more = $<HTMLButtonElement>('more'), chips = $('chips'), tags = $('tags');
  const search = $<HTMLInputElement>('search'), category = $<HTMLSelectElement>('category'), sort = $<HTMLSelectElement>('sort');
  const review = new URLSearchParams(window.location.search).has('review');
  let query = queryFrom(window.location.search);

  // Someone signed in only to answer a form can't like or use one yet.
  const store = session && await hasDriveAccess(session) ? new DocsStore(session) : undefined;
  $('signin').hidden = Boolean(store);
  $('files').hidden = !store;
  if (store) void loadSettings(store);
  const showSignIn = () => { $<HTMLAnchorElement>('signin').href = loginPath(`${MARKET_PATH}${window.location.search}`); };

  // --- People ---
  const profiles = new Map<string, Promise<Profile>>();
  const nameOf = async (did: string) => {
    if (!profiles.has(did)) profiles.set(did, loadProfile(did));
    const { handle } = await profiles.get(did)!;
    return handle ? `@${handle}` : did;
  };
  const named = (tag: HTMLElement, did: string) => { void nameOf(did).then((name) => { tag.textContent = name; }); return tag; };

  // --- Your likes ---
  const likes = store ? store.allLikes().catch(() => new Set<string>()) : Promise.resolve(new Set<string>());

  // --- Cards ---
  const contents = new Map<string, Promise<SharedTemplate | undefined>>();
  const contentsOf = ({ uri, kind, did, rkey }: MarketTemplate) => {
    if (!contents.has(uri)) contents.set(uri, fetchSharedTemplate(kind, did, rkey));
    return contents.get(uri)!;
  };
  const pictures = new WeakMap<Element, () => void>();
  const watcher = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      watcher.unobserve(target);
      pictures.get(target)?.();
    }
  }, { rootMargin: '300px 0px' });
  const draw = async (template: MarketTemplate, place: HTMLElement, card: HTMLElement) => {
    try {
      const [view, shared] = await Promise.all([TEMPLATE_FILES[template.kind].view(), contentsOf(template)]);
      if (shared) { place.replaceWith(view.thumb(shared, async (cid) => cdnBlobUrl(template.did, cid))); return; }
      // Unpublished, or its host can't say: the server finds out which.
      await tellMarket(template.uri);
      card.classList.add('is-missing');
    } catch { /* the card says what it is without a picture */ }
  };

  const act = async (target: string, hide: boolean, done: string) => {
    try { await setHidden(store!.oauthSession, target, hide); toast(done); void load(); void showHidden(); } catch (error) { toast(errorMessage(error)); }
  };
  const cardFor = (template: MarketTemplate, hidden = false) => {
    const { uri, kind, did, rkey, title, description, uses } = template;
    const place = emptyThumb(kind);
    const name = el('span', { class: 'template-card__name', title }, title);
    const link = el('a', { class: 'template-card__link', href: sharedTemplatePath(kind, did, rkey) },
      place,
      el('span', { class: 'template-card__text' }, name, el('span', { class: 'template-card__description', title: description }, description)));
    const by = named(el('button', { type: 'button', class: 'market-card__by', title: pageText('by-author') }, did), did);
    by.addEventListener('click', () => go({ ...query, by: did }));
    const state: LikeState = { uri, likes: template.likes, liked: false };
    const like = el('button', { type: 'button', class: 'like-button' }, el('i', { 'aria-hidden': 'true' }), el('span'));
    showLike(like, state);
    if (store && store.did !== did) {
      // In the count already, if the server has heard of it.
      void Promise.all([likes, likeKey(uri)]).then(([mine, key]) => {
        if (!mine.has(key)) return;
        state.liked = true;
        state.likes = Math.max(1, state.likes);
        showLike(like, state);
      });
      like.addEventListener('click', () => void toggleLike(store, like, state, async () => (await contentsOf(template))?.cid));
    } else if (store) {
      like.disabled = true;
      like.title = pageText('own-like');
    } else like.addEventListener('click', () => toast(pageText('sign-in-to-like'), { label: pageText('sign-in'), run: () => window.location.assign(loginPath(`${MARKET_PATH}${window.location.search}`)) }));
    const card = el('li', { class: 'template-card market-card' }, link, by,
      el('span', { class: 'template-card__foot' }, like, el('span', { class: 'market-card__uses' }, pageText(uses === 1 ? 'used-once' : 'used', { count: uses.toLocaleString() }))));
    if (review && admin) {
      card.append(el('span', { class: 'market-card__review' }, ...(hidden
        ? [button(pageText('show-again'), () => act(uri, false, pageText('shown-again')))]
        : [
          button(pageText('hide'), () => act(uri, true, pageText('hidden'))),
          button(pageText('hide-author'), async () => {
            if (await confirmDialog(pageText('hide-author-message'), { title: pageText('hide-author-title', { name: await nameOf(did) }), confirmLabel: pageText('hide-author'), danger: true })) await act(did, true, pageText('hidden'));
          }),
        ])));
    }
    pictures.set(card, () => void draw(template, place, card));
    watcher.observe(card);
    return card;
  };

  // --- Filters ---
  const showFilters = () => {
    root.querySelectorAll<HTMLButtonElement>('[data-market-kind]').forEach((tab) => tab.setAttribute('aria-pressed', String((tab.dataset.marketKind || undefined) === query.kind)));
    if (document.activeElement !== search) search.value = query.q;
    category.value = query.category;
    sort.value = query.sort;
    const chip = (text: HTMLElement, without: Partial<MarketQuery>) => {
      const remove = el('button', { type: 'button', class: 'market-chip is-on' }, text, icon('fa-xmark'), el('span', { class: 'visually-hidden' }, pageText('remove-filter')));
      remove.addEventListener('click', () => go({ ...query, ...without }));
      return remove;
    };
    chips.replaceChildren(
      ...(query.by ? [chip(named(el('span', {}, query.by), query.by), { by: '' })] : []),
      ...(query.tag ? [chip(el('span', {}, `#${query.tag}`), { tag: '' })] : []),
    );
  };
  const showTags = (popular: string[]) => tags.replaceChildren(...popular.filter((tag) => tag !== query.tag).map((tag) => {
    const pick = el('button', { type: 'button', class: 'market-chip' }, `#${tag}`);
    pick.addEventListener('click', () => go({ ...query, tag }));
    return pick;
  }));

  // --- Loading ---
  let page = 0, asked: AbortController | undefined;
  const load = async (next = 0) => {
    asked?.abort();
    const mine = new AbortController();
    asked = mine;
    more.disabled = true;
    if (!next) { status.textContent = pageText('loading'); grid.classList.add('is-loading'); }
    try {
      const found = await listTemplates(query, next, mine.signal);
      if (asked !== mine) return;
      page = next;
      const cards = found.templates.map((template) => cardFor(template));
      if (next) { grid.append(...cards); cards[0]?.querySelector('a')?.focus({ preventScroll: true }); } else grid.replaceChildren(...cards);
      if (found.tags) showTags(found.tags);
      const filtered = Boolean(queryOf({ ...query, sort: 'popular' }).size);
      status.textContent = grid.childElementCount ? '' : pageText(filtered ? 'none-found' : 'empty');
      more.hidden = !found.more;
    } catch (error) {
      if (asked !== mine) return;
      if (!next) { grid.replaceChildren(); more.hidden = true; }
      status.textContent = errorMessage(error);
    } finally {
      if (asked === mine) { more.disabled = false; grid.classList.remove('is-loading'); }
    }
  };
  const show = () => { showFilters(); showSignIn(); void load(); };
  const go = (next: MarketQuery, replace = false) => {
    query = next;
    const params = queryOf(next);
    if (review) params.set('review', '1');
    const address = `${MARKET_PATH}${params.size ? `?${params}` : ''}`;
    if (replace) window.history.replaceState(null, '', address); else window.history.pushState(null, '', address);
    show();
  };

  // --- Reviewing ---
  let admin = false;
  const showHidden = async () => {
    if (!review || !store) return;
    const panel = $('review');
    let hidden: MarketHidden | undefined;
    try { hidden = await hiddenTemplates(store.oauthSession); } catch (error) { toast(errorMessage(error)); return; }
    admin = Boolean(hidden);
    panel.hidden = !hidden;
    if (!hidden) return;
    $('hidden').replaceChildren(...hidden.templates.map((template) => cardFor(template, true)));
    $('authors').replaceChildren(...hidden.authors.map((did) => el('li', {}, named(el('span', {}, did), did), ' ', button(pageText('show-again'), () => act(did, false, pageText('shown-again'))))));
    $('none-hidden').hidden = Boolean(hidden.templates.length || hidden.authors.length);
  };

  let typing = 0;
  search.addEventListener('input', () => {
    window.clearTimeout(typing);
    typing = window.setTimeout(() => go({ ...query, q: search.value.trim() }, true), TYPING_MS);
  });
  category.addEventListener('change', () => go({ ...query, category: category.value }));
  sort.addEventListener('change', () => go({ ...query, sort: isSort(sort.value) ? sort.value : 'popular' }));
  root.querySelectorAll<HTMLButtonElement>('[data-market-kind]').forEach((tab) => tab.addEventListener('click', () => go({ ...query, kind: (tab.dataset.marketKind || undefined) as TemplateKind | undefined })));
  more.addEventListener('click', () => void load(page + 1));
  window.addEventListener('popstate', () => { query = queryFrom(window.location.search); show(); });
  category.append(...Object.keys(CATEGORIES).map((id) => el('option', { value: id }, categoryName(id))));

  await showHidden();
  root.querySelector<HTMLElement>('[data-part="market"]')!.hidden = false;
  root.querySelector<HTMLElement>('[data-part="loading"]')!.hidden = true;
  show();
}
