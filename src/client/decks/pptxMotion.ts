import { child, children, find, type XmlNode } from '../sheets/xml.ts';
import { clicksOf, lengthOf, pathFrames, type Play } from './animate.ts';
import { type Anim, clamp, type Direction, type EffectClass, type Item, newId, type Slide, type Transition, type TransitionType } from './model.ts';

// Transitions and animations in PowerPoint files, both ways. The standard's
// timing tree is deep, so what's written here is what PowerPoint itself writes
// for the same effect, and reading looks only for what an effect is and when.

const DIR: Record<Direction, string> = { left: 'l', right: 'r', up: 'u', down: 'd' };
const WAY: Record<string, Direction> = { l: 'left', r: 'right', u: 'up', d: 'down', lu: 'left', ld: 'left', ru: 'right', rd: 'right' };

// --- Transitions ---
export function transitionXml(slide: Slide): string {
  const { transition: t } = slide;
  if (!t || (t.type === 'none' && t.advance === undefined)) return '';
  const dir = DIR[t.dir ?? 'left'];
  const across = t.dir === 'up' || t.dir === 'down' ? 'horz' : 'vert';
  // The ones PowerPoint has had since 2007, and those after with what older ones show.
  const plain: Partial<Record<TransitionType, string>> = {
    fade: '<p:fade/>', dissolve: '<p:dissolve/>', push: `<p:push dir="${dir}"/>`, cover: `<p:cover dir="${dir}"/>`, uncover: `<p:pull dir="${dir}"/>`, wipe: `<p:wipe dir="${dir}"/>`,
    split: `<p:split orient="${across}" dir="out"/>`, zoom: '<p:zoom dir="in"/>', iris: '<p:circle/>', blinds: `<p:blinds dir="${across}"/>`, clock: '<p:wheel spokes="1"/>', none: '',
  };
  const side = t.dir === 'right' || t.dir === 'down' ? 'r' : 'l';
  const newer: Partial<Record<TransitionType, string>> = { flip: `<p14:flip dir="${side}"/>`, cube: `<p14:prism dir="${dir}"/>`, gallery: `<p14:gallery dir="${side}"/>` };
  const advance = t.advance === undefined ? '' : ` advTm="${t.advance + lengthOf(clicksOf(slide).auto)}"`;
  const speed = t.ms <= 500 ? 'fast' : t.ms <= 900 ? 'med' : 'slow';
  const old = `<p:transition spd="${speed}"${advance}>${plain[t.type] ?? '<p:fade/>'}</p:transition>`;
  if (t.type === 'none') return old;
  const P14 = 'xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"';
  const MC = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"';
  if (t.type === 'morph') return `<mc:AlternateContent ${MC}><mc:Choice xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main" Requires="p159"><p:transition spd="${speed}" ${P14} p14:dur="${t.ms}"${advance}><p159:morph option="byObject"/></p:transition></mc:Choice><mc:Fallback>${old}</mc:Fallback></mc:AlternateContent>`;
  return `<mc:AlternateContent ${MC}><mc:Choice ${P14} Requires="p14"><p:transition spd="${speed}" p14:dur="${t.ms}"${advance}>${plain[t.type] ?? newer[t.type]}</p:transition></mc:Choice><mc:Fallback>${old}</mc:Fallback></mc:AlternateContent>`;
}

const TRANSITION_NAMES: Record<string, TransitionType> = {
  fade: 'fade', cut: 'none', dissolve: 'dissolve', push: 'push', cover: 'cover', pull: 'uncover', wipe: 'wipe', split: 'split', zoom: 'zoom', circle: 'iris', diamond: 'iris', plus: 'iris', blinds: 'blinds', wheel: 'clock', wheelReverse: 'clock', wedge: 'clock',
  flip: 'flip', prism: 'cube', gallery: 'gallery', morph: 'morph', conveyor: 'gallery', ferris: 'push', pan: 'push', reveal: 'fade', flythrough: 'zoom', warp: 'zoom', window: 'split', doors: 'split', checker: 'dissolve', randomBar: 'blinds', comb: 'blinds', strips: 'wipe', newsflash: 'zoom',
};
const EXACT = new Set(['fade', 'dissolve', 'push', 'cover', 'pull', 'wipe', 'split', 'zoom', 'circle', 'blinds', 'wheel', 'flip', 'prism', 'gallery', 'morph', 'cut']);

