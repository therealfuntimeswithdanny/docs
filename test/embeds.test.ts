import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Node as PMNode } from 'prosemirror-model';
import { EditorState, type Transaction } from 'prosemirror-state';
import {
  BSKY_POST_LINK, embedUrl, frameUrl, mastodonFrom, postUrl, socialEmbedFrom,
} from '../src/shared/embeds.ts';
import { MENUS, withEmbedMenu, withoutMenuItem, type Menu } from '../src/client/editor/chrome.ts';
import { documentToMarkdown } from '../src/client/editor/export.ts';
import { endUndoGroup, historyPlugins, restoreHistory, serializeHistory, undoCommand } from '../src/client/editor/history.ts';
import { docFromLeaflet, leafletBlocksFromDoc } from '../src/client/editor/leaflet.ts';
import { blockToHtml } from '../src/client/editor/preview.ts';
import { schema } from '../src/client/editor/schema.ts';

const canonical = (url: string, service?: string) => {
  const embed = socialEmbedFrom(url, service);
  return embed && postUrl(embed);
};

test('post links in their many forms come down to one address', () => {
  const cases: Array<[string, string]> = [
    ['https://x.com/jack/status/20', 'https://x.com/jack/status/20'],
    ['https://twitter.com/jack/status/20?s=46&t=abc', 'https://x.com/jack/status/20'],
    ['https://mobile.twitter.com/jack/statuses/20/photo/1', 'https://x.com/jack/status/20'],
    ['https://x.com/i/web/status/1234567890123456789', 'https://x.com/i/status/1234567890123456789'],
    ['https://youtu.be/jNQXAC9IVRw?si=tracking&t=1m5s', 'https://www.youtube.com/watch?v=jNQXAC9IVRw&t=65s'],
    ['https://m.youtube.com/watch?app=desktop&v=jNQXAC9IVRw', 'https://www.youtube.com/watch?v=jNQXAC9IVRw'],
    ['https://www.youtube.com/live/jNQXAC9IVRw', 'https://www.youtube.com/watch?v=jNQXAC9IVRw'],
    ['https://www.youtube.com/shorts/jNQXAC9IVRw', 'https://www.youtube.com/shorts/jNQXAC9IVRw'],
    ['https://m.facebook.com/zuck/posts/10102577175875681?__cft__=x', 'https://www.facebook.com/zuck/posts/10102577175875681'],
    ['https://www.facebook.com/permalink.php?story_fbid=pfbid02&id=4&ref=x', 'https://www.facebook.com/permalink.php?story_fbid=pfbid02&id=4'],
    ['https://www.facebook.com/watch/?v=123&ref=sharing', 'https://www.facebook.com/watch/?v=123'],
    ['https://www.facebook.com/reel/123?s=1', 'https://www.facebook.com/reel/123/'],
    ['https://mastodon.social/@Gargron/123/embed', 'https://mastodon.social/@Gargron/123'],
  ];
  for (const [input, expected] of cases) assert.equal(canonical(input), expected, input);
});

test('other addresses are not taken for posts', () => {
  for (const url of [
    'https://x.com/jack', 'https://x.com.evil.example/jack/status/20', 'https://notx.com/jack/status/20',
    'https://evil.example/?u=https://x.com/jack/status/20', 'https://x.com@evil.example/jack/status/20',
    'https://youtube.com/@channel', 'https://youtu.be/short', 'https://youtube.com.evil.example/watch?v=jNQXAC9IVRw',
    'https://www.facebook.com/zuck', 'https://www.facebook.com/share/p/abc123/', 'https://fb.watch/abc/',
    'https://www.facebook.com/plugins/post.php?href=https%3A%2F%2Fevil.example%2Fa%2Fposts%2F1',
    'https://blog.example/@someone/123', 'javascript:alert(1)', 'not a link', '',
  ]) assert.equal(socialEmbedFrom(url), undefined, url);
});

