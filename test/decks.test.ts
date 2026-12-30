import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deckAccessOutdated } from '../src/shared/access.ts';
import { deckDescription, deckPreviewImagePath, deckTitle, fetchSharedDeck, SHARED_DECK_ROUTE, sharedDeckPath, UNTITLED_DECK } from '../src/shared/deckShare.ts';
import { clicksOf, lengthOf, startsHidden } from '../src/client/decks/animate.ts';
import { aligned, broughtSlides, copiedSlide, grouped, mergedCells, ordered, splitCells, withColumn, withoutItems, withoutRows, withRow } from '../src/client/decks/arrange.ts';
import { comparePlaces, deckBlanks } from '../src/client/decks/blanks.ts';
import { numberIn, ticksFor } from '../src/client/decks/charts.ts';
import { diagramNodes, diagramParts, diagramToItems } from '../src/client/decks/diagrams.ts';
import { GEOMS, segmentsOf, shapePath, textBox } from '../src/client/decks/geom.ts';
import { createHistory } from '../src/client/decks/history.ts';
import { cleanLink, contrast, colorIn, deckBlobs, deckFonts, deckFrom, deckSearchText, DIAGRAM_KINDS, lineBetween, lineEnds, MAX_PARAS, MAX_TEXT, newSlide, overText, para, parentsOf, publicDeck, reconnected, reopens, resizedDeck, resolved, storedDeck, textOf, withLayout, youtubeId, type DiagramItem, type Item, type LineItem, type ShapeItem, type TableItem } from '../src/client/decks/model.ts';
import { layoutsFor, newDeck, themed, themeOf, THEMES, wholeDeck, withTheme } from '../src/client/decks/themes.ts';
import { matched } from '../src/client/decks/transitions.ts';
import { DECK_STARTERS } from '../src/client/templates/deckStarters.ts';
import { FORM_STARTERS } from '../src/client/templates/formStarters.ts';
import { SHEET_STARTERS } from '../src/client/templates/sheetStarters.ts';
import { sampleDeck } from './deck-sample.ts';

const DID = 'did:plc:abcdefghijklmnopqrstuvwx';
const shape = (id: string, x = 0, y = 0, more: Partial<ShapeItem> = {}): ShapeItem => ({ id, type: 'shape', geom: 'rect', x, y, w: 100, h: 50, ...more });
const ids = (...list: string[]) => new Set(list);
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));

// --- What's stored ---
test('a presentation is the same after it is saved and read, plain or packed', () => {
  const deck = sampleDeck();
  assert.deepEqual(deckFrom(plain(deck)), deck);
  const small = storedDeck(newDeck());
  assert.ok(Array.isArray(small.slides));
  const packed = storedDeck(deck, 1000);
  assert.deepEqual(Object.keys(packed).sort(), ['files', 'packed']);
  assert.ok(JSON.stringify(packed).length < JSON.stringify(deck).length / 3);
  // The files are named beside it, or an account would drop them.
  assert.deepEqual((packed.files as Array<{ ref: { $link: string } }>).map((f) => f.ref.$link).sort(), [...deckBlobs(deck).keys()].sort());
  assert.deepEqual(deckFrom(plain(packed)), deck);
});

test('anything can be read as a presentation', () => {
  for (const value of [undefined, null, 7, 'x', [], {}, { packed: '%%%' }, { packed: 'AAAA' }, { slides: 'no' }, { slides: [null, 3, { items: [null, { type: 'odd' }, { type: 'shape' }, { type: 'table', cells: 5 }, { type: 'line' }, { type: 'chart' }] }] }]) {
    const deck = deckFrom(value);
    assert.deepEqual(deckFrom(plain(deck)), deck);
  }
});

test('a stored presentation that can\'t be read is never taken for an empty one', () => {
  const { packed } = storedDeck(sampleDeck(), 1000) as { packed: string };
  for (const bad of ['%%%', 'AAAA', packed.slice(0, 2000)]) assert.throws(() => wholeDeck({ packed: bad }), /damaged/, bad.slice(0, 10));
  assert.equal(wholeDeck({ packed }).slides.length, sampleDeck().slides.length);
  assert.equal(wholeDeck(undefined).slides.length, 1);
});