export function transitionFrom(slide: XmlNode | undefined, simplified: (what: string) => void): Transition | undefined {
  const alternate = children(slide, 'AlternateContent').find((node) => find(node, 'Choice', 'transition') || find(node, 'Fallback', 'transition'));
  const node = child(slide, 'transition') ?? find(alternate, 'Choice', 'transition') ?? find(alternate, 'Fallback', 'transition');
  if (!node) return undefined;
  const effect = node.children.find((c) => !['sndAc', 'extLst'].includes(c.name));
  const known = effect && TRANSITION_NAMES[effect.name];
  if (effect && (!known || !EXACT.has(effect.name))) simplified('a transition');
  const type = effect ? known ?? 'fade' : 'none';
  const set = Number(Object.entries(node.attrs).find(([key]) => key.endsWith(':dur'))?.[1]);
  const ms = Number.isFinite(set) && set > 0 ? set : { fast: 500, med: 750, slow: 1000 }[node.attrs.spd ?? 'fast'] ?? 500;
  const advance = node.attrs.advTm === undefined ? undefined : Number(node.attrs.advTm);
  if (type === 'none' && advance === undefined) return undefined;
  const way = effect?.attrs.dir ?? '';
  const dir = effect?.attrs.orient === 'horz' || way === 'horz' ? 'up' : WAY[way] ?? (['push', 'cover', 'uncover', 'wipe', 'flip', 'cube', 'gallery'].includes(type) ? 'left' : undefined);
  return { type, ms: Math.round(clamp(ms, 100, 10_000)), ...(dir ? { dir } : {}), ...(advance !== undefined && Number.isFinite(advance) ? { advance: Math.round(clamp(advance, 0, 600_000)) } : {}) };
}

// --- Animations: writing ---
// PowerPoint's number for each effect.
const COME: Record<string, number> = { appear: 1, disappear: 1, fly: 2, fade: 10, zoom: 23, wipe: 22, bounce: 26, stretch: 17, float: 42, spin: 49, blur: 10 };
const STRESS: Record<string, number> = { pulse: 26, grow: 6, shrink: 6, spin: 8, teeter: 32, flash: 35, dim: 9, recolor: 1 };
const SIDE: Record<Direction, number> = { up: 1, right: 2, down: 4, left: 8 };

