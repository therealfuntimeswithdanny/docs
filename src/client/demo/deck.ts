import { box, chart, come, deck, diagram, table } from '../templates/deckStarters.ts';
import { type Deck, type DrawItem, type LineItem, reconnected } from '../decks/model.ts';

// The presentation in the AT Deck demo, and in the website's pictures of AT Deck.
// Its numbers are made up.

const pen = (id: string, x: number, y: number, w: number, h: number, pts: string, color: string, width: number, marker = false): DrawItem => ({ id, type: 'draw', x, y, w, h, vw: w, vh: h, pts, line: { color, w: width }, ...(marker ? { marker: true } : {}) });
const arrow = (id: string, from: string, side: 0 | 1 | 2 | 3, to: string, end: 0 | 1 | 2 | 3): LineItem => ({ id, type: 'line', kind: 'curve', x: 0, y: 0, w: 10, h: 10, line: { color: 'text', w: 5 }, end: 'triangle', from: { item: from, side }, to: { item: to, side: end } });

const made = deck('harbor', [
  { layout: 'title', text: { title: 'Coast cleanup day', subtitle: 'Saturday at Pebble Cove' }, notes: 'Welcome everyone, and thank the council for the bins.', transition: { type: 'fade', ms: 600 } },
  {
    layout: 'heading', text: { title: 'What we picked up last year' }, notes: 'Bottles are down since the refill tap opened.\nAsk who was here last year.', transition: { type: 'push', dir: 'left', ms: 600 },
    items: [
      chart('found', 'column', [120, 280, 1080, 660], ['Bottles', 'Rope', 'Wrappers', 'Cans'], [{ name: 'Spring', values: ['140', '62', '118', '75'] }, { name: 'Autumn', values: ['96', '71', '84', '58'] }], { labels: true }),
      box('big', 1290, 320, 510, 190, '704', { size: 170, b: true, color: 'a1', font: '+heading' }, {}, 'bottom'),
      box('bigsub', 1290, 510, 510, 130, 'things that are not in the sea any more', { size: 38, color: 'text2' }),
      box('note', 1290, 700, 510, 180, 'Fewer bottles since the refill tap opened', { size: 38, b: true, color: 'text' }, { geom: 'roundRect', adj: 100, fill: { type: 'solid', color: 'bg2' } }, 'middle'),
    ],
    anims: [come('found', 'wipe', 'click', { dir: 'up' }), come('big', 'zoom', 'click'), come('bigsub', 'fade', 'with'), come('note', 'fly', 'after', { dir: 'right' })],
  },
  {
    layout: 'heading', text: { title: 'Where to meet' }, transition: { type: 'morph', ms: 900 },
    items: [
      pen('sand', 420, 560, 1300, 260, '0,200 150,120 340,170 560,60 760,120 980,20 1300,90', 'a4', 60, true),
      pen('coast', 380, 440, 1360, 330, '0,260 120,190 260,230 380,120 520,160 640,70 820,130 960,30 1140,90 1360,10', 'a1', 12),
      box('car', 300, 330, 330, 130, 'Car park', { size: 40, b: true, color: 'bg', align: 'center' }, { geom: 'roundRect', adj: 250, fill: { type: 'solid', color: 'a1' } }, 'middle'),
      box('hut', 860, 300, 330, 130, 'Meet here', { size: 40, b: true, color: 'bg', align: 'center' }, { geom: 'roundRect', adj: 250, fill: { type: 'solid', color: 'a2' } }, 'middle'),
      box('bins', 1370, 700, 330, 130, 'Bins', { size: 40, b: true, color: 'bg', align: 'center' }, { geom: 'roundRect', adj: 250, fill: { type: 'solid', color: 'a3' } }, 'middle'),
      arrow('one', 'car', 1, 'hut', 3), arrow('two', 'hut', 1, 'bins', 0),
      pen('ring', 820, 255, 420, 225, '60,190 10,110 60,40 210,8 360,40 410,110 350,190 200,216 90,190 50,150', '#d02f45', 9),
    ],
  },
  { layout: 'heading', text: { title: 'How the day runs' }, items: [diagram('day', 'process', ['Meet at 9:00', 'Pick up gloves', 'Clean to the point', 'Weigh it all', 'Soup'], [120, 380, 1680, 420])] },
  { layout: 'heading', text: { title: 'Who does what' }, items: [table('who', [120, 300], [700, 500, 480], 100, [['Job', 'Who', 'From'], ['Gloves and bags', 'Priya', '8:30'], ['Sorting', 'Sam and Jo', '10:00'], ['Weighing', 'Ines', '11:30'], ['Soup', 'Theo', '12:00']], 'banded')] },
  { layout: 'section', text: { title: 'See you there', body: 'Bring boots and a bottle for water' }, transition: { type: 'iris', ms: 700 } },
]) as unknown as Deck;
// The connectors find their places from what they join.
export const demoDeck = { ...made, slides: made.slides.map((slide) => reconnected(made, slide)) } as unknown as Record<string, unknown>;