test('one without slides or layouts keeps everything else', () => {
  const deck = { ...resizedDeck(withTheme(newDeck(), 'harbor'), { w: 1440, h: 1080 }), footer: { text: 'Ours' }, loop: true };
  const slideless = wholeDeck(plain({ ...deck, slides: [] }));
  assert.equal(slideless.slides.length, 1);
  assert.deepEqual({ ...slideless, slides: [] }, { ...deck, slides: [] });
  const bare = wholeDeck(plain({ ...deck, layouts: [] }));
  assert.ok(bare.layouts.length);
  assert.deepEqual([bare.theme, bare.size, bare.master, bare.footer, bare.slides], [deck.theme, deck.size, deck.master, deck.footer, deck.slides]);
});

test('what would be cut from a text is known beforehand', () => {
  const lost = (paras: ReturnType<typeof para>[]) => textOf({ paras }).length - textOf((deckFrom({ slides: [{ items: [shape('a', 0, 0, { text: { paras } })] }] }).slides[0].items[0] as ShapeItem).text).length;
  for (const [paras, fits] of [[[para('x'.repeat(MAX_TEXT))], true], [[para('x'.repeat(MAX_TEXT)), para('y')], false], [Array.from({ length: MAX_PARAS }, () => para('a')), true], [Array.from({ length: MAX_PARAS + 1 }, () => para('a')), false], [[{ runs: Array.from({ length: MAX_PARAS + 1 }, (_, i) => ({ t: 'a', size: 20 + (i % 2) })) }], false]] as Array<[ReturnType<typeof para>[], boolean]>) {
    assert.equal(overText(paras) === 0, fits);
    assert.equal(lost(paras) === 0, fits);
  }
});

test('one too large to be read again is known before it is saved', () => {
  const deck = newDeck();
  assert.ok(reopens(deck));
  const slide = { ...deck.slides[0], notes: 'x'.repeat(2000) };
  const large = { ...deck, slides: Array.from({ length: 20 }, (_, i) => ({ ...slide, id: `s${i}` })) };
  assert.ok(!reopens(large, 40_000));
  assert.ok(reopens(large, 80_000));
});

test('slides from another presentation link to each other, not to where they came from', () => {
  const deck = newDeck();
  const link = '#slide:one';
  const from = [{ id: 'one', layout: 'blank', items: [shape('a')] }, { id: 'two', layout: 'blank', items: [shape('b', 0, 0, { link, text: { paras: [{ runs: [{ t: 'Back', link }, { t: 'Out', link: 'https://example.com/' }, { t: 'Gone', link: '#slide:three' }] }] } })] }];
  const [one, two] = broughtSlides(deckFrom(plain({ ...deck, slides: from })).slides);
  const item = two.items[0] as ShapeItem;
  assert.notEqual(one.id, 'one');
  assert.equal(item.link, `#slide:${one.id}`);
  assert.deepEqual(item.text!.paras[0].runs.map((run) => run.link), [`#slide:${one.id}`, 'https://example.com/', '#slide:three']);
});

test('links and videos only go to safe places', () => {
  assert.equal(cleanLink('https://example.com/a'), 'https://example.com/a');
  assert.equal(cleanLink('mailto:a@example.com'), 'mailto:a@example.com');
  assert.equal(cleanLink('#next'), '#next');
  for (const bad of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 4]) assert.equal(cleanLink(bad), undefined, String(bad));
  for (const url of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3', 'https://youtu.be/dQw4w9WgXcQ', 'https://www.youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ']) assert.equal(youtubeId(url), 'dQw4w9WgXcQ', url);
  assert.equal(youtubeId('https://example.com/watch?v=dQw4w9WgXcQ'), undefined);
});

