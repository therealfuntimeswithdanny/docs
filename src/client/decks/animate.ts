import { strokePath, segmentsOf } from './geom.ts';
import { type Anim, type Item, pointsOf, type Slide } from './model.ts';

// What the things on a slide do: how each effect moves, and when each one runs.
// Effects use the separate `translate`, `rotate` and `scale` properties, so they
// add to a thing's own turning, and to each other.

export type Track = { frames: Keyframe[]; easing?: string; composite?: CompositeOperation };
type Room = { w: number; h: number; page: { w: number; h: number }; x: number; y: number };

const OUT = 'cubic-bezier(.2,.7,.25,1)';
const IN = 'cubic-bezier(.55,0,.85,.35)';
const BOTH = 'cubic-bezier(.45,.05,.35,1)';
const px = (x: number, y: number) => `${Math.round(x)}px ${Math.round(y)}px`;
const SHOWN: Keyframe[] = [{ visibility: 'visible' }, { visibility: 'visible' }];
const GONE: Keyframe[] = [{ visibility: 'visible' }, { visibility: 'hidden' }];

// Where it comes from, just off the slide. `dir` is the side.
const away = (dir: string | undefined, { x, y, w, h, page }: Room) => (dir === 'left' ? px(-x - w - 20, 0) : dir === 'right' ? px(page.w - x + 20, 0) : dir === 'up' ? px(0, -y - h - 20) : px(0, page.h - y + 20));
const near = (dir: string | undefined) => ({ left: px(-90, 0), right: px(90, 0), up: px(0, -90), down: px(0, 90) })[dir ?? 'down']!;
const hidden = (dir: string | undefined) => ({ left: 'inset(-20% 100% -20% -20%)', right: 'inset(-20% -20% -20% 100%)', up: 'inset(-20% -20% 100% -20%)', down: 'inset(100% -20% -20% -20%)' })[dir ?? 'left']!;
const WHOLE = 'inset(-20% -20% -20% -20%)';

// Coming in, from what it starts as. Leaving is the same the other way round.
const COMING: Record<string, (dir: string | undefined, room: Room) => Track[]> = {
  fade: () => [{ frames: [{ opacity: 0 }, {}] }],
  fly: (dir, room) => [{ frames: [{ translate: away(dir, room) }, { translate: '0px 0px' }], composite: 'add' }],
  float: (dir) => [{ frames: [{ opacity: 0 }, {}] }, { frames: [{ translate: near(dir) }, { translate: '0px 0px' }], composite: 'add' }],
  zoom: () => [{ frames: [{ opacity: 0 }, {}] }, { frames: [{ scale: '0.3' }, { scale: '1' }] }],
  wipe: (dir) => [{ frames: [{ clipPath: hidden(dir) }, { clipPath: WHOLE }] }],
  spin: () => [{ frames: [{ opacity: 0 }, {}] }, { frames: [{ rotate: '-180deg', scale: '0.2' }, { rotate: '0deg', scale: '1' }] }],
  bounce: (dir, room) => {
    const far = away(dir ?? 'up', room).split(' ').map(parseFloat);
    const at = (part: number) => px(far[0] * part, far[1] * part);
    return [{ easing: 'linear', composite: 'add', frames: [
      { translate: at(1), easing: 'cubic-bezier(.5,0,.9,.5)' }, { translate: at(0), offset: 0.45, easing: 'cubic-bezier(.1,.6,.5,1)' }, { translate: at(0.12), offset: 0.64, easing: 'cubic-bezier(.5,0,.9,.5)' },
      { translate: at(0), offset: 0.8, easing: 'cubic-bezier(.1,.6,.5,1)' }, { translate: at(0.03), offset: 0.9, easing: 'cubic-bezier(.5,0,.9,.5)' }, { translate: at(0) },
    ] }];
  },
  stretch: (dir) => [{ frames: [{ scale: dir === 'up' || dir === 'down' ? '1 0' : '0 1' }, { scale: '1 1' }] }],
  blur: () => [{ frames: [{ opacity: 0, filter: 'blur(28px)' }, { filter: 'blur(0px)' }] }],
};
const EMPHASIS: Record<string, () => Track[]> = {
  pulse: () => [{ easing: 'ease-in-out', frames: [{ scale: '1' }, { scale: '1.12' }, { scale: '1' }] }],
  grow: () => [{ easing: BOTH, frames: [{ scale: '1' }, { scale: '1.4' }] }],
  shrink: () => [{ easing: BOTH, frames: [{ scale: '1' }, { scale: '0.7' }] }],
  spin: () => [{ easing: 'ease-in-out', frames: [{ rotate: '0deg' }, { rotate: '360deg' }] }],
  teeter: () => [{ easing: 'ease-in-out', frames: ['0deg', '5deg', '-5deg', '4deg', '-4deg', '0deg'].map((rotate) => ({ rotate })) }],
  flash: () => [{ easing: 'linear', frames: [{ opacity: 1 }, { opacity: 0.05 }, { opacity: 1 }] }],
  dim: () => [{ frames: [{}, { opacity: 0.35 }] }],
  recolor: () => [{ frames: [{ filter: 'hue-rotate(0deg)' }, { filter: 'hue-rotate(180deg)' }] }],
};

