import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ACCENTS, artColors, BACKGROUNDS, cleanEmoji, contrast, dominantColors, type FormLook, lookFonts, lookFrom, mix, MODES, paletteOf, READABLE,
  cleanLink, linkText, type Surface, THEME_FIELDS, THEMES, themeOf, turned, typedLink, withTheme,
} from '../src/client/forms/look.ts';
import { applyKit, kitChanges, kitFrom, kitRecord } from '../src/client/forms/kits.ts';
import { copyOfForm, DEFAULT_SETTINGS, questionsRecord, settingsFrom } from '../src/client/forms/model.ts';
import { googleFonts } from '../src/client/sheets/webFonts.ts';
import { FONTS } from '../src/shared/fonts.ts';
import { fileFromTemplate, newTemplateRecord, publicTemplateRecord, templateFrom } from '../src/shared/templates.ts';

const blob = { $type: 'blob', ref: { $link: 'bafkreibme22gw2h7y2h7tg2fhqotaqjucnbc24deqo72b6mkl2egezxhvy' }, mimeType: 'image/png', size: 70 };
const FULL: FormLook = {
  accent: '#0b6e99', background: '#fbf3e4', pattern: 'dots', mode: 'dark', headingFont: 'Lora', bodyFont: 'Inter', textSize: 'large', align: 'center',
  corners: 'round', cards: 'shadow', buttons: 'square', width: 'wide', strip: 'none',
  cover: { image: blob, alt: 'A lake', height: 'tall', focus: 'top' }, logo: { image: blob, alt: 'Our logo', dark: blob, size: 'large', side: 'right', place: 'title', watermark: true },
  backdrop: { image: blob, fit: 'tile' },
  brand: { name: 'Acme', tagline: 'We make things', url: 'https://acme.example/', footer: 'Thanks', links: [{ label: 'Privacy', url: 'https://acme.example/privacy' }, { url: 'mailto:hi@acme.example' }] },
};

test('a look reads back as it was stored', () => {
  assert.deepEqual(lookFrom(FULL), FULL);
  assert.deepEqual(lookFrom({ cover: { art: 'waves' }, logo: { emoji: '🎉' } }), { cover: { art: 'waves' }, logo: { emoji: '🎉' } });
});

test("a look from someone else's form can't bring anything but a look", () => {
  assert.equal(lookFrom(undefined), undefined);
  assert.equal(lookFrom([]), undefined);
  assert.equal(lookFrom({
    accent: 'red;background:url(//evil)', background: '#fff', pattern: 'constructor', mode: 'sepia', headingFont: "x');color:red", bodyFont: 7,
    textSize: 'huge', align: 'right', strip: true, cover: { art: 'toString', image: 'https://evil.example/x.png' }, logo: { emoji: '<b>' }, extra: 1,
  }), undefined);
  assert.deepEqual(lookFrom({ accent: '#ABCDEF', cover: { art: 'hills', alt: 'ignored', focus: 'top' }, extra: 1 }), { accent: '#abcdef', cover: { art: 'hills' } });
  assert.deepEqual(lookFrom({ cover: { image: blob, art: 'waves' } }), { cover: { image: blob } }, 'a picture replaces a drawing');
});

test('an emoji is found whole in what was typed', () => {
  assert.equal(cleanEmoji('hi 👩‍👩‍👧 there'), '👩‍👩‍👧');
  assert.equal(cleanEmoji('🇳🇴🇸🇪'), '🇳🇴');
  assert.equal(cleanEmoji('❤️'), '❤️');
  assert.equal(cleanEmoji('plain 1 # text'), undefined);
});

test('settings only hold what was changed', () => {
  assert.deepEqual(settingsFrom({ look: {}, submitLabel: ' ', numbers: false, celebrate: 'yes' }), DEFAULT_SETTINGS);
  const settings = settingsFrom({ look: FULL, submitLabel: ' Send it ', thanksHeading: 'Hooray', progressBar: true });
  assert.deepEqual(settings, { ...DEFAULT_SETTINGS, look: FULL, submitLabel: 'Send it', thanksHeading: 'Hooray', progressBar: true });
  assert.deepEqual(settingsFrom(settings), settings);
});

