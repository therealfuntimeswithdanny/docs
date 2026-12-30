// AT Forms' data model: the items of a form (questions and layout), its
// settings, and the answers people send. Pure functions only, so the editor,
// the page people answer on, the results and the tests all share them.
//
// A form is a list of items. Questions collect an answer; text, image and
// section items lay the form out, and each section starts a new page (AT Forms
// calls a section a page).

import {
  type Ending, endingsFrom, type LinkValue, linkNamesFrom, linkValuesFrom, type Logic, logicFrom, numberFrom, type Outcome, outcomeFrom, type Score, scoresFrom,
} from './logic.ts';
import { type PlainIcon, plainIcon } from '../../shared/icons.ts';
import { type FormLook, lookFrom } from './look.ts';

export type QuestionType = 'short' | 'paragraph' | 'choice' | 'checkboxes' | 'dropdown' | 'date' | 'time' | 'file';
export type LayoutType = 'text' | 'image' | 'section' | 'score';
export type ItemType = QuestionType | LayoutType;
export type FileKind = 'image' | 'video' | 'document';
export type TextFormat = 'email' | 'url' | 'number';

export type FormItem = {
  id: string;
  type: ItemType;
  title: string;
  // Shown before the title. Images have none.
  icon?: PlainIcon;
  description?: string;
  required?: boolean;
  // choice, checkboxes and dropdown
  options?: string[];
  // One id per option, in the same order, once a rule is about one. Rules hold
  // these, so options can be renamed and moved.
  optionIds?: string[];
  other?: boolean;
  // short and paragraph
  validation?: { format?: TextFormat; maxLength?: number };
  // file
  files?: { types: FileKind[]; max: number };
  // image (a blob ref in the owner's repo)
  image?: unknown;
  alt?: string;
  // score: the id of the one it shows, as people answer
  score?: string;
};

export type FormSettings = {
  accepting: boolean;
  closedMessage: string;
  limitOne: boolean;
  allowEdit: boolean;
  confirmation: string;
  // Only ever false: its owner lets people answer without signing in. Whether
  // they can also takes the rest of the form (takesAnonymous).
  requireSignIn?: false;
  // Set once they could, so deleting the form deletes what they sent.
  hadAnonymous?: boolean;
  // Left out unless the owner changed them.
  submitLabel?: string;
  thanksHeading?: string;
  progressBar?: boolean;
  numbers?: boolean;
  celebrate?: boolean;
  // Shown before the form's title.
  icon?: PlainIcon;
  look?: FormLook;
  // Rules, and where each page leads (see logic.ts and walk.ts).
  logic?: Logic;
  // Endings besides the default one, and what the default one has besides the
  // heading, message and confetti above.
  endings?: Ending[];
  scores?: Score[];
  // The names of the values the form's link can carry.
  linkValues?: string[];
  // When the form stops taking responses by itself (an ISO time).
  closesAt?: string;
  // Scores are kept from respondents until the form closes, and what they send
  // is logged, so changes made afterwards show (see hidden.ts).
  hideScores?: boolean;
  // Set once scores have been hidden, so deleting the form erases its copies.
  hadLog?: boolean;
  // Whether people can have a copy of their response emailed to them, once its
  // owner switches that on.
  emailCopy?: boolean;
  // When the owner switched accepting off (an ISO time).
  closedAt?: string;
};

export type AnswerFile = { file: unknown; name?: string };
// `optionIds`: those of `value` or `values`, in the same order, for a question
// that has them, so an answer still counts once its option is reworded.
export type Answer = { question: string; value?: string; values?: string[]; optionIds?: string[]; other?: string; files?: AnswerFile[] };

// A response as the owner reads it: who sent it, from which record, and when.
export type FormResponse = {
  did: string;
  rkey: string;
  key: string;
  createdAt: string;
  updatedAt: string;
  answers: Map<string, Answer>;
  // For forms with logic: the ending they reached, what they were shown and
  // what they scored.
  outcome?: Outcome;
  // What the link they used carried.
  linkValues?: LinkValue[];
  // The record as stored, to compare with the log.
  record?: unknown;
  // For a form that hides its scores: how it compares with the log (hidden.ts).
  check?: Check;
  sends?: number;
  // A choice that counts isn't one of the options, so it counted as nothing.
  unlisted?: boolean;
};

