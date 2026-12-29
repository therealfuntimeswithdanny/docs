import { type Anim, type Cell, type ChartItem, type Color, type Deck, type DiagramItem, type Item, newSlide, para, type Para, type ShapeItem, type Slide, type TableItem, type TextBody, type Transition } from '../decks/model.ts';
import { themed } from '../decks/themes.ts';
import type { Starter } from './view.ts';

// The presentation templates that come with the app. Words in [square brackets]
// are there to be typed over, and the numbers in charts are examples. They must
// be stored as a deck is (see decks/model.ts), which the tests check.

type Words = string | Array<string | [string, number]>;
type SlideSpec = {
  layout: string;
  // What goes in the layout's places: 'title', 'subtitle', 'body', and 'body1', 'subtitle1' for its second ones.
  text?: Record<string, Words>;
  items?: Item[];
  notes?: string;
  transition?: Transition;
  anims?: Array<Omit<Anim, 'id'>>;
  // Leaves out the layout's empty places.
  bare?: boolean;
};

const parasOf = (words: Words): Para[] => (typeof words === 'string' ? [para(words)] : words.map((line) => (typeof line === 'string' ? para(line) : para(line[0], { level: line[1] }))));

// The picture for the website is made with these too (scripts/screenshots).
export function deck(theme: string, slides: SlideSpec[], footer?: Deck['footer']): Record<string, unknown> {
  const made: Deck = { size: { w: 1920, h: 1080 }, ...themed(theme), slides: [], ...(footer ? { footer } : {}) };
  made.slides = slides.map(({ layout, text = {}, items = [], notes, transition, anims, bare }, index): Slide => {
    const slide = newSlide(made, layout);
    const places = (slide.items as ShapeItem[]).map((item) => {
      const key = `${item.ph!.type}${item.ph!.i ?? ''}`;
      return { ...item, id: `s${index + 1}-${key}`, ...(text[key] ? { text: { paras: parasOf(text[key]) } } : {}) };
    }).filter((item) => !bare || text[`${item.ph!.type}${item.ph!.i ?? ''}`]);
    return {
      ...slide, id: `s${index + 1}`, items: [...places, ...items],
      ...(notes ? { notes } : {}), ...(transition ? { transition } : {}),
      ...(anims ? { anims: anims.map((anim, n) => ({ id: `s${index + 1}-a${n + 1}`, ...anim })) } : {}),
    };
  });
  return made as unknown as Record<string, unknown>;
}

// --- Pieces ---
type Style = NonNullable<TextBody['style']>;
export const box = (id: string, x: number, y: number, w: number, h: number, words: Words, style: Style, more: Partial<ShapeItem> = {}, valign: TextBody['valign'] = 'top'): ShapeItem => ({
  id, type: 'shape', geom: 'rect', x, y, w, h, text: { paras: parasOf(words), style, valign, inset: 12 }, ...more,
});
const card = (id: string, x: number, y: number, w: number, h: number, color: Color, more: Partial<ShapeItem> = {}): ShapeItem => ({ id, type: 'shape', geom: 'roundRect', adj: 60, x, y, w, h, fill: { type: 'solid', color }, ...more });
export const diagram = (id: string, kind: DiagramItem['kind'], nodes: Array<string | [string, number]>, [x, y, w, h]: number[], look: DiagramItem['look'] = 'solid', colors: DiagramItem['colors'] = 'many'): DiagramItem => ({
  id, type: 'diagram', kind, x, y, w, h, look, colors, nodes: nodes.map((node) => (typeof node === 'string' ? { t: node, level: 0 } : { t: node[0], level: node[1] })),
});
export const table = (id: string, [x, y]: number[], cols: number[], row: number, rows: string[][], look: TableItem['look'] = 'minimal'): TableItem => ({
  id, type: 'table', x, y, w: cols.reduce((sum, width) => sum + width, 0), h: row * rows.length, cols, rows: rows.map(() => row), look, header: true,
  cells: rows.map((cells) => cells.map((words): Cell => ({ text: { paras: [para(words)], style: { size: 30 }, valign: 'middle' } }))),
});
export const chart = (id: string, kind: ChartItem['kind'], [x, y, w, h]: number[], cats: string[], series: ChartItem['series'], more: Partial<ChartItem> = {}): ChartItem => ({ id, type: 'chart', kind, x, y, w, h, cats, series, ...(series.length > 1 ? { legend: true } : {}), ...more });

