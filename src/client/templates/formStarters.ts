import { DEFAULT_SETTINGS, type FormItem, type FormSettings } from '../forms/model.ts';
import type { Starter } from './view.ts';

// The form templates that come with the app. Text in [brackets] is for the
// person to replace.

// Rules and scores name questions by id, so those starters set theirs.
type Item = Omit<FormItem, 'id'> & { id?: string };

const starter = (id: string, title: string, description: string, intro: string, items: Item[], settings: Partial<FormSettings> = {}): Starter => ({
  id,
  title,
  description,
  body: {
    description: intro,
    items: items.map((item, index) => ({ id: `q${index + 1}`, ...item })),
    settings: { ...DEFAULT_SETTINGS, ...settings },
  },
});
const withLogic = (made: Starter): Starter => ({ ...made, feature: 'formLogic' });

// A quiz question worth a point, with the right option's number.
const quiz = (id: string, title: string, options: string[], right: number) => ({
  item: { id, type: 'choice', title, required: true, options, optionIds: options.map((_, index) => `${id}-${index + 1}`) } satisfies Item,
  part: { question: id, points: { [`${id}-${right}`]: '1' } },
});
const QUIZ = [
  quiz('planet', 'Which planet is closest to the Sun?', ['Venus', 'Mercury', 'Mars', 'Earth'], 2),
  quiz('ocean', 'Which ocean is the largest?', ['Atlantic', 'Indian', 'Pacific', 'Arctic'], 3),
  quiz('gold', 'What is the chemical symbol for gold?', ['Ag', 'Go', 'Gd', 'Au'], 4),
  quiz('sides', 'How many sides does a hexagon have?', ['Six', 'Five', 'Eight', 'Seven'], 1),
  quiz('peru', 'Which country is Machu Picchu in?', ['Chile', 'Peru', 'Bolivia', 'Mexico'], 2),
];

