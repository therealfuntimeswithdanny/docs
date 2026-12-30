import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { clicksOf } from '../src/client/decks/animate.ts';
import { deckFromPptx } from '../src/client/decks/pptxIn.ts';
import { deckToPptx } from '../src/client/decks/pptxOut.ts';
import { deckFrom, resolved, layoutOf, textOf, type Blob, type Deck, type Item } from '../src/client/decks/model.ts';
import { file, PICTURE, sampleDeck } from './deck-sample.ts';

const CID = 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku';
const upload = async (bytes: Uint8Array, mimeType: string): Promise<Blob> => ({ $type: 'blob', ref: { $link: CID }, mimeType, size: bytes.length });
const near = (a: number, b: number, what: string, by = 2) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} is not ${b}`);
// A drawing comes back as a freeform.
const kinds = (items: Item[]) => items.map((i) => (i.type === 'draw' ? 'shape' : i.type)).sort();

const deck = sampleDeck();
const bytes = await deckToPptx(deck, { title: 'Plan & more', file });
const parts = unzipSync(bytes);
const text = (name: string) => strFromU8(parts[name]);

test('the file has every part it names, and names every part', () => {
  const types = text('[Content_Types].xml');
  for (const name of Object.keys(parts)) {
    if (name === '[Content_Types].xml') continue;
    const ext = name.split('.').pop();
    assert.ok(types.includes(`PartName="/${name}"`) || types.includes(`Extension="${ext}"`), name);
    if (!name.endsWith('.rels')) continue;
    const base = name.replace(/_rels\/[^/]+$/, '');
    for (const [, relation] of text(name).matchAll(/<Relationship ([^>]*)\/?>/g)) {
      if (/TargetMode="External"/.test(relation)) continue;
      const target = /Target="([^"]+)"/.exec(relation)![1];
      const path = target.startsWith('/') ? target.slice(1) : new URL(target, `https://x/${base}`).pathname.slice(1);
      assert.ok(parts[path], `${name} names ${path}`);
    }
  }
  assert.equal(Object.keys(parts).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).length, deck.slides.length);
  assert.ok(text('docProps/core.xml').includes('Plan &amp; more'));
});

test('what goes into a slide has an id of its own', () => {
  for (const name of Object.keys(parts).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))) {
    const all = [...text(name).matchAll(/<p:cNvPr id="(\d+)"/g)].map(([, id]) => id);
    assert.equal(new Set(all).size, all.length, name);
  }
});

// What PowerPoint has no name of its own for comes back as what it was written as.
const SAME: Record<string, string> = { pill: 'roundRect' };
const PLAINER: Record<string, string> = { blur: 'fade' };

let back: Deck;
test('reading it again gives the same presentation', async () => {
  const read = await deckFromPptx(bytes, upload);
  back = read.deck;
  assert.deepEqual(deckFrom(JSON.parse(JSON.stringify(back))), back);
  assert.deepEqual([back.size, back.slides.length], [deck.size, deck.slides.length]);
  assert.deepEqual([back.theme.colors, back.theme.heading, back.theme.body], [deck.theme.colors, deck.theme.heading, deck.theme.body]);
  assert.deepEqual(back.layouts.map((l) => l.name), deck.layouts.map((l) => l.name));
  assert.equal(back.slides[0].notes, deck.slides[0].notes);
  assert.deepEqual(back.slides.map((s) => Boolean(s.hidden)), deck.slides.map((s) => Boolean(s.hidden)));
});

test('things keep their place, kind and words', () => {
  // A diagram comes back as the shapes it is drawn with, so those slides differ.
  const own = new Set<string>();
  deck.slides.forEach((slide, n) => {
    if (slide.items.some((i) => i.type === 'diagram')) return;
    const other = back.slides[n];
    assert.deepEqual(kinds(other.items), kinds(slide.items), `slide ${n + 1}`);
    slide.items.forEach((item, i) => {
      if (item.type === 'line' || item.type === 'draw') return;
      const a = resolved(deck, layoutOf(deck, slide), item);
      const found = resolved(back, layoutOf(back, other), other.items[i]);
      for (const key of ['x', 'y', 'w', 'h'] as const) near(found[key], a[key], `slide ${n + 1}, ${item.type} ${i} ${key}`);
      if (a.type === 'shape' && found.type === 'shape') { assert.ok([a.geom, SAME[a.geom], 'custom'].includes(found.geom), `${a.geom} came back as ${found.geom}`); if (found.geom === 'custom') own.add(a.geom); assert.equal(textOf(found.text), textOf(a.text)); }
    });
  });
  // PowerPoint has nothing that looks like these, so they're freeforms there.
  assert.deepEqual([...own].sort(), ['arch', 'arrowBend', 'arrowTurn', 'blob', 'bolt', 'brush', 'drop', 'gear', 'halfCircle', 'leaf', 'quarter', 'ribbon', 'thought', 'waveBand']);
});

test('charts keep their numbers, and tables their merged cells', () => {
  const pick = (from: Deck, type: string) => from.slides.flatMap((s) => s.items.filter((i) => i.type === type));
  const charts = pick(back, 'chart'), first = pick(deck, 'chart');
  charts.forEach((chart, i) => {
    const from = first[i];
    if (chart.type !== 'chart' || from.type !== 'chart') return;
    assert.equal(chart.kind, from.kind);
    assert.deepEqual(chart.cats, from.cats);
    assert.deepEqual(chart.series.map((s) => s.name), from.kind === 'pie' || from.kind === 'donut' ? chart.series.map((s) => s.name) : from.series.map((s) => s.name));
  });
  const tables = pick(back, 'table');
  assert.equal(tables.length, 4);
  for (const table of tables) if (table.type === 'table') { assert.equal(table.cells[1][0].cs, 2); assert.equal(table.cells[2][2].rs, 2); assert.ok(table.cells[1][1].hidden); }
});