test('a Mastodon post is any server\'s, once the person says it is one', () => {
  assert.equal(canonical('https://hachyderm.io/@name/123', 'mastodon'), 'https://hachyderm.io/@name/123');
  assert.equal(canonical('https://hachyderm.io/users/name/statuses/123', 'mastodon'), 'https://hachyderm.io/@name/123');
  assert.equal(mastodonFrom('https://hachyderm.io/@name@other.example/123'), undefined);
  assert.equal(mastodonFrom('https://localhost/@name/123'), undefined);
});

test('frames load only the service\'s embed page', () => {
  const src = (url: string) => frameUrl(socialEmbedFrom(url)!);
  assert.equal(src('https://x.com/jack/status/20'), 'https://platform.twitter.com/embed/Tweet.html?id=20&dnt=true&theme=light');
  assert.equal(src('https://youtu.be/jNQXAC9IVRw?t=9'), 'https://www.youtube-nocookie.com/embed/jNQXAC9IVRw?start=9');
  assert.match(src('https://www.facebook.com/zuck/posts/1'), /^https:\/\/www\.facebook\.com\/plugins\/post\.php\?href=https%3A%2F%2Fwww\.facebook\.com%2Fzuck%2Fposts%2F1&/);
  assert.match(src('https://www.facebook.com/zuck/videos/1'), /plugins\/video\.php/);
});

const save = (attrs: Record<string, unknown>) => {
  const doc = schema.nodes.doc.create(null, [schema.nodes.title.create(), schema.nodes.embed.create(attrs), schema.nodes.paragraph.create()]);
  return leafletBlocksFromDoc(doc)[0]?.block as Record<string, unknown> & { $type: string };
};
const open = (block: Record<string, unknown>) => docFromLeaflet({ pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks: [{ block }] }] }).child(1);

test('social embeds save as the embed page and reopen as the post', () => {
  for (const [service, url] of [
    ['x', 'https://x.com/jack/status/20'], ['youtube', 'https://www.youtube.com/watch?v=jNQXAC9IVRw&t=65s'],
    ['youtube', 'https://www.youtube.com/shorts/jNQXAC9IVRw'], ['facebook', 'https://www.facebook.com/zuck/posts/1'],
    ['facebook', 'https://www.facebook.com/reel/123/'], ['mastodon', 'https://hachyderm.io/@name/123'],
  ]) {
    const block = save({ service, url });
    assert.equal(block.$type, 'pub.leaflet.blocks.iframe');
    assert.equal(block.url, embedUrl(socialEmbedFrom(url, service)!));
    const node = open(block);
    assert.deepEqual([node.type.name, node.attrs.service, node.attrs.url], ['embed', service, url]);
  }
  assert.equal(open(save({ service: 'facebook', url: 'https://www.facebook.com/zuck/posts/1', height: 640 })).attrs.height, 640);
});

test('a link that is not a post is kept as a link card, and an empty block is dropped', () => {
  assert.deepEqual(save({ service: 'facebook', url: 'https://fb.watch/abc/' }), { $type: 'pub.leaflet.blocks.website', src: 'https://fb.watch/abc/' });
  assert.notEqual(save({ service: 'x', url: '' })?.$type, 'pub.leaflet.blocks.iframe');
});

test('website embeds are left as they were', () => {
  const block = { $type: 'pub.leaflet.blocks.iframe', url: 'https://blog.example/@someone/123', title: 'A page', height: 400 };
  const node = open(block);
  assert.equal(node.attrs.service, '');
  assert.deepEqual(save(node.attrs), block);
});

