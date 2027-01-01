import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSvg, plainSvg } from '../src/client/svg.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"/>';
const file = (text: string, type = 'image/svg+xml') => new File([text], 'a.svg', { type });

test('an SVG is known by how it begins', () => {
  for (const before of ['', '\uFEFF \n', '<?xml version="1.0"?>\n', '<!-- a > b --><!---->', '<?xml version="1.0"?><!DOCTYPE svg PUBLIC "a" "b">', '<!DOCTYPE svg [ <!ENTITY x "y"> ]>\n']) assert.ok(isSvg(bytes(before + SVG)), before);
  for (const not of ['', '<?xml version="1.0"?><rss/>', '<html><svg/></html>', 'text <svg>', '<svgs>', '<!-- <svg>', '<?xml']) assert.ok(!isSvg(bytes(not)), not);
});

test('only an XML declaration is taken off, and only from an SVG', async () => {
  const plain = await plainSvg(file(`\uFEFF<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<!-- é -->${SVG}`, 'text/xml'));
  assert.equal(await plain.text(), `<!-- é -->${SVG}`);
  assert.equal(plain.type, 'image/svg+xml');
  assert.equal(plain.name, 'a.svg');
  for (const same of [file(SVG), file('<?xml version="1.0"?><rss/>', 'application/xml'), file(`<?xml version="1.0" encoding="ISO-8859-1"?>${SVG}`), file(`<?xml version="1.0"?>${SVG}`, 'image/png')]) assert.equal(await plainSvg(same), same);
});
