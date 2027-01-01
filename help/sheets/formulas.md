---
order: 2
---

# Formulas

Start a cell with `=` to work something out, such as `=B2*C2` or `=SUM(E2:E8)`. Results change when the numbers do.

## Write a formula

1. Select a cell and type `=`.
2. Type a function's name and pick it from the list, if you need one.
3. Click a cell, or drag over several, to put them in the formula.
4. Press **Enter**.

![Functions suggested while typing a formula](../images/sheets-formula-light.png)

To use cells from another tab, click that tab while you're writing, or type its name: `='What we found'!B2`.

## Functions to know

| Function | What it does | Example |
| --- | --- | --- |
| `SUM` | Adds numbers up | `=SUM(E2:E8)` |
| `AVERAGE` | Finds the average | `=AVERAGE(E2:E8)` |
| `COUNTIF` | Counts cells that match | `=COUNTIF(F2:F8, "Ready")` |
| `SUMIF` | Adds up rows that match | `=SUMIF(B2:B8, "Food", E2:E8)` |
| `IF` | Picks one of two answers | `=IF(E2>100, "Check", "OK")` |
| `XLOOKUP` | Finds a value in a list | `=XLOOKUP("Gloves", A2:A8, E2:E8)` |
| `TODAY` | Today's date | `=TODAY()` |

There are about 150. **Help**, then **Functions** lists and explains them all.

## Keep a cell the same when copying

Formulas adjust when you copy them: `=B2*C2` becomes `=B3*C3` one row down. Put `$` before a part that should stay: `=B2*$H$1` always uses H1.

## When something's wrong

A cell shows an error if its formula can't work. Point at it to see why.

| Error | What it means |
| --- | --- |
| `#DIV/0!` | It divides by zero or by an empty cell |
| `#NAME?` | A function or name is misspelled |
| `#REF!` | A cell it used was deleted |
| `#CIRC!` | It uses its own result |

**View**, then **Show formulas** shows every formula in place of its result.
