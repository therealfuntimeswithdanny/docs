import type { OAuthSession } from '@atproto/oauth-client-browser';
import { groupPath, roleOf, sharedDocumentPath } from '../../shared/groups.ts';
import { LIVE_ADMIN_PATH } from '../../shared/live.ts';
import { blockPath, type LimitKind, type Notice, NOTICES_API, type Notices } from '../../shared/notices.ts';
import { loadProfile } from '../auth.ts';
import { confirmDialog } from '../dialog.ts';
import { GroupError, GroupSpace } from '../groups/spaces.ts';
import { button, el, icon } from '../groups/ui.ts';
import { liveCall, LivePermissionError } from '../live/api.ts';
import { SETTINGS_PATH } from '../routes.ts';
import { eachOf, errorMessage } from '../store.ts';
import { relativeTime } from '../time.ts';

// The bell beside the account menu, on every page that has one except the
// editors. The number is the server's. What was shared is looked up only once
// the bell is opened, from the account of whoever shared it, as the server
// doesn't know what it's called or even whether it's there.

// Coming back to the page asks again, but not more often than this.
const ASK_MS = 15_000;

const known = new Map<string, Promise<{ handle?: string; avatar?: string }>>();
const profileOf = (did: string) => { if (!known.has(did)) known.set(did, loadProfile(did)); return known.get(did)!; };