export type Check = 'verified' | 'changed' | 'deleted' | 'late' | 'unlogged';

export const QUESTION_TYPES: Array<{ type: QuestionType; label: string; icon: string }> = [
  { type: 'short', label: 'Short answer', icon: 'fa-solid fa-grip-lines' },
  { type: 'paragraph', label: 'Paragraph', icon: 'fa-solid fa-align-left' },
  { type: 'choice', label: 'Multiple choice', icon: 'fa-regular fa-circle-dot' },
  { type: 'checkboxes', label: 'Checkboxes', icon: 'fa-regular fa-square-check' },
  { type: 'dropdown', label: 'Dropdown', icon: 'fa-regular fa-square-caret-down' },
  { type: 'date', label: 'Date', icon: 'fa-regular fa-calendar' },
  { type: 'time', label: 'Time', icon: 'fa-regular fa-clock' },
  { type: 'file', label: 'File upload', icon: 'fa-solid fa-cloud-arrow-up' },
];
const QUESTION_TYPE_SET = new Set<string>(QUESTION_TYPES.map((q) => q.type));
const LAYOUT_TYPES = new Set<string>(['text', 'image', 'section', 'score']);

export const FILE_KINDS: Array<{ kind: FileKind; label: string }> = [
  { kind: 'image', label: 'Images' },
  { kind: 'video', label: 'Videos' },
  { kind: 'document', label: 'Documents' },
];
export const MAX_FILES = 10;
export const MAX_OPTIONS = 200;
export const MAX_ITEMS = 300;
export const MAX_SUBMIT_LABEL = 40;
export const MAX_THANKS_HEADING = 200;
// Respondent text is kept within what one record can hold.
export const MAX_ANSWER_LENGTH = 20000;

export const isQuestion = (item: FormItem) => QUESTION_TYPE_SET.has(item.type);
export const hasOptions = (type: ItemType) => type === 'choice' || type === 'checkboxes' || type === 'dropdown';
export const typeLabel = (type: ItemType) => QUESTION_TYPES.find((q) => q.type === type)?.label
  ?? (type === 'text' ? 'Title and description' : type === 'image' ? 'Image' : type === 'score' ? 'Score' : 'Page');

export const DEFAULT_SETTINGS: FormSettings = {
  accepting: true,
  closedMessage: 'This form is no longer accepting responses.',
  limitOne: true,
  allowEdit: true,
  confirmation: 'Your response has been recorded.',
};

export const newItemId = () => Math.random().toString(36).slice(2, 10);

export function newItem(type: ItemType): FormItem {
  const item: FormItem = { id: newItemId(), type, title: '' };
  if (hasOptions(type)) item.options = ['Option 1'];
  if (type === 'file') item.files = { types: ['image', 'video', 'document'], max: 1 };
  if (type === 'section') item.title = 'Untitled page';
  return item;
}

// Options are changed through these, which keep each option's id with it.
export function addOption(item: FormItem, option: string, at = (item.options ??= []).length) {
  (item.options ??= []).splice(at, 0, option);
  item.optionIds?.splice(at, 0, newItemId());
}
export function removeOption(item: FormItem, at: number) {
  item.options?.splice(at, 1);
  item.optionIds?.splice(at, 1);
}
// The ids of an item's options, given out the first time a rule needs them.
export const optionIdsOf = (item: FormItem) => (item.optionIds ??= (item.options || []).map(newItemId));

// --- Reading stored forms defensively ---
const str = (value: unknown, max = MAX_ANSWER_LENGTH) => (typeof value === 'string' ? value.slice(0, max) : '');
const int = (value: unknown, min: number, max: number) =>
  (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : undefined);

