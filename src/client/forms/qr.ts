import { draftEscapeHtml as esc } from '../html.ts';
import { type FormLook, paletteOf } from './look.ts';
import { type ImageUrl, logoUrl } from './lookView.ts';

// A form's link as a QR code, in its main color and with its logo in the
// middle. Always dark on white, which is what cameras expect.

const QUIET = 4;
// How much of the code's width the logo's white square may cover. The highest
// error correction can lose 30% of the code; this takes about 5%.
const LOGO = 0.22;

export async function qrSvg(link: string, look: FormLook | undefined, imageUrl: ImageUrl): Promise<string> {
  const [{ default: qrcode }, logo] = await Promise.all([import('qrcode-generator'), logoUrl(look?.logo, imageUrl)]);
  const code = qrcode(0, logo ? 'H' : 'M');
  code.addData(link);
  code.make();
  const count = code.getModuleCount(), size = count + QUIET * 2;
  // The main color as it's shown on white, which can always be told from it.
  const color = look?.accent ? paletteOf({ accent: look.accent }, 'light').card.accent : '#000000';
  // An odd number of squares, so the hole sits on the grid.
  const hole = logo ? Math.floor(count * LOGO / 2) * 2 + 1 : 0;
  const from = (count - hole) / 2;
  let path = '';
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      const covered = row >= from && row < from + hole && col >= from && col < from + hole;
      if (code.isDark(row, col) && !covered) path += `M${col + QUIET} ${row + QUIET}h1v1h-1z`;
    }
  }
  const at = from + QUIET + 0.5;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="QR code" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#ffffff"/><path fill="${color}" d="${path}"/>${
    logo ? `<image href="${esc(logo)}" x="${at}" y="${at}" width="${hole - 1}" height="${hole - 1}" preserveAspectRatio="xMidYMid meet"/>` : ''}</svg>`;
}
