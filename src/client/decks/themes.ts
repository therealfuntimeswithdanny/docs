import { type Align, type Deck, deckFrom, type Fill, type Item, type Layout, type Master, newSlide, openedDeck, para, type Placeholder, resizedDeck, type RunStyle, type ShapeItem, type Theme, type ThemeColor, type VAlign } from './model.ts';

// The looks a deck can start with, made for AT Deck: colors, two fonts, and
// what's drawn behind every slide. Each comes in a light and a dark version. All
// are laid out for a widescreen slide and stretched for other sizes.

const W = 1920;
const H = 1080;

type Colors = Omit<Record<ThemeColor, string>, 'link'> & { link?: string };
type Draw = (add: Add) => void;
type Add = (geom: string, x: number, y: number, w: number, h: number, fill: Fill | string, more?: Partial<ShapeItem>) => void;
export type ThemeInfo = {
  id: string; name: string; heading: string; body: string;
  light: Colors; dark: Colors;
  // Behind every slide, and behind the title and section slides instead.
  back?: Draw; cover?: Draw;
  coverFill?: Fill;
  // How wide the words on a cover can be before they meet the art.
  room?: number;
  title?: { align?: Align; weight?: boolean; size?: number; color?: ThemeColor };
};

const solid = (color: string, alpha?: number): Fill => ({ type: 'solid', color, ...(alpha === undefined ? {} : { alpha }) });

