// A small XML reader for the parts of an .xlsx file. Element names lose
// their namespace prefix (x:row becomes row); attribute names keep theirs.

export type XmlNode = { name: string; attrs: Record<string, string>; children: XmlNode[]; text: string };

const decode = (text: string) => text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_m, entity: string) => {
  if (entity[0] === '#') {
    const code = entity[1] === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
    try { return String.fromCodePoint(code); } catch { return ''; }
  }
  return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[entity];
});

const localName = (name: string) => name.slice(name.indexOf(':') + 1);

export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  const tag = /<(\/?)([A-Za-z_][^\s>/]*)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = tag.exec(xml))) {
    const top = stack[stack.length - 1];
    if (match.index > last) top.text += decode(xml.slice(last, match.index));
    last = tag.lastIndex;
    if (match[5] !== undefined) { top.text += match[5]; continue; }
    if (!match[2]) continue;
    const name = localName(match[2]);
    if (match[1]) {
      // Closing tag: pop back to the matching element.
      for (let i = stack.length - 1; i > 0; i -= 1) {
        if (stack[i].name === name) { stack.length = i; break; }
      }
      continue;
    }
    const attrs: Record<string, string> = {};
    const attr = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let a: RegExpExecArray | null;
    while ((a = attr.exec(match[3]))) attrs[a[1]] = decode(a[2] ?? a[3] ?? '');
    const node: XmlNode = { name, attrs, children: [], text: '' };
    top.children.push(node);
    if (!match[4]) stack.push(node);
  }
  return root;
}

export const child = (node: XmlNode | undefined, name: string) => node?.children.find((c) => c.name === name);
export const children = (node: XmlNode | undefined, name: string) => node?.children.filter((c) => c.name === name) || [];
export function find(node: XmlNode | undefined, ...path: string[]): XmlNode | undefined {
  let current = node;
  for (const name of path) current = child(current, name);
  return current;
}
// All text inside a node, in order (rich text runs included).
export const allText = (node: XmlNode | undefined): string => (node ? node.text + node.children.map((c) => (c.name === 'rPh' ? '' : allText(c))).join('') : '');

export const escapeXml = (text: string) => text
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // Characters XML 1.0 doesn't allow.
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
