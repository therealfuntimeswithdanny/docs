import { addr, colName, type CellStyle, type Tab } from '../sheets/model.ts';
import type { Starter } from './view.ts';

// The spreadsheet templates that come with the app. The amounts in them are
// examples to type over; the formulas work them out. They must be stored as a
// workbook is (see sheets/model.ts), which the tests check.

type CellSpec = string | [string, CellStyle?];
type TabSpec = { name: string; widths: number[]; rows: CellSpec[][]; frozenRows?: number; merges?: string[] };

const TITLE: CellStyle = { b: true, size: 16 };
const HEAD: CellStyle = { b: true, fill: '#188038', color: '#ffffff' };
const HEAD_RIGHT: CellStyle = { ...HEAD, align: 'right' };
const TOTAL: CellStyle = { b: true, fill: '#e6f4ea', color: '#1f1f1f' };
const MONEY: CellStyle = { fmt: 'currency' };
const TOTAL_MONEY: CellStyle = { ...TOTAL, fmt: 'currency' };
const NOTE: CellStyle = { i: true };
const DATE: CellStyle = { fmt: 'date' };

const heads = (...labels: string[]): CellSpec[] => labels.map((label) => [label, HEAD]);
const blank = (style: CellStyle): CellSpec => ['', style];

function tab(index: number, { name, widths, rows, frozenRows, merges }: TabSpec): Tab {
  const cells: Tab['cells'] = {};
  rows.forEach((row, r) => row.forEach((spec, c) => {
    const [v, s] = typeof spec === 'string' ? [spec] : spec;
    if (v || s) cells[addr(r, c)] = s ? { v, s: { ...s } } : { v };
  }));
  return {
    id: `starter${index + 1}`,
    name,
    cells,
    cols: Object.fromEntries(widths.map((width, c) => [colName(c), width])),
    ...(frozenRows ? { frozenRows } : {}),
    ...(merges ? { merges } : {}),
  };
}

const starter = (id: string, title: string, description: string, ...tabs: TabSpec[]): Starter => ({
  id, title, description, body: { tabs: tabs.map((spec, index) => tab(index, spec)) },
});

// --- Monthly budget ---
const budgetLine = (row: number, name: string, planned: string): CellSpec[] =>
  [name, [planned, MONEY], blank(MONEY), [`=B${row}-C${row}`, MONEY]];
const INCOME: Array<[string, string]> = [['Paycheck', '3200'], ['Other income', '250']];
const EXPENSES: Array<[string, string]> = [
  ['Rent or mortgage', '1200'], ['Utilities', '180'], ['Groceries', '450'], ['Transport', '160'], ['Insurance', '140'],
  ['Phone and internet', '95'], ['Health', '80'], ['Eating out', '150'], ['Subscriptions', '40'], ['Savings', '400'], ['Everything else', '150'],
];
const budgetRows = (): CellSpec[][] => {
  const incomeStart = 9;
  const incomeEnd = incomeStart + INCOME.length - 1;
  const expenseStart = incomeEnd + 4;
  const expenseEnd = expenseStart + EXPENSES.length - 1;
  const incomeTotal = incomeEnd + 1;
  const expenseTotal = expenseEnd + 1;
  const total = (first: number, last: number, label: string): CellSpec[] =>
    [[label, TOTAL], ...['B', 'C', 'D'].map((col): CellSpec => [`=SUM(${col}${first}:${col}${last})`, TOTAL_MONEY])];
  return [
    [['Monthly budget', TITLE]],
    [['Type your plan for the month, then what you really spent.', NOTE]],
    [],
    [['', HEAD], ['Planned', HEAD_RIGHT], ['Actual', HEAD_RIGHT]],
    [['Left over', TOTAL], [`=B${incomeTotal}-B${expenseTotal}`, TOTAL_MONEY], [`=C${incomeTotal}-C${expenseTotal}`, TOTAL_MONEY]],
    [],
    [['Income', { b: true, size: 12 }]],
    [['Source', HEAD], ['Planned', HEAD_RIGHT], ['Actual', HEAD_RIGHT], ['Difference', HEAD_RIGHT]],
    ...INCOME.map(([name, planned], i) => budgetLine(incomeStart + i, name, planned)),
    total(incomeStart, incomeEnd, 'Total income'),
    [['Expenses', { b: true, size: 12 }]],
    [['Category', HEAD], ['Planned', HEAD_RIGHT], ['Actual', HEAD_RIGHT], ['Difference', HEAD_RIGHT]],
    ...EXPENSES.map(([name, planned], i) => budgetLine(expenseStart + i, name, planned)),
    total(expenseStart, expenseEnd, 'Total expenses'),
  ];
};