const FADE: Transition = { type: 'fade', ms: 500 };
export const come = (item: string, effect = 'fade', start: Anim['start'] = 'click', more: Partial<Anim> = {}): Omit<Anim, 'id'> => ({ item, cls: 'in', effect, start, ms: 500, ...more });

// --- Pitch ---
const pitch = deck('orbit-dark', [
  { layout: 'title', text: { title: '[Company name]', subtitle: '[What you do, in one short sentence]' }, notes: 'Say who you are and why you care about this. Half a minute is plenty.' },
  { layout: 'statement', text: { title: '[The problem, in the words of someone who has it]' }, transition: FADE, notes: 'Tell a short, true story about one person with this problem.' },
  {
    layout: 'three', text: { title: 'What we do about it' }, bare: true, transition: { type: 'push', dir: 'left', ms: 600 },
    items: ['a1', 'a2', 'a3'].flatMap((color, i): Item[] => [
      card(`c${i}`, 120 + i * 580, 300, 520, 560, 'bg2', { group: `g${i}` }),
      { id: `b${i}`, type: 'shape', geom: 'ellipse', x: 170 + i * 580, y: 350, w: 100, h: 100, fill: { type: 'solid', color }, group: `g${i}`, text: { paras: [para(String(i + 1), { align: 'center' })], style: { size: 48, b: true, color: 'bg' }, valign: 'middle', inset: 0 } },
      box(`h${i}`, 158 + i * 580, 490, 450, 90, `[Benefit ${['one', 'two', 'three'][i]}]`, { size: 44, b: true, font: '+heading' }, { group: `g${i}` }, 'middle'),
      box(`t${i}`, 158 + i * 580, 590, 450, 220, '[What it means for the person using it]', { size: 32, color: 'text2' }, { group: `g${i}` }),
    ]),
    anims: [0, 1, 2].flatMap((i) => ['c', 'b', 'h', 't'].map((part, n) => come(`${part}${i}`, 'float', n ? 'with' : 'click'))),
  },
  { layout: 'heading', text: { title: 'How it works' }, transition: FADE, items: [diagram('how', 'process', ['[First step]', '[Next step]', '[And then]', '[Result]'], [120, 380, 1680, 420])] },
  { layout: 'number', text: { title: '[00%]', body: '[The one number that shows how big this is, and where it comes from]' }, transition: { type: 'zoom', ms: 600 } },
  {
    layout: 'heading', text: { title: 'How it’s going' }, transition: FADE,
    items: [
      chart('grow', 'column', [120, 270, 1080, 660], ['Q1', 'Q2', 'Q3', 'Q4'], [{ name: 'Customers', values: ['120', '210', '380', '640'] }], { labels: true, title: 'Customers (example numbers)' }),
      box('said', 1280, 330, 520, 300, '“[Something a happy customer said]”', { size: 44, i: true }, {}, 'bottom'),
      box('who', 1280, 650, 520, 80, '[Their name and job]', { size: 30, color: 'text2' }),
    ],
    anims: [come('grow', 'wipe', 'click', { dir: 'up', ms: 900 })],
  },
  {
    layout: 'heading', text: { title: 'Who we are' }, transition: FADE,
    items: [0, 1, 2].flatMap((i): Item[] => [
      { id: `p${i}`, type: 'shape', geom: 'ellipse', x: 260 + i * 550, y: 310, w: 300, h: 300, fill: { type: 'solid', color: `a${i + 1}` }, text: { paras: [para('[Photo]', { align: 'center' })], style: { size: 32, color: 'bg' }, valign: 'middle' } },
      box(`n${i}`, 160 + i * 550, 640, 500, 80, '[Name]', { size: 44, b: true, align: 'center' }, {}, 'middle'),
      box(`r${i}`, 160 + i * 550, 720, 500, 130, '[What they do, and what they did before]', { size: 30, color: 'text2', align: 'center' }),
    ]),
  },
  { layout: 'two', text: { title: 'What we’re asking for', body: ['[How much, or what kind of help]', '[What it pays for]', '[How long it lasts]'], body1: ['[Your name]', '[Email address]', '[Website]'] }, transition: { type: 'push', dir: 'left', ms: 600 }, notes: 'End on the ask, then stop talking and take questions.' },
]);