test('copies and templates keep the look', () => {
  const settings = { ...DEFAULT_SETTINGS, look: FULL };
  const form = { title: 'F', description: '', items: [], settings };
  assert.deepEqual((copyOfForm(form, 'now', 'Copy').settings as typeof settings).look, FULL);
  const template = newTemplateRecord('form', { title: 'T', body: form }, 'did:plc:a', 'now');
  const shared = publicTemplateRecord('form', template, 'did:plc:a', 'now');
  const made = fileFromTemplate('form', templateFrom('form', shared), 'did:plc:b', 'now');
  assert.deepEqual((made.settings as typeof settings).look, FULL);
});

// What is written, on what: text on a card and on the page, and on buttons.
function unreadable({ look, surface, ground, what }: { look: FormLook; surface: Surface; ground: string; what: string }): string[] {
  const pairs: Array<[string, string, string]> = [
    ['text', surface.ink, ground], ['muted text', surface.muted, ground], ['links', surface.accent, ground], ['errors', surface.danger, ground],
    ['a filled button', surface.paper, surface.accent], ['a filled button, pointed at', surface.paper, surface.ink], ['a button, pointed at', surface.ink, surface.deep],
  ];
  return pairs.filter(([, a, b]) => contrast(a, b) < READABLE).map(([name, a, b]) => `${what}: ${name} ${a} on ${b} is ${contrast(a, b).toFixed(2)} (${JSON.stringify(look)})`);
}

test('text can be read whatever colors are picked', () => {
  const awkward = ['#ffff00', '#ffffff', '#000000', '#808080', '#767676', '#00ff00', '#ff0000', '#0000ff', '#7f7f00', '#ff69b4', '#1d4ed8'];
  const accents = [undefined, ...ACCENTS.map(([, color]) => color), ...awkward];
  const backgrounds = [undefined, ...BACKGROUNDS.map(([, color]) => color), ...awkward];
  const looks: FormLook[] = THEMES.map((theme) => theme.look);
  for (const accent of accents) for (const background of backgrounds) for (const cards of [undefined, 'plain'] as const) looks.push({ accent, background, cards });
  const bad: string[] = [];
  for (const look of looks) {
    for (const mode of MODES) {
      const { canvas, card, page } = paletteOf(look, mode);
      const paper = look.cards === 'plain' ? canvas : (look.mode ?? mode) === 'light' ? '#ffffff' : mix(canvas, '#ffffff', 0.07);
      bad.push(...unreadable({ look, surface: page, ground: canvas, what: `${mode} page` }), ...unreadable({ look, surface: card, ground: paper, what: `${mode} card` }));
    }
  }
  assert.deepEqual(bad.slice(0, 8), [], `${bad.length} unreadable`);
});

test('the colors on offer are used as they are', () => {
  for (const [name, accent] of ACCENTS) assert.equal(paletteOf({ accent }, 'light').card.accent, accent, name);
  for (const { name, look } of THEMES) if (look.accent && look.mode !== 'dark') assert.equal(paletteOf(look, 'light').card.accent, look.accent, name);
});

test('a form that is always light or dark looks the same to everyone', () => {
  for (const mode of MODES) assert.deepEqual(paletteOf({ accent: '#0b6e99', mode }, 'light'), paletteOf({ accent: '#0b6e99', mode }, 'dark'));
  assert.equal(paletteOf({ background: '#ffffff' }, 'dark').page.scheme, 'dark', 'a white page is dark for people who use dark');
});

test('themes change only what they set, and are recognized', async () => {
  const own: FormLook = { cover: { art: 'waves' }, logo: { emoji: '🌻' }, width: 'wide', textSize: 'large' };
  for (const theme of THEMES) {
    assert.deepEqual(lookFrom(theme.look), Object.keys(theme.look).length ? theme.look : undefined, `${theme.id} is stored as it is written`);
    const look = withTheme(withTheme(own, THEMES[5]), theme);
    assert.equal(themeOf(look)?.id, theme.id);
    assert.deepEqual(look, { ...own, ...theme.look });
  }
  assert.equal(themeOf(undefined)?.id, 'standard');
  assert.equal(themeOf({ ...THEMES[1].look, corners: 'square' }), undefined);
  assert.ok(THEMES.every(({ look }) => Object.keys(look).every((field) => (THEME_FIELDS as readonly string[]).includes(field))));
  const known = new Set([...FONTS, ...(await googleFonts()).map(({ family }) => family)]);
  assert.deepEqual(THEMES.flatMap(({ look }) => lookFonts(look)).filter((font) => !known.has(font)), []);
});