export function itemsFrom(value: unknown): FormItem[] {
  const items: FormItem[] = [];
  const ids = new Set<string>();
  for (const entry of Array.isArray(value) ? value.slice(0, MAX_ITEMS) : []) {
    if (!entry || typeof entry !== 'object') continue;
    const raw = entry as Record<string, unknown>;
    const type = typeof raw.type === 'string' && (QUESTION_TYPE_SET.has(raw.type) || LAYOUT_TYPES.has(raw.type)) ? raw.type as ItemType : undefined;
    if (!type) continue;
    let id = typeof raw.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(raw.id) ? raw.id : newItemId();
    while (ids.has(id)) id = newItemId();
    ids.add(id);
    const item: FormItem = { id, type, title: str(raw.title, 5000) };
    const description = str(raw.description);
    if (description) item.description = description;
    const icon = type === 'image' ? undefined : plainIcon(raw.icon);
    if (icon) item.icon = icon;
    if (isQuestion(item) && raw.required === true) item.required = true;
    if (hasOptions(type)) {
      const options = Array.isArray(raw.options) ? raw.options.filter((o): o is string => typeof o === 'string').map((o) => o.slice(0, 1000)) : [];
      item.options = options.slice(0, MAX_OPTIONS);
      const optionIds = Array.isArray(raw.optionIds) ? raw.optionIds.filter((o): o is string => typeof o === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(o)) : [];
      if (options.length && optionIds.length === options.length && new Set(optionIds).size === options.length) item.optionIds = optionIds.slice(0, MAX_OPTIONS);
      if (!item.options.length) item.options = ['Option 1'];
      if (raw.other === true && type !== 'dropdown') item.other = true;
    }
    if (type === 'short' || type === 'paragraph') {
      const v = raw.validation && typeof raw.validation === 'object' ? raw.validation as Record<string, unknown> : {};
      const validation: FormItem['validation'] = {};
      if (type === 'short' && (v.format === 'email' || v.format === 'url' || v.format === 'number')) validation.format = v.format;
      const maxLength = int(v.maxLength, 1, MAX_ANSWER_LENGTH);
      if (maxLength) validation.maxLength = maxLength;
      if (Object.keys(validation).length) item.validation = validation;
    }
    if (type === 'file') {
      const f = raw.files && typeof raw.files === 'object' ? raw.files as Record<string, unknown> : {};
      const types = Array.isArray(f.types) ? FILE_KINDS.map((k) => k.kind).filter((kind) => (f.types as unknown[]).includes(kind)) : [];
      item.files = { types: types.length ? types : ['image', 'video', 'document'], max: int(f.max, 1, MAX_FILES) ?? 1 };
    }
    if (type === 'image') {
      if (raw.image && typeof raw.image === 'object') item.image = raw.image;
      const alt = str(raw.alt, 2000);
      if (alt) item.alt = alt;
    }
    if (type === 'score' && typeof raw.score === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(raw.score)) item.score = raw.score;
    items.push(item);
  }
  return items;
}

export function settingsFrom(value: unknown): FormSettings {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const bool = (key: keyof FormSettings) => (typeof raw[key] === 'boolean' ? raw[key] as boolean : DEFAULT_SETTINGS[key] as boolean);
  const optional: Partial<FormSettings> = {};
  const submitLabel = str(raw.submitLabel, MAX_SUBMIT_LABEL).trim();
  const thanksHeading = str(raw.thanksHeading, MAX_THANKS_HEADING).trim();
  if (submitLabel) optional.submitLabel = submitLabel;
  if (thanksHeading) optional.thanksHeading = thanksHeading;
  for (const key of ['progressBar', 'numbers', 'celebrate', 'hideScores', 'hadLog', 'hadAnonymous'] as const) if (raw[key] === true) optional[key] = true;
  if (raw.requireSignIn === false) optional.requireSignIn = false;
  if (typeof raw.emailCopy === 'boolean') optional.emailCopy = raw.emailCopy;
  const icon = plainIcon(raw.icon);
  if (icon) optional.icon = icon;
  const look = lookFrom(raw.look);
  if (look) optional.look = look;
  const logic = logicFrom(raw.logic);
  if (logic) optional.logic = logic;
  const endings = endingsFrom(raw.endings);
  if (endings) optional.endings = endings;
  const scores = scoresFrom(raw.scores);
  if (scores) optional.scores = scores;
  const linkValues = linkNamesFrom(raw.linkValues);
  if (linkValues) optional.linkValues = linkValues;
  const closesAt = str(raw.closesAt, 40);
  if (closesAt && Number.isFinite(Date.parse(closesAt))) optional.closesAt = closesAt;
  const closedAt = str(raw.closedAt, 40);
  if (closedAt && Number.isFinite(Date.parse(closedAt))) optional.closedAt = closedAt;
  return {
    accepting: bool('accepting'),
    limitOne: bool('limitOne'),
    allowEdit: bool('allowEdit'),
    closedMessage: typeof raw.closedMessage === 'string' ? raw.closedMessage.slice(0, 5000) : DEFAULT_SETTINGS.closedMessage,
    confirmation: typeof raw.confirmation === 'string' ? raw.confirmation.slice(0, 5000) : DEFAULT_SETTINGS.confirmation,
    ...optional,
  };
}