export const FORM_STARTERS: Starter[] = [
  starter('feedback-survey', 'Feedback survey', 'What people thought, what worked and what to change.',
    'Thanks for taking a few minutes. Your answers help us do better next time.', [
      { type: 'choice', title: 'Overall, how was it?', required: true, options: ['Excellent', 'Good', 'Fair', 'Poor'] },
      { type: 'checkboxes', title: 'What worked well?', options: ['[First thing]', '[Second thing]', '[Third thing]'], other: true },
      { type: 'paragraph', title: 'What should we change?' },
      { type: 'choice', title: 'Would you recommend it to a friend?', options: ['Yes', 'Maybe', 'No'] },
      { type: 'paragraph', title: 'Anything else?' },
    ], { confirmation: 'Thank you for your feedback.' }),
  starter('event-rsvp', 'Event RSVP', 'Who’s coming, how many they’re bringing and what they can eat.',
    '[Event name]\n[Date and time]\n[Place]', [
      { type: 'short', title: 'Your name', required: true },
      { type: 'choice', title: 'Can you come?', required: true, options: ['Yes, I’ll be there', 'Maybe', 'No, I can’t make it'] },
      { type: 'dropdown', title: 'How many people are coming, including you?', options: ['1', '2', '3', '4', '5 or more'] },
      { type: 'checkboxes', title: 'Is there anything you don’t eat?', options: ['Meat', 'Dairy', 'Gluten', 'Nuts'], other: true },
      { type: 'paragraph', title: 'Questions or notes for the host' },
    ], { confirmation: 'Thanks for letting us know. You can change your answer until the event.' }),
  starter('contact-form', 'Contact form', 'A way for people to send you a message.',
    'Send us a message and we’ll get back to you.', [
      { type: 'short', title: 'Your name', required: true },
      { type: 'short', title: 'Email', description: 'So we can reply to you.', required: true, validation: { format: 'email' } },
      { type: 'dropdown', title: 'What is it about?', options: ['A question', 'A problem', 'An idea', 'Something else'] },
      { type: 'paragraph', title: 'Your message', required: true },
    ], { limitOne: false, confirmation: 'Thanks, we got your message.' }),
  withLogic(starter('event-paths', 'Event sign-up with paths', 'Speakers and listeners each get their own questions and their own ending.',
    '[Event name]\n[Date and time]\n[Place]', [
      { id: 'name', type: 'short', title: 'Your name', required: true },
      { id: 'role', type: 'choice', title: 'Are you coming to speak or to listen?', required: true, options: ['Speak', 'Listen'], optionIds: ['speak', 'listen'] },
      { id: 'talk', type: 'section', title: 'Your talk' },
      { id: 'topic', type: 'short', title: 'What is your talk called?', required: true },
      { id: 'about', type: 'paragraph', title: 'What is it about?', description: 'Two or three sentences for the schedule.' },
      { id: 'length', type: 'choice', title: 'How long do you need?', options: ['5 minutes', '15 minutes', '30 minutes'] },
      { id: 'seat', type: 'section', title: 'Your seat' },
      { id: 'guests', type: 'dropdown', title: 'How many people are coming, including you?', options: ['1', '2', '3', '4'] },
      { id: 'hoping', type: 'paragraph', title: 'What are you hoping to hear about?' },
    ], {
      logic: {
        rules: [
          { id: 'speak', match: 'all', when: [{ question: 'role', op: 'any', options: ['speak'] }], then: 'go', page: 'talk' },
          { id: 'listen', match: 'all', when: [{ question: 'role', op: 'any', options: ['listen'] }], then: 'go', page: 'seat' },
        ],
        after: [{ from: 'talk', ending: 'speaker' }, { from: 'seat', ending: 'listener' }],
      },
      endings: [
        { id: 'speaker', heading: 'Thanks for offering to speak', message: 'We’ll be in touch about the schedule.' },
        { id: 'listener', heading: 'See you there', message: 'Your seat is saved.', confetti: true },
      ],
    })),
  withLogic(starter('quiz', 'Quiz with a score', 'A point for each right answer, and an ending that depends on the score.',
    'Five quick questions. You’ll see your score at the end.', QUIZ.map(({ item }) => item), {
      submitLabel: 'See my score',
      allowEdit: false,
      thanksHeading: 'Not bad at all',
      confirmation: 'You know your way around a quiz.',
      logic: {
        rules: [
          { id: 'full', match: 'all', when: [{ score: 'score', op: 'eq', value: '5' }], then: 'ending', ending: 'full' },
          { id: 'low', match: 'all', when: [{ score: 'score', op: 'lt', value: '3' }], then: 'ending', ending: 'low' },
        ],
        after: [],
      },
      scores: [{ id: 'score', name: 'Your score', outOf: true, parts: QUIZ.map(({ part }) => part) }],
      endings: [
        { id: '@default', scores: ['score'] },
        { id: 'full', heading: 'Full marks!', message: 'Every answer was right.', confetti: true, scores: ['score'] },
        { id: 'low', heading: 'Better luck next time', message: 'Thanks for playing.', scores: ['score'] },
      ],
    })),
  withLogic(starter('price-quote', 'Price quote', 'Options with prices, how many, and a total that adds up as people answer.',
    '[What you offer]\nChoose what you need to see an estimate.', [
      { id: 'package', type: 'choice', title: 'Which one would you like?', required: true, options: ['Small', 'Medium', 'Large'], optionIds: ['small', 'medium', 'large'] },
      { id: 'quantity', type: 'short', title: 'How many?', required: true, validation: { format: 'number' } },
      { id: 'extras', type: 'checkboxes', title: 'Anything extra?', options: ['Gift wrapping', 'Rush delivery'], optionIds: ['wrap', 'rush'] },
      { id: 'estimate', type: 'score', title: 'Estimated total', score: 'total' },
      { id: 'name', type: 'short', title: 'Your name', required: true },
      { id: 'email', type: 'short', title: 'Email', description: 'So we can send you a quote.', required: true, validation: { format: 'email' } },
    ], {
      limitOne: false,
      submitLabel: 'Get my quote',
      thanksHeading: 'Thanks, here’s your estimate',
      confirmation: 'We’ll email you to confirm the price. You can book a time now if you like.',
      scores: [{
        id: 'total', name: 'Total', before: '$', parts: [
          { question: 'package', points: { small: '20', medium: '35', large: '50' }, times: 'quantity' },
          { question: 'extras', points: { wrap: '5', rush: '15' } },
        ],
      }],
      endings: [{ id: '@default', scores: ['total'], button: { label: '[Book a time]', url: 'https://example.com/' } }],
    })),
];
