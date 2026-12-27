import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyOps, carry, carryCells, changesBetween, cloneSheet, diff, inverse, type Op, opsFrom, over, type Sheet, sheetFrom, sumOf } from '../src/client/sheets/changes.ts';
import { clearHiddenCells, emptyTab, locksWithout, withoutLocks } from '../src/client/sheets/model.ts';
import { insertRows } from '../src/client/sheets/ops.ts';
import { act, randomOf, randomSheet } from './sheets-random.ts';

const same = (a: Sheet, b: Sheet, note?: string) => { if (sumOf(a) !== sumOf(b)) assert.deepEqual(a, b, note); };
const cells = (cells: Record<string, string>, id = 'a', name = 'One') => ({ id, name, cells: Object.fromEntries(Object.entries(cells).map(([key, v]) => [key, { v }])) });
const sheet = (...tabs: ReturnType<typeof cells>[]): Sheet => ({ title: '', tabs });
const after = (start: Sheet, ...ops: Op[][]) => { const end = cloneSheet(start); for (const list of ops) applyOps(end, list); return end; };
const values = (s: Sheet, tab = 0) => Object.fromEntries(Object.entries(s.tabs[tab].cells).map(([key, { v }]) => [key, v]));

test('what changed, applied and taken back, for thousands of changes at random', () => {
  for (let seed = 1; seed <= 400; seed += 1) {
    const r = randomOf(seed);
    let now = randomSheet(r);
    for (let step = 0; step < 14; step += 1) {
      const before = cloneSheet(now);
      const known = act(r, now);
      for (const tab of now.tabs) clearHiddenCells(tab);
      const ops = changesBetween(before, now, known);
      const made = cloneSheet(before);
      const applied = applyOps(made, opsFrom(JSON.parse(JSON.stringify(ops))));
      same(made, now, `seed ${seed} step ${step}: applied`);
      // Stored and read again, it's still the same.
      same(sheetFrom(JSON.parse(JSON.stringify(made))), made, `seed ${seed} step ${step}: read`);
      same(after(made, inverse(applied.ops, before, made)), before, `seed ${seed} step ${step}: taken back`);
      now = made;
    }
    // Between two that have little to do with each other: an old version, say.
    const other = randomSheet(randomOf(seed + 5000));
    other.tabs[0].id = 'x';
    same(after(now, diff(now, other)), other, `seed ${seed}: replaced`);
  }
});

test('tabs that swap names, or give way to others with the same name', () => {
  const start = sheet(cells({ A1: '=Two!A1' }, 'a', 'One'), cells({ A1: '=One!A1' }, 'b', 'Two'));
  const swapped = sheet(cells({ A1: '=One!A1' }, 'a', 'Two'), cells({ A1: '=Two!A1' }, 'b', 'One'));
  same(after(start, diff(start, swapped)), swapped);
  const replaced = sheet(cells({ A1: '1' }, 'c', 'Two'), cells({ B2: '=Two!A1' }, 'd', 'One'));
  same(after(start, diff(start, replaced)), replaced);
  const only = sheet(cells({ A1: '1' }, 'z', 'One'));
  same(after(sheet(cells({}, 'a', 'One')), diff(sheet(cells({}, 'a', 'One')), only)), only);
});

test('typing follows its cell when someone else adds, deletes or sorts rows', () => {
  const start = sheet(cells({ A1: 'a', A2: 'b', A3: 'c', B3: '=A1' }));
  const type: Op[] = [{ t: 'set', tab: 'a', cells: { A3: { v: 'C' }, C1: { v: '=A3*2' } } }];
  const with_ = (by: Op[]) => { const end = cloneSheet(start); applyOps(end, over(type, applyOps(end, by).ops)[0]); return values(end); };
  assert.deepEqual(with_([{ t: 'shift', tab: 'a', name: 'One', axis: 'row', at: 1, count: 2 }]), { A1: 'a', A4: 'b', A5: 'C', B5: '=A1', C1: '=A5*2' });
  assert.deepEqual(with_([{ t: 'shift', tab: 'a', name: 'One', axis: 'row', at: 2, count: -1 }]), { A1: 'a', A2: 'b', C1: '=#REF!*2' });
  assert.deepEqual(with_([{ t: 'sort', tab: 'a', rows: [2, 0, 1], c1: 0, c2: 0 }]), { A1: 'C', A2: 'a', A3: 'b', B3: '=A1', C1: '=A3*2' });
  // The only tab stays.
  assert.deepEqual(with_([{ t: 'remove', tab: 'a', name: 'One' }]), with_([]));
});

