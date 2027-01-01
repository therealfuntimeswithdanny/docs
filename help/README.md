# Editing the help section

Every page at https://docs.coffeencode.cc/help is a Markdown file in this folder. Change a file, commit it, and the next deploy turns it into a web page. You can do it all on github.com, from a phone too: open a file, press the pencil, and commit. Each help page also has an **Edit this page** link at the bottom that opens the right file.

## Where things go

- A folder is a section: `docs/` is `/help/docs`, and `docs/spelling.md` is `/help/docs/spelling`.
- `index.md` is a folder's first page. Its heading names the section.
- To add a page, add a file. It appears in the menu by itself. The menu lists the pages of the section you're in, and the `##` headings of the page you're on. To remove one, delete the file.
- This `README.md` isn't published.
- Search finds new pages and changes by itself. To make a page easier to find, use the words people would type in its title and headings.

## What a page looks like

```markdown
---
order: 3
---

# The page's title

One or two sentences about the page. They're also its description in search results.

## A heading

Text with **bold**, a [link to another page](../drive/sharing.md), and a list:

1. First do this.
2. Then this.

![What the picture shows](../images/drive-share-light.png)

> [!NOTE]
> Something worth knowing. `[!TIP]` and `[!WARNING]` work too.
```

- **`order`** is the page's place in the menu. Pages without one come last, by title. A section's place is the `order` in its `index.md`.
- **`menu`**, beside `order`, is a shorter name for the menu, if the title is long.
- **Links** to other pages are to their files, so they work on GitHub too. Links to the app start with a slash, such as `[Settings](/app/settings)`.
- **HTML** works anywhere in a page, for what Markdown can't do. Scripts in it don't run.

If a link or a picture leads nowhere, the build stops and names the file, and the site stays as it was. A pull request shows this as a failed check before you merge.

## Lexicons

The pages in `lexicons/` describe what the app saves, for developers. A block like this becomes the lexicon's description and fields, taken from its file in [`lexicons/`](../lexicons):

````markdown
```lexicon
cc.coffeencode.docs.folder
```
````

To change what it says about a field, change the `description` in that file. The text around the block is yours to edit here. Each lexicon has to be on one page, so a new one stops the build until you add its block. A `lexicons` block lists them all.

## Pictures

Pictures are in `images/`. One named `something-light.png` is swapped for `something-dark.png` for people who use dark mode, if there is one. Any other name works too, and is shown to everyone.

`npm run help-screenshots` takes them all again from the real app, in light and dark. `npm run help-screenshots -- --only sheets-filter` takes one. What each shows is in [`scripts/screenshots/help.mjs`](../scripts/screenshots/help.mjs).

## Seeing it before it's live

`npm run dev`, then open http://127.0.0.1:8787/help.
