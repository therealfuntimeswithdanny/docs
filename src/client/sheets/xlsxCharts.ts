import { readableOn } from '../charts/draw.ts';
import { chartData, type ChartData } from './chartData.ts';
import { type Engine, numberText, sheetPrefix } from './engine.ts';
import { type Chart, chartsOf, colName, type Workbook } from './model.ts';
import { escapeXml } from './xml.ts';

// Charts in an Excel workbook, as ones Excel draws itself from the same cells,
// so they can go on being changed there.

const EMU = 9525; // a pixel
const COLORS = ['257DE0', 'F47230', '00B894', 'F2A600', 'EE7FAC', '008A17', '6A4CE2', 'EC4647'];
const SYMBOLS = ['circle', 'square', 'diamond', 'triangle'];
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006';
type At = { row: number; col: number };

const solid = (hex: string) => `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>`;
const textOf = (size: number, color = '5F6368') => `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}" b="0">${solid(color)}</a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;

// `codeOf`: the number format of a cell, as Excel writes them.
function chartXml(chart: Chart, data: ChartData, tabName: string, codeOf: (at: At) => string): string {
  const { kind } = chart;
  const round = kind === 'pie' || kind === 'donut';
  const across = kind === 'bar';
  const one = ({ row, col }: At) => `$${colName(col)}$${row + 1}`;
  // The cells of a series are side by side, in a row or a column.
  const ref = (cells: At[]) => escapeXml(`${sheetPrefix(tabName)}${one(cells[0])}${cells.length > 1 ? `:${one(cells[cells.length - 1])}` : ''}`);
  const numbers = (cells: At[], values: Array<number | undefined>) => `<c:numRef><c:f>${ref(cells)}</c:f><c:numCache><c:formatCode>${escapeXml(codeOf(cells[Math.max(0, values.findIndex((v) => v !== undefined))]))}</c:formatCode><c:ptCount val="${values.length}"/>${values.map((v, i) => (v === undefined ? '' : `<c:pt idx="${i}"><c:v>${numberText(v)}</c:v></c:pt>`)).join('')}</c:numCache></c:numRef>`;
  const words = (cells: At[], values: string[]) => `<c:strRef><c:f>${ref(cells)}</c:f><c:strCache><c:ptCount val="${values.length}"/>${values.map((v, i) => `<c:pt idx="${i}"><c:v>${escapeXml(v)}</c:v></c:pt>`).join('')}</c:strCache></c:strRef>`;
  const { cats: named, series: shown } = data.shown;
  const numbered = named && data.xs?.every((x) => x !== undefined);
  const cats = !named ? '' : numbered ? numbers(named, data.xs!) : words(named, data.cats);
  const hex = (i: number) => data.series[i]?.color?.slice(1).toUpperCase() ?? COLORS[i % COLORS.length];
  const labels = data.labels && kind !== 'scatter' ? (over?: string) => `<c:dLbls><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${textOf(900, over ?? '1F1F1F')}<c:showLegendKey val="0"/><c:showVal val="${round ? 0 : 1}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="${round ? 1 : 0}"/><c:showBubbleSize val="0"/></c:dLbls>` : () => '';
  const lined = kind === 'line' || kind === 'scatter';
  const each = (round ? data.series.slice(0, 1) : data.series).map((s, i) => {
    const { name, values } = shown[i];
    const head = `<c:idx val="${i}"/><c:order val="${i}"/><c:tx>${name ? words([name], [s.name]) : `<c:v>${escapeXml(s.name)}</c:v>`}</c:tx>`;
    const fill = solid(hex(i));
    const look = round ? '' : kind === 'scatter' ? '<c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr>'
      : kind === 'line' ? `<c:spPr><a:ln w="${2 * EMU}" cap="rnd">${fill}<a:round/></a:ln></c:spPr>`
        : kind === 'area' && !data.stacked ? `<c:spPr><a:solidFill><a:srgbClr val="${hex(i)}"><a:alpha val="25000"/></a:srgbClr></a:solidFill><a:ln w="${2 * EMU}">${fill}</a:ln></c:spPr>` : `<c:spPr>${fill}</c:spPr>`;
    const mark = !lined ? '' : kind === 'line' && data.cats.length > 24 ? '<c:marker><c:symbol val="none"/></c:marker>'
      : `<c:marker><c:symbol val="${kind === 'scatter' ? SYMBOLS[i % SYMBOLS.length] : 'circle'}"/><c:size val="7"/><c:spPr>${fill}<a:ln w="9525">${solid('FFFFFF')}</a:ln></c:spPr></c:marker>`;
    // The parts of a pie get their colors in order, whatever isn't above zero left out.
    let part = 0;
    const slices = !round ? '' : s.values.map((v, n) => (v !== undefined && v > 0 ? `<c:dPt><c:idx val="${n}"/><c:bubble3D val="0"/><c:spPr>${solid(COLORS[part++ % COLORS.length])}<a:ln w="19050">${solid('FFFFFF')}</a:ln></c:spPr></c:dPt>` : '')).join('');
    const over = data.stacked && kind !== 'area' ? readableOn(`#${hex(i)}`).slice(1) : undefined;
    const numbersOf = numbers(values, s.values);
    if (kind === 'scatter') return `<c:ser>${head}${look}${mark}${named && numbered ? `<c:xVal>${cats}</c:xVal>` : named ? `<c:xVal>${numbers(named, data.xs!)}</c:xVal>` : ''}<c:yVal>${numbersOf}</c:yVal><c:smooth val="0"/></c:ser>`;
    return `<c:ser>${head}${look}${kind === 'column' || across ? '<c:invertIfNegative val="0"/>' : ''}${mark}${slices}${labels(over)}${cats ? `<c:cat>${cats}</c:cat>` : ''}<c:val>${numbersOf}</c:val>${kind === 'line' ? `<c:smooth val="${data.smooth ? 1 : 0}"/>` : ''}</c:ser>`;
  }).join('');
  const axes = '<c:axId val="111111111"/><c:axId val="222222222"/>';
  const bars = `<c:barChart><c:barDir val="${across ? 'bar' : 'col'}"/><c:grouping val="${data.stacked ? 'stacked' : 'clustered'}"/><c:varyColors val="0"/>${each}<c:gapWidth val="60"/>${data.stacked ? '<c:overlap val="100"/>' : ''}${axes}</c:barChart>`;
  const plot = {
    column: bars, bar: bars,
    line: `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${each}<c:marker val="1"/>${axes}</c:lineChart>`,
    area: `<c:areaChart><c:grouping val="${data.stacked ? 'stacked' : 'standard'}"/><c:varyColors val="0"/>${each}${axes}</c:areaChart>`,
    scatter: `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${each}${axes}</c:scatterChart>`,
    pie: `<c:pieChart><c:varyColors val="1"/>${each}<c:firstSliceAng val="0"/></c:pieChart>`,
    donut: `<c:doughnutChart><c:varyColors val="1"/>${each}<c:firstSliceAng val="0"/><c:holeSize val="60"/></c:doughnutChart>`,
  }[kind];
  // Along the axes numbers are written as the first of them is.
  const format = (cells: At[], values: Array<number | undefined>) => { const at = values.findIndex((v) => v !== undefined); return `<c:numFmt formatCode="${at < 0 ? 'General' : escapeXml(codeOf(cells[at]))}" sourceLinked="0"/>`; };
  const line = (color: string) => `<c:spPr><a:ln w="9525">${solid(color)}</a:ln></c:spPr>`;
  const ticks = '<c:majorTickMark val="none"/><c:minorTickMark val="none"/>';
  const first = kind === 'scatter'
    ? `<c:valAx><c:axId val="111111111"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/>${named ? format(named, data.xs!) : ''}${ticks}<c:tickLblPos val="low"/>${line('BDC1C6')}${textOf(900)}<c:crossAx val="222222222"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>`
    : `<c:catAx><c:axId val="111111111"/><c:scaling><c:orientation val="${across ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/><c:axPos val="${across ? 'l' : 'b'}"/><c:numFmt formatCode="General" sourceLinked="1"/>${ticks}<c:tickLblPos val="low"/>${line('BDC1C6')}${textOf(900)}<c:crossAx val="222222222"/><c:crosses val="autoZero"/><c:auto val="0"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`;
  const second = `<c:valAx><c:axId val="222222222"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${across ? 'b' : 'l'}"/><c:majorGridlines>${line('E8EAED')}</c:majorGridlines>${format(shown.flatMap((s) => s.values), data.series.flatMap((s) => s.values))}${ticks}<c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${textOf(900)}<c:crossAx val="111111111"/><c:crosses val="${across ? 'max' : 'autoZero'}"/><c:crossBetween val="${kind === 'column' || across ? 'between' : 'midCat'}"/></c:valAx>`;
  const title = chart.title ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1200" b="1"/></a:pPr><a:r><a:rPr lang="en-US" sz="1200" b="1">${solid('1F1F1F')}</a:rPr><a:t>${escapeXml(chart.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>` : '';
  const key = data.key && (round || data.series.length > 1 || !chart.title);
  return `${HEAD}<c:chartSpace xmlns:c="${DRAWING}/chart" xmlns:a="${DRAWING}/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart>${title}<c:autoTitleDeleted val="${title ? 0 : 1}"/><c:plotArea><c:layout/>${plot}${round ? '' : `${first}${second}`}</c:plotArea>${key ? `<c:legend><c:legendPos val="${round ? 'r' : 't'}"/><c:overlay val="0"/>${textOf(900, '1F1F1F')}</c:legend>` : ''}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr>${solid('FFFFFF')}<a:ln w="9525">${solid('E1E3E1')}</a:ln></c:spPr></c:chartSpace>`;
}