export function animationsXml(slide: Slide, ids: Map<string, number>, size: { w: number; h: number }): string {
  const { auto, clicks } = clicksOf(slide);
  const items = new Map(slide.items.map((item) => [item.id, item]));
  const media = slide.items.filter((item): item is Extract<Item, { type: 'media' }> => item.type === 'media' && item.kind !== 'youtube' && Boolean(item.blob) && ids.has(item.id));
  const steps = [auto, ...clicks];
  if (!auto.length && !clicks.length && !media.length) return '';
  let next = 3;
  const id = () => { next += 1; return next - 1; };
  const at = (delay: number | string) => `<p:stCondLst><p:cond delay="${delay}"/></p:stCondLst>`;
  const target = (play: Play) => {
    const spid = ids.get(play.anim.item)!;
    return `<p:tgtEl><p:spTgt spid="${spid}"${play.para === undefined ? '/>' : `><p:txEl><p:pRg st="${play.para}" end="${play.para}"/></p:txEl></p:spTgt>`}</p:tgtEl>`;
  };
  const names = (...list: string[]) => `<p:attrNameLst>${list.map((name) => `<p:attrName>${name}</p:attrName>`).join('')}</p:attrNameLst>`;
  const behaviours = (play: Play): string => {
    const { anim } = play;
    const to = target(play);
    const { ms } = anim;
    const leaving = anim.cls === 'out';
    const timer = (more = '', dur = ms) => `<p:cTn id="${id()}" dur="${dur}"${more}/>`;
    const slideTo = (name: string, from: string, end: string) => `<p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base">${timer(' fill="hold"')}${to}${names(name)}</p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:strVal val="${leaving ? end : from}"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="${leaving ? from : end}"/></p:val></p:tav></p:tavLst></p:anim>`;
    const filter = (name: string) => `<p:animEffect transition="${leaving ? 'out' : 'in'}" filter="${name}"><p:cBhvr>${timer()}${to}</p:cBhvr></p:animEffect>`;
    const grow = (by: number, more = '') => `<p:animScale><p:cBhvr>${timer(` fill="hold"${more}`)}${to}</p:cBhvr><p:by x="${by}" y="${by}"/></p:animScale>`;
    if (anim.cls === 'path') {
      const f = (value: number, of: number) => String(Math.round((value / of) * 100_000) / 100_000);
      const spots = pathFrames(anim);
      return `<p:animMotion origin="layout" path="${spots.map(([x, y], i) => `${i ? 'L' : 'M'} ${f(x, size.w)} ${f(y, size.h)}`).join(' ')} E" pathEditMode="relative" rAng="0" ptsTypes="${'A'.repeat(spots.length)}"><p:cBhvr>${timer(' fill="hold"')}${to}${names('ppt_x', 'ppt_y')}</p:cBhvr></p:animMotion>`;
    }
    if (anim.cls === 'em') {
      switch (anim.effect) {
        case 'pulse': return grow(112000, ' autoRev="1"').replace(`dur="${ms}"`, `dur="${Math.round(ms / 2)}"`);
        case 'grow': return grow(140000);
        case 'shrink': return grow(70000);
        case 'spin': return `<p:animRot by="21600000"><p:cBhvr>${timer(' fill="hold"')}${to}${names('r')}</p:cBhvr></p:animRot>`;
        case 'teeter': {
          const part = Math.round(ms / 5);
          return [300000, -600000, 540000, -480000, 240000].map((by, i) => `<p:animRot by="${by}"><p:cBhvr><p:cTn id="${id()}" dur="${part}" fill="hold">${at(part * i)}</p:cTn>${to}${names('r')}</p:cBhvr></p:animRot>`).join('');
        }
        case 'recolor': return `<p:animClr clrSpc="rgb" dir="cw"><p:cBhvr>${timer(' fill="hold"')}${to}${names('fillcolor')}</p:cBhvr><p:to><a:schemeClr val="accent2"/></p:to></p:animClr>`;
        case 'dim': return `<p:set><p:cBhvr rctx="PPT"><p:cTn id="${id()}" dur="indefinite"/>${to}${names('style.opacity')}</p:cBhvr><p:to><p:strVal val="0.35"/></p:to></p:set>`;
        default: return `<p:anim calcmode="discrete" valueType="str"><p:cBhvr>${timer(' fill="hold"')}${to}${names('style.visibility')}</p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:strVal val="hidden"/></p:val></p:tav><p:tav tm="50000"><p:val><p:strVal val="visible"/></p:val></p:tav></p:tavLst></p:anim>`;
      }
    }
    const instant = anim.effect === 'appear' || anim.effect === 'disappear';
    const seen = `<p:set><p:cBhvr><p:cTn id="${id()}" dur="1" fill="hold">${at(leaving && !instant ? Math.max(0, ms - 1) : 0)}</p:cTn>${to}${names('style.visibility')}</p:cBhvr><p:to><p:strVal val="${leaving ? 'hidden' : 'visible'}"/></p:to></p:set>`;
    const dir = anim.dir ?? (anim.effect === 'wipe' || anim.effect === 'stretch' ? 'left' : anim.effect === 'bounce' ? 'up' : 'down');
    const off = { left: ['ppt_x', '0-#ppt_w/2', '#ppt_x'], right: ['ppt_x', '1+#ppt_w/2', '#ppt_x'], up: ['ppt_y', '0-#ppt_h/2', '#ppt_y'], down: ['ppt_y', '1+#ppt_h/2', '#ppt_y'] }[dir];
    const near = { left: ['ppt_x', '#ppt_x-.05', '#ppt_x'], right: ['ppt_x', '#ppt_x+.05', '#ppt_x'], up: ['ppt_y', '#ppt_y-.08', '#ppt_y'], down: ['ppt_y', '#ppt_y+.08', '#ppt_y'] }[dir];
    const moves = ({
      appear: '', disappear: '',
      fly: () => slideTo(off[0], off[1], off[2]), bounce: () => slideTo(off[0], off[1], off[2]),
      float: () => `${filter('fade')}${slideTo(near[0], near[1], near[2])}`,
      zoom: () => `${slideTo('ppt_w', '0', '#ppt_w')}${slideTo('ppt_h', '0', '#ppt_h')}`,
      wipe: () => filter(`wipe(${dir})`),
      spin: () => `${filter('fade')}${slideTo('ppt_w', '0', '#ppt_w')}${slideTo('ppt_h', '0', '#ppt_h')}${slideTo('style.rotation', '-180', '0')}`,
      stretch: () => (dir === 'up' || dir === 'down' ? `${slideTo('ppt_h', '0', '#ppt_h')}` : `${slideTo('ppt_w', '0', '#ppt_w')}`),
    } as Record<string, string | (() => string)>)[anim.effect] ?? (() => filter('fade'));
    const inside = typeof moves === 'string' ? moves : moves();
    return leaving ? `${inside}${seen}` : `${seen}${inside}`;
  };
  const isShape = (item: Item | undefined) => item?.type === 'shape' || item?.type === 'draw';
  const effect = (play: Play, node: string, delay: number) => {
    const { anim } = play;
    const preset = anim.cls === 'path' ? 0 : anim.cls === 'em' ? STRESS[anim.effect] : COME[anim.effect];
    const cls = { in: 'entr', out: 'exit', em: 'emph', path: 'path' }[anim.cls];
    const sub = (anim.cls === 'in' || anim.cls === 'out') && ['fly', 'wipe', 'stretch'].includes(anim.effect) ? SIDE[anim.dir ?? (anim.effect === 'fly' ? 'down' : 'left')] : anim.effect === 'zoom' ? 16 : 0;
    const own = id();
    const times = (anim.repeat ?? 1) > 1 ? ` repeatCount="${anim.repeat! * 1000}"` : '';
    return `<p:par><p:cTn id="${own}" presetID="${preset ?? 10}" presetClass="${cls}" presetSubtype="${sub}"${times} fill="hold"${isShape(items.get(anim.item)) ? ' grpId="0"' : ''} nodeType="${node}">${at(delay)}<p:childTnLst>${behaviours(play)}</p:childTnLst></p:cTn></p:par>`;
  };
  // Things that start one after another are in boxes of their own, each waiting for the one before.
  const click = (plays: Play[], first: boolean) => {
    const boxes: Array<{ from: number; plays: Array<{ play: Play; node: string }> }> = [];
    plays.forEach((play, i) => {
      const says = i && play.anim === plays[i - 1].anim ? 'after' : play.anim.start;
      const node = !i && !first ? 'clickEffect' : says === 'with' ? 'withEffect' : 'afterEffect';
      if (!boxes.length || node === 'afterEffect') boxes.push({ from: play.at - (i && says === 'after' && play.anim === plays[i - 1].anim ? 0 : play.anim.delay ?? 0), plays: [] });
      boxes[boxes.length - 1].plays.push({ play, node });
    });
    const outer = id();
    return `<p:par><p:cTn id="${outer}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/>${first ? '<p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>' : ''}</p:stCondLst><p:childTnLst>${boxes.map((box) => { const inner = id(); return `<p:par><p:cTn id="${inner}" fill="hold">${at(Math.max(0, box.from))}<p:childTnLst>${box.plays.map(({ play, node }) => effect(play, node, Math.max(0, play.at - box.from))).join('')}</p:childTnLst></p:cTn></p:par>`; }).join('')}</p:childTnLst></p:cTn></p:par>`;
  };
  // Videos that play by themselves are told to when the slide opens.
  const playing = media.filter((item) => item.auto).map((item) => {
    const [a, b, c, d] = [id(), id(), id(), id()];
    return `<p:par><p:cTn id="${a}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond></p:stCondLst><p:childTnLst><p:par><p:cTn id="${b}" fill="hold">${at(0)}<p:childTnLst><p:par><p:cTn id="${c}" presetID="1" presetClass="mediacall" presetSubtype="0" fill="hold" nodeType="afterEffect">${at(0)}<p:childTnLst><p:cmd type="call" cmd="playFrom(0.0)"><p:cBhvr><p:cTn id="${d}" dur="1" fill="hold"/><p:tgtEl><p:spTgt spid="${ids.get(item.id)}"/></p:tgtEl></p:cBhvr></p:cmd></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>`;
  }).join('');
  const moved = steps.map((plays, i) => (plays.length ? click(plays, i === 0) : '')).join('');
  const sequence = playing || moved ? `<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${playing}${moved}</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>` : '';
  const players = media.map((item) => `<p:${item.kind}><p:cMediaNode vol="80000"${item.mute ? ' mute="1"' : ''}${item.kind === 'audio' ? ' showWhenStopped="1"' : ''}><p:cTn id="${id()}"${item.loop ? ' repeatCount="indefinite"' : ''} fill="hold" display="0">${at('indefinite')}</p:cTn><p:tgtEl><p:spTgt spid="${ids.get(item.id)}"/></p:tgtEl></p:cMediaNode></p:${item.kind}>`).join('');
  // Which shapes come in whole, and which a paragraph at a time.
  const built = new Map<number, boolean>();
  for (const { anim, para } of steps.flat()) if (isShape(items.get(anim.item))) built.set(ids.get(anim.item)!, Boolean(built.get(ids.get(anim.item)!)) || para !== undefined);
  const list = [...built].map(([spid, paras]) => `<p:bldP spid="${spid}" grpId="0"${paras ? ' build="p"' : ' animBg="1"'}/>`).join('');
  return `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>${sequence}${players}</p:childTnLst></p:cTn></p:par></p:tnLst>${list ? `<p:bldLst>${list}</p:bldLst>` : ''}</p:timing>`;
}

