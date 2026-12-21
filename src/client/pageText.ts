// Words that scripts show come from the page's HTML, not from the script: each
// page keeps them in <template id="page-text">, as <span data-text="key">…</span>,
// with {name} where a value goes in. This reads one.

export function pageText(key: string, values: Record<string, string | number> = {}): string {
  const template = document.querySelector<HTMLTemplateElement>('template#page-text');
  const text = template?.content.querySelector<HTMLElement>(`[data-text="${key}"]`)?.textContent ?? '';
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ''));
}

// A copy of a <template id="…"> from the page, ready to fill in.
export function pageTemplate(id: string): DocumentFragment {
  return document.querySelector<HTMLTemplateElement>(`template#${id}`)!.content.cloneNode(true) as DocumentFragment;
}

// Pages whose HTML holds several states (loading, missing, a viewer, …) mark
// each one data-part="name"; this shows one and hides the rest.
export function showPart(root: HTMLElement, name: string) {
  root.querySelectorAll<HTMLElement>('[data-part]').forEach((part) => { part.hidden = part.dataset.part !== name; });
}

// Puts a picture of someone in each [data-avatar] holder, which keeps its
// default icon when there is none.
export function fillAvatars(root: HTMLElement, url?: string) {
  if (!url) return;
  root.querySelectorAll<HTMLElement>('[data-avatar]').forEach((holder) => {
    const image = document.createElement('img');
    image.src = url;
    image.alt = '';
    holder.replaceChildren(image);
  });
}