test('a formula being added follows a tab that is renamed or deleted', () => {
  const start = sheet(cells({}, 'a', 'One'), cells({ A1: '5' }, 'b', 'Two'));
  const type: Op[] = [{ t: 'set', tab: 'a', cells: { A1: { v: '=Two!A1' } } }];
  const rename: Op[] = [{ t: 'name', tab: 'b', from: 'Two', name: 'Costs' }];
  assert.equal(values(after(start, rename, over(type, rename)[0])).A1, '=Costs!A1');
  const remove: Op[] = [{ t: 'remove', tab: 'b', name: 'Two' }];
  assert.equal(values(after(start, remove, over(type, remove)[0])).A1, '=#REF!');
});

test('rows added in the middle of those being deleted stay', () => {
  const start = sheet(cells({ A1: '1', A2: '2', A3: '3', A4: '4', A5: '5' }));
  const drop: Op[] = [{ t: 'shift', tab: 'a', name: 'One', axis: 'row', at: 1, count: -3 }];
  const add: Op[] = [{ t: 'shift', tab: 'a', name: 'One', axis: 'row', at: 2, count: 1 }, { t: 'set', tab: 'a', cells: { A3: { v: 'new' } } }];
  const [mine, theirs] = over(drop, add);
  assert.deepEqual(values(after(start, add, mine)), { A1: '1', A2: 'new', A3: '5' });
  assert.deepEqual(values(after(start, drop, theirs)), { A1: '1', A2: 'new', A3: '5' });
});

test('either way round, changes that only move things end up the same', () => {
  let met = 0;
  for (let seed = 1; seed <= 3000; seed += 1) {
    const r = randomOf(seed);
    const start = randomSheet(r);
    const kinds = new Set(['shift', 'sort']);
    const some = () => { const end = cloneSheet(start); const known = act(r, end); return known.length && kinds.has(known[0].t) ? known : undefined; };
    const [a, b] = [some(), some()];
    // Two sorts, or a sort of rows someone deletes, have a winner instead.
    if (!a || !b || (a[0].t === 'sort' && b[0].t === 'sort')) continue;
    if ([a[0], b[0]].some((op) => op.t === 'sort') && [a[0], b[0]].some((op) => op.t === 'shift' && op.axis === 'row')) continue;
    const [a2, b2] = over(a, b);
    const [one, two] = [after(start, b, a2), after(start, a, b2)];
    // A formula's range can shrink to nothing one way only.
    for (const s of [one, two]) for (const tab of s.tabs) for (const cell of Object.values(tab.cells)) if (cell.v.startsWith('=')) cell.v = '=';
    same(one, two, `seed ${seed}`);
    met += 1;
  }
  assert.ok(met > 40, `${met} pairs`);
});

test('a place follows changes, and is lost with its row', () => {
  const at = { tab: 'a', row: 4, col: 1 };
  assert.deepEqual(carry([{ t: 'shift', tab: 'a', name: '', axis: 'row', at: 2, count: 3 }], at), { ...at, row: 7 });
  assert.equal(carry([{ t: 'shift', tab: 'a', name: '', axis: 'row', at: 3, count: -2 }], at), undefined);
  assert.deepEqual(carry([{ t: 'sort', tab: 'a', rows: [4, 3], c1: 0, c2: 2 }], at, true), { ...at, row: 3 });
  assert.deepEqual(carry([{ t: 'sort', tab: 'a', rows: [4, 3], c1: 0, c2: 2 }], at), at);
});

test('protected cells are only the owner\'s to change', () => {
  const start = sheet(cells({ A1: 'a', B2: 'b', C5: 'c' }), cells({ A1: '1' }, 'b', 'Two'));
  start.tabs[0].locks = ['B2:C3'];
  start.tabs[1].locked = true;
  const tries = (...ops: Op[]) => { const end = cloneSheet(start); const { ops: done, denied } = applyOps(end, ops, false); return { done: done.length, denied, end }; };
  const { end } = tries({ t: 'set', tab: 'a', cells: { B2: { v: 'x' }, A1: { v: 'y' } } });
  assert.deepEqual(values(end), { A1: 'y', B2: 'b', C5: 'c' });
  const shift = (axis: 'row' | 'col', at: number, count: number): Op => ({ t: 'shift', tab: 'a', name: 'One', axis, at, count });
  for (const op of [
    shift('row', 2, 1), shift('row', 1, -1), shift('col', 0, -2), { t: 'sort', tab: 'a', rows: [2, 1], c1: 0, c2: 3 }, { t: 'remove', tab: 'a', name: 'One' }, { t: 'tab', tab: 'a', locks: [] },
    { t: 'set', tab: 'b', cells: { D9: { v: '1' } } }, { t: 'name', tab: 'b', from: 'Two', name: 'Mine' }, { t: 'remove', tab: 'b', name: 'Two' }, { t: 'tab', tab: 'b', locked: false },
  ] as Op[]) {
    const { denied, end } = tries(op);
    assert.ok(denied, JSON.stringify(op));
    same(end, start, JSON.stringify(op));
  }
  assert.deepEqual(tries(shift('row', 1, 1)).end.tabs[0].locks, ['B3:C4']);
  assert.deepEqual(tries({ t: 'tab', tab: 'a', merge: ['A3:B3', 'A5:B5'] }).end.tabs[0].merges, ['A5:B5']);
  // A copy of one is anyone's.
  const added = tries({ t: 'add', tab: { ...emptyTab('Copy'), id: 'c', locked: true }, after: null });
  assert.equal(added.end.tabs[0].locked, undefined);
  const mine = cloneSheet(start);
  assert.equal(applyOps(mine, [{ t: 'set', tab: 'a', cells: { B2: { v: 'x' } } }], true).denied, false);
  insertRows(mine, 0, 2);
  assert.deepEqual(mine.tabs[0].locks, ['B2:C4']);
});

