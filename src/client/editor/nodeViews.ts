import { iconNodeView } from './icons.ts';
import type { Node as PMNode } from 'prosemirror-model';
import { NodeSelection } from 'prosemirror-state';
import type { EditorView, NodeView, NodeViewConstructor } from 'prosemirror-view';
import type { UploadRegistry } from './media.ts';
import { bskyFrame, hydrateSocialEmbed, socialCard } from './socialEmbed.ts';
import { isEmbedService, postUrl, SERVICES, socialEmbedFrom } from '../../shared/embeds.ts';

// Node views for the atom blocks (media and embeds). Their fields edit node
// attrs through transactions — committed on change, not per keystroke — so
// every edit is one undo step.

export type EditorContext = {
  uploads: UploadRegistry;
  // Others may be editing too, and adding files this page doesn't have yet.
  together: boolean;
  blobUrl: (blob: unknown) => Promise<string | undefined>;
  // The same file read through the store, when that address doesn't load.
  blobCopy: (blob: unknown) => Promise<string | undefined>;
  pickFile: (accept: string) => Promise<File | undefined>;
  startImageUpload: (file: File, pos?: number) => void;
  startVideoUpload: (file: File, pos?: number) => void;
  resolveBskyPostRef: (input: string) => Promise<{ uri: string; cid: string }>;
  mastodonPostExists: (url: string) => Promise<boolean>;
};

type FieldSpec = {
  attr: string;
  label: string;
  placeholder?: string;
  kind?: 'text' | 'number' | 'select';
  options?: Array<[string, string]>;
  wide?: boolean;
};

const ICONS: Record<string, [string, string]> = {
  image: ['fa-solid fa-image', 'Image'],
  video: ['fa-solid fa-film', 'Video'],
  embed: ['fa-solid fa-window-restore', 'Website embed'],
  link_card: ['fa-solid fa-globe', 'Link card'],
  button: ['fa-solid fa-square-check', 'Button'],
  bsky_post: ['fa-brands fa-bluesky', 'Bluesky post'],
  math: ['fa-solid fa-square-root-variable', 'Math'],
  unsupported: ['fa-solid fa-puzzle-piece', 'Leaflet block'],
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};
const icon = (className: string) => {
  const element = el('i', className);
  element.setAttribute('aria-hidden', 'true');
  return element;
};
const button = (label: string, iconClass: string, onClick: () => void, className = 'doc-atom__action') => {
  const element = el('button', className);
  element.type = 'button';
  element.title = label;
  element.setAttribute('aria-label', label);
  element.append(icon(iconClass));
  element.addEventListener('click', (event) => { event.preventDefault(); onClick(); });
  return element;
};

class AtomView implements NodeView {
  dom: HTMLElement;
  protected body: HTMLElement;
  protected fields = new Map<string, HTMLInputElement | HTMLSelectElement>();
  protected fieldsEl: HTMLElement;
  private statusEl: HTMLElement;

  constructor(public node: PMNode, protected view: EditorView, protected getPos: () => number | undefined, protected ctx: EditorContext) {
    this.dom = el('div', `doc-atom doc-atom--${node.type.name}`);
    this.dom.contentEditable = 'false';
    this.dom.dataset.type = node.type.name;
    const header = el('div', 'doc-atom__header');
    const [iconClass, label] = this.heading();
    const title = el('span', 'doc-atom__label');
    title.append(icon(iconClass), document.createTextNode(` ${label}`));
    header.append(title);
    this.statusEl = el('span', 'doc-atom__status');
    header.append(this.statusEl);
    const actions = el('span', 'doc-atom__actions');
    this.headerActions(actions);
    actions.append(button('Remove block', 'fa-solid fa-xmark', () => this.remove()));
    header.append(actions);
    header.addEventListener('mousedown', (event) => {
      if ((event.target as HTMLElement).closest('button')) return;
      event.preventDefault();
      this.select();
    });
    this.body = el('div', 'doc-atom__body');
    this.fieldsEl = el('div', 'doc-atom__fields');
    this.dom.append(header, this.body, this.fieldsEl);
    this.build();
    this.refresh();
  }

  protected heading(): [string, string] { return ICONS[this.node.type.name] || ['fa-solid fa-cube', this.node.type.name]; }
  protected headerActions(_actions: HTMLElement) { /* subclasses add buttons */ }
  protected build() { /* subclasses add fields */ }
  protected refresh() {
    for (const [attr, input] of this.fields) {
      if (document.activeElement === input) continue;
      const value = this.node.attrs[attr];
      input.value = value === null || value === undefined ? '' : String(value);
    }
  }