// --- Animations: reading ---
const COMES: Record<number, string> = {
  1: 'appear', 2: 'fly', 3: 'wipe', 4: 'wipe', 5: 'fade', 6: 'zoom', 7: 'fly', 8: 'zoom', 9: 'fade', 10: 'fade', 11: 'appear', 12: 'fly', 13: 'zoom', 14: 'wipe', 16: 'wipe', 17: 'stretch', 18: 'wipe', 19: 'spin', 20: 'zoom', 21: 'spin', 22: 'wipe', 23: 'zoom', 24: 'fade', 25: 'spin', 26: 'bounce',
  28: 'float', 30: 'float', 31: 'zoom', 37: 'float', 42: 'float', 45: 'spin', 47: 'float', 49: 'spin', 50: 'stretch', 53: 'zoom', 55: 'stretch',
};
const STRESSES: Record<number, string> = { 1: 'recolor', 3: 'recolor', 6: 'grow', 7: 'recolor', 8: 'spin', 9: 'dim', 19: 'recolor', 26: 'pulse', 27: 'recolor', 32: 'teeter', 35: 'flash', 36: 'pulse' };
const SAME_IN = new Set([1, 2, 10, 17, 22, 23, 26, 42, 47, 49]);
const SAME_EM = new Set([6, 8, 9, 26, 32, 35]);
const SIDES: Record<number, Direction> = { 1: 'up', 2: 'right', 4: 'down', 8: 'left', 3: 'right', 6: 'right', 9: 'left', 12: 'left' };

