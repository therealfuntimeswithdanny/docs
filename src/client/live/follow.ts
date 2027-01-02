import type { EndReason } from '../../shared/live.ts';
import { showPeople } from './presence.ts';
import { type Cursor, LiveRefused, LiveSession, type Where } from './session.ts';
import type { Kind, Shape } from './turns.ts';
import { pageLife } from '../pageLife.ts';

// For someone who can only read a group's file: it changes in front of them as
// others write. Between sessions the page shows the saved copy. What's drawn,
// and how, is up to followDoc.ts and sheets/follow.ts.

const RETRY_MS = 60_000;
const STAYS = new Set<EndReason | 'changed' | 'broken'>(['changed', 'broken', 'cap', 'withdrawn']);

export type Following = {
  where: Where;
  people: HTMLElement;
  // Nobody is editing together any more. `reload`: what this page may see has changed.
  over: (reload: boolean) => void;
};

export function followLive<T extends Shape>({ where, kind, people, noun, begin, over }: Following & {
  kind: Kind<T>;
  noun: string;
  // Takes on what's being edited. `changed` is for when there's something to
  // draw, which `draw` then does; `who` says who is writing.
  begin: (live: LiveSession<T>, changed: () => void) => {
    view: T['view']; draw: (who: string) => void;
    // Where everyone is in it, for something that shows that to someone reading.
    cursor?: (cursor: Cursor<T['at']>) => void; people?: (ids: string[]) => void;
  };
}) {
  const life = pageLife();
  const watch = async () => {
    if (life.over) return;
    let live: LiveSession<T>;
    try { live = await LiveSession.join(where, kind, true); } catch (error) {
      if (error instanceof LiveRefused && error.why === 'unreachable') window.setTimeout(() => { void watch(); }, RETRY_MS);
      return;
    }
    const again = () => { people.hidden = true; window.setTimeout(() => { void watch(); }, 1000); };
    live.onEnded = () => { over(false); again(); };

    const follow = () => {
      if (!live.info || !live.joined) return;
      live.onSession = undefined;
      let who = '';
      let queued = false;
      const queue = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; if (!live.ended) page.draw(who); }); } };
      const page = begin(live, queue);
      const names = async () => {
        const known = await showPeople(people, live.people, where.session.did);
        const writing = known.filter((p) => p.role === 'editor').map((p) => p.name);
        who = writing.length ? `${new Intl.ListFormat('en').format(writing)} ${writing.length === 1 ? 'is' : 'are'} editing. You can read along.` : `You can read this ${noun}. Only editors can change it.`;
        queue();
      };
      live.attach({
        ...page.view,
        people: () => { void names(); page.people?.(live.people.map(({ id }) => id)); },
        // They're not to be shown any more, or will be again.
        quiet: () => { if (live.quiet) page.people?.([]); },
        ended: (why) => {
          page.people?.([]);
          // Out of the group, or able to edit now: the page finds out by loading again.
          const reload = !STAYS.has(why);
          over(reload);
          if (!reload) again();
        },
        save: () => {}, saved: () => {}, cursor: (cursor) => page.cursor?.(cursor), connection: () => {}, stopping: () => {},
      });
      queue();
    };
    if (live.info) follow();
    else live.onSession = follow;
    live.onPeople = () => { if (!live.info) void showPeople(people, live.people, where.session.did); };
  };
  void watch();
}