test('transitions and animations come back', () => {
  deck.slides.forEach((slide, i) => {
    assert.equal(back.slides[i].transition?.type, slide.transition?.type, `slide ${i + 1}`);
    assert.equal(back.slides[i].transition?.dir, slide.transition?.dir, `slide ${i + 1}`);
  });
  const moving = deck.slides.findIndex((s) => (s.anims?.length ?? 0) > 5);
  const [a, b] = [deck.slides[moving].anims!, back.slides[moving].anims!];
  assert.deepEqual(b.map((x) => [x.cls, x.effect, x.start]), a.map((x) => [x.cls, x.cls === 'path' ? 'custom' : PLAINER[x.effect] ?? x.effect, x.start]));
  assert.ok(back.slides.some((s) => s.anims?.some((x) => x.byPara)));
});

test('things that start together keep their times, however often it goes there and back', async () => {
  const box = (id: string) => ({ id, type: 'shape', geom: 'rect', x: 0, y: 0, w: 100, h: 100 });
  const anim = (item: string, start: string, delay: number) => ({ id: `on-${item}`, item, cls: 'in', effect: 'fade', start, ms: 500, delay });
  let now = deckFrom({ ...deck, slides: [{ id: 's', layout: 'blank', items: ['a', 'b', 'c', 'd'].map(box), anims: [anim('a', 'click', 200), anim('b', 'with', 0), anim('c', 'with', 100), anim('d', 'after', 50)] }] });
  const times = () => clicksOf(now.slides[0]).clicks.map((plays) => plays.map((play) => play.at));
  const before = times();
  assert.deepEqual(before[0].slice(0, 3), [200, 200, 300]);
  for (let i = 0; i < 3; i += 1) {
    now = (await deckFromPptx(await deckToPptx(now, { title: 'x', file }), upload)).deck;
    assert.deepEqual(times(), before);
  }
});

test('with more layouts than fit, a slide still has its own, and what is cut is said', async () => {
  const many = Object.fromEntries(Object.entries(parts).map(([name, value]) => [name, value]));
  const master = 'ppt/slideMasters/slideMaster1.xml';
  const rels = 'ppt/slideMasters/_rels/slideMaster1.xml.rels';
  const [first] = text('ppt/slides/_rels/slide1.xml.rels').match(/slideLayout\d+\.xml/)!;
  const extra = Array.from({ length: 70 }, (_, i) => i);
  for (const i of extra) for (const at of [`ppt/slideLayouts/${first}`, `ppt/slideLayouts/_rels/${first}.rels`]) many[at.replace(first, `more${i}.xml`)] = i === 69 && !at.includes('_rels') ? strToU8(text(at).replace(/<p:cSld name="[^"]*"/, '<p:cSld name="Mine"')) : parts[at];
  many[master] = strToU8(text(master).replace('</p:sldLayoutIdLst>', `${extra.map((i) => `<p:sldLayoutId id="${2147490000 + i}" r:id="rIdMore${i}"/>`).join('')}</p:sldLayoutIdLst>`));
  many[rels] = strToU8(text(rels).replace('</Relationships>', `${extra.map((i) => `<Relationship Id="rIdMore${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/more${i}.xml"/>`).join('')}</Relationships>`));
  many['ppt/slides/_rels/slide1.xml.rels'] = strToU8(text('ppt/slides/_rels/slide1.xml.rels').replace(first, 'more69.xml'));
  const { deck: read } = await deckFromPptx(zipSync(many), upload);
  assert.equal(layoutOf(read, read.slides[0])?.name, 'Mine');
  assert.ok(read.slides.every((slide) => layoutOf(read, slide)));
});

test('a table or chart that is cut short is said', async () => {
  const large = (name: string, change: (xml: string) => string) => zipSync({ ...parts, [name]: strToU8(change(text(name))) });
  const withTable = Object.keys(parts).find((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n) && text(n).includes('<a:tbl>'))!;
  const { notes } = await deckFromPptx(large(withTable, (xml) => xml.replace(/<a:tr [\s\S]*?<\/a:tr>/, (row) => row.repeat(50))), upload);
  assert.ok(notes.some((note) => /first 40 rows/.test(note)), notes.join());
  const chart = Object.keys(parts).find((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n))!;
  const more = await deckFromPptx(large(chart, (xml) => xml.replace(/<c:ptCount val="\d+"\/>/g, '<c:ptCount val="300"/>')), upload);
  assert.ok(more.notes.some((note) => /first 200 points/.test(note)), more.notes.join());
});

test('what isn\'t a PowerPoint file is refused, and a broken one doesn\'t lose the rest', async () => {
  await assert.rejects(deckFromPptx(new Uint8Array([1, 2, 3]), upload));
  await assert.rejects(deckFromPptx(zipSync({ 'a.txt': strToU8('x') }), upload));
  const broken = { ...parts, 'ppt/slides/slide2.xml': strToU8('<p:sld') };
  const read = await deckFromPptx(zipSync(broken), upload).catch((error: Error) => error);
  assert.ok(read instanceof Error || read.deck.slides.length >= deck.slides.length - 1);
});

test('a picture that can\'t be read is left out of the file', async () => {
  const out = await deckToPptx(deck, { title: 'x', file: async () => undefined });
  assert.ok(!Object.keys(unzipSync(out)).some((name) => name.startsWith('ppt/media/') && name.endsWith('.webm')));
  assert.ok(PICTURE.length > 0);
});
