import { cellText, MAX_ROW_TEXTS, type CellAnchor } from '../../shared/cellAnchor.ts';
import { isFormula } from './engine.ts';
import { addr, mergeAt, parseAddr, type Tab, type Workbook } from './model.ts';

// Which cell a comment is on: what to remember about one (cellAnchorAt), and
// finding it again after rows and columns were added, deleted or sorted
// (findCells). When it can't be told, there's no answer: a comment shown as
// having lost its cell is better than one on somebody else's row.

export type CellPlace = { tab: number; row: number; col: number };

// What's in a cell, unless that's a formula: those are rewritten as they move.
const plain = (tab: Tab, row: number, col: number): string => {
  const v = row < 0 || col < 0 ? undefined : tab.cells[addr(row, col)]?.v;
  return v && !isFormula(v) ? cellText(v) : '';
};

// Every place each of these is, from reading the tab once.
type Found = Map<string, Array<{ row: number; col: number }>>;
function textsAt(tab: Tab, texts: Array<string | undefined>): Found {
  const found: Found = new Map();
  for (const text of texts) if (text) found.set(text, []);
  for (const key in tab.cells) {
    const { v } = tab.cells[key];
    const places = v && !isFormula(v) ? found.get(cellText(v)) : undefined;
    const at = places && parseAddr(key);
    if (at) places.push(at);
  }
  return found;
}

export function cellAnchorAt(tab: Tab, row: number, col: number, shown = ''): CellAnchor {
  const anchor: CellAnchor = { tab: tab.id, cell: addr(row, col) };
  const inRow: Array<{ col: number; text: string }> = [];
  let head = { row, text: '' };
  for (const key in tab.cells) {
    const at = parseAddr(key);
    if (!at || (at.row === row) === (at.col === col)) continue;
    const text = plain(tab, at.row, at.col);
    if (!text) continue;
    if (at.row === row) inRow.push({ col: at.col, text });
    else if (at.row < head.row) head = { row: at.row, text };
  }
  // The first in the row, which often says what it is, and the nearest ones.
  inRow.sort((a, b) => a.col - b.col);
  const near = inRow.slice(1).sort((a, b) => Math.abs(a.col - col) - Math.abs(b.col - col)).slice(0, MAX_ROW_TEXTS - 1);
  const texts = {
    shown: cellText(shown), value: cellText(tab.cells[anchor.cell]?.v ?? ''), head: head.text,
    left: plain(tab, row, col - 1), right: plain(tab, row, col + 1), above: plain(tab, row - 1, col), below: plain(tab, row + 1, col),
  };
  for (const [key, text] of Object.entries(texts)) if (text) anchor[key as keyof typeof texts] = text;
  if (inRow.length) {
    anchor.row = [inRow[0], ...near].map(({ text }) => text);
    const rows = [...textsAt(tab, anchor.row).values()].map((places) => new Set(places.map((at) => at.row)));
    if ([...rows[0]].some((other) => other !== row && rows.every((has) => has.has(other)))) anchor.twin = true;
  }
  return anchor;
}

function findRow(tab: Tab, found: Found, anchor: CellAnchor, was: { row: number; col: number }): number | undefined {
  const value = anchor.value && !isFormula(anchor.value) ? anchor.value : '';
  const rowsWith = (text: string) => new Set((found.get(text) ?? []).map((at) => at.row));
  const around = (row: number) => Number(Boolean(anchor.above) && plain(tab, row - 1, was.col) === anchor.above)
    + Number(Boolean(anchor.below) && plain(tab, row + 1, was.col) === anchor.below);
  const known = Number(Boolean(anchor.above)) + Number(Boolean(anchor.below));
  // Something found in many rows says little about which one it is.
  const weigh = (rows: Set<number>) => 1 / Math.max(1, rows.size);
  const beside = [...new Set(anchor.row ?? [])].map(rowsWith);
  const all = beside.reduce((sum, rows) => sum + weigh(rows), 0);
  const itself = value ? rowsWith(value) : new Set<number>();

  let best: { row: number; fit: number; around: number } | undefined;
  for (const row of new Set([...beside.flatMap((rows) => [...rows]), ...itself])) {
    const kept = beside.reduce((sum, rows) => sum + (rows.has(row) ? weigh(rows) : 0), 0);
    // A comment is often about changing the cell it's on, so a row isn't ruled
    // out by having something else there now. But then the rest has to fit
    // better, and if another row had the same, so do the cells around it.
    const own = itself.has(row) ? weigh(itself) : 0;
    if ((kept + own) / (all + own) < (own ? 0.5 : 0.75) - 1e-9) continue;
    if (!own && anchor.twin && around(row) < known) continue;
    const next = { row, fit: kept + own / 2 - (all - kept), around: around(row) };
    const more = best ? next.fit - best.fit : 1;
    const closer = best && Math.abs(row - was.row) < Math.abs(best.row - was.row);
    if (!best || more > 1e-9 || (more > -1e-9 && (next.around > best.around || (next.around === best.around && closer)))) best = next;
  }
  if (best) return best.row;
  if (beside.length) return undefined;
  // Nothing else was in its row, and what was in the cell isn't anywhere now.
  return around(was.row) === known ? was.row : undefined;
}

function findCol(tab: Tab, found: Found, anchor: CellAnchor, was: { row: number; col: number }, row: number): number | undefined {
  const heads = new Set((anchor.head ? found.get(anchor.head) ?? [] : []).filter((at) => at.row < row).map((at) => at.col));
  const formula = isFormula(anchor.value ?? '');
  const same = new Set((anchor.value && !formula ? found.get(anchor.value) ?? [] : []).filter((at) => at.row === row).map((at) => at.col));
  let best: { col: number; score: number } | undefined;
  for (const col of new Set([was.col, ...heads, ...same])) {
    const score = (heads.has(col) ? 2 : 0) + (same.has(col) || (formula && isFormula(tab.cells[addr(row, col)]?.v ?? '')) ? 1 : 0);
    if (!score) continue;
    if (!best || score > best.score || (score === best.score && Math.abs(col - was.col) < Math.abs(best.col - was.col))) best = { col, score };
  }
  if (best) return best.col;
  const { left = '', right = '' } = anchor;
  return (!left || plain(tab, row, was.col - 1) === left) && (!right || plain(tab, row, was.col + 1) === right) ? was.col : undefined;
}

// Where each one is now, or undefined for one that's gone.
export function findCells(workbook: Workbook, anchors: Array<CellAnchor | undefined>): Array<CellPlace | undefined> {
  const places: Array<CellPlace | undefined> = anchors.map(() => undefined);
  workbook.tabs.forEach((tab, index) => {
    const here = anchors.flatMap((anchor, i) => (anchor?.tab === tab.id ? [{ anchor, i }] : []));
    if (!here.length) return;
    const found = textsAt(tab, here.flatMap(({ anchor }) => [anchor.value, anchor.head, ...(anchor.row ?? [])]));
    for (const { anchor, i } of here) {
      const was = parseAddr(anchor.cell);
      const row = was && findRow(tab, found, anchor, was);
      const col = was && row !== undefined ? findCol(tab, found, anchor, was, row) : undefined;
      if (row === undefined || col === undefined) continue;
      const merge = mergeAt(tab, row, col);
      places[i] = merge ? { tab: index, row: merge.r1, col: merge.c1 } : { tab: index, row, col };
    }
  });
  return places;
}