export const THEMES: ThemeInfo[] = [
  {
    id: 'daylight', name: 'Daylight', heading: 'Merriweather Sans', body: 'Lato',
    light: { bg: '#ffffff', text: '#1d2433', bg2: '#eef1f6', text2: '#5a6478', a1: '#235ac3', a2: '#d84915', a3: '#079aa2', a4: '#c38516', a5: '#7c4fca', a6: '#3b8351' },
    dark: { bg: '#161a22', text: '#f1f3f8', bg2: '#242a36', text2: '#a9b2c4', a1: '#7a9aef', a2: '#e47f50', a3: '#31b4a5', a4: '#bc9a24', a5: '#a88ae9', a6: '#69b077' },
  },
  {
    id: 'inkwell', name: 'Inkwell', heading: 'Fraunces', body: 'Source Sans 3',
    light: { bg: '#fbf8f2', text: '#1b1a17', bg2: '#efe8da', text2: '#625c50', a1: '#006439', a2: '#c7635b', a3: '#436926', a4: '#b3872e', a5: '#604585', a6: '#9b5530' },
    dark: { bg: '#181d1b', text: '#f5efe2', bg2: '#26302c', text2: '#b9b4a6', a1: '#3eb3a3', a2: '#de8267', a3: '#3ab3a7', a4: '#bc9942', a5: '#b18ad0', a6: '#d2895b' },
    back: (add) => { add('rect', 0, 0, 24, H, 'a1'); },
    cover: (add) => { add('rect', 0, 0, 640, H, 'a1'); add('ellipse', 430, 330, 420, 420, 'a4'); },
    title: { weight: false },
  },
  {
    id: 'harbor', name: 'Harbor', room: 1500, heading: 'Sora', body: 'Inter',
    light: { bg: '#f6fafc', text: '#0d2436', bg2: '#dfecf3', text2: '#4a6577', a1: '#096f9c', a2: '#df673a', a3: '#04998c', a4: '#bc8505', a5: '#4f5bd5', a6: '#179dac' },
    dark: { bg: '#0b1d2b', text: '#e9f4fa', bg2: '#15334a', text2: '#9dbacb', a1: '#39acd8', a2: '#e38054', a3: '#11b6a8', a4: '#c9933f', a5: '#8595e6', a6: '#ce7d96' },
    back: (add) => { add('waveBand', 0, 985, W, 95, solid('a1', 18)); },
    cover: (add) => { add('waveBand', 0, 700, W, 380, solid('a3', 35)); add('waveBand', 0, 800, W, 280, 'a1'); },
  },
  {
    id: 'ember', name: 'Ember', room: 980, heading: 'Bricolage Grotesque', body: 'Karla',
    light: { bg: '#fffaf5', text: '#2a130c', bg2: '#ffe6d3', text2: '#7a5444', a1: '#c63213', a2: '#d57a0e', a3: '#882d48', a4: '#b38900', a5: '#00759f', a6: '#944f25' },
    dark: { bg: '#23100b', text: '#fff1e6', bg2: '#411d13', text2: '#dcb29e', a1: '#e67978', a2: '#c39600', a3: '#dc7b9f', a4: '#c69438', a5: '#44acd1', a6: '#cb8a53' },
    back: (add) => { add('ellipse', 1700, -190, 420, 420, solid('a2', 30)); },
    cover: (add) => { add('ellipse', 1150, -260, 1250, 1250, { type: 'gradient', from: 'a2', to: 'a1', angle: 45 }); },
  },
  {
    id: 'fern', name: 'Fern', room: 900, heading: 'Bitter', body: 'Nunito Sans',
    light: { bg: '#f8fbf4', text: '#1b2a1c', bg2: '#e2eed6', text2: '#56694f', a1: '#20774c', a2: '#ad4a13', a3: '#27987e', a4: '#a78921', a5: '#6c569a', a6: '#869748' },
    dark: { bg: '#121d14', text: '#eef6e8', bg2: '#21351f', text2: '#adc2a3', a1: '#4fb28e', a2: '#d58a57', a3: '#37b2a5', a4: '#c29717', a5: '#ae8cd4', a6: '#8daa5e' },
    back: (add) => { add('leaf', 1740, 890, 230, 230, solid('a1', 22)); add('leaf', 1620, 960, 170, 170, solid('a6', 30)); },
    cover: (add) => { add('leaf', 1230, 130, 860, 860, 'a1'); add('leaf', 1070, 560, 520, 520, 'a6'); },
  },
  {
    id: 'kiln', name: 'Kiln', room: 940, heading: 'DM Serif Display', body: 'DM Sans',
    light: { bg: '#f7efe6', text: '#33211a', bg2: '#ead6c3', text2: '#7b6153', a1: '#a2482f', a2: '#00628f', a3: '#ba7a40', a4: '#696e15', a5: '#884b7c', a6: '#7f4700' },
    dark: { bg: '#2a1b16', text: '#f9ece0', bg2: '#452d24', text2: '#d5b5a2', a1: '#d98169', a2: '#27b1bc', a3: '#c49627', a4: '#64873b', a5: '#d2809e', a6: '#7c9e56' },
    back: (add) => { add('arch', 1730, 830, 130, 250, solid('a1', 25)); },
    cover: (add) => { add('arch', 1120, 240, 620, 840, 'a1'); add('arch', 1270, 430, 320, 650, 'a3'); },
    title: { weight: false },
  },
  {
    id: 'ledger', name: 'Ledger', room: 1680, heading: 'IBM Plex Sans', body: 'IBM Plex Sans',
    light: { bg: '#ffffff', text: '#161616', bg2: '#f0f0ee', text2: '#5c5c58', a1: '#1663fe', a2: '#da1e26', a3: '#1d7c35', a4: '#b48600', a5: '#8c3ffe', a6: '#be3a2b' },
    dark: { bg: '#141414', text: '#f4f4f4', bg2: '#292929', text2: '#b0b0ac', a1: '#699ef3', a2: '#ee7173', a3: '#27af9d', a4: '#bf9802', a5: '#b083f2', a6: '#ec7077' },
    back: (add) => { add('rect', 120, 72, 1680, 4, 'text'); },
    cover: (add) => { add('rect', 120, 120, 1680, 10, 'text'); add('rect', 120, 940, 1680, 4, 'text'); add('rect', 120, 160, 180, 26, 'a1'); },
  },
  {
    id: 'orbit', name: 'Orbit', room: 800, heading: 'Space Grotesk', body: 'Work Sans',
    light: { bg: '#f7f6ff', text: '#17133a', bg2: '#e5e2fb', text2: '#5d5886', a1: '#4a37c8', a2: '#d62e7d', a3: '#008aa4', a4: '#b8781b', a5: '#6223ca', a6: '#466ff3' },
    dark: { bg: '#0f0c26', text: '#f2f0ff', bg2: '#221d4a', text2: '#b3add9', a1: '#998ef1', a2: '#e074a3', a3: '#30adcf', a4: '#c19818', a5: '#c982bd', a6: '#6b99f3' },
    back: (add) => { add('ring', 1600, -200, 460, 460, solid('a1', 22), { adj: 60 }); },
    cover: (add) => { add('ring', 960, -120, 1320, 1320, solid('a1', 45), { adj: 25 }); add('ring', 1160, 80, 920, 920, solid('a2', 60), { adj: 35 }); add('ellipse', 1420, 340, 400, 400, 'a1'); },
  },
  {
    id: 'marquee', name: 'Marquee', room: 1020, heading: 'Archivo Black', body: 'Archivo',
    light: { bg: '#fff6d6', text: '#141414', bg2: '#ffe58f', text2: '#54503f', a1: '#e73b46', a2: '#2771d3', a3: '#057d59', a4: '#cc790e', a5: '#6b3fb4', a6: '#a1532f', link: '#c22431' },
    dark: { bg: '#141414', text: '#fff6d6', bg2: '#2d2b22', text2: '#cfc9ad', a1: '#fb6470', a2: '#61a0f2', a3: '#51b38a', a4: '#ce9109', a5: '#ab87eb', a6: '#da8646' },
    back: (add) => { add('rect', 0, 1020, W, 60, { type: 'pattern', pattern: 'checks', color: 'text', back: 'bg' }); },
    cover: (add) => { add('burst', 1190, 160, 800, 800, 'a1'); add('rect', 0, 960, W, 120, { type: 'pattern', pattern: 'checks', color: 'text', back: 'bg' }); },
    title: { size: 96 },
  },
  {
    id: 'confetti', name: 'Confetti', room: 1080, heading: 'Baloo 2', body: 'Nunito',
    light: { bg: '#fffdfb', text: '#2b2140', bg2: '#f3ecff', text2: '#6b5f86', a1: '#763aee', a2: '#e93b76', a3: '#008c76', a4: '#c98301', a5: '#1f7dd5', a6: '#c3275c' },
    dark: { bg: '#1c1530', text: '#fdf8ff', bg2: '#33274f', text2: '#c0b3dc', a1: '#a88ae1', a2: '#e8748c', a3: '#1bb3b8', a4: '#cb9231', a5: '#52a7dc', a6: '#da7d9b' },
    back: (add) => {
      add('ellipse', 1790, 60, 60, 60, 'a4'); add('triangle', 1700, 110, 50, 50, 'a3', { rot: 24 }); add('roundRect', 1820, 170, 44, 44, 'a2', { rot: 18 });
      add('ellipse', 60, 960, 44, 44, 'a5'); add('roundRect', 130, 1000, 36, 36, 'a1', { rot: 40 });
    },
    cover: (add) => {
      const bits: Array<[string, number, number, number, string, number]> = [
        ['ellipse', 1420, 160, 170, 'a4', 0], ['triangle', 1660, 270, 150, 'a3', 24], ['roundRect', 1500, 460, 130, 'a2', 18], ['ellipse', 1740, 560, 110, 'a5', 0],
        ['plus', 1370, 660, 130, 'a1', 12], ['triangle', 1590, 780, 120, 'a4', 190], ['roundRect', 1250, 330, 70, 'a5', 35], ['ellipse', 1290, 880, 80, 'a2', 0], ['ellipse', 1780, 850, 60, 'a1', 0],
      ];
      for (const [geom, x, y, s, color, rot] of bits) add(geom, x, y, s, s, color, rot ? { rot } : {});
    },
  },
];