// Whether a form takes responses now. Like the Accepting switch, the closing
// time is applied by AT Forms: no server enforces either.
export const hasClosed = (settings: FormSettings, now = Date.now()) => Boolean(settings.closesAt) && Date.parse(settings.closesAt!) <= now;
export const isOpen = (settings: FormSettings, now = Date.now()) => settings.accepting && !hasClosed(settings, now);

// What only works for someone with an account, in the words of the Settings tab.
export const SIGN_IN_SETTINGS = {
  limitOne: 'Limit to 1 response',
  allowEdit: 'Allow response editing',
  hideScores: 'Hide scores until the form closes',
  emailCopy: 'Offer an email copy',
} as const;
export const settingsNeedingSignIn = (settings: FormSettings) =>
  (Object.keys(SIGN_IN_SETTINGS) as Array<keyof typeof SIGN_IN_SETTINGS>).filter((key) => settings[key]);

// Whether people can answer without signing in. The settings above and file
// questions need an account whatever `requireSignIn` says: people editing a
// form together, or an older app, can leave a form with both.
export const takesAnonymous = (settings: FormSettings, items: FormItem[]) =>
  settings.requireSignIn === false && !settingsNeedingSignIn(settings).length && !items.some((item) => item.type === 'file');

// The options people can be offered: an empty one can't be answered with, and
// two the same can't be told apart. Both happen while a form is being edited.
export const offeredOptions = (item: FormItem) => [...new Set((item.options || []).filter((option) => option.trim()))];

// What the editor says about a question's options.
export function optionProblems(item: FormItem): string[] {
  if (!hasOptions(item.type)) return [];
  const filled = (item.options || []).filter((option) => option.trim());
  return [
    ...(filled.length < (item.options || []).length ? ['An option is empty, so people won’t see it.'] : []),
    ...(new Set(filled).size < filled.length ? ['Two options are the same, so people see only one.'] : []),
  ];
}

// Where each choice in an answer is among a question's options, -1 for one that
// isn't there: by its words, or by its id if it has been reworded since.
export function optionsChosen(item: FormItem, answer: Answer): number[] {
  const chosen = item.type === 'checkboxes' ? answer.values || [] : answer.value ? [answer.value] : [];
  return chosen.map((value, index) => {
    const at = (item.options || []).indexOf(value);
    const id = answer.optionIds?.[index];
    return at < 0 && id !== undefined ? item.optionIds?.indexOf(id) ?? -1 : at;
  });
}

// An answer with its options' ids, all of them or none.
export function withOptionIds(item: FormItem, { optionIds: _old, ...answer }: Answer): Answer {
  if (!hasOptions(item.type) || !item.optionIds) return answer;
  const chosen = optionsChosen(item, answer);
  const ids = chosen.flatMap((at) => item.optionIds![at] ?? []);
  return ids.length && ids.length === chosen.length ? { ...answer, optionIds: ids } : answer;
}

// An answer given earlier, without what the question no longer offers. Left in,
// it can't be seen or unticked, but still stops the form from being sent.
export function fittingAnswer(item: FormItem, answer: Answer): Answer | undefined {
  if (!hasOptions(item.type)) return answer;
  const offered = new Set(offeredOptions(item));
  const out: Answer = { question: answer.question };
  const values = [...new Set(optionsChosen(item, answer).flatMap((at) => (at >= 0 && offered.has(item.options![at]) ? [item.options![at]] : [])))];
  if (item.type === 'checkboxes') { if (values.length) out.values = values; } else if (values.length) [out.value] = values;
  if (item.other && answer.other !== undefined) out.other = answer.other;
  return out.value !== undefined || out.values || out.other !== undefined ? out : undefined;
}