  protected setStatus(text: string, tone: 'info' | 'error' = 'info') {
    this.statusEl.textContent = text;
    this.statusEl.dataset.tone = tone;
  }

  protected addField(spec: FieldSpec) {
    const wrap = el('label', `doc-atom__field${spec.wide ? ' doc-atom__field--wide' : ''}`);
    wrap.append(el('span', 'doc-atom__field-label', spec.label));
    let input: HTMLInputElement | HTMLSelectElement;
    if (spec.kind === 'select') {
      input = el('select');
      for (const [value, label] of spec.options || []) {
        const option = el('option', undefined, label);
        option.value = value;
        input.append(option);
      }
    } else {
      input = el('input');
      input.type = 'text';
      if (spec.kind === 'number') input.inputMode = 'numeric';
      input.placeholder = spec.placeholder || '';
      input.spellcheck = spec.attr === 'alt' || spec.attr === 'label' || spec.attr === 'title' || spec.attr === 'description';
    }
    input.addEventListener('change', () => {
      const raw = input.value.trim();
      const value = spec.kind === 'number' ? (raw ? Math.round(Number(raw)) || null : null) : raw;
      this.commit(spec.attr, value);
    });
    input.addEventListener('keydown', (rawEvent) => {
      const event = rawEvent as KeyboardEvent;
      if (event.key === 'Enter' && input instanceof HTMLInputElement) {
        event.preventDefault();
        input.blur();
        this.view.focus();
      }
      if (event.key === 'Escape') { input.blur(); this.select(); this.view.focus(); }
    });
    wrap.append(input);
    this.fields.set(spec.attr, input);
    this.fieldsEl.append(wrap);
    return input;
  }

  protected commit(attr: string, value: unknown) {
    if (this.node.attrs[attr] === value) return;
    this.setAttrs({ [attr]: value });
    this.onCommit(attr, value);
  }
  protected onCommit(_attr: string, _value: unknown) { /* hook */ }

  protected setAttrs(attrs: Record<string, unknown>, addToHistory = true) {
    const pos = this.getPos();
    if (pos === undefined) return;
    const current = this.view.state.doc.nodeAt(pos);
    if (!current || current.type !== this.node.type) return;
    const tr = this.view.state.tr.setNodeMarkup(pos, null, { ...current.attrs, ...attrs });
    if (!addToHistory) tr.setMeta('addToHistory', false);
    this.view.dispatch(tr);
  }

  protected select() {
    const pos = this.getPos();
    if (pos === undefined) return;
    this.view.dispatch(this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, pos)));
    this.view.focus();
  }

  protected remove() {
    const pos = this.getPos();
    if (pos === undefined) return;
    this.view.dispatch(this.view.state.tr.delete(pos, pos + this.node.nodeSize).scrollIntoView());
    this.view.focus();
  }

  focusFirstField() {
    const first = this.fieldsEl.querySelector<HTMLInputElement>('input');
    first?.focus();
  }

  update(node: PMNode) {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.refresh();
    return true;
  }
  selectNode() { this.dom.classList.add('is-selected'); }
  deselectNode() { this.dom.classList.remove('is-selected'); }
  stopEvent(event: Event) {
    const target = event.target as HTMLElement | null;
    if (!target) return false;
    if (event.type.startsWith('drag')) return !target.closest('.doc-atom__header');
    return Boolean(target.closest('input, select, textarea, button, video, iframe, a'));
  }
  ignoreMutation() { return true; }
}

// Someone else is adding a file: it shows here once it's on their account. If
// they left before that, anyone can take the empty space out.
function showTheirUpload(overlay: HTMLElement, what: string, remove: () => void) {
  const button = el('button', 'auth-signout', 'Remove');
  button.type = 'button';
  button.addEventListener('click', remove);
  overlay.hidden = false;
  overlay.append(icon('fa-solid fa-spinner fa-spin'), el('span', undefined, ` Someone is adding ${what}…`), button);
}

class ImageView extends AtomView {
  declare private figure: HTMLElement;
  declare private img: HTMLImageElement;
  declare private empty: HTMLElement;
  declare private overlay: HTMLElement;
  declare private shownKey: string;
  // How loading an uploaded image is going.
  declare private loading: 'waiting' | 'failed' | undefined;
  declare private unsubscribe: (() => void) | undefined;

