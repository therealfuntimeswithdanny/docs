import { documentToHtml, hydratePreviewImages } from '../editor/preview.ts';
import { hydrateEmbeds } from '../editor/socialEmbed.ts';
import { whenReady } from '../whenReady.ts';
import { STARTERS } from './starters.ts';
import { emptyThumb, type TemplateView } from './view.ts';

// How a document template looks: the page itself, and its top on a card.

// A page shows about this many blocks before the card cuts it off.
const THUMB_BLOCKS = 24;

export const documentView: TemplateView = {
  starters: STARTERS,

  // Embedded pages, posts and videos become plain boxes, so looking at the row
  // never contacts another site.
  thumb: ({ title, body }, url) => {
    const thumb = emptyThumb('document');
    const pages = Array.isArray(body.pages) ? body.pages as Array<{ blocks?: unknown[] }> : [];
    const blocks = Array.isArray(pages[0]?.blocks) ? pages[0].blocks.slice(0, THUMB_BLOCKS) : [];
    // A <template>'s content is inert: nothing in it loads until it's on the page.
    const holder = document.createElement('template');
    holder.innerHTML = `<span class="template-thumb__page draft-preview">${documentToHtml({ title, pages: [{ blocks }] })}</span>`;
    holder.content.querySelectorAll('iframe, video, .social-embed, .prose-bsky-embed').forEach((element) => {
      const box = document.createElement('span');
      box.className = 'template-thumb__box';
      element.replaceWith(box);
    });
    // The card is one link; links inside its picture would be links in a link.
    holder.content.querySelectorAll('a').forEach((link) => {
      const plain = document.createElement('span');
      plain.className = `${link.className} template-thumb__link`;
      plain.append(...link.childNodes);
      link.replaceWith(plain);
    });
    holder.content.querySelector('.draft-preview__empty')?.remove();
    thumb.append(holder.content);
    hydratePreviewImages(thumb, (cid) => url(cid, 'image'));
    return thumb;
  },

  show: async (container, { title, body }, url) => {
    container.innerHTML = documentToHtml({ ...body, title });
    // The link preview shows embeds as plain cards.
    if (!document.body.classList.contains('is-og')) hydrateEmbeds(container);
    hydratePreviewImages(container, (cid, element) => url(cid, element.tagName === 'IMG' ? 'image' : 'file'));
    await whenReady(container);
  },
};