// --- Lesson ---
const lesson = deck('fern', [
  { layout: 'title', text: { title: '[Lesson title]', subtitle: '[Subject and class]' } },
  { layout: 'content', text: { title: 'By the end, you can', body: ['[Explain the main idea in your own words]', '[Do the thing you practiced today]', '[Say when it’s useful]'] }, transition: FADE, anims: [come('s2-body', 'fade', 'click', { byPara: true })] },
  { layout: 'statement', text: { title: '[A question to start with, that everyone has an opinion about]' }, transition: { type: 'zoom', ms: 600 }, notes: 'Two minutes in pairs, then hear from three of them.' },
  {
    layout: 'heading', text: { title: 'New words' }, transition: FADE,
    items: [table('words', [120, 300], [460, 1220], 118, [['Word', 'What it means'], ['[Word]', '[A short meaning]'], ['[Word]', '[A short meaning]'], ['[Word]', '[A short meaning]'], ['[Word]', '[A short meaning]']], 'banded')],
  },
  { layout: 'picture', text: { title: '[The main idea]', body: ['[Explain it in one or two sentences]', '[Add a picture that shows it]'] }, transition: FADE },
  { layout: 'heading', text: { title: 'How to do it' }, transition: FADE, items: [diagram('cycle', 'cycle', ['[Look]', '[Guess]', '[Try]', '[Check]'], [410, 260, 1100, 700], 'soft')] },
  { layout: 'two', text: { title: 'Your turn', body: ['[What to do]', '[Who with]', '[How long you have]'], body1: ['If you get stuck:', ['[A hint]', 1], ['[Another hint]', 1], 'If you finish early:', ['[Something harder]', 1]] }, transition: { type: 'push', dir: 'left', ms: 600 } },
  {
    layout: 'heading', text: { title: 'Quick check' }, transition: FADE,
    items: [
      box('q', 120, 280, 1680, 150, '[A question about today’s lesson]', { size: 56 }, {}, 'middle'),
      ...['[An answer]', '[The right answer]', '[Another answer]'].map((words, i) => ({ ...card(`o${i}`, 120 + i * 580, 500, 520, 300, 'bg2'), text: { paras: [para(words, { align: 'center' })], style: { size: 44, b: true }, valign: 'middle' as const } })),
      { id: 'right', type: 'shape', geom: 'roundRect', adj: 60, x: 700, y: 500, w: 520, h: 300, line: { color: 'a1', w: 14 } },
    ],
    notes: 'The ring shows the right answer when you click. Drag it to the right one.',
    anims: [come('right', 'zoom'), { item: 'o1', cls: 'em', effect: 'pulse', start: 'with', ms: 700 }],
  },
  { layout: 'content', text: { title: 'What we learned', body: ['[The most important thing]', '[The next most important thing]', 'For next time: [homework]'] }, transition: FADE },
], { num: true, skipTitle: true });

// --- Project update ---
const glance: Array<[string, string, Color]> = [['On track', '[What’s going well]', 'a3'], ['[00]%', '[How much is done]', 'a1'], ['[Date]', '[The next big day]', 'a4']];
const update = deck('ledger', [
  { layout: 'title', text: { title: '[Project name]', subtitle: 'Update for [month]' } },
  {
    layout: 'heading', text: { title: 'At a glance' }, transition: FADE,
    items: [
      ...glance.flatMap(([big, small, color], i): Item[] => [
        card(`k${i}`, 120 + i * 580, 290, 520, 330, 'bg2'),
        { id: `e${i}`, type: 'shape', geom: 'rect', x: 120 + i * 580, y: 290, w: 520, h: 12, fill: { type: 'solid', color } },
        box(`v${i}`, 150 + i * 580, 340, 460, 130, big, { size: 80, b: true, font: '+heading' }, {}, 'middle'),
        box(`s${i}`, 150 + i * 580, 480, 460, 110, small, { size: 32, color: 'text2' }),
      ]),
      box('sum', 120, 680, 1680, 240, '[Two sentences: where the project is, and what you need from the people in the room]', { size: 44 }),
    ],
  },
  { layout: 'heading', text: { title: 'Where we are' }, transition: FADE, items: [diagram('line', 'timeline', ['[Month]: Start', '[Month]: First version', '[Month]: Testing', '[Month]: Launch'], [120, 300, 1680, 560])] },
  {
    layout: 'heading', text: { title: 'Planned and done' }, transition: FADE,
    items: [chart('done', 'line', [120, 270, 1680, 660], ['Week 1', 'Week 2', 'Week 3', 'Week 4', 'Week 5', 'Week 6'], [{ name: 'Planned', values: ['10', '22', '35', '50', '68', '85'] }, { name: 'Done', values: ['8', '19', '36', '48', '', ''] }], { title: 'Tasks finished (example numbers)' })],
  },
  {
    layout: 'heading', text: { title: 'Risks' }, transition: FADE,
    items: [table('risks', [120, 300], [640, 260, 780], 116, [['What could go wrong', 'How likely', 'What we’re doing about it'], ['[Risk]', 'High', '[Plan]'], ['[Risk]', 'Medium', '[Plan]'], ['[Risk]', 'Low', '[Plan]']], 'grid')],
  },
  { layout: 'compare', text: { title: 'Next', subtitle: 'Before the next update', body: ['[Task and who does it]', '[Task and who does it]', '[Task and who does it]'], subtitle1: 'Decisions we need', body1: ['[Decision, by when]', '[Decision, by when]'] }, transition: FADE },
], { num: true, text: '[Project name]', skipTitle: true });

