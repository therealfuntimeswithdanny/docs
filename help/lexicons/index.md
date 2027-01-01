---
order: 7
menu: Overview
---

# Lexicons

For developers: the format of everything AT Drive saves, so that your app can read it or make files of its own. You don't need any of this to use AT Drive.

AT Drive is built on the [AT Protocol](https://atproto.com). Each file is a record on its owner's account, and a [lexicon](https://atproto.com/guides/lexicon) is the schema for one kind of record.

## Two namespaces

- **`cc.coffeencode.docs`** is documents, spreadsheets, comments, folders, tags and settings.
- **`cc.coffeencode.drive`** is presentations, forms, groups, images, private files and brand kits.

AT Drive uses both, and records in one often name records in the other.

## Public or private

Most records are in a **space**, a private part of an account that only certain people can read. Spaces are in public beta in the AT Protocol, so how they work may change.

These are the only ordinary public records. Anyone can read them without signing in:

- [Shared documents](documents.md#shared-document), [spreadsheets](spreadsheets.md#shared-spreadsheet) and [presentations](presentations.md#shared-presentation)
- [Published templates](templates.md) and [likes](templates.md#like)
- [Comments](comments.md)

[Read a public file](reading.md) has an example.

## Using them in your app

- **Ignore fields you don't know**, and keep them if you save the record again. New optional ones get added.
- **Expect anything in a field marked "not checked by the schema".** The description says what AT Drive puts there, but nothing enforces it.
- **Don't change a shared copy.** AT Drive makes it from the private file, and writes over it with each save.

The schemas are also published as records, so tools can [look them up by name](https://atproto.com/specs/lexicon#lexicon-publication-and-resolution). The [JSON files](https://github.com/therealfuntimeswithdanny/docs/tree/main/lexicons) are on GitHub.

## Every lexicon

```lexicons
```
