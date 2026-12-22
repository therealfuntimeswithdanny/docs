// Sends part of a file when that's what was asked for. Safari plays a video
// only from somewhere that can, and static assets on Workers always come whole.
// The file is read into memory, so this is for the site's own short videos.

// The first and last byte asked for. `null` when the file has none of them,
// undefined when the whole file will do, which is always a right answer.
export function rangeOf(header: string | null, size: number): { first: number; last: number } | null | undefined {
  const asked = header?.trim().match(/^bytes=(\d*)-(\d*)$/i);
  if (!asked || (!asked[1] && !asked[2])) return undefined;
  const [from, to] = [asked[1], asked[2]].map((digits) => (digits ? Number(digits) : undefined));
  // "-500" is the last 500.
  if (from === undefined) return to && size ? { first: Math.max(0, size - to), last: size - 1 } : null;
  if (to !== undefined && to < from) return undefined;
  return from < size ? { first: from, last: Math.min(to ?? size - 1, size - 1) } : null;
}

export async function withRanges(request: Request, response: Response): Promise<Response> {
  if (response.status !== 200) return response;
  const headers = new Headers(response.headers);
  headers.set('Accept-Ranges', 'bytes');
  const asked = request.method === 'GET' ? request.headers.get('Range') : null;
  // Part of a file that has changed since would be no use to them.
  const since = request.headers.get('If-Range');
  if (!asked || (since && since !== headers.get('ETag'))) return new Response(response.body, { status: 200, headers });
  const file = await response.arrayBuffer();
  const range = rangeOf(asked, file.byteLength);
  if (range === undefined) return new Response(file, { status: 200, headers });
  if (range === null) {
    headers.set('Content-Range', `bytes */${file.byteLength}`);
    headers.delete('Content-Length');
    return new Response(null, { status: 416, headers });
  }
  const part = file.slice(range.first, range.last + 1);
  headers.set('Content-Range', `bytes ${range.first}-${range.last}/${file.byteLength}`);
  headers.set('Content-Length', String(part.byteLength));
  return new Response(part, { status: 206, headers });
}
