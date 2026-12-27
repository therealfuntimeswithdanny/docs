import { followLive, type Following } from '../live/follow.ts';
import type { Workbook } from './model.ts';
import { spreadsheets } from './live.ts';

// A spreadsheet someone can only read, as others change it.
export function followSheet({ show, ...following }: Following & { show: (title: string, who: string, workbook: Workbook) => void }) {
  followLive({
    ...following, kind: spreadsheets, noun: 'spreadsheet',
    begin: (live, changed) => {
      const side = live.makeDoc();
      return {
        view: { show: changed, selected: () => undefined, dropped: () => {} },
        draw: (who) => show(side.sheet.title, who, side.sheet),
      };
    },
  });
}