  protected headerActions(actions: HTMLElement) {
    actions.append(button('Replace image', 'fa-solid fa-arrow-right-arrow-left', () => void this.replace()));
  }
  protected build() {
    this.figure = el('figure', 'doc-atom__figure');
    this.img = el('img');
    this.img.alt = '';
    this.img.draggable = false;
    this.img.addEventListener('error', () => void this.loadCopy());
    this.overlay = el('div', 'doc-atom__overlay');
    this.empty = el('div', 'doc-atom__empty');
    const pick = el('button', 'auth-signout', 'Choose an image');
    pick.type = 'button';
    pick.addEventListener('click', () => void this.replace());
    this.empty.append(icon('fa-regular fa-image'), el('span', undefined, 'Paste, drop or choose an image'), pick);
    this.figure.append(this.img, this.overlay);
    this.body.append(this.figure, this.empty);
    this.addField({ attr: 'alt', label: 'Alt text', placeholder: 'Describe this image for people using screen readers', wide: true });
    this.unsubscribe = this.ctx.uploads.onChange((entry) => {
      if (entry.id === this.node.attrs.uploadId) this.refresh();
    });
  }
  private async replace() {
    const file = await this.ctx.pickFile('image/*');
    const pos = this.getPos();
    if (file && pos !== undefined) this.ctx.startImageUpload(file, pos);
  }
  protected refresh() {
    super.refresh();
    if (!this.img) return;
    const { blob, uploadId, remoteSrc, width, height } = this.node.attrs;
    const upload = uploadId ? this.ctx.uploads.get(uploadId) : undefined;
    this.overlay.replaceChildren();
    this.overlay.hidden = true;
    delete this.overlay.dataset.tone;
    if (width && height) this.img.style.aspectRatio = `${width} / ${height}`;
    else this.img.style.removeProperty('aspect-ratio');
    const theirs = this.ctx.together && Boolean(uploadId) && !upload && !blob;
    const hasImage = Boolean(blob || upload?.objectUrl || remoteSrc || theirs);
    this.empty.hidden = hasImage;
    this.figure.hidden = !hasImage;
    if (upload) {
      this.show(`upload:${upload.id}`, async () => upload.objectUrl);
      if (upload.status === 'uploading') {
        this.overlay.hidden = false;
        this.overlay.append(icon('fa-solid fa-spinner fa-spin'), el('span', undefined, ' Uploading…'));
        this.setStatus('Uploading…');
      } else if (upload.status === 'error') {
        this.overlay.hidden = false;
        this.overlay.dataset.tone = 'error';
        const retry = el('button', 'auth-signout', 'Retry');
        retry.type = 'button';
        retry.addEventListener('click', () => upload.retry());
        const remove = el('button', 'auth-signout', 'Remove');
        remove.type = 'button';
        remove.addEventListener('click', () => this.remove());
        this.overlay.append(el('span', undefined, upload.error || 'Upload failed.'), retry, remove);
        this.setStatus('Upload failed', 'error');
      } else {
        this.setStatus('');
      }
      return;
    }
    if (theirs) { showTheirUpload(this.overlay, 'an image', () => this.remove()); this.setStatus(''); return; }
    if (remoteSrc && !blob) {
      this.show(`remote:${remoteSrc}`, async () => remoteSrc);
      this.overlay.hidden = false;
      this.overlay.append(icon('fa-solid fa-spinner fa-spin'), el('span', undefined, ' Copying image…'));
      this.setStatus('Copying…');
      return;
    }
    this.setStatus('');
    if (!blob) return;
    this.show(this.blobKey(), () => this.ctx.blobUrl(blob));
    this.showLoading();
  }
  private blobKey() {
    const { blob } = this.node.attrs;
    return `blob:${(blob as { ref?: { $link?: string } } | null)?.ref?.$link || JSON.stringify(blob)}`;
  }
  private show(key: string, load: () => Promise<string | undefined>) {
    if (this.shownKey === key) return;
    this.shownKey = key;
    this.loading = key.startsWith('blob:') ? 'waiting' : undefined;
    void load().catch(() => undefined).then((url) => {
      if (this.shownKey !== key) return;
      if (url) this.img.src = url;
      if (this.loading) this.loaded(url ? undefined : 'failed');
    });
  }
  private loaded(how: 'failed' | undefined) {
    this.loading = how;
    this.refresh();
  }
  private showLoading() {
    if (this.loading === 'waiting') this.setStatus('Loading…');
    if (this.loading !== 'failed') return;
    const again = el('button', 'auth-signout', 'Try again');
    again.type = 'button';
    again.addEventListener('click', () => { this.shownKey = ''; this.refresh(); });
    this.overlay.hidden = false;
    this.overlay.dataset.tone = 'error';
    this.overlay.append(el('span', undefined, 'This image couldn\'t be loaded.'), again);
    this.setStatus('Image unavailable', 'error');
  }
  // The address it was given doesn't load: a public copy that isn't there, say.
  private async loadCopy() {
    const { blob } = this.node.attrs;
    const key = this.shownKey;
    if (!blob || key !== this.blobKey()) return;
    const failed = this.img.src;
    const url = await this.ctx.blobCopy(blob).catch(() => undefined);
    if (this.shownKey !== key || this.img.src !== failed) return;
    if (url && url !== failed) this.img.src = url;
    else this.loaded('failed');
  }
  destroy() { this.unsubscribe?.(); }
}

