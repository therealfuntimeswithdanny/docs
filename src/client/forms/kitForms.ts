import { errorMessage, RECORD_BYTE_BUDGET, type DocsStore, type StoredRecord } from '../store.ts';
import { applyKit, type BrandKit, kitChanges } from './kits.ts';
import { itemsFrom, questionsRecord, settingsFrom } from './model.ts';
import { pageLife } from '../pageLife.ts';

// Brings forms made with a brand kit in step with it, once its owner has
// picked which.

// Tells a form that's open in another tab, which would otherwise save its old
// look over the new one.
const CHANNEL = 'docs:form-kits';
type Update = { did: string; form: string; kit: BrandKit };
const tellTabs = (update: Update) => {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(update);
  channel.close();
};
export function onKitUpdate(did: string, form: string, run: (kit: BrandKit) => void) {
  const channel = new BroadcastChannel(CHANNEL);
  pageLife().onEnd(() => channel.close());
  channel.addEventListener('message', ({ data }: MessageEvent<Update>) => { if (data.did === did && data.form === form) run(data.kit); });
}

const titleOf = (value: Record<string, unknown>) => (typeof value.title === 'string' && value.title.trim()) || 'Untitled form';

// The forms a kit was applied to that would look different if it were again.
export async function formsToUpdate(store: DocsStore, kit: BrandKit): Promise<StoredRecord[]> {
  return (await store.listForms()).filter(({ value }) => value.brandKit === kit.rkey && kitChanges(settingsFrom(value.settings).look, kit))
    .sort((a, b) => titleOf(a.value).localeCompare(titleOf(b.value)));
}

export async function updateForm(store: DocsStore, rkey: string, kit: BrandKit) {
  const form = await store.getForm(rkey);
  if (!form) throw new Error('It no longer exists.');
  const settings = settingsFrom(form.settings);
  const look = applyKit(settings.look, kit);
  if (look) settings.look = look; else delete settings.look;
  const next = { ...form, settings };
  if (new TextEncoder().encode(JSON.stringify(next)).length > RECORD_BYTE_BUDGET) throw new Error('It would be too large to save.');
  // What people read goes first: if either fails, the form itself still differs
  // from the kit, so it's offered again.
  if (form.published === true) {
    // One that's held (versions.ts) changes here in its look and nothing else.
    const from = form.held === true ? await store.formSpaces().getQuestions(store.did, rkey) : form;
    const live = settingsFrom(from.settings);
    const liveLook = applyKit(live.look, kit);
    if (liveLook) live.look = liveLook; else delete live.look;
    await store.formSpaces().putQuestions(rkey, questionsRecord({
      title: typeof from.title === 'string' ? from.title : '',
      description: typeof from.description === 'string' ? from.description : '',
      items: itemsFrom(from.items),
      settings: live,
    }, new Date().toISOString()));
  }
  // updatedAt stays as it is: the editor compares it with a copy it keeps of
  // changes that didn't save, and would drop them for a later one.
  await store.putForm(rkey, next);
  tellTabs({ did: store.did, form: rkey, kit });
}

// Asks which forms to update, and updates them. Resolves with what to say about it.
export function askToUpdate(store: DocsStore, kit: BrandKit, forms: StoredRecord[]): Promise<string> {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'doc-dialog kit-forms';
    dialog.setAttribute('aria-labelledby', 'kit-forms-title');
    dialog.innerHTML = `<form class="doc-dialog__card">
      <h1 id="kit-forms-title">Update your forms?</h1>
      <p data-intro></p>
      <label class="form-design__check kit-forms__all"><input type="checkbox" data-all> Select all</label>
      <ul class="kit-forms__list"></ul>
      <p class="doc-side__hint" data-status role="status"></p>
      <div class="doc-dialog__actions"><button type="button" class="button" data-skip>Not now</button><button type="submit" class="button button--primary" disabled>Update</button></div>
    </form>`;
    const $ = <T extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
    $('[data-intro]').textContent = `${forms.length === 1 ? 'This form was' : 'These forms were'} made with “${kit.name}” and ${forms.length === 1 ? 'doesn\'t' : 'don\'t'} match it now. The ones you pick get the kit's branding; the rest stay as they are. Live forms change for the people answering them.`;
    const boxes = forms.map(({ rkey, value }) => {
      const item = document.createElement('li');
      item.innerHTML = '<label class="form-design__check"><input type="checkbox"> <span></span></label> <small></small>';
      const box = item.querySelector('input')!;
      box.dataset.form = rkey;
      item.querySelector('span')!.textContent = titleOf(value);
      if (value.published === true) item.querySelector('small')!.textContent = 'Live';
      $('.kit-forms__list').append(item);
      return box;
    });
    const submit = $<HTMLButtonElement>('[type="submit"]'), every = $<HTMLInputElement>('[data-all]');
    const count = () => {
      const picked = boxes.filter((box) => box.checked).length;
      submit.disabled = !picked;
      submit.textContent = picked > 1 ? `Update ${picked} forms` : picked ? 'Update 1 form' : 'Update';
      every.checked = picked === boxes.length;
      every.indeterminate = picked > 0 && picked < boxes.length;
    };
    every.addEventListener('change', () => { for (const box of boxes) if (!box.disabled) box.checked = every.checked; count(); });
    boxes.forEach((box) => box.addEventListener('change', count));
    let done = 0, busy = false;
    $('[data-skip]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', (event) => { if (busy) event.preventDefault(); });
    $('form').addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      busy = true;
      const picked = boxes.filter((box) => box.checked);
      for (const input of [...boxes, every, submit, $<HTMLButtonElement>('[data-skip]')]) input.disabled = true;
      const failed: HTMLInputElement[] = [];
      for (const [index, box] of picked.entries()) {
        $('[data-status]').textContent = `Updating ${index + 1} of ${picked.length}…`;
        const note = box.closest('li')!.querySelector('small')!;
        try {
          await updateForm(store, box.dataset.form!, kit);
          done += 1;
          note.textContent = 'Updated';
          box.checked = false;
          boxes.splice(boxes.indexOf(box), 1);
        } catch (error) {
          failed.push(box);
          note.textContent = `Not updated: ${errorMessage(error)}`;
        }
      }
      busy = false;
      if (!failed.length) { dialog.close(); return; }
      for (const input of [...boxes, every, $<HTMLButtonElement>('[data-skip]')]) input.disabled = false;
      $('[data-status]').textContent = `${failed.length === 1 ? 'One form wasn\'t' : `${failed.length} forms weren't`} updated. You can try again.`;
      count();
    });
    dialog.addEventListener('close', () => { dialog.remove(); resolve(done ? `Updated ${done === 1 ? '1 form' : `${done} forms`}.` : 'No forms were changed.'); });
    document.body.append(dialog);
    dialog.showModal();
  });
}