// Items as stored: empty optional fields are left out.
export function storedItems(items: FormItem[]): Record<string, unknown>[] {
  return items.map((item) => {
    const out: Record<string, unknown> = { id: item.id, type: item.type, title: item.title };
    if (item.icon) out.icon = item.icon;
    if (item.description) out.description = item.description;
    if (item.required && isQuestion(item)) out.required = true;
    if (hasOptions(item.type)) out.options = item.options || [];
    if (hasOptions(item.type) && item.optionIds) out.optionIds = item.optionIds;
    if (item.other && (item.type === 'choice' || item.type === 'checkboxes')) out.other = true;
    if (item.validation && (item.validation.format || item.validation.maxLength)) out.validation = { ...item.validation };
    if (item.type === 'file' && item.files) out.files = { types: [...item.files.types], max: item.files.max };
    if (item.type === 'image') {
      if (item.image) out.image = item.image;
      if (item.alt) out.alt = item.alt;
    }
    if (item.type === 'score' && item.score) out.score = item.score;
    return out;
  });
}

// --- Pages ---
// The form's pages: the first holds everything before the first section,
// and each section starts the next one.
export type Page = { section?: FormItem; items: FormItem[] };
export function pagesOf(items: FormItem[]): Page[] {
  const pages: Page[] = [{ items: [] }];
  for (const item of items) {
    if (item.type === 'section') pages.push({ section: item, items: [] });
    else pages[pages.length - 1].items.push(item);
  }
  // A form that opens with a section has nothing on its first page.
  if (pages.length > 1 && !pages[0].items.length) pages.shift();
  return pages;
}

