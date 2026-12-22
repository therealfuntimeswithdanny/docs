// Filling in the blanks of a file just made from a template. The editors each
// find their own blanks (see shared/blanks.ts) and move between them; this is
// the note that says a file is new from one, and the small bar at the bottom.

const KEY = 'docs:fill-blanks';

// The file made last in this tab. It's forgotten once the person stops or none
// are left, so a reload carries on, but never takes brackets typed later for one. Nothing about it is saved with the file.
export const rememberFill = (rkey: string) => { try { sessionStorage.setItem(KEY, rkey); } catch { /* the Edit menu still has Next blank */ } };
export const shouldFill = (rkey: string) => { try { return sessionStorage.getItem(KEY) === rkey; } catch { return false; } };
export const forgetFill = () => { try { sessionStorage.removeItem(KEY); } catch { /* best effort */ } };

export function createFillBar(host: HTMLElement, { hint = '', next, stop }: { hint?: string; next: () => void; stop: () => void }) {
  const bar = document.createElement('div');
  bar.className = 'fill-bar';
  bar.hidden = true;
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Blanks to fill in');
  bar.innerHTML = `
    <i class="fa-solid fa-pen" aria-hidden="true"></i>
    <span><span data-fill-count role="status"></span> <small data-fill-hint></small></span>
    <button type="button" class="button" data-fill-next>Next blank</button>
    <button type="button" class="fill-bar__close" data-fill-stop title="Stop filling in blanks" aria-label="Stop filling in blanks"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>`;
  bar.querySelector('[data-fill-hint]')!.textContent = hint;
  const count = bar.querySelector<HTMLElement>('[data-fill-count]')!;
  // The buttons don't take focus from the text being filled in.
  bar.addEventListener('mousedown', (event) => event.preventDefault());
  bar.querySelector('[data-fill-next]')!.addEventListener('click', next);
  bar.querySelector('[data-fill-stop]')!.addEventListener('click', stop);
  host.append(bar);
  return {
    // How many blanks are left, or nothing when not filling them in.
    show(left: number | undefined) {
      bar.hidden = !left;
      const text = left ? `${left} ${left === 1 ? 'blank' : 'blanks'} left` : '';
      if (count.textContent !== text) count.textContent = text;
    },
  };
}
