import { signInAgain } from '../auth.ts';
import { confirmDialog } from '../dialog.ts';
import { errorMessage, type DocsStore } from '../store.ts';
import { publicationPath, type Publication } from '../../shared/publishing.ts';
import { publishingNeedsSignIn } from './access.ts';
import { deletePublication, editPublication, myPublications, newPublication, postsIn } from './publications.ts';

// The publications in Settings. Their text is in the page (public/app/settings.html).

export async function mountPublications(root: HTMLElement, store: DocsStore) {
  const list = root.querySelector<HTMLElement>('[data-publications-list]')!;
  const status = root.querySelector<HTMLElement>('[data-publications-status]')!;
  const make = root.querySelector<HTMLButtonElement>('[data-publication-new]')!;
  const again = root.querySelector<HTMLButtonElement>('[data-publications-signin]')!;
  const row = document.querySelector<HTMLTemplateElement>('#settings-publication')!;
  const say = (key: string, values: Record<string, string> = {}) => {
    status.textContent = (status.dataset[`text${key}`] ?? '').replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? '');
  };
  let all: Publication[] = [];

  const act = async (run: () => Promise<void>) => {
    try { await run(); render(); } catch (error) { say('Failed', { error: errorMessage(error) }); }
  };
  const render = () => {
    list.replaceChildren(...all.map((publication) => {
      const { name, host, url, rkey } = publication;
      const item = (row.content.cloneNode(true) as DocumentFragment).firstElementChild as HTMLElement;
      const link = item.querySelector<HTMLAnchorElement>('[data-publication-name]')!;
      link.textContent = name;
      link.href = host === 'drive' ? publicationPath(store.did, rkey) : url;
      // One from another app is changed there.
      item.querySelector<HTMLElement>('[data-publication-elsewhere]')!.hidden = host === 'drive';
      const [edit, remove] = ['edit', 'delete'].map((what) => item.querySelector<HTMLButtonElement>(`[data-publication-${what}]`)!);
      edit.hidden = remove.hidden = host !== 'drive';
      edit.setAttribute('aria-label', `Edit ${name}`);
      remove.setAttribute('aria-label', `Delete ${name}`);
      edit.addEventListener('click', () => void act(async () => {
        const saved = await editPublication(store, publication);
        if (!saved) return;
        all = all.map((one) => (one === publication ? saved : one));
        say('Saved', { name: saved.name });
      }));
      remove.addEventListener('click', () => void act(async () => {
        const posts = await postsIn(store, publication);
        const what = posts.length ? `This takes down its page and its ${posts.length === 1 ? 'post' : `${posts.length} posts`}. The documents stay in AT Drive.` : 'This takes down its page.';
        if (!await confirmDialog(what, { title: `Delete “${name}”?`, confirmLabel: 'Delete publication', danger: true })) return;
        await deletePublication(store, publication, posts);
        all = all.filter((one) => one !== publication);
        say('Deleted', { name });
      }));
      return item;
    }));
  };

  make.addEventListener('click', () => void act(async () => {
    const made = await newPublication(store);
    if (!made) return;
    all = [...all, made];
    say('Saved', { name: made.name });
  }));
  again.addEventListener('click', () => void signInAgain(store.did).catch((error) => say('Failed', { error: errorMessage(error) })));
  say('Loading');
  try {
    const outdated = await publishingNeedsSignIn(store);
    all = await myPublications(store);
    render();
    again.hidden = !outdated;
    make.hidden = outdated;
    make.disabled = false;
    if (outdated) say('Permission'); else if (all.length) status.textContent = ''; else say('None');
  } catch (error) { say('Failed', { error: errorMessage(error) }); }
}
