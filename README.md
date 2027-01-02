# AT Drive: Docs

A private, Google Docs–style editor for AT Protocol accounts. Sign in with any
Bluesky or self-hosted PDS account and write documents that only you can read.
Nothing is stored on our servers: every document lives in a private
[space](https://atproto.com/guides/spaces) on your own PDS.

Live at **https://docs.coffeencode.cc**. The landing page is at `/`; the app
is at `/app/docs`, with `/app` listing every file and folder, and documents at `/app/document/<rkey>`. **AT Drive: Sheets**,
the spreadsheet side, lists your spreadsheets at `/app/sheets` and opens one at
`/app/sheets/<rkey>`. **AT Forms** builds forms at `/app/forms` and
`/app/forms/<rkey>`; people answer one at `/app/forms/<owner DID>/<rkey>`.
**AT Deck** makes presentations, at `/app/decks` and `/app/decks/<rkey>`.

## Demos

`/demo/docs`, `/demo/sheets`, `/demo/decks` and `/demo/forms`, linked from the site's
pages, open each app's real editor with a sample file in it, without signing in
(`src/client/demo/`). Changes stay in that tab's memory and are gone when it's closed
or reloaded: `DemoStore` stands in for `DocsStore` and has no account to reach. What
needs an account, such as sharing or sending a form, offers to get started instead. A
new menu item that needs one goes in `DEMO_HIDDEN` (`src/client/demo/state.ts`).

## Help pages

The pages at `/help` are the Markdown files in [`help/`](help/README.md), one file
for each page. `npm run build` turns them into HTML (`scripts/help.mjs`), so a change
merged on GitHub is live after the next deploy. The build stops, and lists what to
fix, when a link leads nowhere or a picture is missing. When a feature changes, change
its help page in the same pull request. The reference at `/help/lexicons`
comes from the files in `lexicons/` (`scripts/lexiconDocs.mjs`), and a new lexicon needs
a block on one of its pages. The header and footer come from
`public/landing/pricing.html`. Search (`public/help-search.js`) looks through
`/help/search.json`, which the build makes from the pages, in the browser.

## Feature flags and Settings

Each feature that isn't finished has a stage in [`app.config.json`](app.config.json)
(`features`), changed by editing it and deploying:

| Stage | What people see |
| --- | --- |
| `off` | Hidden, and nobody can turn it on |
| `alpha` | Off until someone turns it on in Settings, under "Alpha (experimental)", which warns it may change or lose work |
| `beta` | The same, under "Beta features" |
| `on` | Shipped to everyone; the toggle is gone |

Today AT Sheets is beta; AT Deck, templates, groups, Atmosphere Groups, custom domains, publishing, images and private files are alpha; and
everything else, AT Forms included, has shipped; the document editor itself has no flag. A feature that's off is hidden from its
owner only: answering a form and opening a shared link always work, and
nothing is deleted. A form that already has logic keeps its logic controls. Choices are saved in the `cc.coffeencode.docs.settings`
record (below), so they follow the account. Settings, at `/app/settings`, also
shows the account and picks the theme (System, Light or Dark). The flags live
in `src/shared/features.ts`.

## What it does

- A list of your documents with new, rename, make a copy and delete; search
  over titles and text (with a snippet of each match); and sorting by last
  modified, title or date created.
- A rich editor: headings, lists, quotes, code, tables, images, math,
  website embeds, link cards, buttons, Bluesky posts and @mentions.
- Font Awesome icons, from the toolbar, the slash menu or by typing `:name:`,
  with their own color, size and turn. The search box (`src/client/icons/`) is
  the same in every app, and finds [Blue Emoji](#blue-emoji) too.
- Social embeds: X, Facebook, YouTube and Mastodon, from the Embed menu,
  the slash menu, or by pasting a link on an empty line. X, Facebook and
  YouTube show a card and contact the service only when someone clicks. They
  are saved as `pub.leaflet.blocks.iframe` blocks; `src/shared/embeds.ts` reads
  and writes the addresses.
- Find and replace, outline, word count, keyboard shortcuts, slash menu,
  and a spelling and grammar checker that runs in your browser
  ([Harper](https://writewithharper.com)).
- Autosave every 15 seconds, with a local backup in case you go offline.
- Open in two tabs or on two devices, what you type in one shows up in the other
  (Live editing, below). When that can't be used, it never saves over a newer
  version: it asks, and what you typed can be kept as a copy
  (`src/client/elsewhere.ts`). A host can't be told to write a record only if it
  hasn't changed, so each save reads it first.
- Version history: a version every minute while you write, plus named
  versions you can view and restore.
- Templates (alpha): save a document, spreadsheet or form as a private
  template, start new ones from it or from a built-in starter, and publish it by link (see
  [Templates](#templates)). People find published ones in the
  [template marketplace](#template-marketplace).
- Import Markdown or Word files. Download as PDF (through the print dialog),
  Word, Markdown or a standalone web page.

### AT Drive: Sheets

- A Sheets tab on the home page with the same new, import, move, tag, rename,
  copy, delete and search (over titles and cell text). Folders and tags are
  shared with documents, and a folder shows both.
- A grid with formulas: about 150 functions (`SUM`, `AVERAGE`, `IF`, `IFS`,
  `VLOOKUP`, `XLOOKUP`, `INDEX`/`MATCH`, `SUMIFS`, `COUNTIFS`, `TEXT`, dates and
  more), references to other sheets (`'Sheet 2'!A1:B9`), autocomplete with help
  for each function, and click-to-reference while typing a formula. Errors show
  as `#DIV/0!`, `#REF!`, `#NAME?`, `#CIRC!` and so on.
- Formatting: bold, italic, underline, strikethrough, text and fill color,
  alignment, number formats (number, currency in $, £, €, ¥ or as typed, percent, date, date and time, time or hours, text) with
  more or fewer decimals, merged cells, column widths and frozen rows and
  columns.
- Font Awesome icons and Blue Emoji in cells, before the text (`icon` and `iconColor` in the
  cell's formatting, so they're copied, sorted and undone with it). Excel and
  CSV downloads leave them out.
- Multiple sheets (tabs): add, rename, duplicate, reorder and delete. Inserting
  or deleting rows and columns, sorting, copy and paste, fill down and right
  all rewrite formulas the way you'd expect, and formulas follow cells that are
  cut and pasted.
- Find and replace (in what's typed, not in formulas), undo and redo, keyboard shortcuts, a Sum / Average / Count
  of the selection, and the same autosave, local backup and version history as
  documents.
- Up to 3 MB in one spreadsheet, 50,000 rows by 200 columns a sheet. An account
  takes about 1 MB for a record, so anything over 136 KB is stored compressed
  (`src/shared/packedSheet.ts`): `workbook` is then `{ packed, about }`, where
  `about` is the text for link previews. That's enough for nearly any 3 MB of
  numbers, words and formulas; long random codes, which barely compress, reach
  the limit sooner.
- Import CSV, TSV or Excel (`.xlsx`) files; download as Excel (all sheets, with
  formulas and formatting) or the current sheet as CSV.
- Dates typed or pasted go by the person's own order (Format, "I type dates day
  first"; at first, what's usual where they are) and are kept as `2026-03-05`, with
  how they were written in the cell's formatting (`src/client/sheets/dates.ts`). A
  column in a CSV file goes by those of its dates that can only be one way around.
- Dropdown lists (Data, Dropdown list) of what's typed or what's in some cells, and
  conditional formatting (Format) by value, duplicates, a formula, a color scale or
  whole rows by one column. Both are `rules` of a sheet, about ranges of cells that
  go along with inserted and deleted rows (`src/client/sheets/rules.ts`). Copying a
  cell doesn't copy its list. They go to Excel files and back, but for typed lists
  over 255 characters or with commas in them, which Excel has no place for.
- Borders (Format, Borders, or the toolbar): six kinds of line in any color, each
  kept on one of the two cells beside it, so the last one put there counts
  (`src/client/sheets/borders.ts`). A sheet with borders prints without the grid's
  own lines. Text wraps to its column and can have new lines in it, and is at the
  top, middle or bottom of its row. Rows are as tall as their text, which the
  browser lays out once to tell (`src/client/sheets/lines.ts`); they aren't resized
  by hand. All of it goes to Excel files and back.
- Filters (Data, Filter): a button on each heading sorts, and picks rows by their
  values or a condition. One for each sheet, the same for everyone in it, stored as
  the sheet's `filter` (`src/client/sheets/filters.ts`). Hidden rows are left alone:
  copying, pasting, filling, formatting and deleting only take those that show, and
  charts, printing and `SUBTOTAL` leave them out. A row written in stays until the
  filter is applied again, and rows added right under it become part of it. Goes to
  Excel files and back.
- Print, or save as PDF, the sheet that's open (`src/client/sheets/print.ts`):
  frozen rows on every page, wide sheets over several, and charts after the cells.
- Share by link, for reading or commenting, like documents (below). Comments are
  on cells, and stay with them when rows and columns move.
- Edit one with other people at the same time (Live editing, below).

- Charts (Insert, Chart, or the toolbar): column, bar, line, area, pie, donut
  and scatter. A chart is made from the cells picked, or from the table around
  the selected one, and changes when they do. The panel beside it sets the
  title, the cells (on any sheet, whole columns too), which way they're read,
  colors, stacking and written values. Drag it or its corners, or use the arrow
  keys (Shift to resize). It moves with rows and columns, is in versions, copies,
  templates and shared links, and people editing together can change the same one.
  A sheet holds up to 50, each showing up to 8 series of 1,000 values. In an
  Excel download they're Excel's own charts; those in an imported file
  aren't read

### AT Deck

- A Decks tab on the home page with the same new, import, move, tag, rename,
  copy, delete and search as documents. Presentations share folders, tags,
  versions, templates, groups and spelling.
- Edit one with other people at the same time (Live editing, below), and follow
  along on your own screen while someone presents.
- Font Awesome icons, from the Insert menu or the toolbar. Each becomes a shape
  with its own outline (`src/client/icons/outline.ts`), so it takes the theme's
  colors, animates and goes into PowerPoint files, and showing it never contacts
  Font Awesome. Change icon, in the Format panel or the icon's menu, swaps it for
  another and keeps its color, size and animation. A Blue Emoji becomes a picture
  in the presentation's own files, and one that moves is still.
- Slides with text, pictures, shapes, connectors, tables, drawings (pen,
  highlighter and eraser), video and sound. Ten themes, each light and dark,
  and an editor for the master and its layouts.
- Charts with typed-in numbers, or linked to a range in AT Sheets and updated
  when asked. Diagrams such as steps, cycles and timelines, made from a list.
- Transitions, with morph (things on both slides move to their new places), and
  entrance, emphasis, exit and motion path animations with timing and triggers.
- Presenting, with a presenter view in a second window: notes, the next slide,
  a timer, a laser and pens.
- Import PowerPoint (`.pptx`) files, with a list of what was simplified.
  Download as PowerPoint, PDF (through the print dialog), a PNG or SVG of one
  slide, or a web page that plays offline.
- Share by link, for viewing or commenting, like documents (below). Skipped
  slides are left out, and so are speaker notes unless the owner includes them.
  Comments are on a slide or something on it, and stay with it when slides are
  reordered and objects move.

Phones can view, present and comment, but not edit.

### AT Forms

- A Forms tab on the home page with new, move, tag, rename, copy, delete and
  search. Forms share folders and tags with documents and spreadsheets.
- Build one with other people at the same time (Live editing, below), and pick
  who else can read its answers.
- Questions: short answer (with optional checks for email, URL, number or
  length), paragraph, multiple choice, checkboxes, dropdown (choice questions
  can add an "Other" option), date, time and file upload. Each can be required
  and have help text. Add title-and-description blocks, images and pages.
- File uploads take images, videos or documents. The form's owner chooses which
  kinds and how many files (up to 10); the size limit is whatever the
  respondent's PDS allows.
- Settings: accepting responses (with a message for when the form is closed),
  a date and time to close by itself, a limit of one response per account, letting people edit their answers, a
  progress bar, numbered questions and the submit button's text. The heading,
  message and optional confetti people see after answering are at the end of
  the questions.
- Logic: rules about any answer, including what people type. A rule can
  go to a page or finish the form, show, hide or require questions, or choose
  between endings. Each ending has its own words, image, confetti and a button
  that links somewhere, and can turn people away without saving a response.
  Scores add up points or prices from the answers, for quizzes and quotes: rules
  can use them, endings can show them, and so can the form as people answer.
  The form's link can carry values (`?source=newsletter`) that are saved with
  each response; people are told by the Submit button.
  See [How logic works](#how-logic-works).
- Font Awesome icons and Blue Emoji beside the form's title, a page's and a question's
  (`icon` in the settings and in each item), with their own color.
- Design (Theme, beside the File menu): twelve themes, or your own main color,
  background, pattern, fonts (any Google Font), text size, corners, cards,
  buttons and width; a banner (six drawings in the form's colors, or an
  uploaded image, which also suggests colors); and a logo or emoji, with a
  size, position, dark mode version and watermark. A form can
  follow each person's light or dark setting or always be one of them. See
  [How a form's look works](#how-a-forms-look-works).
- Branding: a header with your name, tagline and logo, linked to your site; a
  footer with your text and links; a background image; and your logo in the
  form's QR code and browser tab. Save it all as a brand kit, as many as you
  like, in Settings or from a form, and use it on other forms. When a kit
  changes you pick which forms to update. Every form still ends with "Built
  using AT Forms by AT Drive".
- Require sign in, on for every form until its owner turns it off. Without it,
  anyone with the link can answer straight away, and shows as Anonymous in the
  responses. It's needed for one response each, response editing, email copies,
  hidden scores and file questions, so turning it off turns those off, and using
  one turns it back on. See
  [Answering without signing in](#answering-without-signing-in).
- Send makes a link (with a QR code). Respondents sign in with any atproto
  account, granting only the permissions answering needs (reading the form,
  saving their answer, and adding words to their dictionary), and see their handle
  and avatar before they answer. Preview shows the form as respondents see it,
  and for a form with logic says what comes next and why.
- Spelling and grammar: what you write in a form is checked like a document,
  with the same dictionary, and so are the answers people type, each with
  their own. The checker (about 7 MB) loads when someone goes to write an
  answer. It only knows English, so forms and answers in other languages are
  left to the browser's own. Turn it off under **File**.
- Responses: a summary (bar charts for choice questions, lists of text
  answers and files), each response one at a time with the respondent's handle,
  a CSV download, removing one response or everything from an account (and
  restoring it), a
  warning when some accounts couldn't be read,
  and an optional live-linked AT Sheet ("Form responses 1" tab) that adds new
  and changed responses whenever the form's responses or the sheet are opened. The sheet can be sorted and rearranged: rows and
  columns written by the form are found by hidden keys, not position, and ones
  you delete stay deleted.
  A form with logic also shows the ending and pages each person reached, and
  tells a question that was skipped from one that was never shown.
- Version history: a version every minute while you work, plus named versions,
  to look at and restore. Restoring only changes the draft: a live form stays as
  it is until you press **Update the live form**. See
  [Version history of a form](#version-history-of-a-form).
- Not losing work: answers typed and not sent are kept in the respondent's
  browser for 30 days, and come back after a reload or signing in again (chosen
  files have to be added again). Sending checks the form again, so one that
  closed or changed in the meantime says so instead of taking the answers. In
  the editor a failed save is retried, and a form changed in another tab or on
  another device is never written over without asking.


## Blue Emoji

[Blue Emoji](https://moji.blue) (Bluemoji) are custom emoji that people keep in their
own accounts, as `blue.moji.collection.item` records. They're picked where Font Awesome
icons are, and `src/client/icons/moji.ts` does the rest in the browser:

- Search is moji.blue's `blue.moji.collection.searchItems`: whole words, from
  everyone's emoji. Ones marked as adult, or with a content warning, are left out, and
  so are ones that are only a Lottie animation.
- In documents and comments an emoji is a `blue.moji.richtext.facet` on the text
  `:name:`, so other apps that know Blue Emoji can show it. Cells, forms and groups keep
  the emoji's name and the account it belongs to.
- Anyone can write anything in a facet, so which picture to show is asked of moji.blue
  (`getItem`), with `verifyEmojiClaim` from the Bluemoji library
  ([`@aendra/bluemoji`](https://www.npmjs.com/package/@aendra/bluemoji)). It isn't allowed
  to go on to the account's PDS when moji.blue is down, because a PDS doesn't know what was
  taken down. The library's picker, rich text and drawing aren't used: they know nothing of
  Font Awesome, adult emoji or the
  proxy.
- An emoji's picture comes from moji.blue's `/img`, through `imageProxy` in
  `app.config.json` (`?url=`), so a reader's browser doesn't fetch it from moji.blue.
  An emoji that was deleted, taken down or marked as adult shows as its name, as does any while moji.blue or the proxy can't be reached.
- A page with no emoji never contacts moji.blue, until someone searches for an icon.

`blueEmoji` in `app.config.json` is the address of the service, which can be any that
answers the same requests. Nothing needs setting up, and people don't sign in again.

## Pictures from other sites

Public pictures that another site holds are shown through `imageProxy`, which makes them
smaller and keeps a copy: Blue Emoji, the pictures in a presentation shared by link (from
its author's PDS), and profile pictures kept outside Bluesky (`proxied` in
`src/shared/cdn.ts`). What coffeencode.cc serves already, such as the site's own
screenshots and everything on atCDN, doesn't go through it. Neither do private pictures,
favicons, a picture pasted from a web page (it's copied into your account), or downloads,
copies and link previews, which use the original. If the proxy can't show a
presentation's picture, it loads from the PDS (`src/client/proxied.ts`).

## How storage works

AT Drive: Docs keeps everything in one personal space of type `cc.coffeencode.docs.space`
on your PDS. Its records:

| Collection | Key | What |
| --- | --- | --- |
| `cc.coffeencode.docs.document` | TID | Title, the content as a `pub.leaflet.document`, and the editor's undo history |
| `cc.coffeencode.docs.version` | TID | A saved version of one document, or one copied to a document template (`document` is the key of either) |
| `cc.coffeencode.docs.dictionary` | `self` | Legacy: words added to the spellchecker before it moved to the shared dictionary (read, never written) |
| `cc.coffeencode.docs.folder` | TID | A folder (folders can nest); documents name theirs in `folder` |
| `cc.coffeencode.docs.tag` | TID | A tag with a name and color; documents list theirs in `tags` |
| `cc.coffeencode.docs.sheet` | TID | A spreadsheet: title, `folder`, `tags` and the `workbook` (its sheets, each with cells keyed by address such as `B7`, column widths and frozen panes) |
| `cc.coffeencode.docs.sheetVersion` | TID | A saved version of one spreadsheet |
| `cc.coffeencode.docs.template` | TID | A document template: title, description, the content, and `source` (the public template it was saved from). Older ones may have an `editorHistory`, which goes the next time they're saved |
| `cc.coffeencode.docs.sheetTemplate` | TID | A spreadsheet template: title, description, `workbook`, and `source` |
| `cc.coffeencode.drive.formTemplate` | TID | A form template: title, description, `form` (the form's own description, items and settings), and `source` |
| `cc.coffeencode.drive.brandKit` | TID | A brand kit for forms: its name, `look` (in the shape of a form's `settings.look`) and `include`, what it sets besides the brand, logo, main color and fonts |
| `cc.coffeencode.drive.image` | TID | An image: its name, type, size, `folder`, `tags`, the `key` it's encrypted with, and its encrypted files (`parts`, and `thumb` for the small picture) |
| `cc.coffeencode.drive.privateFile` | TID | A file locked with a password: its name, size, `folder`, `tags`, the `method` it's encrypted with, the `salt` and `cost` for the password, its own `key` (encrypted) and its encrypted `parts` |
| `cc.coffeencode.drive.deck` | TID | A presentation: title, `folder`, `tags` and the `deck` (its size, theme, master, layouts and slides), which is packed once it's over 90 KB, beside the `files` it uses |
| `cc.coffeencode.drive.deckVersion` | TID | A saved version of one presentation |
| `cc.coffeencode.drive.deckTemplate` | TID | A presentation template: title, description, `deck`, and `source` |
| `cc.coffeencode.drive.formVersion` | TID | A saved version of one form: its questions, settings and design, and never anything about its answers |
| `cc.coffeencode.docs.settings` | `self` | Settings: `theme`, the alpha and beta `features` turned on, and which Templates rows are closed (`hideTemplates` for documents, `hideSheetTemplates`, `hideFormTemplates`) |
| `cc.coffeencode.drive.form` | TID | A form's draft: title, description, items (questions, text, images, sections), settings, `folder`, `tags`, whether it's published, hidden responses, the linked sheet, the `brandKit` used last, and `held` while a restored version waits to go live |

Records can't hold floating-point numbers, so each cell keeps what was typed
as a string (`{ "v": "12.5" }` or `{ "v": "=SUM(A1:A9)" }`), with an optional
style. Formula results are worked out in the browser and never stored.

Lexicons are in [`lexicons/`](lexicons). Images and videos (up to 100 MB,
or whatever your PDS allows) are uploaded as blobs and referenced from the
document. Leaflet has no video block, so uploaded videos use the app's own
`cc.coffeencode.docs.video` block.

**Privacy notes.** Spaces are in public beta. Space records are private by
access control, not end-to-end encrypted, so your PDS operator can read them.
Image blobs are uploaded the normal way and may be fetchable by anyone who
knows their CID. The spelling dictionary is the public, shared
`cc.coffeencode.dictionary/self` record (owned by Coffee & Code), not a space
record: AT Drive: Docs reads it, merges, and writes it back with `swapRecord`, and only
ever adds words. AT Forms uses the same record, for the owner of a form and for each
person answering one. Treat AT Drive: Docs as private from the public, not from your host.

The Worker only serves the app and the OAuth client metadata. Every page of the
app is its own static HTML file with its own script: all files (`/app`),
documents (`/app/docs`), folders, sheets, decks, forms, settings, sign-in, the four
editors and the pages for shared files and for answering a form. The table in
[`src/shared/pages.ts`](src/shared/pages.ts) lists them. They are plain HTML files in
[`public/app/`](public/app) (the public site's own pages are in
[`public/landing/`](public/landing)), and every page except the editors holds its layout and wording as HTML: the file browser (all files, folders, documents, sheets, decks, forms), sign-in, settings, shared files, answering a form, and the "feature is off" pages. Scripts only fill in your data and switch which part shows; words they need live in a `<template id="page-text">` (see `src/client/pageText.ts`). The Worker maps every URL to its file. Sign-in happens
in the browser (atproto OAuth with DPoP), and the browser talks to your PDS
directly.

### Opening pages quickly

The tabs that list files (All files, Folders, Documents, Sheets, Forms and
Decks) switch without a page load: `home.ts` already has every file, so it shows
the tab at once, then reads the lists again behind it to catch up with changes
made elsewhere. A tab's icon and Templates row come from its own HTML file,
fetched ahead (`pageHtml.ts`).

Groups, a group and Settings open without a page load too, and so does going back
(`shell.ts`). Each still has its own HTML file, whose `#app` takes the place of the
one before. Editors are always loaded, as they can't be taken down again. So are
the lists if other features were turned on in Settings.

When a page is opened from nothing, it starts with the settings, name and picture
kept in this browser and checks them meanwhile. If other features turn out to be
on, a list starts over. An editor asks for its file while the rest of it starts.
The build (`scripts/build.mjs`) names the code each page needs in its HTML, so it's
fetched all at once, and the Worker lets browsers keep the files in
`/assets/chunks/` for good, as their names change with what's in them.

### How a form's look works

The look is `look` in the form's `settings`, so it goes wherever they go: the
questions people see, copies and templates. Only what differs from the usual
look is stored, and a form without one looks as it always has. The banner and
logo are image blobs, like the images in a form.

- `src/client/forms/look.ts` is the model: reading a look (it can come from
  someone else's form, so colors must be `#rrggbb`, fonts plain names and the
  rest one of a list), the themes, and `paletteOf`, which works out every color
  for light and dark from the ones picked. Text always has a contrast of at
  least 4.5:1; a main color that's too pale is deepened.
- `src/client/forms/lookView.ts` puts it on a page: `applyLook` sets it on the
  element behind the form, and `showHeader` draws the banner and logo. Rules for
  `.has-look` at the end of `app.css` do the rest. Inside the app only the form
  itself is dressed, never the bars around it.
- `src/client/forms/design.ts` is the Design panel.

- `src/client/forms/kits.ts` is the model of a brand kit. A kit always sets the
  brand, logo, main color and fonts, and its `include` lists what else it sets
  (banner, background, shapes, layout). `applyKit` replaces those parts of a
  form's look and leaves the rest. The form keeps its own copy, and the kit's
  key in `brandKit`, which isn't in the questions people read.
- `src/client/forms/kitEditor.ts` makes and edits kits, with the Design panel
  beside a sample form; `kitList.ts` is the list in Settings, and `kitForms.ts`
  updates the forms made with a kit. It leaves their `updatedAt` alone, so the
  editor doesn't drop a newer local backup.
- Links in a look can only be `https:`, `http:` or `mailto:` (`cleanLink`),
  since a form opens where people are signed in.

The sign-in page someone sees before answering can't show the look: the
questions, and the look with them, can only be read once they've signed in.

### How logic works

Rules are `logic` and endings are `endings` in the form's `settings`, so they go
wherever the settings go, copies and templates included. The default ending's
heading, message and confetti are the settings they always were
(`thanksHeading`, `confirmation`, `celebrate`). A form without logic is stored
as it always has been. In the code and the lexicons a page is still a section.

- `src/client/forms/logic.ts` is the model, and reads both warily: a form can be
  someone else's.
- `src/client/forms/walk.ts` decides what happens, with no page involved.
  `planOf` checks the rules and lists what's wrong with them; `walk` follows a
  set of answers through the form. Filling in, Preview, the editor's warnings
  and the rules in words all come from it.
- `src/client/forms/logicPanel.ts` is the Logic panel, `scoresEditor.ts` the
  scores and link values at the end of it, `endingsEditor.ts` the
  ending cards and `endingView.ts` an ending as people see it.

What to know before changing it:

- A rule about where to go is checked on the page of the last question it asks
  about, or the next page someone gets to if they skip that one. Rules run from top to bottom and the first that fits is used; otherwise
  the page's own "After page" choice decides. Nothing leads backward, so a form
  can't loop.
- A question someone wasn't shown has no answer, as far as rules can tell. A
  rule that's unfinished, or that names something deleted, is skipped whole.
- Rules name choices by id (`optionIds`), given out when a rule first needs them,
  so renaming a choice keeps its rules working.
- Only answers on the path someone ended up taking are sent, and files are only
  uploaded then. The response's `outcome` keeps the ending, the pages and the
  questions they saw.
- Numbers in scores and rules are kept as text, because records on a PDS can't
  hold decimals. A score counts only questions the person was shown, and someone
  shown none of them has no score at all, which rules don't treat as 0. The most
  there was to get is known only when nothing in it counts or multiplies a
  number.
- Someone editing their answers keeps the link values they first came with.
- The rules, points and link values are in the form's questions, which anyone
  with the link can read. They shape the form; they don't keep a secret or
  enforce anything.

### Version history of a form

It works as it does for documents (`src/client/editor/versions.ts` has the list
and the panel), with what's different about forms in
`src/client/forms/versions.ts`:

- A version is made from named fields: title, description, items, settings and
  brand kit. Answers, removed responses, reviewers, the linked spreadsheet, the
  folder and the tags are never in one.
- Whether the form is open, and when it closes, aren't in one either. Restoring
  never opens, closes, sends or unsends a form.
- A form of your own normally goes out with every save. Restoring a version of a
  live one sets `held` on its record: from then on saves change the draft only,
  and **Update the live form** shows what's waiting. Pressing it clears `held`,
  and saves go out again. Closing the form is immediate, held or not.
- While it's held, Responses and the linked spreadsheet go by the questions
  people were asked, so answers to a question the draft lost still show.
- There's no undo in the form editor, so what a restore takes the place of is
  saved as a version first. If that fails, nothing is restored.
- A form shared with people, or moved into a group, takes its versions along.
  Everyone who can open it can read them, any editor can restore one, and only
  its maker can put it live, as with every other change.
- Deleting a form deletes its versions. Templates and copies don't have any.

### Where forms keep questions and answers

AT Forms' lexicons are in the `cc.coffeencode.drive` namespace
([`lexicons/cc/coffeencode/drive`](lexicons/cc/coffeencode/drive)); the rest
of AT Drive's are in `cc.coffeencode.docs`.

A form's draft lives in the personal space above, so nobody else can read it.
Sending a form creates two more spaces on the owner's PDS, both keyed by the
form's record key and both `memberspace` spaces:

| Space type | Policy | Holds |
| --- | --- | --- |
| `cc.coffeencode.drive.formSpace` | `publicRead: true`, `publicWrite: false` | `cc.coffeencode.drive.formQuestions/self`: the questions respondents see. Only the owner writes it; any signed-in account can read it if it knows the form's address. |
| `cc.coffeencode.drive.formResponseSpace` | `publicRead: false`, `publicWrite: true` | `cc.coffeencode.drive.formResponse` records. Each respondent writes **in their own repo** inside this space, so the answers live on their PDS. Any account can write (its repo joins the space's writer set), but only the owner can read the whole space, with the reviewers they add as its members. For those it also holds one `cc.coffeencode.drive.formReview`: which responses the owner removed. |

Because every account writes only to its own repo, nobody can edit or delete
anyone else's answers, the owner included. A response is keyed `self` when the
form allows one per account, otherwise by TID. Uploaded files are blobs on the
respondent's PDS, referenced from their response. Answers from people who
aren't signed in are in the repo of an account AT Forms runs (see
[Answering without signing in](#answering-without-signing-in)).

Things the protocol doesn't enforce, which the app does instead:

- **Closing a form (by hand or at its closing time) and the one-response limit**
  are checked by AT Forms when someone opens the form and again when they send
  it, by their device's clock. A determined respondent with their own client could
  still write to the response space.
- **Removing a response** hides it (the form records it in `hiddenResponses`),
  since the owner can't delete records in someone else's repo. Respondents can
  delete their own.
- Spaces' `allowedApps` would restrict writes to this app, but it needs a
  confidential OAuth client with attestation, and AT Drive is a public browser
  client, so it isn't used.

The scopes this adds to sign-in are `space:cc.coffeencode.drive.formSpace` and
`space:cc.coffeencode.drive.formResponseSpace` (with `manage` to create and delete
them), read access to any account's form space, and `read_self`, `create`,
`update` and `delete` in any account's response space, and `read` there for reviewers.
Someone who only answers forms isn't asked for that last one: they sign in to read forms,
write their own responses and upload files (`RESPONDENT_SCOPE`); opening AT
Drive itself afterwards asks them to sign in again with the full set.

A linked sheet is an ordinary `cc.coffeencode.docs.sheet` whose `form` field
names the form; the form records the sheet in `sheet`. It is only as public as
you make it with sharing.

### Accounts, Google and GitHub

Under the handle field, the sign-in page (and a form's sign-in) offers:

- **Create account**: shows a single-use invite code, then opens
  account.coffeencode.cc's own sign-up screen.
- **GitHub** and **Google**: find the linked Coffee & Code account, or create one
  at `/app/signup`.

None of these opens AT Drive on its own. The Worker (`src/worker/auth/`) only
works out which account it is, then the browser signs in to it over OAuth like
any other, so the Worker keeps no passwords or tokens. Google and GitHub can be
added to an existing Coffee & Code account from Settings, after typing its
password again.

It needs two KV namespaces (see `wrangler.toml`): `AUTH_KV` for short-lived
tickets and rate limits, and `LINKS`, shared with Coffee & Code. For Google and
GitHub, create an OAuth app at each with the callback
`https://docs.coffeencode.cc/auth/google/callback` (or `.../github/callback`),
then:

```sh
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET
```

A button stays hidden until its pair is set. Publish the Google consent screen,
or only its test users can sign in. Locally (`npm run dev`), put `APP_ORIGIN=http://127.0.0.1:8787`
and the four values in `.dev.vars`, and register the matching callbacks.

The invite service answers anyone who asks, so the limits here protect only this
app's route.

### Sign-in links

The sign-in page is `/app/login`. Link to it with:

| Parameter | Values | What it does |
| --- | --- | --- |
| `redirectUrl` | A path in the app (`/app/…`) or a full URL on this site | Where to go once signed in. Anything else, such as another site, goes to `/app`. `next` still works the same way. |
| `authType` | `full` (default), `forms` | `full` asks for everything AT Drive needs. `forms` asks only for what answering forms needs, and the page says so. |

For example, `/app/login?authType=forms&redirectUrl=/app/forms/did:plc:…/3l…`
signs someone in just to answer that form. A form's own link already does
this, so you only need it to send people through the sign-in page first. Someone
signed in with `forms` who then opens AT Drive is asked to sign in again with
the full set.

## Images

With **Images** turned on (alpha), **Upload**, **Images** in All files and
Folders takes images or a whole folder of them, up to 100 MB each, as does dropping them
on the page. A folder keeps its name and the folders inside it. Images are in
folders, tags and search like other files, and open in a viewer (`src/client/images/`).
All files leaves out the ones in a folder unless you search or filter.

- **Who can see one.** Blobs are uploaded outside the private space. The
  reference PDS (checked in 0.7.3) gives a blob to the public only if a public
  record names it, but other and older hosts may give it to anyone who knows its
  CID. So each image is encrypted in the browser first, with AES-256-GCM and a
  key of its own, kept in its `cc.coffeencode.drive.image` record. The host stores
  that record too, so whoever runs it could open the images.
- Nothing goes through atCDN or the Worker: images are read with
  `com.atproto.space.getBlob` and decrypted in the browser. Names, sizes and
  folders are in the record, so the host can read those. What a camera wrote in a
  photo, such as where it was taken, stays in it, encrypted with the rest.
- An image larger than the host's upload limit (`blobUploadLimit` in
  `describeServer`, or 5 MB when it doesn't say) is sent in parts. One over 200 KB
  also gets a small encrypted JPEG for the lists.
- The reference PDS takes 1,000 uploads a day from an account, so about 500 large
  photos. At a limit the upload stops, and doing it again skips what's there (the
  same name and size in the same folder).
- Deleting an image deletes its record, and with it the key. The host then drops
  the files, as no record names them. An upload cut short leaves files no record
  ever named, which hosts clear away.
- They can't be shared, or put in a document from here, yet.
- Deploying: run `npm run publish-lexicons` first (`space` changed and `image` is
  new), then people sign out and in again.

**Not yet tried against a real account.**

## Private files

With **Private files** turned on (alpha), **Upload**, **Private files** in All
files and Folders takes files of any kind, or a folder of them, up to 100 MB each, and
locks them with a password (`src/client/privateFiles/`). Opening one asks for the
password and downloads it. The lock button on a document, spreadsheet,
presentation, image or folder encrypts what's already there.

- **Encryption.** Each file has a random 32-byte key, and is encrypted with it in
  the browser by the method the person picks: AES-256-GCM (the browser's own) or
  XChaCha20-Poly1305 (`@noble/ciphers`). The password becomes another key with
  scrypt (N=2^17, r=8, p=1, `@noble/hashes`), and the record keeps the file's key
  encrypted with that one. The exact bytes are described in the
  `cc.coffeencode.drive.privateFile` lexicon, so another app could open them.
- **Who can open one.** Whoever has the password. It's never saved or sent, so
  there's no way to reset it, and the host can't open the files. The host can see
  names, sizes, folders, tags and the method, and could try guessing the password.
  As with any web app, this trusts the code the site serves.
- To offer another method, add it to `METHODS` in `files.ts` and to `seal.ts`.
  Keep the old ones, or files locked with them can't be opened.
- Files uploaded together share a salt, so it shows that they have the same
  password. Uploading a file again adds another copy, since the one that's there
  may have a different password.
- **Files already here** (`existing.ts`). One goes into a private file whole, as a
  zip of its record, saved versions and blobs. The original and its versions are
  deleted only after the encrypted copy has been read back from the account and is
  the same, and the original hasn't changed meanwhile. Unlocking puts it back under
  its own key, unencrypted: nothing can be edited while it's locked. The host may
  have kept older copies.
- Forms, files shared with people or by link, and a spreadsheet that a form fills
  in can't be encrypted, as others have to read them. A folder's files are done one
  by one with one password. The folder itself stays as it was.
- There's no preview, password change, sharing or copying yet, and no unlocking a
  whole folder at once.
- Deploying: run `npm run publish-lexicons` first (`space` changed and
  `privateFile` is new), then people sign out and in again.

**Not yet tried against a real account.**

## Groups

A group is a `cc.coffeencode.drive.groupSpace` memberspace on its creator's
account (alpha, `groups`). Editors have read and write, viewers read. The
creator's `cc.coffeencode.drive.group/self` record holds its name, icon and people. Each
member's `groupRef` has a copy of the name and icon, for the list of groups.

- Its pages have the file lists' layout, and share their order, List or Grid
  choice and search (`src/client/fileList.ts`).
- Everyone writes only to their own repo in the space, so a file can have a
  copy in several. The newest copy by the creator or an editor is the file.
  Deleting writes a `groupTombstone`, since nobody can delete from another
  account. (`src/shared/groups.ts`.)
- Before someone stops being an editor, the creator's app copies what they
  saved onto the creator's account, since a host stops listing them.
- A save is refused if someone else's copy appeared since the file was opened,
  and is always dated after the copy it replaces.
- A file moved into a group can't be moved back out yet.
- Saving copies any image someone else added into your account first.
- One person edits a file at a time when live editing (below) can't be used:
  the editor holds a
  `cc.coffeencode.drive.groupLock`, renewed while open, which lapses after 90
  seconds if it isn't let go. Others get a read-only view that refreshes.
- Editors, lock and roles rest on each member's own host and on this app's
  reading rules; it is not a server that could refuse a late save.
- A file lives on the account of whoever last saved it. If that account is
  deleted, the group falls back to an older copy, or loses the file.
- Deploying: run `npm run publish-lexicons` first, then people sign out and in
  again for the new permission.

**Not yet tried against real accounts.** Before release, two accounts on
different hosts should check adding, reading, editing and removing a member.

### Atmosphere Groups

A group from [atmospheregroups.org](https://atmospheregroups.org) is an account
of its own on a group host, with its own members and roles, and can be used in
many apps. AT Drive can keep files in one (alpha, `atmosphereGroups`), beside
the groups above, which stay as they are. (`src/shared/atmosphere.ts`.)

- It has the same `groupSpace`, on the group's account. Members write to their
  own repos in it, and everything above about files holds.
- Only the group's account can make that space, so an admin signs in as the
  group at its host (`src/client/groups/connecting.ts`). That makes the space,
  tells the live editing server who may edit, writes the `group` record with
  `atmosphere: true` and the key for editing together, and signs out. The
  person's own sign-in is back after it, and nothing that could act as the group is kept.
- Who's in it is read from the group's `org.atgrp.members` space, and who may
  edit from the space's policy. Reading the first needs `groupScope`
  (`app.config.json`), which is in the client metadata but is only asked for
  when someone uses one of these groups: a host refuses a sign-in that asks for
  a space type it can't look up. It has to be approved again after signing out.
- The live editing server hears who may edit from the group's account, once, and
  reads who's in it from the group's host (`/roster` in `src/worker/live.ts`).
  A member's page gives it a pass for the list of people only, when a file is
  opened and every 5 minutes after, which is how long someone taken out could
  stay in an open file. It never gets a pass for the files, which hold the key.
- Hours are counted for the group's account. Over 100 members, there's no live editing.
- Nobody here hears of someone being removed at the host, so their newest copies
  go with them unless an editor used Keep their files first.
- A group host lists and can read what's in its groups' spaces.
- Deploying: `npm run publish-lexicons` (`group` changed), then
  `npx wrangler d1 migrations apply docs-forms --remote` for
  `migrations/0008_live_editors.sql`, both before the deploy.

**Tried only against a group host (0.16.0) and account server run locally**, with
set-up, two people editing live and someone being removed. Before release, try
a real group, whose host and people's account servers must be able to look up
the `org.atgrp.*` and `cc.coffeencode.*` space types.

### One file, shared with people

Anyone can share a single document, spreadsheet, form or presentation from its Share dialog, by
handle, as editor or viewer, without making a group. The people they add don't need any
feature turned on, and get that file only. (`src/client/groups/shareDocument.ts`.)

- A personal space can't have members, so adding the first person moves the
  file and its versions into a `groupSpace` of its own, whose `group` record
  names the `document`, with `kind: 'sheet'` for a spreadsheet, `'form'` for a form and `'deck'` for a
  presentation. From there it is a group with one file, and everything
  above holds. The private copy is deleted last, so a failure leaves it as it was.
- Its address is `/app/shared/{owner}/{key}`. The old one goes there.
- Each person has a `groupRef` for it in their private space, with the folder and
  tags they keep it in, so it's listed with their files. The owner's has the
  document's own record key.
- A public link keeps working. Only the owner's account can write the public
  copy, so what others write reaches it while the owner has the document open,
  or when they next open it.
- With nobody else added, it doesn't connect to the live server.
- If a device that had it open since before the move writes to the private copy,
  that's kept as a document of its own when the owner opens the shared one.
- A spreadsheet that collects a form's responses can be shared too. Only its
  owner can read the responses, so their page adds new ones while they have it
  open (`responsesFor` in `src/client/forms/linked.ts`). Adding someone says
  first that they'll see them all.
- Whoever is added gets a notification (below). The owner can also send them the
  link, for someone who doesn't use AT Drive yet.

### Forms that several people make

A form in a group, or shared with people, is one record in their space like any
other file. Its link and its answers stay with whoever made it, on their
account (`src/client/forms/shared.ts`):

- Only its maker sends it, deletes it and picks its reviewers, even in a group
  someone else made. The group's copy says who that is (`owner`).
- What's left in the maker's own space (`src/client/forms/place.ts`) says where
  the form went, and keeps what would name people who answered: removed
  responses, the linked spreadsheet and the reviewers. None of that is ever in
  the copy others can read.
- Changes reach people answering when the maker presses **Update the live
  form**. A form edited alone still goes out with every save, except after an
  earlier version was restored (above). Closing it is immediate.
- An **editor** changes the form and can't read its answers. A **reviewer** is an
  editor who is also a member of the form's response space, so their own host
  lets them in, and the maker's host turns everyone else away. They can read
  earlier answers too, which the maker is told before adding them.
- The live questions say how many reviewers there are (`readers`), and the page
  people answer on shows it. It's raised before anyone is let in. If it went up
  while someone was answering, they're told again before anything is sent.
- If a group is deleted, or its maker can't edit there any more, they can take a
  sent form back as it's live, with its link and answers.

**Not yet tried against real accounts**: that a host lets a reviewer read, and
stops once they're taken off, is only tested with a pretend one.

### Notifications

The bell beside the account menu lists files people shared with you, groups
they added you to, and answers about live editing hours; whoever runs the site
also hears when someone asks for hours. It's on every page with that menu except
the editors, for everyone. Nothing is sent outside the app.

- The app of whoever shares something tells the server, signed by their account
  (`src/client/notices/send.ts`). Sharing works the same if that fails, and then
  says to send the link.
- The server (`src/worker/notices.ts`, in the same D1 database) keeps who told
  whom, the ID of the group or document, and when, for 90 days or until it's
  dismissed. It never hears what anything is called, and can't check that it was
  shared. The bell does both when it's opened, by reading the group's record from
  the account it's on; what isn't really shared with you isn't shown.
- Anyone can notify anyone, as anyone can share with anyone. The server keeps at
  most 200 from one person in 24 hours; dismissing one or taking it back makes
  room for another. You can block someone from what they shared with you in the
  bell. A made-up notice adds to the count until the bell is opened, but isn't
  listed, so there's no blocking whoever sent it.
- It uses live editing's permission, so nobody has to sign in again for it, and
  needs what live editing needs (below), and `migrations/0005_notices.sql`.

### Live editing

Several people can edit a document, spreadsheet, form or presentation at the same time, in a
group or in one shared as above. Everyone has it (`liveEditing` is `on`), within
the hours below.

It runs on a Durable Object, which costs money, so there are two limits, both in
hours a UTC month (`src/worker/liveLimits.ts`):

- Each person has 6 (`DEFAULT_USER_HOURS`) unless the admin page sets another
  default, used up by whatever happens in the
  groups they made, the files they shared and their own files while they're open
  on two devices, whoever is writing. Settings
  shows how many they've used, and they can ask for more there.
- Everyone together has 800, which is what keeps the cost down. Accounts are
  free to make, so someone could use that up with several: it protects the
  bill, not everyone's hours.

- `/app/live-admin` shows what everyone has used and who asked for more, gives
  someone a limit of their own (0 turns it off for them), sets the default for
  everyone else or puts everyone back on it, and sets the one for everyone
  together. The default is the `*` row in `live_limits`; the landing, pricing and
  help pages say 6 in their own text. Only the account in the `LIVE_ADMIN_DID` secret can use it,
  and gets to it from Settings, which says how many people are waiting; the
  bell tells them too. Changes count right away.
- One `LiveGroup` object per group or shared file (`src/worker/liveGroup.ts`) puts changes in
  order, passes them on and keeps them until a while after they're saved. It has
  no timers, so it sleeps between messages with everyone still connected.
- It doesn't know what kind of file it is. The page that talks to it
  (`src/client/live/session.ts`) is the same for all; what a change is, and how
  two at once go together, is in `src/client/live/doc.ts` for documents, and in
  `changes.ts` and `live.ts` in `src/client/sheets/`, `src/client/forms/` and
  `src/client/decks/`. Forms and presentations share `tree.ts` and `treeSide.ts`.
- Everyone's mouse pointer is shown (`src/client/live/cursors.ts`). It's sent as what
  it's over (a paragraph, a cell, a question, a spot on a slide) and how far across,
  so it's in the same place in a window of any size. At most 8 a second, and
  nothing from a mouse that's still. Moving it counts as time, like typing.
- The pointer button beside everyone's faces hides other people's pointers, or
  your own. Both are kept in the settings record (`hideCursors`, `hideMyCursor`),
  for every file. Where someone writes and what they selected still shows.
- Viewers see pointers too, but send none. Whoever made the group or shared the
  file can turn that off for viewers: it's `hideCursors` in the `group` record, and
  the server stops passing places on to them.
- In a presentation, text is merged letter by letter (`src/client/live/styled.ts`), so
  two people can type in the same box. Things on a slide merge by property: one
  can move a shape while another colors it.
- While someone presents, the others get a button to follow along
  (`src/client/decks/following.ts`): the same slide and click, the laser pointer and
  what's drawn. It works for viewers even with pointers off.
- A spreadsheet's changes are small steps: these cells, this tab's settings, rows
  inserted, sorted. Every page applies them in the server's order, with its own
  unsent ones on top, so two people in different cells never clash, and in the
  same cell the last one stays. Each batch carries a checksum of what it was made
  on, so a page that came out different stops instead of saving.
- Protected cells (`locks` and `locked` on a tab) are for whoever made the group
  or shared the spreadsheet. Every page leaves out other people's changes to
  them. Like roles, that rests on the apps: it stops mistakes, not someone who
  writes to their own account with other software.
- It can't read them. Changes, cursors and save times are encrypted in the
  browser (`src/shared/live.ts`) with a key in the group's record, `live.keys`.
  The creator's app makes the key, and a new one when someone is removed. The
  object sees account IDs, file IDs, times and sizes.
- One editor at a time saves, to their own account as in any group, and holds
  the group lock so nobody edits it the other way. When they leave or go quiet,
  the server picks another. Before each save the server is asked, so someone
  who was away can't save over the rest (`src/client/live/session.ts`).
- An image is uploaded by whoever adds it, and held by a small `groupUpload`
  record on their account until the document is saved with it.
- At either limit, or when it's turned off for whoever made the group, people
  get 30 seconds to save, then edit one at a time. Time is estimated a little high from when messages
  arrive, and added up in D1 every minute.
- A file of your own that's open on two of your devices, or in two tabs, is edited
  together too (`src/client/live/own.ts`, the `ownDevices` feature). Every one
  that's open has a connection to an object of its own that says nothing, so it
  sleeps. When there's a second, the first page saves and loads again to join.
  A page that's been alone for a minute goes back to saving by itself, once it's
  hidden or left alone, so writing on one device uses no hours. The key is
  `liveKeys` in the settings record. The object keeps nothing once the file is
  closed and saved, and `live_members` has no row for it.
- The creator's app tells the server who is in the group, as the server can't
  read it. Removing someone disconnects them before anything else.

To turn it on, after what Groups needs:

1. `npm run publish-lexicons` (`group`, `groupLock`, `groupRef` and `groupSpace`
   changed, and `groupUpload` is new).
2. `npx wrangler d1 migrations apply docs-forms --remote`.
3. `npx wrangler secret put LIVE_ADMIN_DID`, with your account's DID.
4. `npm run deploy`. The first deploy has to be this: uploading a version
   without deploying it can't add a Durable Object, so a preview build of a
   branch may fail until then.
5. Sign out and in again for the new permission.

A deploy with a new file in `migrations/` needs step 2 first: until then nobody
can edit together.

Without the secret or the database it's off, and preview deployments don't have
it. The tests run the real Worker locally (`test/liveWorker.mjs`), in
`test/live-worker.test.ts` and the `live*` browser tests.

## Sharing

**Share** (in the editor's top bar, or File → Share) works like Google Docs'
General access setting. Choosing **Anyone with the link** writes a public
record, outside the private space, to your ordinary repo:

| Collection | Key | What |
| --- | --- | --- |
| `cc.coffeencode.docs.share` | the document's rkey | Title and content (no undo history), `allowComments`, `hiddenComments` |
| `cc.coffeencode.docs.sheetShare` | the spreadsheet's rkey | Title and workbook of a shared spreadsheet, `allowComments`, `hiddenComments` |
| `cc.coffeencode.docs.templateShare` | the template's rkey | Title, description and content of a published document template |
| `cc.coffeencode.docs.sheetTemplateShare` | the template's rkey | The same for a spreadsheet template |
| `cc.coffeencode.drive.formTemplateShare` | the template's rkey | The same for a form template |
| `cc.coffeencode.drive.deckShare` | the presentation's rkey | Title and slides of a shared presentation, and whether its speaker notes are in it (`notes`), `allowComments`, `hiddenComments` |
| `cc.coffeencode.drive.deckTemplateShare` | the template's rkey | The same as `templateShare`, for a presentation template |
| `cc.coffeencode.drive.templateLike` | a hash of the template's address | That you like a published template: its address (`subject`) |

Every save updates it while sharing is on. Choosing **Restricted**, or deleting
the document, deletes it. Version history stays private. Before sharing, the
dialog says plainly that this is a public atproto record: anyone can list it,
not only people with the link.

The link's role is **Viewer** or **Commenter** (`allowComments`). Commenters
sign in, select text and comment, like Google Docs. Each comment is a
`cc.coffeencode.docs.comment` record in the *commenter's* repo, with a strong
ref to the share record and a text-quote anchor (quote, prefix, suffix) that
survives edits elsewhere. AT Drive: Docs finds comments through
[Constellation](https://constellation.microcosm.blue)'s backlink index
(`getBacklinks`, `source=cc.coffeencode.docs.comment:subject.uri`) and reads each
one from its author's PDS. Authors can delete their own. The owner can remove
any of them; since owners can't delete records in other repos, removed comments
are listed in the share record's `hiddenComments` and AT Drive: Docs never shows them.
The owner sees comments highlighted in the editor, with a Comments panel.

A comment can have Font Awesome icons and Blue Emoji, in all three apps: from the
button under the box, or, for icons, by typing `:name:`. The text keeps the `:name:`, and a facet in the
record's `facets` says which it is, as in a document (`src/shared/commentIcons.ts`,
`src/client/commentIcons.ts`). A facet that covers anything but its icon's own
name is ignored.

The link is `/app/document/{did}/{rkey}`. Anyone can read it without signing
in. Readers can download the document as PDF, Word or Markdown. Signed-in
readers can **Make a copy**, which copies the document and its images into
their own private space. The page also offers Copy link and a QR code.

For link previews, the Worker reads the record from the owner's PDS and
writes `og:title` (the document title), `og:description` (its first two
lines) and `og:image` into the page. The image comes from `/og/{did}/{rkey}.png`:
[Browser Run](https://developers.cloudflare.com/browser-run/) screenshots the
page's `?view=og` layout (1200×630), and the result is kept in the R2 bucket
`docs-previews` at `sessions/{host}/app/document/{did}/{rkey}/{cid}.png` (the
shared page's URL without `https://`), one object per record CID, so an edit
gets a fresh image.

Shared presentations work the same way, at `/app/decks/{did}/{rkey}`. The public record holds no skipped slides, no link
to a spreadsheet a chart came from (only its numbers), and speaker notes only if the
owner ticks the box.

Comments on them are the same `comment` records, with the `deckShare` record as
their subject and a `slide` in place of the text quote. It holds the ids of the
slide and the object, which stay the same when either is moved, and nothing that
was on the slide (`src/shared/slideAnchor.ts`, `src/client/decks/commentPlaces.ts`).
Once a slide is skipped or deleted, the shared page leaves out its comments for
everyone but whoever wrote them, as what they say could give away what was on
it. The owner still sees them in the editor's Comments panel. The records
themselves stay public on their authors' accounts. As with spreadsheets (below),
comments are written on the shared page only.

Shared spreadsheets work the same way: the link is
`/app/sheets/{did}/{rkey}`, readers can download it as Excel or CSV and make a
copy, and the preview image is `/og/sheet/{did}/{rkey}.png`. The description is
the first few filled cells of the first sheet.

Comments on them are the same `comment` records, with the `sheetShare` record as
their subject and a `cell` in place of the text quote. It holds the cell's tab
and address, and what was in it, at the top of its column, in its row and in the
cells around it (`src/shared/cellAnchor.ts`). `src/client/sheets/findCells.ts`
finds the cell again from those after rows and columns are added, deleted or
sorted. When it can't tell, the comment is listed without a cell rather than put
on the wrong one. The owner sees them in the editor too, with a Comments panel.
They're written on the shared page only, so a spreadsheet shared with people and
not by link has none.

## Publishing

With **Publishing** turned on (alpha), **File**, **Publish** puts a document in a
publication as a post, with the [Standard.site](https://standard.site) lexicons, so any
app that reads them can show it. `src/shared/publishing.ts` is the model, and
`src/client/publishing/` the window, the list in Settings and the public pages.

- A publication is a public `site.standard.publication` record. One made here has the
  address `/p/{did}/{key}`, a page that lists its posts. Ones made in other apps are
  offered too: Leaflet shows the post on its own site, others may not, and the window
  says which.
- A post is a public `site.standard.document` with the document's record key. Its
  `content` is `pub.leaflet.content`, which is what documents are kept in already, and
  `textContent` is the plain text, left out if the record would be too large.
- Unlike a shared copy, a post changes only when its owner presses **Update post**.
  What other apps added to the record stays. Deleting the document deletes the post.
- Verification, as Standard.site asks (`src/worker/publishing.ts`): the Worker answers
  `/.well-known/site.standard.publication/p/{did}/{key}` with the publication's `at://`
  address, and each post's page names its record in a `<link rel="site.standard.document">`.
- A publication's page lists posts among the account's latest 500 `site.standard.document`
  records.
- Deploying: there are no lexicons or migrations. Sign-in asks for
  `repo:site.standard.publication` and `repo:site.standard.document`, so people who were
  signed in before are asked to sign in again when they first publish.
- Not done: covers and icons, colors, custom domains, RSS, subscribing, and publishing
  spreadsheets, presentations or a group's documents.

## Templates

**File → Save as template** copies a document, spreadsheet or form into a
private template record; the file itself doesn't change. The Documents, Sheets
and Forms tabs each show their templates in a row above the list, followed by
the built-in starters (`starters.ts`, `sheetStarters.ts` and `formStarters.ts`
in `src/client/templates/`). Each card's picture is the template itself, drawn
in the browser, because Browser Run can't read a private record. Embeds are
drawn as plain boxes and web fonts aren't loaded, so the only thing a card
fetches is an image in a template (from the PDS or atCDN). One feature flag
(`templates`) covers all three; spreadsheet and form templates also need AT
Sheets or AT Forms turned on.

| Page | What |
| --- | --- |
| `/app/document/template/{rkey}` | Your template, or a starter: read it, make a document from it, publish it |
| `/app/document/template/{rkey}/edit` | The template in the editor |
| `/app/document/template/{did}/{rkey}` | A published template. Anyone can read it; using it needs a sign-in |

The other kinds are the same under `/app/sheet/template/`, `/app/form/template/`
and `/app/deck/template/`. They were at `/app/templates/`, `/app/sheet-templates/`
and so on, and links to those redirect. What differs between the three is in
`TEMPLATE_KINDS` (`src/shared/templates.ts`) and `TEMPLATE_FILES`
(`src/client/templates/view.ts`).

- **Spreadsheets:** saving asks whether to keep everything or clear the numbers
  and dates typed in it (labels, formulas and formatting stay). Answers that AT
  Forms wrote to the spreadsheet are always left out: a responses tab keeps only
  its headings, and if the linked form can't be read, nothing is saved.
- **Forms:** the questions and settings are kept, never responses, the public
  link or the linked spreadsheet. The template page is the form itself, to try
  without sending anything. A form made from it is an unsent draft that accepts
  responses.

**The row** loads nothing while it's closed. Opened, it shows the starters at
once and holds a place for each of your own (`localStorage` remembers how many
there were), so cards don't move as someone presses one. Each of your own has a
menu (`cardMenu.ts`) to edit, rename, publish, update, unpublish or delete it.

**Version history** isn't part of a template unless **Copy version history too**
is ticked when a document is saved as one. That copies the versions the person
named and the latest 50 others (`src/client/editor/copyVersions.ts`), to look at
or restore while editing the template. Published templates never include them.
Spreadsheets don't offer it: their old versions can hold the numbers and form
answers that saving a template leaves out.

**Blanks** are text in square brackets, like `[Customer name]`
(`src/shared/blanks.ts`). A file just made from a template opens at its first
one, with a bar that counts how many are left. In documents and spreadsheets,
Tab in a blank goes to the next and Esc stops; anywhere else Tab works as usual.
Forms have the bar's button only. The tab's `sessionStorage` remembers which
file is being filled in; nothing about it is saved. **Edit → Next [blank]**
finds them in any document or spreadsheet.

**Deleting** a template can be undone for 10 seconds
(`src/client/templates/pendingDelete.ts`). The private record isn't deleted
until then, because a PDS may drop its images straight away, so putting it back
could fail. `localStorage` remembers what's waiting, and the Templates row
finishes it the next time it's shown if the page is closed first. A template
that changed in the meantime is kept. A public copy is deleted at once, and Undo
publishes the same record again.

**From a public link**, one press of **Sign in to use this template** signs
someone in and makes their file. A spreadsheet or form template turns on AT
Sheets or AT Forms if it's off, and the page says so first. That press is
remembered in the tab's `sessionStorage` (`resume.ts`), never in the address, so
a link can't make files in the account of whoever opens it.

**Older sign-ins** can list templates but not save them. `src/shared/access.ts`
spots one by the public template record missing from what it was granted, and
the row and **Save as template** offer to sign in again. If a server words its
grants in a way that can't be read, nothing is said until a save is refused,
and that message has the same button.

**Publish as template** writes the public record (`templateShare`,
`sheetTemplateShare` or `formTemplateShare`, above). Unlike a shared document it isn't updated on save, only when the owner
chooses **Update public template**. Public records are built from a fixed list of
fields (`src/shared/templates.ts`), so undo history and the like can't leak.
`title`, `description`, `createdAt` and `updatedAt` are at the top of the record
so an indexer can list templates without reading their content. How it's listed
(`category`, `tags`, `unlisted`) is there too, and only there
(`src/shared/listing.ts`). Images are copied to the account of whoever uses or saves a
template. The preview image is `/og/template/{did}/{rkey}.png` (or
`/og/sheet-template/…`, `/og/form-template/…`).

## Template marketplace

`/marketplace` lists every published template of all four kinds, with
search, filters, likes and uses. Anyone can look, and anyone who publishes a
template is in it unless they turn that off.

The Worker keeps its own index (`src/worker/marketIndex.ts`) in D1, with a
template's title, description and listing but never its contents:

- **Once, everything there is**: an export from
  [backfill.atmo.tools](https://backfill.atmo.tools), which keeps copies of
  public records. It's used again only if the index falls more than 30 hours
  behind. `EXPORT` is its address; any service that answers with the same lines
  can replace it, and if it's down the rest carries on and it's tried again
  every hour.
- **Every five minutes, what changed**: a cron trigger reads
  [Jetstream](https://github.com/bluesky-social/jetstream) from where it last
  stopped, then hangs up.
- **At once, our own changes**: a page that writes one of these records tells
  `POST /api/market/refresh`, which reads it from its account.

**Likes** are public records on the liker's account, one for each template, as
the key is a hash of its address. An account's like of its own template isn't
counted. **Uses** (a file made, or a copy saved) are counted by the Worker, once
per account, and only a hash of the account and template is kept. Unlike the
rest, they can't be counted again if the database is lost.

| API | What |
| --- | --- |
| `GET /api/market/templates` | A page of templates: `q`, `kind`, `category`, `tag`, `by` (a DID), `sort` (`popular`, `new`, `liked`, `used`), `offset` |
| `GET /api/market/template?uri=` | One template's details and counts |

**Hiding**: the account in `LIVE_ADMIN_DID` can hide a template, or everything by
someone, at `/marketplace?review=1` (also linked from `/app/live-admin`).
It only leaves the marketplace. The record and its link are its author's.

To start it: apply the migrations (`npx wrangler d1 migrations apply docs-forms
--remote`), publish the lexicons, then `npm run deploy`. The first listing
appears within about five minutes. Previews have no marketplace.

## Hiding scores

A form with scores can **hide them until it closes** (Form → Settings), so a
quiz can't be answered again once someone learns what was wrong. Respondents see
no score, and if a score picks the ending, everyone gets the usual one.

Because each response is in the respondent's own account, where they can edit or
delete it, AT Forms also logs a copy of what was sent, with its CID and the time,
in a Cloudflare D1 database (`src/worker/formLog.ts`). The respondent signs the
request with their account (atproto service auth), and only the form's owner can
read it. Responses marks any that were changed, deleted or sent late, shows what
was sent, and works the scores out again from the answers. Deleting the form
erases its copies.

Scores are worked out again from the answers, never taken from the response. A
choice counts by its option's id (`optionIds` in the answer), so rewording an
option changes nothing. One that isn't an option, as only another app would send
or as you'd get by deleting the option, counts as nothing, and the summary, the
response, the CSV file and the linked sheet say so. Rules about today go by the
respondent's own date, which is kept with the response.

It isn't exam-proof: the points are in the published form, so someone using
browser developer tools can read them.

The database is `docs-forms`, bound as `FORM_LOG` in `wrangler.toml`. To run
your own copy of the app, create one, put the id it prints in that file, and
apply the migrations:

```sh
npx wrangler d1 create docs-forms
npx wrangler d1 migrations apply docs-forms --remote
```

Without the database, scores are still hidden, and Responses says that changes
can't be checked. The two `rpc:` permissions this needs are part of signing in,
so anyone signed in from before has to sign in again to answer, or check, a form
that hides scores.

## Email copies

A form can offer **Send a copy of my responses to my email** beside
Submit, once its owner turns on **Offer an email copy** in the form's settings. The copy comes from
`forms-response-copy@docs.coffeencode.cc`, through a Cloudflare `send_email`
binding (`src/worker/formCopy.ts`), with the answers, the ending as the
respondent saw it and a link to the form. Uploaded files are listed by name.

The address is the respondent's account email, which needs the `account:email`
permission, so anyone signed in from before has to sign in again. The server asks
the account's host for it rather than taking the browser's word: the browser
makes a DPoP proof for that one request (`src/client/accountProof.ts`), the
server passes it on with the sign-in's token, and keeps neither. Without the key,
which stays in the browser, the token can't be used for anything else.

Nobody is asked to confirm the address, so two gaps are left: an account can
have an address on it that was never confirmed, and someone who runs their own
host can have it say anything. Accounts on hosts other than Bluesky's and
`account.coffeencode.cc` therefore share 300 copies a day.

Each account gets 10 copies a day and each address 5. Accounts are free to make,
so there's also a limit of 2,000 a day for everyone together
(`src/shared/formCopy.ts`). A Durable Object keeps the counts. Past a limit the
response is still sent, without a copy. Workers Paid includes 3,000 emails a
month, and each 1,000 after that costs $0.35, so with the limit reached every day
it's about $20 a month.

Without the `EMAIL` and `MAIL_LIMIT` bindings (preview deployments) the box
doesn't appear. `npm run dev` doesn't send: Wrangler prints the message instead.

`docs.coffeencode.cc` is set up for Cloudflare Email Sending (`npx wrangler email
sending settings docs.coffeencode.cc`), which put its records under `cf-bounce`
and `_dmarc` in DNS. Sending to any address needs Workers Paid.

To switch copies off again, set `responseCopy` to `off` in `app.config.json`, take
`account:email` and the `emailFormResponse` part out of `scope`, comment out
`send_email` and the `MAIL_LIMIT` binding in `wrangler.toml`, and take the
wording out of the privacy policy and the two sign-in pages. The `v2` migration
and the `MailLimit` export stay: Cloudflare keeps the class.

## Answering without signing in

An owner can turn off **Require sign in** in a form's settings. The setting
only appears once the server is set up for it, as below; until then every form
asks people to sign in.

Reading a form's space, and writing to its response space, both take an account.
So the server has one of its own, and does both for people who aren't signed in
(`src/worker/anonymousForm.ts`). Their answers go in the same response space as
everyone else's, in that account's repo, so results, reviewers, CSV files and
linked spreadsheets work as they do for any respondent.

- Nothing the browser says is trusted. When answers arrive the server reads the
  form again, and works out itself whether it's open, whether the answers fit
  its questions and rules, and what they score.
- Cloudflare Turnstile checks that a person sent them, and there's a limit of 60
  an hour from one IP address, which is scrambled first, and 1,000 a day for one
  form (`src/shared/anonymousForm.ts`). The PDS has its own limits for the
  account, about 1,600 answers an hour and 11,600 a day across every form. Past
  a limit people can still sign in to answer.
- They can't be changed or deleted by whoever sent them. Deleting the form
  deletes them all, and the form isn't deleted if that doesn't work.
- We host the account, so we could read them. The privacy policy says so.

A Durable Object (`AnswerDesk`) holds the limits' counts and the account's
session, because hosts limit how often an account can sign in. The
`fetch_redirect_error` compatibility flag is for `@atproto/lex-space`, which
asks for redirects to be errors when it reads a space.

### Setting it up

1. Make an account for this and nothing else on `account.coffeencode.cc`, the
   `pds` in `app.config.json`, with a long password that's used nowhere else.
   The server needs that password itself: a PDS doesn't let app passwords read
   or write spaces. Leave email codes at sign-in (two-factor) off, since the
   server can't answer them.
2. In the Cloudflare dashboard, add a Turnstile widget for `docs.coffeencode.cc`,
   in Managed mode.
3. Deploy once with `npm run deploy`. `wrangler versions upload` refuses a new
   Durable Object class.
4. Set the four values. Each command asks for the value, so it isn't kept in
   your shell's history:

   ```sh
   npx wrangler secret put ANSWERS_DID           # the account's did:plc:…
   npx wrangler secret put ANSWERS_PASSWORD      # its password
   npx wrangler secret put TURNSTILE_SITE_KEY
   npx wrangler secret put TURNSTILE_SECRET_KEY
   ```

5. In the dashboard, add a rate limiting rule for paths that start with
   `/api/anonymous-form/`, such as 300 requests a minute from one IP address.
   The limits above are for sending. Opening a form isn't limited by the app,
   and each one asks the account's host for access, which could use up what
   that host allows the account.
6. `/api/anonymous-form` should now say `"available":true`. Turn off **Require
   sign in** on a form, and answer it in a private window. If the form asks you
   to sign in, `npx wrangler tail` says why.

Keep the same account from then on: answers already sent stay on it, and only
its password can delete them. To stop taking new ones, delete only
`TURNSTILE_SECRET_KEY`: forms then ask people to sign in, and owners can still
read the answers they have and delete their forms.

## Custom domains

People can serve shared documents, spreadsheets, presentations and forms from their own domain
(`src/worker/domains.ts`), through
[Cloudflare for SaaS](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/).
The owner adds two DNS records:

- `TXT _atdrive.<domain>` → `did=<their DID>`, proving the domain is theirs.
  Only then is it registered with Cloudflare.
- `CNAME <domain>` → `docs-dns.coffeencode.cc`.

Documents, spreadsheets and presentations are read on the domain. Forms can need signing in, which
works only on the app's own address, so their links redirect there. The home
page and unknown paths redirect there too. Cloudflare includes 100 domains and
charges for each one after that.

Each account can have 3 (`DEFAULT_DOMAINS` in `src/shared/domains.ts`), counting
ones that aren't proved yet, and ask for more in Settings. The account in
`LIVE_ADMIN_DID` gets a notification, and answers on `/app/live-admin`, which
also shows how many are in use altogether. Someone's own limit stays until it's
changed; lowering it leaves the domains they have working, but they can't add
more. Without that secret there's nobody to ask, so Settings doesn't offer it.

### Turning it on

Do these in order. The catch-all route in step 6 sees **every request on the
zone**, which also holds the PDS, handles and other services.

1. `npx wrangler d1 migrations apply docs-forms --remote`
2. Enable Cloudflare for SaaS on the `coffeencode.cc` zone. Add a proxied DNS
   record `docs-dns` (`AAAA 100::`) and set it as the fallback origin.
3. Create an API token for that zone with **SSL and Certificates: Edit**.
   `npx wrangler secret put CF_API_TOKEN`, and set `CF_ZONE_ID` under `[vars]`
   in `wrangler.toml`.
4. `npm run publish-lexicons`. People sign in again to approve the new
   permission the first time they use custom domains.
5. Deploy. Check in the Font Awesome kit's settings that it isn't limited to
   certain domains, or icons won't load on custom ones. Then, in the dashboard, list the zone's existing Worker routes, and
   add a route with **no Worker** for one unimportant subdomain that is a
   Workers custom domain. Check it still works: Cloudflare's docs don't say how
   such a route treats custom domains. If it does, add no-Worker routes for
   `*.coffeencode.cc/*` and `coffeencode.cc/*`. If it breaks, remove the route
   and add neither the exclusions nor `*/*`: either rely on the Worker passing
   other hosts on, or use a separate zone for custom domains.
6. In `wrangler.toml`, change `routes` as its comment shows and deploy that
   change by itself. Then check the PDS, a handle, the CDN and this app. To roll
   back, remove the `*/*` route.

After a deploy, check that the no-Worker routes are still in the dashboard.

## Development

You need Node 24 or later.

```bash
npm install
npm run dev
```

Then open http://127.0.0.1:8787/app. Use 127.0.0.1 rather than localhost:
atproto OAuth allows loopback clients only on that address, and the app
redirects you there.

Other scripts:

- `npm run typecheck`: TypeScript for the client and the Worker
- `npm test`: unit tests (`node:test`)
- `npm run test:browser`: opens the template pages in Chromium with a pretend PDS and a stand-in for signing in, so no account is used. Add names to run some (`npm run test:browser -- row blanks`). Needs `npx playwright install chromium` once; CI doesn't run it. Screenshots go in `test/browser/.out/`
- `npm run build`: bundles the client into `dist/`
- `npm run lex`: regenerates `src/client/lexicons/` from `lexicons/`
- `npm run screenshots -- --post <bsky.app post link>`: retakes the landing page screenshots (light and dark) from the real editors with demo files; `--only decks-editor` retakes the named ones. The ones of AT Deck use the presentation in `scripts/screenshots/demoDeck.ts`. It needs `npx playwright install chromium` once.
- `npm run help-screenshots`: the same for the pictures in the help pages (`help/images/`), with `--only` too. What's in each is in `scripts/screenshots/help.mjs`
- `npm run docs-videos`: remakes the 13 videos on `/docs`, a tour (also on the homepage) and one for each feature, in light and dark (`public/videos/docs-*.mp4`, and a still of each), from the real app with the browser tests' pretend PDS. Needs a Mac and the network, and takes about a minute and a half for each file. Name some to make only those (`-- icons sharing dark`); `-- icons light --stills all` draws a picture every 0.75 seconds instead, to check it first. To go faster, run two at once with `--later`, then `npm run video-urls`. `live`, about a team editing together, runs the real live server (`test/liveWorker.mjs`) with three people's windows, is about 45 seconds long and takes longer to make; its story is in `scripts/videos/team.mjs`. What happens in the others is in `scripts/videos/docs.mjs`, the look they share in `film.mjs`, and the made-up people, posts and pictures in `coast.mjs`. Run it again for a feature whose look has changed.
- `npm run forms-videos`: the same for the 19 videos on `/forms` (`public/videos/forms-*.mp4`), whose tour is on the homepage too. What happens in each one is in `scripts/videos/forms.mjs`, and the made-up form and answers in `cleanup.mjs`
- `npm run sheets-videos`: the same for the 21 videos on `/sheets` (`public/videos/sheets-*.mp4`), whose tour is on the homepage too. What happens in each one is in `scripts/videos/sheets.mjs`, and the made-up budget in `budget.mjs`
- `npm run decks-videos`: the same for the 16 videos on `/decks` (`public/videos/decks-*.mp4`), whose tour is on the homepage too. What happens in each one is in `scripts/videos/decks.mjs`, and the made-up presentation in `talk.mjs`. A teammate who works in a file while it's filmed is a `Mate` (`mates.mjs`), and the films with three people begin with `crew.mjs`
- `npm run og-images`: remakes the link previews of the site pages (`public/social/`) from the light screenshots
- `npm run video-urls`: refreshes the `?v=` hash in the URL of each video on the site pages. The commands above run it

## Deploying

AT Drive: Docs deploys as its own Cloudflare Worker with static assets.

1. Set the production origin in [`app.config.json`](app.config.json) and the
   matching custom domain in [`wrangler.toml`](wrangler.toml).
2. Create the R2 bucket for link preview images once:
   `npx wrangler r2 bucket create docs-previews`. Browser Run needs no setup
   beyond the `[browser]` binding in `wrangler.toml`.
3. `npm run deploy` (runs the build, then `wrangler deploy`).
4. Publish the lexicons once (and after any change), so authorization servers
   can find the space declaration. Add a DNS TXT record
   `_lexicon.docs.coffeencode.cc` with `did=<authority DID>`, then run
   `LEXICON_PUBLISH_HANDLE=… LEXICON_PUBLISH_PASSWORD=<app password> npm run publish-lexicons`.
   Until this is done, sign-in fails with "Unable to retrieve space declarations".
   The space now also declares the spreadsheet collections and the permission
   set includes `cc.coffeencode.docs.sheetShare`, so republish after deploying
   this version. People who signed in before need to sign in again to grant
   the new permission; until then sharing a spreadsheet says so.
   Templates add `cc.coffeencode.docs.template` to the space and
   `cc.coffeencode.docs.templateShare` to the scopes: publish the lexicons, then
   deploy, and people sign in again to use them. Spreadsheet and form templates
   do the same with `cc.coffeencode.docs.sheetTemplate`,
   `cc.coffeencode.docs.sheetTemplateShare`, `cc.coffeencode.drive.formTemplate`
   and `cc.coffeencode.drive.formTemplateShare`.
   Brand kits add `cc.coffeencode.drive.brandKit` to the space, with no new
   scope: publish the lexicons, then deploy, and people sign in again to save
   kits. Everything else keeps working until they do.
   AT Forms adds the `cc.coffeencode.drive.form` collection to the space and
   two new space types (`cc.coffeencode.drive.formSpace` and
   `cc.coffeencode.drive.formResponseSpace`) with their scopes. Its lexicons
   are in the `cc.coffeencode.drive` namespace, which resolves through its own
   DNS record: add `_lexicon.drive.coffeencode.cc` TXT `did=<authority DID>`
   (the same DID) before publishing.
   Publish the lexicons **before** deploying it: the client metadata asks for
   those space scopes, and until their declarations are published every
   sign-in (not only for forms) fails with "Unable to retrieve space
   declarations". Publishing first is safe, because the deployed app ignores
   lexicons it doesn't use. Everyone signs in again to grant the form
   permissions.
   Logic in forms adds an optional `outcome` to
   `cc.coffeencode.drive.formResponse`. Publish the lexicons before deploying it;
   it needs no new permission, so nobody signs in again. The same goes for
   `linkValues`, what the form's link carried.
   Spell check in forms needs no lexicon publish. Signing in to answer a form
   now also asks to add words to the dictionary, so someone who signed in that
   way before has their added words kept in the browser until they sign out
   and in again. Nobody else signs in again.
   AT Deck adds `cc.coffeencode.drive.deck`, `deckVersion`, `deckTemplate`,
   `deckShare` and `deckTemplateShare` to the spaces and the scopes: publish the
   lexicons, then deploy. People who are already signed in are asked once to
   sign in again, and can say not now (`src/client/deckAccess.ts`).
   Version history in forms adds `cc.coffeencode.drive.formVersion` to both
   spaces and an optional `held` to `cc.coffeencode.drive.form`, with no new
   scope: publish the lexicons, then deploy. People who are already signed in
   have to sign out and in again before versions of their forms are saved, and
   the form editor says so. Everything else keeps working until they do.
   The template marketplace adds `cc.coffeencode.drive.templateLike`, with a
   scope of its own, and optional `category`, `tags` and `unlisted` to the four
   template shares: publish the lexicons, then deploy. People who are already
   signed in are asked to sign in again the first time they like a template.
   Comments on presentations add optional fields to `cc.coffeencode.docs.comment`
   (`slide`) and `cc.coffeencode.drive.deckShare` (`allowComments`,
   `hiddenComments`). Publish the lexicons before deploying them. They need no
   new permission, so nobody signs in again.

The OAuth `client_id` is `https://<origin>/oauth-client-metadata.json`,
served by the Worker from the same config. A preview deployment
(`https://<version>-atdocs.<account>.workers.dev`) is a client of its own, at its
own address, so people can sign in there with their handle. Google and GitHub
aren't offered on previews, because they only send people back to production.
A preview uses the same accounts and data as production.

## Project layout

```
src/client/        browser app (every page starts in boot.ts)
  shell.ts         goes between lists, Groups and Settings without a load
  spelling.ts      the spell checker and its suggestion card, with
                   fieldSpelling.ts (text boxes) and dictionary.ts (the
                   shared dictionary record)
  editor/          the ProseMirror editor
  store.ts         reads and writes the private space (and share records)
  shared.ts        the public page for a shared document
  templates/       templates: row.ts (the row on each tab), page.ts, shared.ts
                   (the public page), actions.ts, view.ts (what differs by
                   kind), and a view and starters for each kind
  market/          the template marketplace: page.ts, api.ts and likes.ts
  sheets/          AT Drive: Sheets: engine.ts (formulas), grid.ts, editor.ts,
                   ops.ts (rows, columns, tabs, paste), xlsx.ts and csv.ts,
                   shared.ts (the public page for a shared spreadsheet)
  decks/           AT Deck: model.ts (what a deck is made of), render.ts,
                   canvas.ts and editor.ts, panels.ts, drawing.ts (pen and
                   eraser), charts.ts, diagrams.ts, themes.ts, player.ts with
                   transitions.ts and animate.ts, show.ts and presenter.ts
                   (presenting), pptxIn.ts and pptxOut.ts, exports.ts,
                   shared.ts (the public page), changes.ts and live.ts
                   (editing together), people.ts and following.ts
  forms/           AT Forms: model.ts (questions and answers), spaces.ts
                   (the question and response spaces), editor.ts, fill.ts
                   (renders a form to answer), respond.ts (the respondent
                   page), logic.ts and walk.ts (rules and endings), results.ts, linked.ts and sheetLink.ts (the linked
                   sheet), versions.ts (what a saved version holds)
  groups/          groups: spaces.ts (a group's records), store.ts, lock.ts,
                   pages.ts and file.ts (opening a file); shareDocument.ts,
                   people.ts, peopleList.ts and refs.ts (sharing one document
                   with people, and your list of them)
  images/          images: files.ts (the record and its encryption), transfer.ts,
                   upload.ts (the dialog, for private files too), viewer.ts
  privateFiles/    files locked with a password: files.ts (the record and the
                   methods), seal.ts (the encryption), transfer.ts, unlock.ts
  live/            editing together: open.ts, own.ts (your own files, on two
                   devices), session.ts (the connection and who saves),
                   doc.ts (merging changes), presence.ts,
                   cursors.ts (mouse pointers), follow.ts (viewers), admin.ts
  auth.ts          atproto OAuth in the browser
src/worker/        Cloudflare Worker (Hono); share.ts writes link previews,
                   range.ts sends the site's videos in parts, market.ts and
                   marketIndex.ts are the template marketplace
src/shared/        code used by both
lexicons/          lexicon definitions
help/              the help pages, in Markdown, and their pictures
test/              unit tests, and browser/ (templates in a real browser)
```

## License

MIT
