---
order: 4
---

# Spreadsheets

Records for AT Sheets. Cells keep what was typed. Formula results aren't saved, so an app has to work them out.

## Spreadsheet

A small workbook looks like this:

```json
{
  "tabs": [{
    "id": "t1",
    "name": "Budget",
    "cells": {
      "A1": { "v": "Gloves", "s": { "b": true } },
      "B1": { "v": "12.5" },
      "B2": { "v": "=B1*2" }
    }
  }]
}
```

A large one is [compressed](reading.md#large-files).

```lexicon
cc.coffeencode.docs.sheet
```

## Version

```lexicon
cc.coffeencode.docs.sheetVersion
```

## Shared spreadsheet

This one is public. [Read a public file](reading.md) shows how to get it.

```lexicon
cc.coffeencode.docs.sheetShare
```
