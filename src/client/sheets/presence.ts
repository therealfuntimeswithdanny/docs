import type { Person } from '../../shared/live.ts';
import { colorOf, faceOf } from '../live/presence.ts';
import type { Cursor } from '../live/session.ts';
import type { Op, Place } from './changes.ts';
import type { CellMark, Grid } from './grid.ts';
import { carrySelected, type Selected } from './live.ts';

// Where everyone else is in a spreadsheet: an outline around the cells they
// have selected, with their name when they get there, a dot on the tab they're
// on, and a flash on what they just changed.

const NAME_MS = 3000;
const FLASH_MS = 1600;
type Shown = Cursor<Selected> & { name: string; at: number };

export class SheetPeople {
  private shown = new Map<string, Shown>();
  private flashes = new Map<string, { color: string; at: number }>();
  private readonly labels = new Map<string, HTMLElement>();
  private readonly grid: Grid;
  private readonly tab: () => string;
  private readonly redraw: () => void;

  // `tab`: the one on screen. `redraw`: draws the grid and the tabs' dots.
  constructor(grid: Grid, tab: () => string, redraw: () => void) {
    this.grid = grid;
    this.tab = tab;
    this.redraw = redraw;
    grid.container.addEventListener('scroll', () => requestAnimationFrame(() => this.place()), { passive: true });
  }

  async moved(cursor: Cursor<Selected>, still: () => boolean) {
    const { name } = await faceOf(cursor.did);
    if (!still()) return;
    // Their mouse moved, and nothing else (pointers.ts).
    const before = this.shown.get(cursor.id);
    if (before && JSON.stringify([before.tab, before.a, before.h]) === JSON.stringify([cursor.tab, cursor.a, cursor.h])) return;
    this.shown.set(cursor.id, { ...cursor, name, at: Date.now() });
    this.redraw();
  }
  // Those of people who left go.
  keep(people: Person[]) {
    let left = false;
    for (const id of [...this.shown.keys()]) if (!people.some((p) => p.id === id)) { this.shown.delete(id); left = true; }
    if (left) this.redraw();
  }
  carry(ops: Op[]) {
    for (const [id, cursor] of this.shown) {
      const at = carrySelected(ops, cursor);
      if (at) this.shown.set(id, { ...cursor, ...at }); else this.shown.delete(id);
    }
  }
  flash(cells: Place[], did: string) {
    const now = Date.now();
    for (const [key, { at }] of this.flashes) if (now - at > FLASH_MS) this.flashes.delete(key);
    for (const { tab, row, col } of cells) this.flashes.set(`${tab} ${row}:${col}`, { color: colorOf(did), at: now });
  }

  // The latest place of someone, who can have it open more than once.
  where(did: string): Selected | undefined { return [...this.shown.values()].filter((c) => c.did === did).sort((a, b) => b.at - a.at)[0]; }
  on(tab: string) { return [...new Map([...this.shown.values()].filter((c) => c.tab === tab).map((c) => [c.did, { name: c.name, color: colorOf(c.did) }])).values()]; }

  // What a cell looks like because of them. It can stand for more than one, merged.
  mark(r1: number, c1: number, r2: number, c2: number, active: boolean): CellMark | undefined {
    const edges: string[] = [], names: string[] = [];
    for (const { a, h, tab, did, name } of this.shown.values()) {
      const [top, bottom, left, right] = [Math.min(a[0], h[0]), Math.max(a[0], h[0]), Math.min(a[1], h[1]), Math.max(a[1], h[1])];
      if (tab !== this.tab() || r2 < top || r1 > bottom || c2 < left || c1 > right) continue;
      // On your own cell, theirs is drawn inside yours.
      const color = colorOf(did), width = active ? 4 : 2;
      if (r1 <= top) edges.push(`inset 0 ${width}px 0 ${color}`);
      if (r2 >= bottom) edges.push(`inset 0 -${width}px 0 ${color}`);
      if (c1 <= left) edges.push(`inset ${width}px 0 0 ${color}`);
      if (c2 >= right) edges.push(`inset -${width}px 0 0 ${color}`);
      if (r1 <= a[0] && r2 >= a[0] && c1 <= a[1] && c2 >= a[1]) names.push(name);
    }
    const flash = this.flashes.get(`${this.tab()} ${r1}:${c1}`);
    const since = flash ? Date.now() - flash.at : FLASH_MS;
    const css = [
      ...(edges.length ? [`box-shadow:${[...(active ? ['inset 0 0 0 2px var(--sel)'] : []), ...edges].join(',')}`] : []),
      // Drawn again partway, it goes on from there.
      ...(flash && since < FLASH_MS ? [`--live:${flash.color}`, `animation-delay:-${since}ms`] : []),
    ].join(';');
    if (!css) return undefined;
    return { css, className: since < FLASH_MS ? 'is-flash' : '', title: names.length ? `${new Intl.ListFormat('en').format(names)} ${names.length === 1 ? 'is' : 'are'} here` : '' };
  }

  // Names go over the grid, next to the cells, so they're put there after
  // each time it's drawn.
  place() {
    const now = Date.now();
    for (const [id, label] of this.labels) if (!this.shown.has(id)) { label.remove(); this.labels.delete(id); }
    const box = this.grid.container.getBoundingClientRect();
    for (const [id, { name, did, tab, a, h, at }] of this.shown) {
      const rect = tab === this.tab() ? this.grid.visibleRect({ row: Math.min(a[0], h[0]), col: Math.min(a[1], h[1]) }) : undefined;
      let label = this.labels.get(id);
      if (!rect || now - at > NAME_MS) { if (label) label.hidden = true; continue; }
      if (!label) {
        label = document.createElement('span');
        label.className = 'live-cell-name';
        label.style.setProperty('--live', colorOf(did));
        this.labels.set(id, label);
        this.grid.container.append(label);
      }
      label.textContent = name;
      label.hidden = false;
      label.style.left = `${rect.left - box.left + this.grid.container.scrollLeft}px`;
      // Over the cell, or under it in the first row, where there's no room.
      const above = rect.top - 17 >= rect.edge;
      label.style.top = `${(above ? rect.top - 17 : rect.bottom) - box.top + this.grid.container.scrollTop}px`;
    }
    window.clearTimeout(this.timer);
    if ([...this.shown.values()].some((c) => now - c.at <= NAME_MS)) this.timer = window.setTimeout(() => this.place(), 500);
  }
  private timer = 0;
  // The name shows again, for whoever was looked up.
  point(did: string) { for (const cursor of this.shown.values()) if (cursor.did === did) cursor.at = Date.now(); this.place(); }
}