// --- Answers ---
export function isAnswered(item: FormItem, answer: Answer | undefined): boolean {
  if (!answer) return false;
  if (item.type === 'checkboxes') return Boolean(answer.values?.length || answer.other?.trim());
  if (item.type === 'file') return Boolean(answer.files?.length);
  return Boolean(answer.value?.trim() || answer.other?.trim());
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const isUrl = (text: string) => {
  try {
    const url = new URL(text);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch { return false; }
};

// Why an answer can't be sent as it is, or undefined when it can.
export function answerError(item: FormItem, answer: Answer | undefined): string | undefined {
  if (!isQuestion(item)) return undefined;
  if (!isAnswered(item, answer)) {
    const answerable = !hasOptions(item.type) || item.other || offeredOptions(item).length > 0;
    return item.required && answerable ? 'This question is required.' : undefined;
  }
  const a = answer!;
  const value = a.value?.trim() ?? '';
  switch (item.type) {
    case 'short':
    case 'paragraph': {
      const max = item.validation?.maxLength ?? MAX_ANSWER_LENGTH;
      if ((a.value ?? '').length > max) return `Use at most ${max} characters.`;
      const format = item.validation?.format;
      if (format === 'email' && !EMAIL.test(value)) return 'Enter an email address.';
      if (format === 'url' && !isUrl(value)) return 'Enter a link that starts with https://.';
      if (format === 'number' && numberFrom(value) === undefined) return 'Enter a number.';
      return undefined;
    }
    case 'choice':
    case 'dropdown':
      if (a.value && !(item.options || []).includes(a.value)) return 'Choose one of the options.';
      if (!a.value && !(item.other && a.other?.trim())) return 'Choose one of the options.';
      return undefined;
    case 'checkboxes':
      if ((a.values || []).some((v) => !(item.options || []).includes(v))) return 'Choose from the options.';
      if (a.other !== undefined && !item.other) return 'Choose from the options.';
      return undefined;
    case 'date':
      return DATE.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) ? undefined : 'Enter a date.';
    case 'time':
      return TIME.test(value) ? undefined : 'Enter a time.';
    case 'file': {
      const max = item.files?.max ?? 1;
      if ((a.files || []).length > max) return max === 1 ? 'Upload one file.' : `Upload at most ${max} files.`;
      return undefined;
    }
    default:
      return undefined;
  }
}

// The answers as stored in a cc.coffeencode.drive.formResponse record: only
// questions that still exist and have an answer.
export function storedAnswers(items: FormItem[], answers: Map<string, Answer>): Answer[] {
  const out: Answer[] = [];
  for (const item of items) {
    if (!isQuestion(item)) continue;
    const answer = answers.get(item.id);
    if (!isAnswered(item, answer)) continue;
    const a = answer!;
    const stored: Answer = { question: item.id };
    if (item.type === 'checkboxes') {
      if (a.values?.length) stored.values = a.values.filter((v) => (item.options || []).includes(v));
    } else if (item.type === 'file') {
      stored.files = (a.files || []).map((f) => (f.name ? { file: f.file, name: f.name.slice(0, 1000) } : { file: f.file }));
    } else if (a.value?.trim()) {
      stored.value = item.type === 'paragraph' ? a.value : a.value.trim();
    }
    if (item.other && a.other?.trim() && (item.type === 'checkboxes' || !a.value)) stored.other = a.other.trim();
    out.push(withOptionIds(item, stored));
  }
  return out;
}

export function answersFrom(value: unknown): Map<string, Answer> {
  const answers = new Map<string, Answer>();
  for (const entry of Array.isArray(value) ? value : []) {
    if (!entry || typeof entry !== 'object') continue;
    const raw = entry as Record<string, unknown>;
    if (typeof raw.question !== 'string') continue;
    const answer: Answer = { question: raw.question };
    if (typeof raw.value === 'string') answer.value = raw.value.slice(0, MAX_ANSWER_LENGTH);
    if (Array.isArray(raw.values)) answer.values = raw.values.filter((v): v is string => typeof v === 'string');
    // All of them or none: each belongs to the choice in the same place.
    if (Array.isArray(raw.optionIds) && raw.optionIds.length <= MAX_OPTIONS && raw.optionIds.every((o) => typeof o === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(o))) answer.optionIds = raw.optionIds as string[];
    if (typeof raw.other === 'string') answer.other = raw.other.slice(0, MAX_ANSWER_LENGTH);
    if (Array.isArray(raw.files)) {
      answer.files = raw.files.flatMap((f) => {
        if (!f || typeof f !== 'object' || !(f as { file?: unknown }).file) return [];
        const { file, name } = f as { file: unknown; name?: unknown };
        return [typeof name === 'string' ? { file, name } : { file }];
      }).slice(0, MAX_FILES);
    }
    answers.set(answer.question, answer);
  }
  return answers;
}

export const responseKey = (did: string, rkey: string) => `${did} ${rkey}`;
// Among the removed responses, this stands for everything an account sends.
export const allFrom = (did: string) => `${did} *`;
export const isHidden = (hidden: ReadonlySet<string>, response: FormResponse) => hidden.has(response.key) || hidden.has(allFrom(response.did));

export function responseFrom(did: string, rkey: string, value: Record<string, unknown>): FormResponse {
  const createdAt = typeof value.createdAt === 'string' && Number.isFinite(Date.parse(value.createdAt)) ? value.createdAt : '';
  const updatedAt = typeof value.updatedAt === 'string' && Number.isFinite(Date.parse(value.updatedAt)) ? value.updatedAt : createdAt;
  const outcome = outcomeFrom(value.outcome);
  const linkValues = linkValuesFrom(value.linkValues);
  return { did, rkey, key: responseKey(did, rkey), createdAt, updatedAt, answers: answersFrom(value.answers), ...(outcome ? { outcome } : {}), ...(linkValues.length ? { linkValues } : {}) };
}

// An answer as one line of text, for the results and the linked sheet.
export function answerText(item: FormItem, answer: Answer | undefined): string {
  if (!answer) return '';
  switch (item.type) {
    case 'checkboxes':
      return [...(answer.values || []), ...(answer.other?.trim() ? [answer.other.trim()] : [])].join(', ');
    case 'file':
      return (answer.files || []).map((f, i) => f.name || `File ${i + 1}`).join(', ');
    case 'choice':
    case 'dropdown':
      return answer.value || answer.other?.trim() || '';
    default:
      return answer.value ?? '';
  }
}

// --- Files ---
const DOCUMENT_EXTENSIONS = '.pdf,.doc,.docx,.odt,.rtf,.txt,.md,.csv,.tsv,.xls,.xlsx,.ods,.ppt,.pptx,.odp,.pages,.numbers,.key,.json,.zip';
export function fileAccept(kinds: FileKind[]): string {
  return kinds.map((kind) => (kind === 'image' ? 'image/*' : kind === 'video' ? 'video/*' : `${DOCUMENT_EXTENSIONS},application/*,text/*`)).join(',');
}

export function fileKindOf(file: { type: string; name: string }): FileKind | undefined {
  const type = file.type.toLowerCase();
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('application/') || type.startsWith('text/')) return 'document';
  const ext = file.name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0];
  return ext && DOCUMENT_EXTENSIONS.split(',').includes(ext) ? 'document' : undefined;
}