export const themeOf = (info: ThemeInfo, dark = false): Theme => {
  const colors = dark ? info.dark : info.light;
  return { id: `${info.id}${dark ? '-dark' : ''}`, name: dark ? `${info.name} dark` : info.name, colors: { ...colors, link: colors.link ?? colors.a1 }, heading: info.heading, body: info.body };
};
export const themeInfo = (id: string) => ({ info: THEMES.find((t) => t.id === id.replace(/-dark$/, '')) ?? THEMES[0], dark: id.endsWith('-dark') });

const drawn = (draw: Draw | undefined, prefix: string): Item[] => {
  const items: Item[] = [];
  draw?.((geom, x, y, w, h, fill, more = {}) => {
    items.push({ id: `${prefix}${items.length + 1}`, type: 'shape', geom, x, y, w, h, fill: typeof fill === 'string' ? solid(fill) : fill, locked: true, ...more });
  });
  return items;
};

type BoxText = { size?: number; align?: Align; valign?: VAlign; b?: boolean; color?: ThemeColor; font?: string; lh?: number };
const holder = (ph: Placeholder, x: number, y: number, w: number, h: number, { valign, align, ...rest }: BoxText = {}, sample = ''): ShapeItem => {
  const style = { ...rest, ...(align ? { align } : {}) };
  return {
    id: `ph-${ph.type}${ph.i ?? ''}`, type: 'shape', geom: 'rect', x, y, w, h, ph,
    text: { paras: [para(sample)], ...(Object.keys(style).length ? { style: style as RunStyle } : {}), ...(valign ? { valign } : {}) },
  };
};