test('a public copy leaves out notes, hidden slides and where charts came from', () => {
  const deck = sampleDeck();
  const chart = deck.slides.flatMap((s) => s.items).find((i) => i.type === 'chart')!;
  Object.assign(chart, { sheet: { rkey: '3lsheet', tab: 't1', range: 'A1:B3', title: 'Budget', at: '' } });
  const open = publicDeck(deckFrom(plain(deck)));
  assert.ok(!JSON.stringify(open).includes('3lsheet'));
  assert.ok(open.slides.every((s) => !('notes' in s) && !s.hidden));
  assert.equal(open.slides.length, deck.slides.filter((s) => !s.hidden).length);
  assert.equal(publicDeck(deck, { notes: true }).slides[0].notes, 'Say hello\nThen begin');
  // Nor in what's behind the slides.
  const behind = publicDeck({ ...deck, master: { ...deck.master, items: [chart] }, layouts: deck.layouts.map((l) => ({ ...l, items: [chart] })) });
  assert.ok(!JSON.stringify(behind).includes('3lsheet'));
});

// --- Themes, layouts and placeholders ---
test('every theme is readable, in both its lights', () => {
  assert.equal(new Set(THEMES.map((t) => t.id)).size, THEMES.length);
  for (const info of THEMES) for (const dark of [false, true]) {
    const theme = themeOf(info, dark);
    assert.ok(contrast(theme.colors.bg, theme.colors.text) >= 7, `${theme.id} text`);
    assert.ok(contrast(theme.colors.bg, theme.colors.link) >= 4.5, `${theme.id} link`);
    const deck = newDeck(theme.id);
    assert.deepEqual(deckFrom(plain(deck)), deck, theme.id);
    assert.equal(new Set(layoutsFor(info).map((l) => l.id)).size, deck.layouts.length);
  }
});

test('placeholders take what they don\'t say from the layout, and it from the master', () => {
  const deck = newDeck();
  const slide = newSlide(deck, 'content');
  const layout = deck.layouts.find((l) => l.id === 'content')!;
  const title = slide.items.find((i) => i.ph?.type === 'title')!;
  assert.ok(title.inherit);
  const parents = parentsOf(deck, layout, title);
  assert.ok(parents.length > 0);
  const shown = resolved(deck, layout, title);
  assert.deepEqual([shown.x, shown.y, shown.w, shown.h], [parents[0].x, parents[0].y, parents[0].w, parents[0].h]);
});

test('another layout keeps the words, and another theme keeps the slides', () => {
  const deck = newDeck();
  const slide = newSlide(deck, 'content');
  (slide.items.find((i) => i.ph?.type === 'body') as ShapeItem).text = { paras: [para('Keep me')] };
  const moved = withLayout(deck, slide, 'title');
  assert.ok(moved.items.some((i) => i.type === 'shape' && textOf(i.text) === 'Keep me'));
  const other = withTheme({ ...deck, slides: [slide] }, 'orbit-dark');
  assert.equal(other.theme.id, 'orbit-dark');
  assert.deepEqual(other.slides, [slide]);
  assert.equal(themed('orbit-dark').theme.name, other.theme.name);
});

test('changing the page size keeps everything on the page', () => {
  const deck = sampleDeck();
  const tall = resizedDeck(deck, { w: 1080, h: 1920 });
  assert.deepEqual(tall.size, { w: 1080, h: 1920 });
  assert.equal(tall.slides.length, deck.slides.length);
  for (const item of tall.slides[2].items) assert.ok(item.x >= -1 && item.x + item.w <= 1081, item.id);
});

// --- Shapes and lines ---
test('every shape draws a path inside its box, with room for words', () => {
  assert.equal(new Set(GEOMS.map((g) => g.id)).size, GEOMS.length);
  for (const { id } of GEOMS) {
    const item = shape('a', 0, 0, { geom: id, w: 300, h: 200 });
    const steps = segmentsOf(shapePath(item));
    assert.ok(steps.length > 1 && steps[0].c === 'M', id);
    assert.ok(steps.every((s) => s.p.every(Number.isFinite)), id);
    const box = textBox(item);
    assert.ok(box.w > 20 && box.h > 20, id);
  }
});