export const fileKindsText = (kinds: FileKind[]) => {
  const names = FILE_KINDS.filter((k) => kinds.includes(k.kind)).map((k) => k.label.toLowerCase());
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}` : names.join('');
};

// --- Summary ---
// `former` is an answer to an option the question no longer has.
export type OptionCount = { label: string; count: number; other?: boolean; former?: boolean };
const MAX_FORMER = 50;
export type QuestionSummary =
  | { kind: 'options'; answered: number; counts: OptionCount[]; others: string[] }
  | { kind: 'text'; answered: number; values: string[] }
  | { kind: 'files'; answered: number; files: Array<{ response: FormResponse; file: AnswerFile }> };

export function summarize(item: FormItem, responses: FormResponse[]): QuestionSummary {
  const answers = responses.map((response) => ({ response, answer: response.answers.get(item.id) }))
    .filter(({ answer }) => isAnswered(item, answer));
  if (hasOptions(item.type)) {
    const options = item.options || [];
    const counts = new Map(options.map((label) => [label, 0]));
    const others: string[] = [];
    const former = new Map<string, number>();
    for (const { answer } of answers) {
      const picked = item.type === 'checkboxes' ? answer!.values || [] : answer!.value ? [answer!.value] : [];
      for (const value of new Set(picked)) {
        if (counts.has(value)) counts.set(value, counts.get(value)! + 1);
        else if (value && (former.has(value) || former.size < MAX_FORMER)) former.set(value, (former.get(value) || 0) + 1);
      }
      const other = answer!.other?.trim();
      if (other && (item.type === 'checkboxes' || !answer!.value)) others.push(other);
    }
    const list: OptionCount[] = [...counts].map(([label, count]) => ({ label, count }));
    for (const [label, count] of former) list.push({ label, count, former: true });
    if (item.other || others.length) list.push({ label: 'Other', count: others.length, other: true });
    return { kind: 'options', answered: answers.length, counts: list, others };
  }
  if (item.type === 'file') {
    return { kind: 'files', answered: answers.length, files: answers.flatMap(({ response, answer }) => (answer!.files || []).map((file) => ({ response, file }))) };
  }
  return { kind: 'text', answered: answers.length, values: answers.map(({ answer }) => answerText(item, answer)) };
}

export function formSearchText(record: Record<string, unknown>): string {
  const parts = [typeof record.description === 'string' ? record.description : ''];
  for (const item of itemsFrom(record.items)) {
    parts.push(item.title, item.description || '', ...(item.options || []));
  }
  return parts.filter(Boolean).join(' ');
}

// The record people with the link read, for one version of a form.
export const questionsRecord = (form: { title: string; description: string; items: FormItem[]; settings: FormSettings }, updatedAt: string) => ({
  updatedAt, title: form.title, description: form.description, items: storedItems(form.items), settings: settingsFrom(form.settings),
});

// A copy of a form: its questions and settings only, never its link,
// responses or linked spreadsheet.
export function copyOfForm(record: Record<string, unknown>, now: string, title: string): Record<string, unknown> {
  const { published: _p, hiddenResponses: _h, sheet: _s, owner: _o, group: _g, reviewers: _r, held: _w, ...rest } = record;
  // A copy starts open, whether or not the original is closed. Nobody has
  // answered it yet, signed in or not, so the server has nothing of it.
  if (rest.settings && typeof rest.settings === 'object') {
    const { closesAt: _c, closedAt: _t, hadAnonymous: _a, hadLog: _l, ...settings } = rest.settings as Record<string, unknown>;
    rest.settings = { ...settings, accepting: true };
  }
  return { ...rest, title, createdAt: now, updatedAt: now };
}
