// A document with some of everything in it, as it's stored.
const F = 'pub.leaflet.richtext.facet', B = 'pub.leaflet.blocks.';
export const picture = { $type: 'blob', ref: { $link: 'bafkrei' }, mimeType: 'image/png', size: 10 };
const facet = (...features: unknown[]) => [{ index: { byteStart: 0, byteEnd: 2 }, features }];
const styled = facet(
  { $type: `${F}#bold` }, { $type: `${F}#link`, uri: 'https://example.com/a' }, { $type: `${F}#highlight` },
);
const list = [{ content: { $type: `${B}text`, plaintext: 'one', facets: styled }, children: [{ content: { plaintext: 'two' } }] }];
export const sampleDocument = {
  title: 'A title',
  pages: [{
    blocks: [
      { alignment: '#textAlignCenter', indent: true, lineHeight: 150, block: { $type: `${B}text`, plaintext: 'Hello', facets: styled } },
      { block: { $type: `${B}text`, plaintext: 'Who', facets: facet({ $type: `${F}#didMention`, did: 'did:plc:a' }) } },
      { block: { $type: `${B}text`, plaintext: 'Cup', facets: facet({ $type: 'cc.coffeencode.docs.icon', name: 'mug-saucer', style: 'solid', color: '#ff0000', size: 150 }) } },
      { alignment: '#textAlignRight', block: { $type: `${B}header`, level: 2, plaintext: 'Heading' } },
      { block: { $type: `${B}blockquote`, plaintext: 'Quote' } },
      { block: { $type: `${B}code`, plaintext: 'code', language: 'js' } },
      { block: { $type: `${B}unorderedList`, children: list } },
      { block: { $type: `${B}orderedList`, startIndex: 3, children: list } },
      { alignment: '#textAlignCenter', block: { $type: `${B}image`, image: picture, alt: 'A cat', aspectRatio: { width: 4, height: 3 } } },
      { block: { $type: 'cc.coffeencode.docs.video', video: picture, alt: 'A film', aspectRatio: { width: 16, height: 9 } } },
      { block: { $type: `${B}iframe`, url: 'https://example.com/page', title: 'A page', height: 400 } },
      { block: { $type: `${B}iframe`, url: 'https://example.com/a.mp4', title: 'A clip' } },
      { block: { $type: `${B}iframe`, url: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', title: 'YouTube video', aspectRatio: { width: 16, height: 9 } } },
      { block: { $type: `${B}iframe`, url: 'https://mastodon.social/@someone/123456/embed', title: 'Mastodon post', height: 300 } },
      { block: { $type: `${B}website`, src: 'https://example.com', title: 'Site', description: 'About' } },
      { block: { $type: `${B}button`, url: 'https://example.com', text: 'Go' } },
      { block: { $type: `${B}bskyPost`, postRef: { uri: 'at://did:plc:a/app.bsky.feed.post/3abc', cid: 'bafy' } } },
      { block: { $type: `${B}math`, tex: 'x^2' } },
      { block: { $type: `${B}table`, headerRow: true, borders: false, style: 'striped', columnAlignments: ['center', 'right'], rows: [{ cells: [{ plaintext: 'a', facets: styled }, { plaintext: 'b' }] }] } },
    ],
  }],
};