export function animationsFrom(slide: XmlNode | undefined, itemsOf: (spid: string) => Item[], size: { w: number; h: number }, simplified: (what: string) => void): { anims: Anim[]; auto: string[] } {
  const anims: Anim[] = [];
  const auto: string[] = [];
  const root = find(slide, 'timing', 'tnLst', 'par', 'cTn', 'childTnLst');
  const main = children(root, 'seq').find((seq) => child(seq, 'cTn')?.attrs.nodeType === 'mainSeq');
  if (children(root, 'seq').some((seq) => child(seq, 'cTn')?.attrs.nodeType === 'interactiveSeq') && root) {
    // A video's own press-to-play is one too, and that's how it works here anyway.
    const other = children(root, 'seq').filter((seq) => child(seq, 'cTn')?.attrs.nodeType === 'interactiveSeq').some((seq) => JSON.stringify(seq).includes('"presetClass":"e'));
    if (other) simplified('an animation that starts by pressing something');
  }
  const spotOf = (node: XmlNode): { spid?: string; para?: number } => {
    let found: { spid?: string; para?: number } = {};
    const walk = (one: XmlNode) => { if (found.spid) return; if (one.name === 'spTgt') { const range = find(one, 'txEl', 'pRg'); found = { spid: one.attrs.spid, ...(range ? { para: Number(range.attrs.st) } : {}) }; return; } one.children.forEach(walk); };
    walk(node);
    return found;
  };
  const longest = (node: XmlNode): number => {
    let most = 0;
    const walk = (one: XmlNode) => {
      if (one.name === 'cTn' && /^\d+$/.test(one.attrs.dur ?? '')) {
        const wait = Number(find(one, 'stCondLst', 'cond')?.attrs.delay ?? 0) || 0;
        most = Math.max(most, Number(one.attrs.dur) * (one.attrs.autoRev === '1' ? 2 : 1) + wait);
      }
      one.children.forEach(walk);
    };
    node.children.forEach(walk);
    return most;
  };
  const pathOf = (node: XmlNode): string => {
    let text = '';
    const walk = (one: XmlNode) => { if (!text && one.name === 'animMotion') text = one.attrs.path ?? ''; one.children.forEach(walk); };
    walk(node);
    const points: Array<[number, number]> = [];
    // Curves keep where they pass: their end, and the middle of their handles.
    for (const [, c, rest] of text.matchAll(/([MLCZ])([^MLCZE]*)/gi)) {
      const v = (rest.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number);
      if (/c/i.test(c)) {
        for (let i = 0; i + 5 < v.length; i += 6) {
          const [px, py] = points[points.length - 1] ?? [0, 0];
          for (const t of [0.25, 0.5, 0.75, 1]) { const u = 1 - t; points.push([u ** 3 * px + 3 * u * u * t * v[i] + 3 * u * t * t * v[i + 2] + t ** 3 * v[i + 4], u ** 3 * py + 3 * u * u * t * v[i + 1] + 3 * u * t * t * v[i + 3] + t ** 3 * v[i + 5]]); }
        }
      } else if (/z/i.test(c)) { if (points.length) points.push(points[0]); } else for (let i = 0; i + 1 < v.length; i += 2) points.push([v[i], v[i + 1]]);
    }
    const list = points.map(([x, y]) => `${Math.round(clamp(x * size.w, -30000, 30000))},${Math.round(clamp(y * size.h, -30000, 30000))}`);
    return list.filter((p, i) => p !== list[i - 1]).join(' ');
  };
  let waited = 0;
  const walk = (node: XmlNode) => {
    const timer = node.name === 'par' ? child(node, 'cTn') : undefined;
    const cls = timer?.attrs.presetClass;
    if (!timer || !cls) { node.children.forEach(walk); return; }
    const { spid, para } = spotOf(timer);
    // A group's effect is one for each thing in it.
    const items = spid ? itemsOf(spid) : [];
    if (!items.length) return;
    const [item] = items;
    if (cls === 'mediacall') { auto.push(item.id); return; }
    const kind = ({ entr: 'in', exit: 'out', emph: 'em', path: 'path' } as Record<string, EffectClass>)[cls];
    if (!kind) return;
    const preset = Number(timer.attrs.presetID);
    let effect = kind === 'path' ? 'custom' : kind === 'em' ? STRESSES[preset] : COMES[preset];
    if (kind !== 'path' && (!effect || !(kind === 'em' ? SAME_EM : SAME_IN).has(preset))) simplified('an animation');
    if (kind === 'in' || kind === 'out') effect ??= 'fade'; else effect ??= 'pulse';
    if (kind === 'out' && effect === 'appear') effect = 'disappear';
    let scaled = '';
    const seek = (one: XmlNode) => { if (one.name === 'animScale') scaled ||= child(one, 'by')?.attrs.x ?? child(one, 'to')?.attrs.x ?? ''; one.children.forEach(seek); };
    if (effect === 'grow') { seek(timer); if (Number(scaled) < 100_000 && scaled) effect = 'shrink'; }
    const path = kind === 'path' ? pathOf(timer) : undefined;
    if (kind === 'path' && !path?.includes(' ')) return;
    const start = timer.attrs.nodeType === 'withEffect' ? 'with' : timer.attrs.nodeType === 'afterEffect' ? 'after' : 'click';
    // There, things that start together each count from the same moment; here from
    // when the one before them starts.
    const wait = Number(find(timer, 'stCondLst', 'cond')?.attrs.delay) || 0;
    const delay = start === 'with' && anims.length ? Math.max(0, wait - waited) : wait;
    const ms = Math.round(clamp(longest(timer) || 500, 50, 60_000));
    const repeat = Math.round(Number(timer.attrs.repeatCount) / 1000) || 1;
    const last = anims[anims.length - 1];
    // A paragraph after another of the same text is one animation here.
    if (para !== undefined && last?.byPara && last.item === item.id && last.cls === kind && last.effect === effect) return;
    if (anims.length >= 200) return;
    waited = wait;
    for (const [n, one] of items.entries()) anims.push({
      id: newId(), item: one.id, cls: kind, effect, start: n ? 'with' : start, ms, ...(delay && !n ? { delay: Math.round(clamp(delay, 0, 60_000)) } : {}), ...(SIDES[Number(timer.attrs.presetSubtype)] && ['fly', 'wipe', 'stretch'].includes(effect) ? { dir: SIDES[Number(timer.attrs.presetSubtype)] } : {}),
      ...(repeat > 1 ? { repeat: Math.min(20, repeat) } : {}), ...(para === undefined ? {} : { byPara: true }), ...(path ? { path } : {}),
    });
  };
  if (main) child(child(main, 'cTn'), 'childTnLst')?.children.forEach(walk);
  return { anims, auto };
}