// Videos upload to the person's PDS as blobs, like images. Documents can
// also hold an older video embedded by URL, which still plays.
class VideoView extends AtomView {
  declare private figure: HTMLElement;
  declare private player: HTMLVideoElement;
  declare private empty: HTMLElement;
  declare private overlay: HTMLElement;
  declare private shownKey: string;
  declare private unsubscribe: (() => void) | undefined;

  protected headerActions(actions: HTMLElement) {
    actions.append(button('Replace video', 'fa-solid fa-arrow-right-arrow-left', () => void this.replace()));
  }
  protected build() {
    this.figure = el('figure', 'doc-atom__figure');
    this.player = el('video');
    this.player.controls = true;
    this.player.preload = 'metadata';
    this.player.playsInline = true;
    this.overlay = el('div', 'doc-atom__overlay');
    this.empty = el('div', 'doc-atom__empty');
    const pick = el('button', 'auth-signout', 'Choose a video');
    pick.type = 'button';
    pick.addEventListener('click', () => void this.replace());
    this.empty.append(icon('fa-solid fa-film'), el('span', undefined, 'Drop or choose a video (up to 100 MB)'), pick);
    this.figure.append(this.player, this.overlay);
    this.body.append(this.figure, this.empty);
    this.addField({ attr: 'alt', label: 'Description', placeholder: 'Describe this video', wide: true });
    this.unsubscribe = this.ctx.uploads.onChange((entry) => {
      if (entry.id === this.node.attrs.uploadId) this.refresh();
    });
  }
  private async replace() {
    const file = await this.ctx.pickFile('video/*');
    const pos = this.getPos();
    if (file && pos !== undefined) this.ctx.startVideoUpload(file, pos);
  }
  protected refresh() {
    super.refresh();
    if (!this.player) return;
    const { blob, url, uploadId, width, height } = this.node.attrs;
    const upload = uploadId ? this.ctx.uploads.get(uploadId) : undefined;
    this.overlay.replaceChildren();
    this.overlay.hidden = true;
    delete this.overlay.dataset.tone;
    if (width && height) this.player.style.aspectRatio = `${width} / ${height}`;
    else this.player.style.removeProperty('aspect-ratio');
    const theirs = this.ctx.together && Boolean(uploadId) && !upload && !blob;
    const hasVideo = Boolean(blob || url || upload?.objectUrl || theirs);
    this.empty.hidden = hasVideo;
    this.figure.hidden = !hasVideo;
    if (upload) {
      this.show(`upload:${upload.id}`, async () => upload.objectUrl);
      if (upload.status === 'uploading') {
        this.overlay.hidden = false;
        this.overlay.append(icon('fa-solid fa-spinner fa-spin'), el('span', undefined, ' Uploading video…'));
        this.setStatus('Uploading…');
      } else if (upload.status === 'error') {
        this.overlay.hidden = false;
        this.overlay.dataset.tone = 'error';
        const retry = el('button', 'auth-signout', 'Retry');
        retry.type = 'button';
        retry.addEventListener('click', () => upload.retry());
        const remove = el('button', 'auth-signout', 'Remove');
        remove.type = 'button';
        remove.addEventListener('click', () => this.remove());
        this.overlay.append(el('span', undefined, upload.error || 'Upload failed.'), retry, remove);
        this.setStatus('Upload failed', 'error');
      } else {
        this.setStatus('');
      }
      return;
    }
    if (theirs) { showTheirUpload(this.overlay, 'a video', () => this.remove()); this.setStatus(''); return; }
    if (blob) {
      const cid = (blob as { ref?: { $link?: string } }).ref?.$link || JSON.stringify(blob);
      this.setStatus('');
      this.show(`blob:${cid}`, () => this.ctx.blobUrl(blob));
      return;
    }
    if (url) {
      this.setStatus('');
      this.show(`url:${url}`, async () => url);
      return;
    }
    this.setStatus('');
  }
  private show(key: string, load: () => Promise<string | undefined>) {
    if (this.shownKey === key) return;
    this.shownKey = key;
    void load().then((src) => {
      if (this.shownKey === key && src) this.player.src = src;
      else if (this.shownKey === key) this.setStatus('Video unavailable', 'error');
    });
  }
  destroy() { this.unsubscribe?.(); }
}