const T: Placeholder = { type: 'title' };
const B = (i = 0): Placeholder => (i ? { type: 'body', i } : { type: 'body' });
const P = (i = 0): Placeholder => (i ? { type: 'picture', i } : { type: 'picture' });
const SUB: Placeholder = { type: 'subtitle' };

export function masterFor(info: ThemeInfo): Master {
  const { align, weight = true, color } = info.title ?? {};
  return {
    bg: solid('bg'),
    items: [
      ...drawn(info.back, 'm'),
      {
        ...holder(T, 120, 90, 1680, 150), text: { paras: [para()], valign: 'middle', inset: 12, fit: 'shrink', style: { font: '+heading', size: 80, b: weight, color: color ?? 'text', lh: 105, ...(align ? { align } : {}) } },
      },
      { ...holder(SUB, 120, 600, 1100, 150), text: { paras: [para()], valign: 'top', inset: 12, fit: 'shrink', style: { font: '+body', size: 48, color: 'text2', lh: 130 } } },
      { ...holder(B(), 120, 280, 1680, 680), text: { paras: [para()], valign: 'top', inset: 12, fit: 'shrink', style: { font: '+body', size: 44, color: 'text', lh: 130, after: 14, list: 'bullet' } } },
      { ...holder({ type: 'date' }, 120, 990, 400, 50), text: { paras: [para()], valign: 'middle', inset: 0, style: { font: '+body', size: 24, color: 'text2' } } },
      { ...holder({ type: 'footer' }, 560, 990, 800, 50), text: { paras: [para()], valign: 'middle', inset: 0, style: { font: '+body', size: 24, color: 'text2', align: 'center' } } },
      { ...holder({ type: 'num' }, 1500, 990, 300, 50), text: { paras: [para()], valign: 'middle', inset: 0, style: { font: '+body', size: 24, color: 'text2', align: 'right' } } },
    ],
  };
}