test('website embeds of these services keep their own settings', () => {
  for (const block of [
    { $type: 'pub.leaflet.blocks.iframe', url: 'https://www.youtube.com/embed/videoseries?list=PL123', title: 'Playlist' },
    { $type: 'pub.leaflet.blocks.iframe', url: 'https://www.youtube.com/embed/live_stream?channel=UC123', title: 'Embedded website' },
    { $type: 'pub.leaflet.blocks.iframe', url: 'https://www.youtube.com/embed/jNQXAC9IVRw?rel=0', title: 'At the zoo', aspectRatio: { width: 4, height: 3 } },
    { $type: 'pub.leaflet.blocks.iframe', url: 'https://www.youtube-nocookie.com/embed/jNQXAC9IVRw', title: 'At the zoo' },
  ]) {
    const node = open(block);
    assert.equal(node.attrs.service, '');
    assert.deepEqual(save(node.attrs), block);
  }
  assert.equal(socialEmbedFrom('https://www.youtube.com/embed/videoseries?list=PL123'), undefined);
});

test('the undo steps of a pasted link survive a reload', () => {
  const create = (doc: PMNode) => EditorState.create({ doc, plugins: historyPlugins() });
  const url = 'https://x.com/jack/status/20';
  const start = schema.nodes.doc.create(null, [schema.nodes.title.create(), schema.nodes.paragraph.create()]);
  let state = create(start);
  const dispatch = (tr: Transaction) => { state = state.apply(tr); };
  const end = () => dispatch(endUndoGroup(state));
  dispatch(state.tr.insert(3, schema.text(url))); end();
  dispatch(state.tr.replaceWith(2, 4 + url.length, [schema.nodes.embed.create({ service: 'x', url }), schema.nodes.paragraph.create()])); end();
  dispatch(state.tr.insertText('after', state.doc.content.size - 1));
  const log = JSON.parse(JSON.stringify(serializeHistory(state, 100_000)));
  state = restoreHistory(log, state.doc, create)!;
  undoCommand(state, dispatch);
  assert.deepEqual([state.doc.child(1).type.name, state.doc.textContent], ['embed', '']);
  undoCommand(state, dispatch);
  assert.deepEqual([state.doc.child(1).type.name, state.doc.textContent], ['paragraph', url]);
  undoCommand(state, dispatch);
  assert.ok(state.doc.eq(start));
});

test('a preview shows a card that contacts X only on a click', () => {
  const html = blockToHtml(save({ service: 'x', url: 'https://x.com/jack/status/20' }));
  assert.ok(html.includes('data-social-load') && html.includes('href="https://x.com/jack/status/20"'));
  assert.ok(!html.includes('<iframe') && !html.includes('platform.twitter.com'));
});

test('Markdown links to the post, not its embed page', () => {
  const markdown = documentToMarkdown({ title: 'T', pages: [{ blocks: [{ block: save({ service: 'x', url: 'https://x.com/jack/status/20' }) }] }] });
  assert.ok(markdown.includes('<https://x.com/jack/status/20>'));
});

test('the Embed menu takes the embeds out of Insert, and only when it is on', () => {
  const ids = (menus: Menu[], id: string) => menus.find((menu) => menu.id === id)?.items.flatMap((item) => (item === 'separator' ? [] : [item.id]));
  assert.equal(ids(MENUS, 'embed'), undefined);
  assert.ok(ids(MENUS, 'insert')!.includes('bskyPost') && ids(MENUS, 'insert')!.includes('embed'));
  const on = withoutMenuItem(withEmbedMenu(MENUS), 'share');
  assert.deepEqual(ids(on, 'embed'), ['xPost', 'facebookPost', 'bskyPost', 'youtubeVideo', 'mastodonPost', 'embed']);
  assert.ok(ids(on, 'insert')!.includes('linkCard') && !ids(on, 'insert')!.includes('bskyPost') && !ids(on, 'insert')!.includes('embed'));
  assert.equal(on[on.findIndex((menu) => menu.id === 'insert') + 1].id, 'embed');
});

test('Bluesky post links are recognized', () => {
  assert.ok(BSKY_POST_LINK.test('https://bsky.app/profile/bsky.app/post/3l6oveex3ii2l'));
  assert.ok(!BSKY_POST_LINK.test('https://bsky.app/profile/bsky.app'));
});