// --- Expense tracker ---
const CATEGORIES = ['Food', 'Transport', 'Housing', 'Health', 'Fun', 'Other'];
const EXPENSE_ROWS = 40;
const expenseRows = (): CellSpec[][] => {
  const last = EXPENSE_ROWS + 1;
  return [
    [...heads('Date', 'What', 'Category'), ['Amount', HEAD_RIGHT], '', ['By category', HEAD], ['Total', HEAD_RIGHT]],
    ...Array.from({ length: EXPENSE_ROWS }, (_, i): CellSpec[] => {
      const example: CellSpec[] = i === 0 ? [['2026-01-05', DATE], 'Groceries', 'Food', ['54.20', MONEY]]
        : i === 1 ? [['2026-01-06', DATE], 'Bus pass', 'Transport', ['30', MONEY]] : [blank(DATE), '', '', blank(MONEY)];
      const side: CellSpec[] = i < CATEGORIES.length ? ['', CATEGORIES[i], [`=SUMIF(C$2:C$${last},F${i + 2},D$2:D$${last})`, MONEY]]
        : i === CATEGORIES.length ? ['', ['Total', TOTAL], [`=SUM(D2:D${last})`, TOTAL_MONEY]] : [];
      return [...example, ...side];
    }),
  ];
};

// --- Schedule and to-do ---
const TASKS: Array<[string, string, string]> = [
  ['Example: book the room', '[Name]', 'Done'], ['Example: send the invitations', '[Name]', 'In progress'], ['Example: order supplies', '[Name]', 'Not started'],
];
const TASK_ROWS = 30;
const taskRows = (): CellSpec[][] => {
  const status = `D7:D${6 + TASK_ROWS}`;
  return [
    [['Schedule and to-do', TITLE]],
    [['Write Done, In progress or Not started under Status to update the counts.', NOTE]],
    [],
    [['Done', TOTAL], [`=COUNTIF(${status},"Done")`, TOTAL], ['Tasks', TOTAL], [`=COUNTA(A7:A${6 + TASK_ROWS})`, TOTAL], ['Finished', TOTAL], ['=IF(D4=0,0,B4/D4)', { ...TOTAL, fmt: 'percent', dp: 0 }]],
    [],
    heads('Task', 'Who', 'Due', 'Status', 'Notes'),
    ...Array.from({ length: TASK_ROWS }, (_, i): CellSpec[] => {
      const [task, who, state] = TASKS[i] ?? ['', '', ''];
      return [task, who, blank(DATE), state];
    }),
  ];
};
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const weekRows = (): CellSpec[][] => [
  heads('Time', ...DAYS),
  ...Array.from({ length: 12 }, (_, i): CellSpec[] => {
    const hour = i + 8;
    return [[`'${hour % 12 || 12}:00 ${hour < 12 ? 'AM' : 'PM'}`, { b: true }]];
  }),
];

// --- Invoice ---
const LINES = 8;
const invoiceRows = (): CellSpec[][] => {
  const first = 12;
  const last = first + LINES - 1;
  const right: CellStyle = { b: true, align: 'right' };
  return [
    [['Invoice', { b: true, size: 24, color: '#188038' }]],
    ['[Your name or business]', '', ['Invoice number', right], '[Number]'],
    ['[Your address]', '', ['Date', right], blank(DATE)],
    ['[Your email or phone]', '', ['Due', right], blank(DATE)],
    [],
    [['Bill to', { b: true }]],
    ['[Customer name]'],
    ['[Customer address]'],
    ['[Customer email]'],
    [],
    [['Description', HEAD], ['Quantity', HEAD_RIGHT], ['Price', HEAD_RIGHT], ['Amount', HEAD_RIGHT]],
    ...Array.from({ length: LINES }, (_, i): CellSpec[] => {
      const row = first + i;
      const example: CellSpec[] = i === 0 ? ['[What you did or sold]', '2', ['50', MONEY]] : ['', '', blank(MONEY)];
      return [...example, [`=IF(B${row}="","",B${row}*C${row})`, MONEY]];
    }),
    ['', '', ['Subtotal', right], [`=SUM(D${first}:D${last})`, MONEY]],
    ['', '', ['Tax rate', right], ['0', { fmt: 'percent', dp: 1 }]],
    ['', '', ['Tax', right], [`=D${last + 1}*D${last + 2}`, MONEY]],
    ['', '', ['Total', { ...TOTAL, align: 'right' }], [`=D${last + 1}+D${last + 3}`, TOTAL_MONEY]],
    [],
    [['How to pay', { b: true }]],
    ['[Bank details, a payment link, or who to make a check out to]'],
  ];
};

export const SHEET_STARTERS: Starter[] = [
  starter('monthly-budget', 'Monthly budget', 'What you plan to earn and spend, what you really did, and what’s left.',
    { name: 'Budget', widths: [190, 110, 110, 110], rows: budgetRows(), merges: ['A2:D2'] }),
  starter('expense-tracker', 'Expense tracker', 'A list of what you spend, with totals for each category.',
    { name: 'Expenses', widths: [100, 180, 110, 100, 30, 120, 100], rows: expenseRows(), frozenRows: 1 }),
  starter('schedule-to-do', 'Schedule and to-do', 'Tasks with who, when and how far along, and a page for your week.',
    { name: 'To-do', widths: [230, 110, 100, 110, 160, 70], rows: taskRows(), frozenRows: 6, merges: ['A2:E2'] },
    { name: 'Week', widths: [80, ...DAYS.map(() => 120)], rows: weekRows(), frozenRows: 1 }),
  starter('simple-invoice', 'Invoice', 'Items, tax and a total for a customer.',
    { name: 'Invoice', widths: [250, 90, 120, 120], rows: invoiceRows(), merges: ['A26:D26'] }),
];