test('nonsense from someone else changes nothing', () => {
  const start = sheet(cells({ A1: 'a' }));
  for (const bad of [
    null, 5, {}, [null, 1, 'x'], [{ t: 'set', tab: 'a', cells: { ZZZ1: { v: 'x' }, A0: { v: 'x' }, B1: 'x', C1: {} } }], [{ t: 'set', tab: 'a', cells: { A1: { s: { color: 'red;background:url(x)', evil: 1, b: 'yes' } } } }],
    [{ t: 'shift', tab: 'a', axis: 'row', at: 1.5, count: 1 }, { t: 'shift', tab: 'a', axis: 'row', at: -1, count: 1 }, { t: 'shift', tab: 'a', axis: 'up', at: 1, count: 1 }, { t: 'shift', tab: 'a', axis: 'row', at: 1, count: 0 }],
    [{ t: 'sort', tab: 'a', rows: [1, 1], c1: 0, c2: 1 }, { t: 'sort', tab: 'a', rows: [1, 2], c1: 3, c2: 1 }], [{ t: 'add', tab: { cells: {} }, after: null }], [{ t: 'tab', tab: 'a', frozenRows: 900, cols: { A: 1e9, 7: 100 }, merge: ['A1', 5], font: '"<script>' }],
    [{ t: 'remove', tab: 'a' }, { t: 'remove', tab: 'nope' }, { t: 'zap', tab: 'a' }],
  ]) same(after(start, opsFrom(bad)), start, JSON.stringify(bad));
  assert.deepEqual(after(start, opsFrom([{ t: 'set', tab: 'a', cells: { a1: { v: '2', s: { color: '#FF0000', b: null } } } }])).tabs[0].cells.A1, { v: '2', s: { color: '#ff0000' } });
});

test('a copied block goes along with what others do, or is let go', () => {
  const before = sheet(cells({ A1: '1', B1: '=A1*2', A2: '3', B2: '=A2*2' }));
  const ops = (mutate: (s: Sheet) => void, known: Op[] = []) => { const now = cloneSheet(before); mutate(now); return changesBetween(before, now, known); };
  const block = [[{ v: '=A1*2', s: { b: true } }], [{ v: '=A2*2' }]];
  const above = ops((s) => insertRows(s, 0, 0, 2), [{ t: 'shift', tab: 'a', name: 'One', axis: 'row', at: 0, count: 2 }]);
  assert.deepEqual(carryCells(above, 'a', { row: 0, col: 1 }, block), { from: { row: 2, col: 1 }, cells: [[{ v: '=A3*2', s: { b: true } }], [{ v: '=A4*2' }]] });
  // In another tab, or only typed next to it: nothing moves.
  assert.deepEqual(carryCells(above, 'b', { row: 0, col: 1 }, block), { from: { row: 0, col: 1 }, cells: block });
  assert.deepEqual(carryCells(ops((s) => { s.tabs[0].cells.D1 = { v: 'x' }; }), 'a', { row: 0, col: 1 }, block), { from: { row: 0, col: 1 }, cells: block });
  const between = ops((s) => insertRows(s, 0, 1, 1), [{ t: 'shift', tab: 'a', name: 'One', axis: 'row', at: 1, count: 1 }]);
  assert.equal(carryCells(between, 'a', { row: 0, col: 1 }, block), undefined);
});

test('taking cells out of what is protected, and copies without any of it', () => {
  const tab = { ...cells({ A1: 'x' }), locks: ['B2:D4', 'F1:F1'] };
  assert.deepEqual(locksWithout(tab, { r1: 2, c1: 2, r2: 2, c2: 2 })?.sort(), ['B2:D2', 'B3:B3', 'B4:D4', 'D3:D3', 'F1:F1']);
  assert.equal(locksWithout(tab, { r1: 0, c1: 0, r2: 9, c2: 9 }), undefined);
  assert.deepEqual(withoutLocks({ tabs: [{ ...tab, locked: true }] }), { tabs: [cells({ A1: 'x' })] });
});
