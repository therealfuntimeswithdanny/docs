import { DEFAULT_SETTINGS, type FormItem, type FormSettings } from '../forms/model.ts';
import type { Starter } from './view.ts';

// The form templates that come with the app. Text in [brackets] is for the
// person to replace.

type Item = Omit<FormItem, 'id'>;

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
];