// --- Portfolio ---
const portfolio = deck('kiln', [
  { layout: 'title', text: { title: '[Your name]', subtitle: '[What you make]' } },
  { layout: 'picture', text: { title: 'Hello', body: ['[Who you are and what you like to work on]', '[Where you are based]'] }, transition: { type: 'fade', ms: 800 } },
  { layout: 'section', text: { title: '[First project]', body: '[Year, and what you did on it]' }, transition: { type: 'wipe', dir: 'right', ms: 800 } },
  { layout: 'caption', text: { body: '[What this shows]' }, transition: { type: 'fade', ms: 800 } },
  { layout: 'picture', text: { title: '[What was hard]', body: ['[The problem you started with]', '[What you tried]', '[What changed in the end]'] }, transition: { type: 'fade', ms: 800 } },
  { layout: 'section', text: { title: '[Second project]', body: '[Year, and what you did on it]' }, transition: { type: 'wipe', dir: 'right', ms: 800 } },
  { layout: 'caption', text: { body: '[What this shows]' }, transition: { type: 'fade', ms: 800 } },
  { layout: 'quote', text: { title: '[Something kind a client or teammate said about working with you]', subtitle: '[Their name and job]' }, transition: { type: 'fade', ms: 800 } },
  { layout: 'title', text: { title: 'Let’s talk', subtitle: '[Email address or website]' }, transition: { type: 'fade', ms: 800 } },
]);

// --- Team meeting ---
const meeting = deck('confetti', [
  { layout: 'title', text: { title: 'Team meeting', subtitle: '[Date]' } },
  { layout: 'content', text: { title: 'Today', body: ['Good news', 'What we’re working on', '[A topic to talk about]', 'Who does what'] }, transition: FADE },
  { layout: 'statement', text: { title: '[Good news to start with]' }, transition: { type: 'iris', ms: 800 }, anims: [come('s3-title', 'bounce', 'after', { ms: 900 })] },
  { layout: 'three', text: { title: 'What we’re working on', body: ['Done', ['[Task]', 1], ['[Task]', 1]], body1: ['Now', ['[Task]', 1], ['[Task]', 1]], body2: ['Next', ['[Task]', 1], ['[Task]', 1]] }, transition: FADE },
  { layout: 'heading', text: { title: '[A topic to talk about]' }, transition: FADE, items: [diagram('sort', 'matrix', ['Do it now', 'Plan it', 'Ask someone', 'Leave it'], [360, 270, 1200, 680], 'soft')], notes: 'Write ideas on the slide with the pen while you present, or add them as text.' },
  {
    layout: 'heading', text: { title: 'Who does what' }, transition: FADE,
    items: [table('who', [120, 300], [900, 420, 360], 116, [['What', 'Who', 'By when'], ['[Task]', '[Name]', '[Date]'], ['[Task]', '[Name]', '[Date]'], ['[Task]', '[Name]', '[Date]']], 'banded')],
  },
  { layout: 'title', text: { title: 'Thank you', subtitle: 'Next meeting: [date]' }, transition: { type: 'iris', ms: 800 } },
]);

export const DECK_STARTERS: Starter[] = [
  { id: 'deck-pitch', title: 'Pitch', description: 'A problem, your answer to it, and what you’re asking for.', body: pitch },
  { id: 'deck-lesson', title: 'Lesson', description: 'Goals, new words, practice and a quick check whose answer appears when you click.', body: lesson },
  { id: 'deck-project-update', title: 'Project update', description: 'Where a project is, what could go wrong and what’s next.', body: update },
  { id: 'deck-portfolio', title: 'Portfolio', description: 'Your work, with room for big pictures.', body: portfolio },
  { id: 'deck-team-meeting', title: 'Team meeting', description: 'An agenda, a topic to sort out, and who does what.', body: meeting },
];
