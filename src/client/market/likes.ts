import { showFailure } from '../templates/actions.ts';
import type { DocsStore } from '../store.ts';

// A like button: a heart and how many like it. It changes at once, and back if
// that didn't work.
export type LikeState = { uri: string; likes: number; liked: boolean };

export function showLike(button: HTMLButtonElement, { likes, liked }: LikeState) {
  button.setAttribute('aria-pressed', String(liked));
  button.setAttribute('aria-label', `Like, ${likes} ${likes === 1 ? 'like' : 'likes'}`);
  button.title = liked ? 'You like this. Press to take it back.' : 'Like this template. Your like is public.';
  button.querySelector('i')!.className = `${liked ? 'fa-solid' : 'fa-regular'} fa-heart`;
  button.querySelector('span')!.textContent = likes.toLocaleString();
}

export async function toggleLike(store: DocsStore, button: HTMLButtonElement, state: LikeState, cid: () => Promise<string | undefined>): Promise<void> {
  if (button.getAttribute('aria-disabled') === 'true') return;
  button.setAttribute('aria-disabled', 'true');
  const set = (liked: boolean) => {
    state.likes = Math.max(0, state.likes + (liked ? 1 : -1));
    state.liked = liked;
    showLike(button, state);
  };
  const liked = !state.liked;
  set(liked);
  try {
    if (liked) {
      const version = await cid();
      if (!version) throw new Error('This template isn\'t public any more.');
      await store.like(state.uri, version);
    } else await store.unlike(state.uri);
  } catch (error) {
    set(!liked);
    await showFailure(store, error, liked ? 'Your like wasn\'t saved' : 'Your like is still there');
  } finally {
    button.removeAttribute('aria-disabled');
  }
}
