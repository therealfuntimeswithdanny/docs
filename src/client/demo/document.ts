import { DOMParser } from 'prosemirror-model';
import { leafletBlocksFromDoc } from '../editor/leaflet.ts';
import { schema } from '../editor/schema.ts';
import { DEMO_DID } from './store.ts';

// The document in the AT Docs demo, and how it was in an earlier version.

const math = (tex: string) => `<div data-pm-node="math" data-attrs="${JSON.stringify({ tex }).replace(/"/g, '&quot;')}"></div>`;

const page = (whole: boolean) => `
<h1 class="editor-title">Coast cleanup plan</h1>
<p>We're meeting at Pebble Cove on Saturday to clear the beach before the spring tides. <strong>Change anything here</strong>: it's a demo, so you can't break it.</p>
<h2>What to bring</h2>
<ul><li><p>Waterproof boots and warm layers</p></li><li><p>A refillable bottle, since there's a tap by the car park</p></li><li><p>Gloves, if you have your own</p></li></ul>
<h2>How the day runs</h2>
<table><tr><th>Time</th><th>What</th><th>Who</th></tr>
<tr><td>9:00</td><td>Meet at the hut and pick up bags</td><td>Priya</td></tr>
<tr><td>9:30</td><td>Clean from the car park to the point</td><td>Everyone</td></tr>
<tr><td>11:30</td><td>Sort it and weigh it</td><td>Sam and Ines</td></tr>
<tr><td>12:00</td><td>Soup</td><td>Theo</td></tr></table>
${whole ? `<h2>How much did we move?</h2>
<p>Last spring, 42 people filled 96 bags of about 4 kg each:</p>
${math('\\frac{96 \\times 4\\text{ kg}}{42} \\approx 9.1\\text{ kg each}')}
<blockquote><p>The best part was seeing the whole cove clear by lunch.</p></blockquote>
<h2>Things to try</h2>
<ol><li><p>Type / on an empty line to add a table, an image or an embed</p></li><li><p>Select some words to style them, or turn them into a link</p></li><li><p>Open the File menu to download this as Word, PDF or Markdown</p></li></ol>` : ''}`;

const leaflet = (html: string): Record<string, unknown> => {
  const container = document.createElement('div');
  container.innerHTML = html;
  const doc = DOMParser.fromSchema(schema).parse(container);
  return {
    $type: 'pub.leaflet.document', author: DEMO_DID, title: doc.firstChild?.textContent ?? '',
    pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: leafletBlocksFromDoc(doc) }],
  };
};

export const title = 'Coast cleanup plan';
export const contents = () => leaflet(page(true));
export const earlier = () => leaflet(page(false));
