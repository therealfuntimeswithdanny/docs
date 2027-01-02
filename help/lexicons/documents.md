---
order: 3
---

# Documents

Records for AT Docs. A document's text is in the format of [Leaflet](https://leaflet.pub), `pub.leaflet.document`, with two additions of our own.

## Document

```lexicon
cc.coffeencode.docs.document
```

## Version

```lexicon
cc.coffeencode.docs.version
```

## Shared document

This one is public. [Read a public file](reading.md) shows how to get it.

```lexicon
cc.coffeencode.docs.share
```

## Published posts

A document published as a post isn't one of our records. It's a `site.standard.document` from [Standard.site](https://standard.site), with the document's record key and its text as `pub.leaflet.content`. Its publication is a `site.standard.publication`.

## Video block

Leaflet has no block for uploaded videos, so this is ours.

```lexicon
cc.coffeencode.docs.video
```

## Icon

An app that doesn't know this feature shows the text under it, such as `:mug-saucer:`.

```lexicon
cc.coffeencode.docs.icon
```
