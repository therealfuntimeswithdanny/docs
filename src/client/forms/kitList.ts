import { confirmDialog } from '../dialog.ts';
import { errorMessage, PermissionError, type DocsStore } from '../store.ts';
import { kitMark } from './design.ts';
import { openKitEditor } from './kitEditor.ts';
import { askToUpdate, formsToUpdate } from './kitForms.ts';
import { type BrandKit, kitFrom } from './kits.ts';
import { picturesOf } from './pictures.ts';

// The brand kits in Settings. Their text is in the page (public/app/settings.html).

export async function mountKitList(root: HTMLElement, store: DocsStore) {
  const list = root.querySelector<HTMLElement>('[data-kits-list]')!;
  const status = root.querySelector<HTMLElement>('[data-kits-status]')!;
  const row = document.querySelector<HTMLTemplateElement>('#settings-kit')!;
  const say = (key: string, values: Record<string, string> = {}) => {
    status.textContent = (status.dataset[`text${key}`] ?? '').replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? '');
  };
  let kits: BrandKit[] = [];

  // After a kit changes, and whenever it's asked for.
  const offer = async (kit: BrandKit, asked: boolean) => {
    try {
      const forms = await formsToUpdate(store, kit);
      if (forms.length) status.textContent = await askToUpdate(store, kit, forms);
      else say(asked ? 'Current' : 'Saved', { name: kit.name });
    } catch (error) { say('FormsFailed', { name: kit.name, error: errorMessage(error) }); }
  };
  const edit = async (kit?: BrandKit) => {
    const saved = await openKitEditor({ store, kit });
    if (!saved) return;
    kits = kit ? kits.map((k) => (k.rkey === saved.rkey ? saved : k)) : [...kits, saved];
    render();
    if (kit) await offer(saved, false); else say('Saved', { name: saved.name });
  };
  const render = () => {
    list.replaceChildren(...kits.map((kit) => {
      const item = (row.content.cloneNode(true) as DocumentFragment).firstElementChild as HTMLElement;
      item.dataset.kit = kit.rkey;
      item.querySelector('[data-kit-mark]')!.replaceWith(kitMark(kit, picturesOf(store).url));
      item.querySelector('[data-kit-title]')!.textContent = kit.name;
      const [editButton, formsButton, deleteButton] = ['edit', 'forms', 'delete'].map((name) => item.querySelector<HTMLButtonElement>(`[data-kit-${name}]`)!);
      editButton.setAttribute('aria-label', `Edit ${kit.name}`);
      formsButton.setAttribute('aria-label', `Update forms made with ${kit.name}`);
      deleteButton.setAttribute('aria-label', `Delete ${kit.name}`);
      editButton.addEventListener('click', () => void edit(kit));
      formsButton.addEventListener('click', () => void offer(kit, true));
      deleteButton.addEventListener('click', async () => {
        if (!await confirmDialog('Forms made with it keep their branding.', { title: `Delete “${kit.name}”?`, confirmLabel: 'Delete kit', danger: true })) return;
        try {
          await store.deleteBrandKit(kit.rkey);
          kits = kits.filter((k) => k !== kit);
          render();
          say('Deleted', { name: kit.name });
        } catch (error) { say('DeleteFailed', { error: errorMessage(error) }); }
      });
      return item;
    }));
  };

  // Disabled until now, as a press before this would do nothing.
  const make = root.querySelector<HTMLButtonElement>('[data-kit-new]')!;
  make.addEventListener('click', () => void edit());
  make.disabled = false;
  say('Loading');
  try {
    kits = (await store.listBrandKits()).map(({ rkey, value }) => kitFrom(rkey, value)).sort((a, b) => a.name.localeCompare(b.name));
    render();
    if (kits.length) status.textContent = ''; else say('None');
  } catch (error) {
    if (error instanceof PermissionError) say('Permission'); else say('Failed', { error: errorMessage(error) });
  }
}