export function layoutsFor(info: ThemeInfo): Layout[] {
  const cover = drawn(info.cover, 'c');
  const wide = !info.cover;
  // Inkwell's cover is on the left, so its words go on the right.
  const right = info.id === 'inkwell';
  const [x, w] = wide ? [240, 1440] : right ? [920, 880] : [120, info.room ?? 1080];
  const align: Align | undefined = wide ? 'center' : undefined;
  const big = info.title?.size ?? 120;
  const covered = { ...(cover.length ? { hideMaster: true } : {}), ...(info.coverFill ? { bg: info.coverFill } : {}) };
  return [
    { id: 'title', name: 'Title slide', ...covered, items: [...cover, holder(T, x, 270, w, 330, { size: big, valign: 'bottom', align }), holder(SUB, x, 630, w, 150, { align })] },
    { id: 'section', name: 'Section', ...covered, items: [...cover, holder(T, x, 320, w, 260, { size: Math.min(big, 104), valign: 'middle', align }), holder(B(), x, 600, w, 120, { size: 36, align, color: 'text2' })] },
    { id: 'content', name: 'Title and text', items: [holder(T, 120, 90, 1680, 150), holder(B(), 120, 280, 1680, 680)] },
    { id: 'two', name: 'Two columns', items: [holder(T, 120, 90, 1680, 150), holder(B(), 120, 280, 810, 680, { size: 40 }), holder(B(1), 990, 280, 810, 680, { size: 40 })] },
    { id: 'compare', name: 'Comparison', items: [
      holder(T, 120, 90, 1680, 150),
      holder({ type: 'subtitle' }, 120, 270, 810, 80, { size: 40, b: true, color: 'a1', valign: 'bottom' }), holder(B(), 120, 370, 810, 590, { size: 36 }),
      holder({ type: 'subtitle', i: 1 }, 990, 270, 810, 80, { size: 40, b: true, color: 'a2', valign: 'bottom' }), holder(B(1), 990, 370, 810, 590, { size: 36 }),
    ] },
    { id: 'three', name: 'Three columns', items: [holder(T, 120, 90, 1680, 150), ...[0, 1, 2].map((i) => holder(B(i), 120 + i * 580, 280, 520, 680, { size: 36 }))] },
    { id: 'heading', name: 'Title only', items: [holder(T, 120, 90, 1680, 150)] },
    { id: 'picture', name: 'Picture and text', items: [holder(P(), 1000, 0, 920, H, { valign: 'middle', align: 'center', color: 'text2' }), holder(T, 120, 180, 780, 240, { valign: 'bottom', size: 72 }), holder(B(), 120, 450, 780, 460, { size: 38 })] },
    { id: 'caption', name: 'Picture with caption', items: [holder(P(), 120, 90, 1680, 760, { valign: 'middle', align: 'center', color: 'text2' }), holder(B(), 120, 870, 1680, 90, { size: 32, color: 'text2', valign: 'middle' })] },
    { id: 'statement', name: 'Big statement', items: [holder(T, 200, 260, 1520, 560, { size: 112, valign: 'middle', align: 'center' })] },
    { id: 'number', name: 'Big number', items: [holder(T, 120, 220, 1680, 420, { size: 320, valign: 'bottom', align: 'center', color: 'a1', lh: 90 }), holder(B(), 320, 670, 1280, 220, { size: 48, align: 'center', color: 'text2' })] },
    { id: 'quote', name: 'Quote', items: [
      { id: 'qm', type: 'shape', geom: 'rect', x: 120, y: 280, w: 14, h: 460, fill: solid('a2'), locked: true },
      holder(T, 200, 260, 1500, 420, { size: 84, valign: 'bottom', b: false }), holder(SUB, 200, 700, 1500, 90, { size: 40 }),
    ] },
    { id: 'blank', name: 'Blank', items: [] },
  ];
}

// Paragraphs that aren't lists in layouts where a bullet would look wrong.
const PLAIN_BODIES = new Set(['section', 'caption', 'number']);

export function themed(id: string, size = { w: W, h: H }): Pick<Deck, 'theme' | 'master' | 'layouts'> {
  const { info, dark } = themeInfo(id);
  const base: Deck = { size: { w: W, h: H }, theme: themeOf(info, dark), master: masterFor(info), layouts: layoutsFor(info), slides: [] };
  for (const layout of base.layouts) {
    if (!PLAIN_BODIES.has(layout.id)) continue;
    for (const item of layout.items) if (item.type === 'shape' && item.ph?.type === 'body') item.text!.style = { ...item.text!.style, list: 'none' };
  }
  const { theme, master, layouts } = size.w === W && size.h === H ? base : resizedDeck(base, size, false);
  return { theme, master, layouts };
}

// Another theme on a deck: its own layouts are replaced by the theme's, and any
// that someone made are kept.
export function withTheme(deck: Deck, id: string): Deck {
  const next = themed(id, deck.size);
  const known = new Set(next.layouts.map((l) => l.id));
  return { ...deck, ...next, layouts: [...next.layouts, ...deck.layouts.filter((l) => !known.has(l.id))] };
}

export function newDeck(themeId = 'daylight', size = { w: W, h: H }): Deck {
  const deck: Deck = { size, ...themed(themeId, size), slides: [] };
  return { ...deck, slides: [newSlide(deck, 'title')] };
}

// A stored presentation, with whatever it needs to be one: a slide, and layouts.
// Throws when what's stored can't be read.
export function wholeDeck(value: unknown): Deck {
  const raw = openedDeck(value);
  const found = deckFrom(raw);
  if (found.slides.length && found.layouts.length) return found;
  const fresh = newDeck(undefined, found.size);
  const deck = {
    ...found, ...(raw.theme ? {} : { theme: fresh.theme }), ...(found.layouts.length ? {} : { layouts: fresh.layouts }),
    // New layouts take how they look from a master that has places for text.
    ...(found.layouts.length || found.master.items.length ? {} : { master: { ...fresh.master, ...(raw.master ? { bg: found.master.bg } : {}) } }),
  };
  return deck.slides.length ? deck : { ...deck, slides: [newSlide(deck, 'title')] };
}