// The path as points close together, evenly spread along it.
export function pathFrames(anim: Pick<Anim, 'path' | 'effect'>): Array<[number, number]> {
  const points = pointsOf(anim.path ?? '');
  if (points.length < 2) return points;
  const spots: Array<[number, number]> = [];
  if (anim.effect === 'line' || anim.effect === 'zigzag') spots.push(...points);
  else {
    let [x, y] = [0, 0];
    for (const { c, p } of segmentsOf(strokePath(points))) {
      if (c === 'M' || c === 'L') { spots.push([p[0], p[1]]); } else if (c === 'Q' || c === 'C') {
        for (let i = 1; i <= 12; i += 1) {
          const t = i / 12;
          const u = 1 - t;
          if (c === 'Q') spots.push([u * u * x + 2 * u * t * p[0] + t * t * p[2], u * u * y + 2 * u * t * p[1] + t * t * p[3]]);
          else spots.push([u ** 3 * x + 3 * u * u * t * p[0] + 3 * u * t * t * p[2] + t ** 3 * p[4], u ** 3 * y + 3 * u * u * t * p[1] + 3 * u * t * t * p[3] + t ** 3 * p[5]]);
        }
      }
      if (p.length) [x, y] = p.slice(-2);
    }
  }
  return spots;
}
function along(anim: Anim): Track[] {
  const spots = pathFrames(anim);
  if (spots.length < 2) return [];
  const far = [0];
  for (let i = 1; i < spots.length; i += 1) far.push(far[i - 1] + Math.hypot(spots[i][0] - spots[i - 1][0], spots[i][1] - spots[i - 1][1]));
  const total = far[far.length - 1] || 1;
  return [{ easing: BOTH, composite: 'add', frames: spots.map(([x, y], i) => ({ translate: `${x}px ${y}px`, offset: far[i] / total })) }];
}

export function tracksOf(anim: Anim, room: Room, calm = false): Track[] {
  if (anim.cls === 'path') return along(anim);
  if (anim.cls === 'em') return EMPHASIS[anim.effect]?.() ?? [];
  const effect = calm && !['appear', 'disappear'].includes(anim.effect) ? 'fade' : anim.effect;
  const tracks = COMING[effect]?.(anim.dir, room) ?? [];
  if (anim.cls === 'in') return [{ frames: SHOWN }, ...tracks.map((track) => ({ easing: OUT, ...track }))];
  return [
    { frames: GONE, easing: 'linear' },
    ...tracks.map((track) => ({
      ...track, easing: track.easing ?? IN,
      frames: [...track.frames].reverse().map(({ offset, easing: _easing, ...frame }) => ({ ...frame, ...(typeof offset === 'number' ? { offset: 1 - offset } : {}) })),
    })),
  ];
}

// --- When ---
export type Play = { anim: Anim; at: number; para?: number };
// What runs on its own when the slide opens, then what each click starts.
export type Clicks = { auto: Play[]; clicks: Play[][] };

export function clicksOf(slide: Pick<Slide, 'items' | 'anims'>): Clicks {
  const auto: Play[] = [];
  const clicks: Play[][] = [];
  let group = auto;
  // When the last one started and ended, within its click.
  let last = { start: 0, end: 0 };
  const items = new Map(slide.items.map((item) => [item.id, item]));
  for (const anim of slide.anims ?? []) {
    const item = items.get(anim.item);
    if (!item) continue;
    // Effects that take no time still take their turn.
    const ms = ['appear', 'disappear'].includes(anim.effect) ? 0 : anim.ms * (anim.repeat ?? 1);
    const parts = anim.byPara ? parasOf(item) : [undefined];
    parts.forEach((para, i) => {
      const start = i && anim.start === 'with' ? 'after' : anim.start;
      if (start === 'click') { group = []; clicks.push(group); last = { start: 0, end: 0 }; }
      const at = (start === 'after' ? last.end : last.start) + (anim.delay ?? 0);
      group.push({ anim, at, ...(para === undefined ? {} : { para }) });
      last = { start: at, end: at + ms };
    });
  }
  return { auto, clicks };
}
const parasOf = (item: Item): Array<number | undefined> => {
  const paras = item.type === 'shape' ? item.text?.paras ?? [] : [];
  const full = paras.flatMap((p, i) => (p.runs.some((r) => r.t.trim()) ? [i] : []));
  return full.length > 1 ? full : [undefined];
};
export const lengthOf = (plays: Play[]) => Math.max(0, ...plays.map(({ anim, at }) => at + (['appear', 'disappear'].includes(anim.effect) ? 0 : anim.ms * (anim.repeat ?? 1))));

// Things that come in later aren't there to begin with.
export function startsHidden(slide: Pick<Slide, 'items' | 'anims'>): Array<{ item: string; para?: number }> {
  const seen = new Set<string>();
  const out: Array<{ item: string; para?: number }> = [];
  const { auto, clicks } = clicksOf(slide);
  for (const { anim, para } of [auto, ...clicks].flat()) {
    if (anim.cls !== 'in' && anim.cls !== 'out') continue;
    const key = `${anim.item}:${para ?? ''}`;
    if (seen.has(key) || seen.has(`${anim.item}:`)) continue;
    seen.add(key);
    if (anim.cls === 'in') out.push({ item: anim.item, ...(para === undefined ? {} : { para }) });
  }
  return out;
}

// The usual path for each kind of motion, from where the thing is.
export const PATHS: Record<string, string> = {
  line: '0,0 500,0', arc: '0,0 120,-150 250,-200 380,-150 500,0', loop: '0,0 140,-60 200,-200 140,-340 0,-400 -140,-340 -200,-200 -140,-60 0,0', zigzag: '0,0 125,-120 250,0 375,-120 500,0',
};
