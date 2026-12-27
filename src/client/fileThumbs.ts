import { fileBody } from '../shared/templates.ts';
import type { DocsStore } from './store.ts';
import { emptyThumb, TEMPLATE_FILES } from './templates/view.ts';
import type { TemplateKind } from '../shared/templates.ts';

// The pictures on the cards of the home page's grid view: the same ones the
// Templates row draws, made from a person's own files. Each is drawn when its
// card comes near the screen, and kept until the file changes, so searching and
// sorting don't draw them again.

type File = { kind: TemplateKind; rkey: string; title: string; updatedAt: string; record: Record<string, unknown>; imageUrl?: (cid: string) => Promise<string | undefined> };

export function createFileThumbs(store: DocsStore) {
  const drawn = new Map<string, { stamp: string; element: HTMLElement }>();
  const waiting = new Map<Element, () => void>();
  const watcher = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      watcher.unobserve(target);
      waiting.get(target)?.();
      waiting.delete(target);
    }
  }, { rootMargin: '300px' });

  const draw = async (place: HTMLElement, { kind, rkey, title, updatedAt, record, imageUrl }: File) => {
    const key = `${kind}:${rkey}`;
    const stamp = `${updatedAt}\n${title}`;
    try {
      const view = await TEMPLATE_FILES[kind].view();
      // Another card for this file may have drawn it while the code loaded.
      let done = drawn.get(key);
      if (done?.stamp !== stamp) {
        done = { stamp, element: view.thumb({ title, body: fileBody(kind, record) }, imageUrl ?? ((cid) => store.imageUrl(cid))) };
        drawn.set(key, done);
      }
      place.replaceWith(done.element);
    } catch {
      // A file that can't be drawn keeps its empty picture.
    }
  };

  return {
    // Call before the cards are made again.
    reset() {
      watcher.disconnect();
      waiting.clear();
    },
    for(file: File): HTMLElement {
      const done = drawn.get(`${file.kind}:${file.rkey}`);
      if (done?.stamp === `${file.updatedAt}\n${file.title}`) return done.element;
      const place = emptyThumb(file.kind);
      waiting.set(place, () => void draw(place, file));
      watcher.observe(place);
      return place;
    },
  };
}