test('a joined line follows what it is joined to', () => {
  const line: LineItem = { id: 'l', type: 'line', kind: 'straight', x: 0, y: 0, w: 10, h: 10, line: { color: 'text', w: 4 }, from: { item: 'a', side: 1 }, to: { item: 'b', side: 3 } };
  const slide = { id: 's', layout: 'blank', items: [shape('a'), shape('b', 400, 300), line] };
  const after = reconnected(newDeck(), slide).items[2] as LineItem;
  assert.deepEqual(lineEnds(after), [[100, 25], [400, 325]]);
  // What it was joined to is gone: it stays where it is.
  const alone = reconnected(newDeck(), withoutItems({ ...slide, items: [slide.items[0], slide.items[1], after] }, ids('b')));
  assert.deepEqual(lineEnds(alone.items[1] as LineItem), [[100, 25], [400, 325]]);
  const back = { ...after, ...lineBetween([90, 80], [10, 20]) };
  assert.deepEqual(lineEnds(back), [[90, 80], [10, 20]]);
});

// --- Arranging ---
test('aligning, ordering and grouping', () => {
  const page = { w: 1920, h: 1080 };
  const items: Item[] = [shape('a', 10, 10), shape('b', 300, 200), shape('c', 600, 400)];
  assert.deepEqual(aligned(items, ids('a', 'c'), 'left', page).map((i) => i.x), [10, 300, 10]);
  assert.deepEqual(aligned(items, ids('b'), 'right', page).map((i) => i.x), [10, 1820, 600]);
  assert.deepEqual(ordered(items, ids('a'), 'front').map((i) => i.id), ['b', 'c', 'a']);
  assert.deepEqual(ordered(items, ids('c'), 'backward').map((i) => i.id), ['a', 'c', 'b']);
  const group = grouped(items, ids('a', 'b'));
  assert.ok(group[0].group && group[0].group === group[1].group && !group[2].group);
});

test('a copied slide has ids of its own, and its lines and animations keep theirs straight', () => {
  const slide = sampleDeck().slides.find((s) => s.items.some((i) => i.type === 'line' && i.from))!;
  const copy = copiedSlide({ ...slide, anims: [{ id: 'x', item: 'b1', cls: 'in', effect: 'fade', start: 'click', ms: 500 }] });
  const own = new Set(copy.items.map((i) => i.id));
  assert.ok(slide.items.every((i) => !own.has(i.id)));
  for (const item of copy.items) if (item.type === 'line' && item.from) assert.ok(own.has(item.from.item));
  assert.ok(own.has(copy.anims![0].item));
  assert.equal(withoutItems(copy, ids(copy.anims![0].item)).anims, undefined);
});

test('table rows, columns and merged cells', () => {
  const cell = (t: string) => ({ text: { paras: [para(t)] } });
  const table: TableItem = { id: 't', type: 'table', x: 0, y: 0, w: 300, h: 120, cols: [100, 100, 100], rows: [40, 40, 40], cells: [['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i']].map((r) => r.map(cell)) };
  const merged = mergedCells(table, { r: 0, c: 0, r2: 1, c2: 1 });
  assert.deepEqual([merged.cells[0][0].cs, merged.cells[0][0].rs], [2, 2]);
  assert.equal(textOf(merged.cells[0][0].text), 'a\nb\nd\ne');
  assert.deepEqual(merged.cells.flat().map((c) => Boolean(c.hidden)), [false, true, false, true, true, false, false, false, false]);
  // A row put inside it makes it taller, and one taken out shorter.
  const taller = withRow(merged, 1, 0);
  assert.deepEqual([taller.cells[0][0].rs, taller.rows.length, taller.h], [3, 4, 160]);
  assert.equal(withoutRows(taller, 1, 1)!.cells[0][0].rs, 2);
  assert.equal(withoutRows(table, 0, 2), undefined);
  assert.deepEqual([withColumn(table, 3, 2).cols.length, Math.round(withColumn(table, 3, 2).w)], [4, 300]);
  assert.ok(splitCells(merged, { r: 0, c: 0, r2: 1, c2: 1 }).cells.flat().every((c) => !c.hidden && !c.cs));
});