test('drawings and suggestions come from the colors given', () => {
  assert.equal(turned('#ff0000', 120), '#00ff00');
  assert.equal(turned('#808080', 90), '#808080');
  assert.equal(new Set(artColors({ accent: '#1f1f1f' })).size > 1, true);
  const pixels = (...runs: Array<[number, number[]]>) => runs.flatMap(([count, color]) => Array.from({ length: count }, () => color).flat());
  assert.deepEqual(dominantColors(pixels([60, [21, 101, 192, 255]], [30, [255, 179, 0, 255]], [200, [250, 250, 250, 255]], [50, [200, 0, 0, 10]])), ['#1565c0', '#ffb300']);
  assert.deepEqual(dominantColors(pixels([50, [120, 120, 120, 255]])), []);
});

test('a form can only link to web and email addresses', () => {
  for (const url of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', 'blob:https://x.example/1', 'file:///etc', '//x.example', '/app', 'https://bank.example@evil.example/', 'mailto:a@b.c?bcc=x@y.z,\n', 7, undefined]) {
    const clean = cleanLink(url);
    assert.ok(clean === undefined || clean.startsWith('mailto:a@b.c'), `${url} became ${clean}`);
    assert.equal(lookFrom({ brand: { url, links: [{ label: 'x', url }] } })?.brand?.links?.some((link) => !link.url.startsWith('mailto:')) ?? false, false);
  }
  assert.equal(typedLink('example.com'), 'https://example.com/');
  assert.equal(typedLink('example.com:8080/a'), 'https://example.com:8080/a');
  assert.equal(typedLink(' hi@example.com '), 'mailto:hi@example.com');
  assert.equal(typedLink('http://example.com/a?b'), 'http://example.com/a?b');
  for (const typed of ['', 'exam', 'two words.com', 'javascript:alert(1)', 'https://']) assert.equal(typedLink(typed), undefined, typed);
  assert.equal(linkText({ url: 'https://www.example.com/a' }), 'example.com');
  assert.equal(linkText({ url: 'mailto:hi@example.com' }), 'hi@example.com');
  assert.equal(lookFrom({ brand: { links: Array.from({ length: 9 }, () => ({ url: 'https://a.example' })) } })?.brand?.links?.length, 6);
});

test('a brand kit sets its own parts and leaves the rest', () => {
  const form: FormLook = { accent: '#c2185b', background: '#e1effc', corners: 'square', cover: { art: 'hills' }, logo: { emoji: '🌻' }, width: 'wide' };
  const value = { name: ' Acme ', include: ['background', 'nonsense'], look: { ...FULL, headingFont: undefined }, createdAt: '2026-12-22T00:00:00.000Z' };
  const kit = kitFrom('3k', value);
  assert.deepEqual([kit.name, kit.include], ['Acme', ['background']]);
  assert.equal(kit.look.corners, undefined, 'what it does not set is not kept');
  const applied = applyKit(form, kit)!;
  assert.deepEqual([applied.accent, applied.background, applied.backdrop, applied.logo], [FULL.accent, FULL.background, FULL.backdrop, FULL.logo]);
  assert.deepEqual([applied.corners, applied.cover, applied.width], ['square', { art: 'hills' }, 'wide']);
  assert.equal(applyKit(form, { include: [], look: {} })?.logo, undefined, 'a kit without a logo takes the logo away');
  assert.ok(kitChanges(form, kit) && !kitChanges(applied, kit));
  const { width: _w, ...rest } = applied;
  assert.ok(!kitChanges({ width: 'wide', ...rest, logo: { ...applied.logo, image: { size: 70, mimeType: 'image/png', ref: blob.ref, $type: 'blob' } } }, kit), 'the order of fields does not matter');
  assert.deepEqual(kitFrom('3k', kitRecord(kit, 'now')), kit);
});

test('people who answer are not told which kit a form uses', () => {
  const form = { title: 'T', description: '', items: [], settings: { ...DEFAULT_SETTINGS, look: FULL }, brandKit: '3k' };
  assert.ok(!JSON.stringify(questionsRecord(form, 'now')).includes('3k'));
});

test('sign-in covers brand kits', async () => {
  const { default: space } = await import('../lexicons/cc/coffeencode/docs/space.json', { with: { type: 'json' } });
  assert.ok(space.defs.main.collections.includes('cc.coffeencode.drive.brandKit'));
});