// The files that put a tab's charts in a workbook, by their path. `drawing` is
// its number among the tabs that have any; charts are numbered from `next` on.
export function chartFiles(workbook: Workbook, tabIndex: number, engine: Engine, drawing: number, next: number, codeOf: (tab: number, at: At) => string): Record<string, string> {
  const files: Record<string, string> = {};
  const anchors: string[] = [];
  const rels: string[] = [];
  for (const [, chart] of chartsOf(workbook.tabs[tabIndex])) {
    const data = chartData(workbook, engine, chart, true);
    if (!data.series.length) continue;
    const n = rels.length + 1;
    const file = `chart${next + n - 1}.xml`;
    files[`xl/charts/${file}`] = chartXml(chart, data, workbook.tabs[data.shown.tab].name, (at) => codeOf(data.shown.tab, at));
    rels.push(`<Relationship Id="rId${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/${file}"/>`);
    anchors.push(`<xdr:oneCellAnchor><xdr:from><xdr:col>${chart.col}</xdr:col><xdr:colOff>${chart.x * EMU}</xdr:colOff><xdr:row>${chart.row}</xdr:row><xdr:rowOff>${chart.y * EMU}</xdr:rowOff></xdr:from><xdr:ext cx="${chart.w * EMU}" cy="${chart.h * EMU}"/><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${n + 1}" name="Chart ${n}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${DRAWING}/chart"><c:chart xmlns:c="${DRAWING}/chart" r:id="rId${n}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor>`);
  }
  if (!rels.length) return files;
  files[`xl/drawings/drawing${drawing}.xml`] = `${HEAD}<xdr:wsDr xmlns:xdr="${DRAWING}/spreadsheetDrawing" xmlns:a="${DRAWING}/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${anchors.join('')}</xdr:wsDr>`;
  files[`xl/drawings/_rels/drawing${drawing}.xml.rels`] = `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`;
  return files;
}
