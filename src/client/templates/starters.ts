import type { Template } from '../../shared/templates.ts';

// The templates that come with the app, after a person's own in the Templates
// row. They are plain data, opened at /app/templates/{id}. Text in [brackets]
// is for the writer to replace.

type Block = Record<string, unknown>;
const bytes = (text: string) => new TextEncoder().encode(text).length;

// Text with **bold** parts, as a Leaflet plaintext and facets.
function rich(source: string): Block {
  let plaintext = '';
  const facets: unknown[] = [];
  source.split('**').forEach((part, index) => {
    const byteStart = bytes(plaintext);
    plaintext += part;
    if (index % 2 && part) facets.push({ index: { byteStart, byteEnd: bytes(plaintext) }, features: [{ $type: 'pub.leaflet.richtext.facet#bold' }] });
  });
  return { plaintext, ...(facets.length ? { facets } : {}) };
}
const wrap = (block: Block) => ({ block });
const text = (source = '') => wrap({ $type: 'pub.leaflet.blocks.text', ...rich(source) });
const heading = (plaintext: string, level = 2) => wrap({ $type: 'pub.leaflet.blocks.header', level, plaintext });
const items = (sources: string[]) => sources.map((source) => ({ content: { $type: 'pub.leaflet.blocks.text', ...rich(source) } }));
const bullets = (...sources: string[]) => wrap({ $type: 'pub.leaflet.blocks.unorderedList', children: items(sources) });
const numbers = (...sources: string[]) => wrap({ $type: 'pub.leaflet.blocks.orderedList', children: items(sources) });
const rule = () => wrap({ $type: 'pub.leaflet.blocks.horizontalRule' });
const table = (...rows: string[][]) => wrap({
  $type: 'pub.leaflet.blocks.table',
  rows: rows.map((cells) => ({ cells: cells.map((cell) => rich(cell)) })),
  headerRow: true,
  borders: true,
  style: 'default',
});

export type Starter = Pick<Template, 'title' | 'description' | 'document'> & { id: string };

const starter = (id: string, title: string, description: string, ...blocks: unknown[]): Starter => ({
  id,
  title,
  description,
  document: { $type: 'pub.leaflet.document', title, pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks }] },
});

export const STARTERS: Starter[] = [
  starter(
    'meeting-notes', 'Meeting notes', 'An agenda, decisions and who is doing what next.',
    text('**Date:** [Date and time]'),
    text('**Attendees:** [Names]'),
    text('**Purpose:** [What this meeting is for, in one sentence]'),
    heading('Agenda'),
    numbers('[First topic]', '[Second topic]', '[Third topic]'),
    heading('Notes'),
    bullets('[Key point]', '[Key point]'),
    heading('Decisions'),
    bullets('[What was decided, and why]'),
    heading('Action items'),
    table(['Action', 'Owner', 'Due'], ['[Task]', '[Name]', '[Date]'], ['[Task]', '[Name]', '[Date]'], ['[Task]', '[Name]', '[Date]']),
    heading('Next meeting'),
    text('[Date, time and place]'),
  ),
  starter(
    'project-plan', 'Project plan', 'The goal, milestones, risks and next steps for a project.',
    text('**Owner:** [Name]'),
    text('**Status:** [Not started, in progress or done]'),
    text('**Target date:** [Date]'),
    heading('Goal'),
    text('[What will be true when this project is finished, and who it helps]'),
    heading('Scope'),
    bullets('**Included:** [What this project covers]', '**Not included:** [What it leaves out]'),
    heading('Milestones'),
    table(['Milestone', 'Owner', 'Due', 'Status'], ['[Milestone]', '[Name]', '[Date]', '[Status]'], ['[Milestone]', '[Name]', '[Date]', '[Status]'], ['[Milestone]', '[Name]', '[Date]', '[Status]']),
    heading('Risks'),
    table(['Risk', 'How likely', 'What we’ll do about it'], ['[Risk]', '[Low, medium or high]', '[Plan]'], ['[Risk]', '[Low, medium or high]', '[Plan]']),
    heading('Next steps'),
    numbers('[Next step]', '[Next step]', '[Next step]'),
  ),
  starter(
    'letter', 'Letter', 'A formal letter with addresses, a greeting and a sign-off.',
    text('[Your name]'),
    text('[Street address]'),
    text('[City, region and postal code]'),
    text('[Date]'),
    text('[Recipient’s name]'),
    text('[Title, organization]'),
    text('[Street address]'),
    text('[City, region and postal code]'),
    text('Dear [Recipient’s name],'),
    text('[Say why you are writing in the first sentence or two.]'),
    text('[Give the details: background, dates, and anything the reader needs in order to act.]'),
    text('[Say what you would like to happen next, and how to reach you.]'),
    text('Sincerely,'),
    text('[Your name]'),
  ),
  starter(
    'resume', 'Resume', 'One page of experience, education and skills.',
    text('[City, region] | [Phone] | [Email] | [Website or handle]'),
    text('[Two or three sentences on what you do, what you’re good at and what you’re looking for.]'),
    rule(),
    heading('Experience'),
    heading('[Job title], [Company]', 3),
    text('[Start date] to [end date], [location]'),
    bullets('[Something you did, and its result, with a number if you have one]', '[Something you did, and its result]', '[Something you did, and its result]'),
    heading('[Job title], [Company]', 3),
    text('[Start date] to [end date], [location]'),
    bullets('[Something you did, and its result]', '[Something you did, and its result]'),
    heading('Education'),
    heading('[Degree or certificate], [School]', 3),
    text('[Year finished]'),
    heading('Skills'),
    bullets('**[Area]:** [Skill, skill, skill]', '**[Area]:** [Skill, skill, skill]'),
  ),
];

export const starterFor = (id: string) => STARTERS.find((entry) => entry.id === id);
