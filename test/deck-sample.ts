// A presentation with some of everything in it, for the tests of AT Deck.
import { diagramNodes } from '../src/client/decks/diagrams.ts';
import { GEOMS } from '../src/client/decks/geom.ts';
import { CHART_KINDS, deckFrom, DIAGRAM_KINDS, EFFECTS, newSlide, para, type Blob, type Deck } from '../src/client/decks/model.ts';
import { newDeck } from '../src/client/decks/themes.ts';

// It's put together from plain parts, and deckFrom checks the result.
export const PICTURE = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
const CIDS: Record<string, string> = { pic: 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku', vid: 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy' };
const blob = (name: string, mimeType: string): Blob => ({ $type: 'blob', ref: { $link: CIDS[name] }, mimeType, size: 10 });
export const file = async (one: Blob) => (one.ref.$link === CIDS.pic ? { bytes: PICTURE, ext: 'png', type: 'image/png' } : { bytes: new Uint8Array([1, 2, 3]), ext: 'webm', type: 'video/webm' });
const solid = (color: string) => ({ type: 'solid', color });

export function sampleDeck(theme = 'harbor'): Deck {
  let id = 0;
  const nid = () => `i${id += 1}`;
  const deck: any = newDeck(theme);
  const add = (layout: string, change: (s: any) => void) => { const s: any = newSlide(deck, layout); change(s); deck.slides.push(s); return s; };
  const fill = (s: any, type: string, paras: any[], i = 0) => { const it = s.items.find((x: any) => x.ph?.type === type && (x.ph.i ?? 0) === i); it.text = { paras }; };
  deck.slides = [];
  add('title', (s) => { fill(s, 'title', [para('Our plan for the year')]); fill(s, 'subtitle', [para('A test of everything')]); s.notes = 'Say hello\nThen begin'; s.transition = { type: 'fade', ms: 700 }; });
  add('content', (s) => { fill(s, 'title', [para('Words of every kind')]); fill(s, 'body', [{ runs: [{ t: 'Plain, ' }, { t: 'bold', b: true }, { t: ', ' }, { t: 'italic', i: true }, { t: ', ' }, { t: 'red', color: '#d02020' }, { t: ' and ' }, { t: 'a link', link: 'https://example.com/' }] }, para('Second level', { level: 1 }), para('Third level', { level: 2 }), para('Number one', { list: 'number' }), para('Number two', { list: 'number' }), para('No list', { list: 'none', align: 'right', size: 60 }), { runs: [{ t: 'H' }, { t: '2', pos: 'sub' }, { t: 'O and marked ' }, { t: 'words', hl: '#ffee55' }, { t: '\nafter a break' }] }]); s.transition = { type: 'push', dir: 'up', ms: 900, advance: 2000 }; });
  add('blank', (s) => { GEOMS.forEach((g: any, i: number) => s.items.push({ id: nid(), type: 'shape', geom: g.id, x: 40 + (i % 10) * 186, y: 30 + Math.floor(i / 10) * 150, w: 160, h: 120, fill: solid(`a${(i % 6) + 1}`), line: { color: 'text', w: 3 }, text: { paras: [para('Ab', { size: 26, align: 'center', color: '#ffffff' })], valign: 'middle' } })); });
  add('heading', (s) => {
    fill(s, 'title', [para('Lines and connectors')]);
    const box = (n: string, x: number, y: number, geom = 'rect') => s.items.push({ id: n, type: 'shape', geom, x, y, w: 200, h: 120, fill: { type: 'gradient', from: 'a1', to: 'a2', angle: 90 }, shadow: { x: 6, y: 8, blur: 20, color: '#000000', alpha: 40 } });
    box('b1', 150, 320); box('b2', 700, 600, 'ellipse'); box('b3', 1200, 320); box('b4', 1600, 760);
    s.items.push({ id: nid(), type: 'line', kind: 'elbow', x: 350, y: 380, w: 350, h: 280, line: { color: 'text', w: 5 }, end: 'triangle', from: { item: 'b1', side: 1 }, to: { item: 'b2', side: 3 } });
    s.items.push({ id: nid(), type: 'line', kind: 'elbow', x: 250, y: 440, w: 550, h: 160, line: { color: 'a3', w: 5 }, end: 'arrow', from: { item: 'b1', side: 2 }, to: { item: 'b2', side: 0 } });
    s.items.push({ id: nid(), type: 'line', kind: 'elbow', x: 900, y: 440, w: 400, h: 220, flipV: true, line: { color: 'a4', w: 5 }, end: 'arrow', from: { item: 'b2', side: 1 }, to: { item: 'b3', side: 2 } });
    s.items.push({ id: nid(), type: 'line', kind: 'curve', x: 1300, y: 440, w: 400, h: 320, line: { color: 'a5', w: 5, dash: 'dash' }, end: 'circle', start: 'diamond', from: { item: 'b3', side: 2 }, to: { item: 'b4', side: 0 } });
    s.items.push({ id: nid(), type: 'line', kind: 'straight', x: 300, y: 850, w: 500, h: 100, flipV: true, line: { color: 'a2', w: 8, dash: 'dot' }, end: 'triangle' });
    s.items.push({ id: nid(), type: 'draw', x: 900, y: 800, w: 500, h: 160, vw: 500, vh: 160, pts: '0,80 60,10 120,150 200,20 300,140 420,30 500,100', line: { color: 'a1', w: 10 } });
    s.items.push({ id: nid(), type: 'draw', x: 150, y: 330, w: 300, h: 60, vw: 300, vh: 60, pts: '0,30 100,20 200,40 300,30', line: { color: '#ffee00', w: 40 }, marker: true });
  });
  for (const kinds of [CHART_KINDS.slice(0, 4), CHART_KINDS.slice(4)]) add('blank', (s) => kinds.forEach((kind: string, i: number) => s.items.push({ id: nid(), type: 'chart', kind, title: `A ${kind} chart`, x: 60 + (i % 2) * 920, y: 40 + Math.floor(i / 2) * 520, w: 880, h: 480, cats: kind === 'scatter' ? ['1', '2', '5'] : ['Jan', 'Feb', 'Mar'], series: [{ name: 'Sold', values: ['20', '45', '$52'] }, { name: 'Made', values: ['30', '', '61'] }], legend: true, labels: i % 2 === 0, stacked: kind === 'bar' })));
  add('heading', (s) => { fill(s, 'title', [para('Tables')]); ['banded', 'grid', 'plain', 'minimal'].forEach((look, i) => s.items.push({ id: nid(), type: 'table', x: 120 + (i % 2) * 860, y: 290 + Math.floor(i / 2) * 340, w: 800, h: 264, cols: [200, 300, 300], rows: [66, 66, 66, 66], look, header: true, cells: [0, 1, 2, 3].map((r) => [0, 1, 2].map((c) => ({ text: { paras: [para(`${look} ${r}${c}`)] }, ...(r === 1 && c === 0 ? { cs: 2 } : {}), ...(r === 2 && c === 2 ? { rs: 2, fill: solid('a3') } : {}) }))) })); });
  for (let k = 0; k < DIAGRAM_KINDS.length; k += 4) add('blank', (s) => DIAGRAM_KINDS.slice(k, k + 4).forEach((kind: any, i: number) => s.items.push({ id: nid(), type: 'diagram', kind, nodes: diagramNodes(kind), colors: 'many', x: 60 + (i % 2) * 920, y: 40 + Math.floor(i / 2) * 520, w: 860, h: 470 })));
  add('picture', (s) => {
    fill(s, 'title', [para('Pictures')]); fill(s, 'body', [para('One in its place, others cropped, gray and in a circle')]);
    s.items = s.items.filter((i: any) => i.ph?.type !== 'picture');
    s.items.push({ id: nid(), type: 'image', blob: blob('pic', 'image/png'), ph: { type: 'picture' }, x: 1000, y: 0, w: 920, h: 1080, crop: { l: 234, r: 234, t: 0, b: 0 }, alt: 'A yellow oval' });
    s.items.push({ id: nid(), type: 'image', blob: blob('pic', 'image/png'), x: 120, y: 760, w: 260, h: 260, geom: 'ellipse', tint: 'gray', line: { color: 'a2', w: 8 } });
    s.items.push({ id: nid(), type: 'image', blob: blob('pic', 'image/png'), x: 420, y: 760, w: 300, h: 200, rot: 15, alpha: 50, bright: 20 });
    s.items.push({ id: nid(), type: 'media', kind: 'video', blob: blob('vid', 'video/webm'), x: 1100, y: 700, w: 480, h: 270, name: 'Clip' });
    s.items.push({ id: nid(), type: 'media', kind: 'youtube', video: 'dQw4w9WgXcQ', x: 1100, y: 300, w: 480, h: 270 });
  });
  add('blank', (s) => { // animations
    const all = Object.entries(EFFECTS).flatMap(([cls, list]: any) => list.map((effect: string) => ({ cls, effect })));
    all.forEach(({ cls, effect }: any, i: number) => { const n = nid(); s.items.push({ id: n, type: 'shape', geom: 'roundRect', x: 60 + (i % 7) * 260, y: 60 + Math.floor(i / 7) * 190, w: 220, h: 120, fill: solid('a1'), text: { paras: [para(`${cls} ${effect}`, { size: 24, color: 'bg', align: 'center' })], valign: 'middle' } }); (s.anims ??= []).push({ id: nid(), item: n, cls, effect, start: ['click', 'with', 'after'][i % 3], ms: 800, ...(cls === 'path' ? { path: '0,0 100,-50 200,0' } : {}), ...(i % 4 === 0 ? { delay: 200 } : {}), ...(['fly', 'wipe'].includes(effect) ? { dir: 'right' } : {}) }); });
    s.transition = { type: 'morph', ms: 1000 };
  });
  add('content', (s) => { fill(s, 'title', [para('Point by point')]); fill(s, 'body', [para('One'), para('Two'), para('Three')]); const b = s.items.find((i: any) => i.ph.type === 'body'); s.anims = [{ id: nid(), item: b.id, cls: 'in', effect: 'fade', start: 'click', ms: 500, byPara: true }]; s.hidden = true; s.transition = { type: 'cube', dir: 'right', ms: 1200 };
    for (const [n, x] of [[1, 1200], [2, 1500]]) s.items.push({ id: nid(), type: 'shape', geom: 'star5', x, y: 700, w: 200, h: 200, group: 'gg', fill: solid('a4'), link: n === 1 ? '#next' : `#slide:${deck.slides[0].id}`, name: `Star ${n}` }); });
  add('quote', (s) => { s.bg = { type: 'gradient', from: 'a1', to: 'a5', angle: 45 }; fill(s, 'title', [para('A quote that is long enough to need more than one line on the slide, so it wraps', { color: '#ffffff' })]); fill(s, 'subtitle', [para('Someone', { color: '#ffffff' })]); });
  deck.footer = { num: true, date: true, text: 'Confidential', skipTitle: true };
  return deckFrom(JSON.parse(JSON.stringify(deck)));
}