class EmbedView extends AtomView {
  declare private frame: HTMLIFrameElement;
  protected build() {
    this.frame = el('iframe', 'doc-atom__frame');
    this.frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-presentation');
    this.frame.referrerPolicy = 'no-referrer';
    this.frame.loading = 'lazy';
    this.body.append(this.frame);
    this.addField({ attr: 'url', label: 'Embed URL', placeholder: 'https://…', wide: true });
    this.addField({ attr: 'title', label: 'Title (optional)', placeholder: 'Embedded website' });
    this.addField({ attr: 'height', label: 'Height in px (optional)', placeholder: 'Default 16:9', kind: 'number' });
  }
  // A post's link typed here becomes that service's block, since the sites
  // themselves refuse to load in a frame.
  protected commit(attr: string, value: unknown) {
    const social = attr === 'url' ? socialEmbedFrom(String(value || '')) : undefined;
    if (social) this.setAttrs({ service: social.service, url: postUrl(social), title: '', height: null, width: null, ratioHeight: null });
    else super.commit(attr, value);
  }
  update(node: PMNode) { return !node.attrs.service && super.update(node); }
  protected refresh() {
    super.refresh();
    if (!this.frame) return;
    const url = String(this.node.attrs.url || '');
    const safe = /^https:\/\//i.test(url);
    this.frame.hidden = !safe;
    if (safe && this.frame.getAttribute('src') !== url) this.frame.src = url;
    const height = this.node.attrs.height;
    this.frame.style.height = height ? `${height}px` : '';
    this.frame.style.aspectRatio = height ? '' : '16 / 9';
  }
}

// A post from X, Facebook, YouTube or Mastodon.
class SocialView extends AtomView {
  declare private shownKey: string;
  private get info() { return SERVICES[this.node.attrs.service as keyof typeof SERVICES]; }
  protected heading(): [string, string] { return [this.info.icon, this.info.label]; }
  protected build() {
    this.addField({ attr: 'url', label: `${this.info.label} link`, placeholder: this.info.placeholder, wide: true });
    // Facebook doesn't say how tall a post is, so its height can be set.
    if (this.node.attrs.service === 'facebook') this.addField({ attr: 'height', label: 'Height in px (optional)', placeholder: 'Default', kind: 'number' });
  }
  protected commit(attr: string, value: unknown) {
    if (attr !== 'url') { super.commit(attr, value); return; }
    const input = String(value || '');
    const social = socialEmbedFrom(input, this.node.attrs.service);
    const url = social ? postUrl(social) : input;
    if (url === this.node.attrs.url) { this.refresh(); return; }
    this.setAttrs({ url, ...(social ? { service: social.service } : {}) });
    if (social?.service !== 'mastodon') return;
    this.setStatus('Checking the post…');
    void this.ctx.mastodonPostExists(url).then((found) => {
      if (this.node.attrs.url === url) this.setStatus(found ? '' : 'No public Mastodon post was found at that link.', found ? 'info' : 'error');
    });
  }
  // The label and fields belong to one service; another gets a new view.
  update(node: PMNode) { return node.attrs.service === this.node.attrs.service && super.update(node); }
  protected refresh() {
    super.refresh();
    const { url, service, height } = this.node.attrs;
    const key = `${url} ${height || ''}`;
    if (key === this.shownKey) return;
    this.shownKey = key;
    const social = url ? socialEmbedFrom(String(url), service) : undefined;
    this.setStatus(url && !social ? this.info.hint : '', 'error');
    this.body.replaceChildren();
    if (!social) return;
    const card = socialCard(social, height);
    this.body.append(card);
    // Wait until the block is on the page, so the post can fit its width.
    queueMicrotask(() => { if (this.shownKey === key) hydrateSocialEmbed(card); });
  }
}

