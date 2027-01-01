---
order: 8
---

# Comments

A comment on a shared file is a public record on the account of whoever wrote it. It points to the file, and the file doesn't list it.

## Comment

To find the comments on a file, ask an index of links between records, such as [Constellation](https://constellation.microcosm.blue), for records that point to it. AT Drive does that too:

```
https://constellation.microcosm.blue/xrpc/blue.microcosm.links.getBacklinks
  ?subject=at://did:plc:…/cc.coffeencode.docs.share/3k…
  &source=cc.coffeencode.docs.comment:subject.uri
```

Before you show one, read the shared file. Show comments only if `allowComments` is true, and leave out any that are in `hiddenComments`.

```lexicon
cc.coffeencode.docs.comment
```