test('undo goes back through steps, and typing is one step', () => {
  const first = newDeck();
  const change = (n: number) => ({ ...first, slides: [{ ...first.slides[0], notes: String(n) }] });
  const history = createHistory(first, () => ({ slide: 's', items: [] }), () => {});
  history.set(change(1), 'typing'); history.set(change(2), 'typing'); history.set(change(3));
  history.undo(); assert.equal(history.deck.slides[0].notes, '2');
  history.undo(); assert.equal(history.deck, first);
  assert.equal(history.undo(), undefined);
  history.redo(); history.redo(); assert.equal(history.deck.slides[0].notes, '3');
  history.begin(); history.set(change(4)); history.set(change(5)); history.cancel();
  assert.equal(history.deck.slides[0].notes, '3');
});

// --- Charts and diagrams ---
test('chart numbers are read as people write them', () => {
  assert.deepEqual(['12', '1,200', '$52', '45%', '-3.5', '', 'soon'].map(numberIn), [12, 1200, 52, 45, -3.5, undefined, undefined]);
  const ticks = ticksFor(0, 61);
  assert.ok(ticks[0] === 0 && ticks[ticks.length - 1] >= 61 && ticks.length <= 9);
});

test('every diagram stays in its box and can become ordinary shapes', () => {
  const theme = newDeck().theme;
  let n = 0;
  for (const kind of DIAGRAM_KINDS) for (const count of [1, 3, 9]) {
    const nodes = Array.from({ length: count }, (_, i) => diagramNodes(kind)[i] ?? { t: `Point ${i}`, level: 0 });
    const item: DiagramItem = { id: 'd', type: 'diagram', kind, nodes, x: 100, y: 100, w: 900, h: 500 };
    const parts = diagramParts(item, theme);
    assert.ok(parts.length >= 1, `${kind} ${count}`);
    for (const part of parts) {
      assert.ok([part.x, part.y, part.w, part.h].every(Number.isFinite), `${kind} ${count}`);
      assert.ok(part.x > -2 && part.y > -2 && part.x + part.w < 902 && part.y + part.h < 502, `${kind} ${count}: ${JSON.stringify([part.x, part.y, part.w, part.h])}`);
    }
    const items = diagramToItems(item, theme, () => `n${n += 1}`);
    assert.deepEqual(deckFrom({ ...newDeck(), slides: [{ id: 's', layout: 'blank', items: plain(items) }] }).slides[0].items.length, items.length);
  }
});

// --- Playing ---
test('animations run by click, together, or one after another', () => {
  const at = (id: string, start: 'click' | 'with' | 'after', more = {}) => ({ id, item: id, cls: 'in' as const, effect: 'fade', start, ms: 500, ...more });
  const slide = { items: ['a', 'b', 'c', 'd'].map((id) => shape(id)), anims: [at('a', 'with'), at('b', 'click'), at('c', 'with', { delay: 200 }), at('d', 'after'), at('gone', 'click')] };
  const { auto, clicks } = clicksOf(slide);
  assert.deepEqual(auto.map((p) => [p.anim.item, p.at]), [['a', 0]]);
  assert.deepEqual(clicks.map((c) => c.map((p) => [p.anim.item, p.at])), [[['b', 0], ['c', 200], ['d', 700]]]);
  assert.equal(lengthOf(clicks[0]), 1200);
  assert.deepEqual(startsHidden(slide).map((h) => h.item), ['a', 'b', 'c', 'd']);
});

test('a list can come in point by point', () => {
  const slide = sampleDeck().slides.find((s) => s.anims?.[0].byPara)!;
  assert.deepEqual(clicksOf(slide).clicks.map((c) => c.map((p) => p.para)), [[0], [1], [2]]);
});

test('morph finds the same thing on the next slide', () => {
  const text = (t: string) => ({ paras: [para(t)] });
  const before: Item[] = [shape('a', 0, 0, { text: text('Hello') }), shape('b', 0, 0, { name: '!!box' }), shape('c', 0, 0, { geom: 'ellipse' }), shape('e')];
  const after: Item[] = [shape('x', 500, 0, { name: '!!box', geom: 'star5' }), shape('y', 500, 0, { text: text('Hello') }), shape('z', 9, 9, { geom: 'ellipse' }), shape('w', 0, 0, { text: text('New') })];
  assert.deepEqual(matched(before, after).map(([a, b]) => a.id + b.id), ['bx', 'ay', 'cz']);
});