class LinkCardView extends AtomView {
  declare private card: HTMLElement;
  protected build() {
    this.card = el('div', 'doc-atom__card');
    this.body.append(this.card);
    this.addField({ attr: 'url', label: 'Link URL', placeholder: 'https://…', wide: true });
    this.addField({ attr: 'title', label: 'Title (optional)', placeholder: 'Title' });
    this.addField({ attr: 'description', label: 'Description (optional)', placeholder: 'Description' });
  }
  protected refresh() {
    super.refresh();
    if (!this.card) return;
    const { url, title, description } = this.node.attrs;
    this.card.replaceChildren();
    this.card.hidden = !url;
    this.card.append(el('strong', undefined, String(title || url || '')));
    if (description) this.card.append(el('span', undefined, String(description)));
    if (url) this.card.append(el('span', 'doc-atom__card-url', String(url)));
  }
}

class ButtonView extends AtomView {
  declare private preview: HTMLElement;
  protected build() {
    this.preview = el('span', 'doc-atom__button-preview');
    this.body.append(this.preview);
    this.addField({ attr: 'label', label: 'Button text', placeholder: 'Read more' });
    this.addField({ attr: 'url', label: 'Link URL', placeholder: 'https://…' });
  }
  protected refresh() {
    super.refresh();
    if (this.preview) this.preview.textContent = String(this.node.attrs.label || 'Button');
  }
}

class BskyPostView extends AtomView {
  declare private shownUri: string | undefined;
  protected build() {
    this.addField({ attr: 'url', label: 'Bluesky post link', placeholder: 'https://bsky.app/profile/…/post/…', wide: true });
  }
  protected commit(attr: string, value: unknown) {
    if (attr !== 'url') { super.commit(attr, value); return; }
    const input = String(value || '');
    if (input === this.node.attrs.url) return;
    if (!input) { this.setAttrs({ url: '', uri: '', cid: '' }); return; }
    this.setStatus('Looking up the post…');
    this.ctx.resolveBskyPostRef(input)
      .then((ref) => { this.setAttrs({ url: input, uri: ref.uri, cid: ref.cid }); this.setStatus('Linked'); })
      .catch((error) => {
        this.setAttrs({ url: input, uri: '', cid: '' });
        this.setStatus(error instanceof Error ? error.message : 'Could not find that post.', 'error');
      });
  }
  protected refresh() {
    super.refresh();
    const uri = this.node.attrs.cid ? String(this.node.attrs.uri || '') : '';
    if (uri) this.setStatus('Linked');
    if (uri === (this.shownUri ?? '')) return;
    this.shownUri = uri;
    const frame = uri ? bskyFrame(uri) : undefined;
    this.body.replaceChildren(...(frame ? [frame] : []));
  }
}

class MathView extends AtomView {
  declare private preview: HTMLElement;
  protected build() {
    this.preview = el('div', 'doc-atom__math');
    this.body.append(this.preview);
    this.addField({ attr: 'tex', label: 'TeX expression', placeholder: 'e = mc^2', wide: true });
  }
  protected refresh() {
    super.refresh();
    if (this.preview) this.preview.textContent = String(this.node.attrs.tex || '');
  }
}

class UnsupportedView extends AtomView {
  protected build() {
    const type = String((this.node.attrs.block as { $type?: string } | null)?.$type || 'unknown');
    this.body.append(el('p', 'doc-atom__note', `${type.replace('pub.leaflet.blocks.', '')} — this block is kept as-is when you save and publish.`));
  }
}

export const nodeViews = (ctx: EditorContext): Record<string, NodeViewConstructor> => {
  const make = (View: typeof AtomView): NodeViewConstructor => (node, view, getPos) => new View(node, view, getPos as () => number | undefined, ctx);
  return {
    image: make(ImageView),
    video: make(VideoView),
    embed: (node, view, getPos) => make(isEmbedService(node.attrs.service) ? SocialView : EmbedView)(node, view, getPos, [], null as never),
    link_card: make(LinkCardView),
    button: make(ButtonView),
    bsky_post: make(BskyPostView),
    icon: (node) => iconNodeView(node),
    math: make(MathView),
    unsupported: make(UnsupportedView),
  };
};

// After inserting an atom from a menu, put the cursor in its first field.
export const focusAtomField = (view: EditorView, pos: number) => {
  const dom = view.nodeDOM(pos) as HTMLElement | null;
  dom?.querySelector<HTMLInputElement>('.doc-atom__fields input')?.focus();
};
