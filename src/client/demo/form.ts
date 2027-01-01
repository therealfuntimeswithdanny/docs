import { DEFAULT_SETTINGS, type FormItem, type FormSettings } from '../forms/model.ts';
import type { DemoResponse } from './store.ts';

// The form in the AT Forms demo, and answers to it from people who don't exist.

const items: FormItem[] = [
  { id: 'name', type: 'short', title: 'Your name', required: true },
  { id: 'shift', type: 'choice', title: 'Which shift can you do?', required: true, options: ['Early, 9:00 to 10:30', 'Late, 10:30 to 12:00', 'Both'] },
  { id: 'bring', type: 'checkboxes', title: 'What can you bring?', options: ['Gloves', 'Bags', 'A car', 'Snacks'], other: true },
  { id: 'notes', type: 'paragraph', title: 'Anything we should know?', description: 'Allergies, accessibility, or a song request for the walk back.' },
];
const settings: FormSettings = { ...DEFAULT_SETTINGS, look: { accent: '#0f766e', background: '#e3f4f1', cover: { art: 'waves' }, logo: { emoji: '🌊' } } };

const PEOPLE: Array<[string, string, string[], string]> = [
  ['Maya', 'Both', ['Gloves', 'A car'], 'I can give three people a lift.'],
  ['Sam', 'Early, 9:00 to 10:30', ['Bags'], ''],
  ['Ines', 'Late, 10:30 to 12:00', ['Snacks', 'Gloves'], 'No nuts for me, please.'],
  ['Theo', 'Both', ['Snacks'], 'I\'m bringing soup.'],
  ['Priya', 'Early, 9:00 to 10:30', ['Gloves', 'Bags', 'A car'], ''],
  ['Jo', 'Early, 9:00 to 10:30', ['Gloves'], 'First time, so point me at a job!'],
];

export const title = 'Coast cleanup sign-up';
export const contents = (): Record<string, unknown> => ({ description: 'Join us at Pebble Cove on Saturday. Tell us when you can come, and what you can bring.', items, settings, published: true });
export const people = PEOPLE.map(([name]) => ({ did: `did:plc:demo-${name.toLowerCase()}`, name }));
export const responses = (): DemoResponse[] => PEOPLE.map(([name, shift, bring, notes], i) => {
  const at = new Date(Date.now() - (PEOPLE.length - i) * 5_400_000).toISOString();
  return { did: people[i].did, record: { createdAt: at, updatedAt: at, answers: [
    { question: 'name', value: name }, { question: 'shift', value: shift }, { question: 'bring', values: bring }, ...(notes ? [{ question: 'notes', value: notes }] : []),
  ] } };
});