// --- Templates ---
test('presentation starters are stored as they are written, and have blanks to fill in', () => {
  assert.deepEqual(DECK_STARTERS.map(({ id }) => id), ['deck-pitch', 'deck-lesson', 'deck-project-update', 'deck-portfolio', 'deck-team-meeting']);
  const others = new Set([...SHEET_STARTERS, ...FORM_STARTERS].map(({ id }) => id));
  for (const { id, body, description } of DECK_STARTERS) {
    const deck = deckFrom(body);
    assert.deepEqual(plain(deck), body, id);
    assert.ok(description.length <= 300 && !others.has(id) && !/^[a-z2-7]{13}$/.test(id));
    const places = deckBlanks(deck).map((b) => b.at);
    assert.ok(places.length > 5, id);
    for (let i = 1; i < places.length; i += 1) assert.ok(comparePlaces(places[i - 1], places[i]) < 0, id);
    for (const slide of deck.slides) for (const item of slide.items) if (item.type === 'shape') assert.ok(GEOMS.some((g) => g.id === item.geom), `${id}: ${item.geom}`);
    for (const slide of deck.slides) for (const item of slide.items) if (item.type === 'line') for (const end of [item.from, item.to]) if (end) assert.ok(slide.items.some((i) => i.id === end.item));
  }
});

// --- Sharing and search ---
test('a public link names its owner and record, and nothing else does', () => {
  assert.equal(sharedDeckPath(DID, '3lxyz'), `/app/decks/${DID}/3lxyz`);
  assert.ok(SHARED_DECK_ROUTE.test(sharedDeckPath(DID, '3lxyz')));
  assert.ok(!SHARED_DECK_ROUTE.test('/app/decks/3lxyz'));
  assert.equal(deckPreviewImagePath(DID, '3lxyz'), `/og/deck/${DID}/3lxyz.png`);
  assert.equal(deckTitle({ title: '  ' }), UNTITLED_DECK);
  const words = deckDescription(sampleDeck());
  // The title is shown above it already.
  assert.match(words, /^A test of everything · Words of every kind/);
  assert.ok(words.length <= 200);
  assert.ok(!words.includes('Say hello'));
});

test('a shared presentation is read from its owner\'s server', async () => {
  const asked: string[] = [];
  const answers = (record?: Record<string, unknown>) => (async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    if (url.includes('plc.directory')) return Response.json({ id: DID, alsoKnownAs: ['at://alice.example'], service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example' }] });
    return record ? Response.json({ uri: 'x', value: record }) : Response.json({ error: 'RecordNotFound' }, { status: 400 });
  }) as typeof fetch;
  const found = await fetchSharedDeck(DID, '3lxyz', answers({ title: 'Our plan', deck: storedDeck(newDeck()), updatedAt: '2026-12-20T10:00:00.000Z' }));
  assert.equal(found?.title, 'Our plan');
  assert.ok(asked.some((url) => url.startsWith('https://pds.example/') && url.includes('cc.coffeencode.drive.deckShare')));
  assert.equal(await fetchSharedDeck(DID, '3lnone', answers()), undefined);
});

test('search finds words on slides, in tables and in notes; fonts are listed once', () => {
  const words = deckSearchText(plain(sampleDeck()));
  for (const part of ['Our plan for the year', 'banded 22', 'Then begin']) assert.ok(words.includes(part), part);
  const deck = newDeck();
  assert.ok(deckFonts(deck).includes(deck.theme.heading));
  assert.equal(new Set(deckFonts(deck)).size, deckFonts(deck).length);
  assert.match(colorIn(deck.theme, 'a1'), /^#[0-9a-f]{6}$/);
});

test('a sign-in from before presentations is outdated only when that is sure', () => {
  const docs = 'cc.coffeencode.docs.share', deck = 'cc.coffeencode.drive.deckShare';
  assert.equal(deckAccessOutdated(`atproto repo?collection=${docs}&action=create`), true);
  assert.equal(deckAccessOutdated(`atproto repo?collection=${docs}&collection=${deck}&action=create`), false);
  assert.equal(deckAccessOutdated('atproto repo:*'), false);
  assert.equal(deckAccessOutdated(undefined), false);
});
