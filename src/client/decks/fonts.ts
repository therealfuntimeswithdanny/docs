import { loadFont } from '../sheets/webFonts.ts';
import { type Deck, deckFonts } from './model.ts';
import { forgetFits } from './render.ts';

// A presentation's fonts, or a few seconds' wait for them. Words that were made
// to fit with other fonts are measured again.
export const loadDeckFonts = (deck: Deck) => Promise.race([
  Promise.all(deckFonts(deck).map(loadFont)).then(() => document.fonts.ready),
  new Promise((resolve) => window.setTimeout(resolve, 6000)),
]).then(forgetFits);
