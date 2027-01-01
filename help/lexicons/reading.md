---
order: 2
---

# Read a public file

A file shared with **Anyone with the link** is a public record, so any app can read it without signing in or asking us.

## From a link to a record

The address of a shared file has the two things you need: the account (a DID) and the record key.

| Address | Collection |
| --- | --- |
| `/app/document/{did}/{key}` | [`cc.coffeencode.docs.share`](documents.md#shared-document) |
| `/app/sheets/{did}/{key}` | [`cc.coffeencode.docs.sheetShare`](spreadsheets.md#shared-spreadsheet) |
| `/app/decks/{did}/{key}` | [`cc.coffeencode.drive.deckShare`](presentations.md#shared-presentation) |
| `/app/document/template/{did}/{key}` | [`cc.coffeencode.docs.templateShare`](templates.md#document-templates) |
| `/app/sheet/template/{did}/{key}` | [`cc.coffeencode.docs.sheetTemplateShare`](templates.md#spreadsheet-templates) |
| `/app/deck/template/{did}/{key}` | [`cc.coffeencode.drive.deckTemplateShare`](templates.md#presentation-templates) |
| `/app/form/template/{did}/{key}` | [`cc.coffeencode.drive.formTemplateShare`](templates.md#form-templates) |

Older template links, such as `/app/deck-templates/{did}/{key}`, redirect to these.

## Get the record

Find the server that hosts the account, then ask it for the record:

```js
async function readRecord(did, collection, rkey) {
  const where = did.startsWith('did:web:')
    ? `https://${did.slice(8)}/.well-known/did.json`
    : `https://plc.directory/${did}`;
  const { service } = await (await fetch(where)).json();
  const host = service.find(({ id }) => id.endsWith('#atproto_pds')).serviceEndpoint;

  const query = new URLSearchParams({ repo: did, collection, rkey });
  const response = await fetch(`${host}/xrpc/com.atproto.repo.getRecord?${query}`);
  if (!response.ok) throw new Error('It was never shared, or sharing was turned off.');
  return (await response.json()).value;
}
```

Pictures and videos are blobs. Get one from the same server with `/xrpc/com.atproto.sync.getBlob`, giving it the `did` and the blob's `cid`.

## Large files

Large spreadsheets and presentations are compressed, because a record can't be very big. Their `workbook` or `deck` then has a `packed` field in place of the usual ones. To open it:

```js
async function unpack(packed) {
  const bytes = Uint8Array.from(atob(packed), (letter) => letter.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).json();
}
```

A presentation is then as usual. A spreadsheet lists its cells by column, as described in [`workbook`](spreadsheets.md#cc.coffeencode.docs.sheet-workbook).

> [!WARNING]
> Limit how much you unpack. A small record from someone you don't know can become a very large one.

## Find files

There's no list of shared files, as each is on its owner's account. To find records as they're made, listen to [Jetstream](https://github.com/bluesky-social/jetstream) for the collections above. Files in a private space never appear there.