export function mountBell(account: HTMLElement, session: OAuthSession) {
  const count = el('span', { class: 'bell__count', 'aria-hidden': 'true' });
  const bell = el('button', { type: 'button', class: 'home__account bell', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'data-bell': '' }, icon('fa-bell'), count);
  const list = el('ul', { class: 'bell__list' });
  const said = el('p', { class: 'bell__said', role: 'status' });
  const blocked = el('div', { class: 'bell__blocked' });
  const panel = el('div', { class: 'menu-wrap__menu bell__panel', role: 'dialog', 'aria-label': 'Notifications', tabindex: '-1' }, el('h2', {}, 'Notifications'), said, list, blocked);
  panel.hidden = true;
  const box = el('span', { class: 'menu-wrap bell-wrap' }, bell, panel);
  (account.closest('.menu-wrap') ?? account).before(box);

  const say = (text: string) => { said.textContent = text; };
  const setCount = (n: number) => {
    count.textContent = n > 99 ? '99+' : n ? String(n) : '';
    bell.setAttribute('aria-label', n ? `Notifications, ${n} new` : 'Notifications');
    bell.title = 'Notifications';
  };
  setCount(0);

  const call = async (method: string, path = NOTICES_API, value?: unknown) => {
    const response = await liveCall(session, method, path, value);
    // Not set up here, as in a preview of a change to the site.
    if (response.status === 503) box.hidden = true;
    if (!response.ok) throw new Error(`Notifications aren't available right now (${response.status}).`);
    return response;
  };

  let asked = 0;
  const ask = async () => {
    asked = Date.now();
    const got = await (await call('GET')).json() as Notices;
    setCount(got.unseen);
    return got;
  };
  const askAgain = () => { if (box.isConnected && panel.hidden && document.visibilityState === 'visible' && Date.now() - asked > ASK_MS) void ask().catch(() => { /* next time */ }); };
  document.addEventListener('visibilitychange', askAgain);
  window.addEventListener('focus', askAgain);
  // Put back on the page (shell.ts).
  document.addEventListener('docs:page', askAgain);

  const none = () => { if (!list.children.length) say('Nothing new. You\'ll see it here when someone shares a file with you.'); };
  const gone = (item: HTMLElement) => { item.remove(); none(); };
  // Something done to one of them, and what went wrong if it did.
  const act = async (work: () => Promise<unknown>) => { say(''); try { await work(); } catch (error) { say(errorMessage(error)); } };

  const limitText = (kind: LimitKind, hours: number, who: string) => {
    const domains = `${hours.toLocaleString()} custom ${hours === 1 ? 'domain' : 'domains'}`;
    if (kind === 'domains-asked') return `${who} asked for ${domains}.`;
    if (kind === 'domains-declined') return `Your request for ${domains} wasn't approved this time.`;
    if (kind === 'domains-given') return hours ? `You can have ${domains} now.` : 'Custom domains were turned off for your account.';
    const amount = `${hours.toLocaleString()} ${hours === 1 ? 'hour' : 'hours'}`;
    if (kind === 'hours-asked') return `${who} asked for ${amount} of live editing a month.`;
    if (kind === 'hours-declined') return `Your request for ${amount} of live editing a month wasn't approved this time.`;
    return hours ? `You have ${amount} of live editing a month now.` : 'Live editing was turned off for your account.';
  };
  // What one of them says. `gone`: it isn't shared with you after all.
  // `refused`: their account's host says you can't open it, which could pass.
  type Said = { text: string; href: string; avatar?: string; who?: string };
  const describe = async (notice: Notice): Promise<Said | 'gone' | 'refused'> => {
    const { kind, from, key } = notice;
    const { handle, avatar } = from ? await profileOf(from) : {};
    const who = handle ? `@${handle}` : 'Someone';
    if (kind !== 'document' && kind !== 'group') {
      const domains = kind.startsWith('domains-');
      const href = kind.endsWith('-asked') ? `${LIVE_ADMIN_PATH}${domains ? '#custom-domains' : ''}` : `${SETTINGS_PATH}#${domains ? 'custom-domains' : 'live-hours'}`;
      return { text: limitText(kind, notice.hours ?? 0, who), href, avatar };
    }
    // Until their account's host can be reached. Opening it says more.
    let text = kind === 'document' ? `${who} shared a file with you.` : `${who} added you to a group.`;
    try {
      const group = await new GroupSpace(session, from!, key!, kind).group();
      const role = roleOf(group, from!, session.did);
      if (!role || Boolean(group.document) !== (kind === 'document')) return 'gone';
      const name = `“${group.name.slice(0, 100)}”`, end = role === 'viewer' ? ', to read.' : '.';
      text = kind === 'document' ? `${who} shared ${name} with you${end}` : `${who} added you to the group ${name}${end}`;
    } catch (error) {
      if (error instanceof GroupError && error.gone) return 'gone';
      if (error instanceof GroupError && error.refused) return 'refused';
    }
    return { text, href: kind === 'document' ? sharedDocumentPath(from!, key!) : groupPath(from!, key!), avatar, who };
  };

  const itemOf = (notice: Notice) => {
    const link = el('a', { class: 'bell__link', 'aria-busy': 'true' }, el('span', { class: 'bell__text' }, 'Loading…'));
    const actions = el('span', { class: 'bell__actions' });
    const item = el('li', { class: `bell__item${notice.seen ? '' : ' is-new'}` }, link, actions);
    const dismiss = () => act(async () => { await call('DELETE', `${NOTICES_API}/${notice.id}`); gone(item); });
    actions.append(button('Dismiss', dismiss, 'bell__action'));
    const fill = async () => {
      const found = await describe(notice);
      if (found === 'gone' || found === 'refused') {
        gone(item);
        if (found === 'gone') void call('DELETE', `${NOTICES_API}/${notice.id}`).catch(() => { /* next time */ });
        return;
      }
      const { text, href, avatar, who } = found;
      link.href = href;
      link.removeAttribute('aria-busy');
      link.replaceChildren(
        el('span', { class: 'bell__face' }, avatar ? el('img', { src: avatar, alt: '' }) : icon(notice.from ? 'fa-circle-user' : 'fa-hard-drive')),
        el('span', { class: 'bell__text' }, text, el('time', { datetime: new Date(notice.at).toISOString() }, relativeTime(notice.at))),
      );
      if (who && notice.from) {
        actions.append(button('Block', () => act(async () => {
          if (!await confirmDialog('You won\'t get notifications from them any more, and the ones they sent go. They aren\'t told, and can still share files with you.', { title: `Block ${who === 'Someone' ? 'this person' : who}?`, confirmLabel: 'Block', danger: true })) return;
          await call('PUT', blockPath(notice.from!));
          await show();
        }), 'bell__action'));
      }
    };
    return { item, fill };
  };

  const showBlocked = (dids: string[]) => {
    blocked.replaceChildren(...(dids.length ? [el('h3', {}, 'Blocked')] : []), ...dids.map((did) => {
      const name = el('span', {}, did);
      void profileOf(did).then(({ handle }) => { if (handle) name.textContent = `@${handle}`; });
      return el('p', {}, name, button('Unblock', () => act(async () => { await call('DELETE', blockPath(did)); await show(); }), 'bell__action'));
    }));
  };

  async function show() {
    const got = await ask();
    say('');
    const items = got.notices.map(itemOf);
    list.replaceChildren(...items.map(({ item }) => item));
    showBlocked(got.blocked);
    none();
    // Seen now, up to the newest of these. What comes later still counts.
    if (got.unseen) void call('PUT', `${NOTICES_API}/seen`, { upTo: got.notices[0].at }).then(() => setCount(0)).catch(() => { /* still new next time */ });
    await eachOf(items, ({ fill }) => fill());
  }

  const outside = (event: MouseEvent) => {
    const at = event.target as Element;
    // A question asked from here is outside it, and what was clicked may be gone.
    if (at.isConnected && !box.contains(at) && !at.closest('dialog')) close();
  };
  function close(refocus = false) {
    if (panel.hidden) return;
    panel.hidden = true;
    bell.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', outside);
    if (refocus) bell.focus();
  }
  bell.addEventListener('click', () => {
    if (!panel.hidden) { close(); return; }
    panel.hidden = false;
    bell.setAttribute('aria-expanded', 'true');
    document.addEventListener('click', outside);
    panel.focus();
    if (!list.children.length) say('Loading…');
    void show().catch((error: unknown) => { say(error instanceof LivePermissionError ? 'Sign out, then sign in again, to get notifications.' : errorMessage(error)); });
  });
  box.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(true); });

  void ask().catch(() => { /* said when it's opened */ });
}
