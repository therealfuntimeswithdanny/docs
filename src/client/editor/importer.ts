// Turns an imported file (Markdown or Word) into HTML for the editor to
// parse. Shared by File → Import and the Import button on the home page.

type Mammoth = { convertToHtml: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }> };

export const IMPORT_ACCEPT = '.md,.markdown,.mdx,.docx,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const isImportable = (file: File) => /\.(md|markdown|mdx|docx)$/i.test(file.name);
export const importTitle = (file: File) => file.name.replace(/\.(md|markdown|mdx|docx)$/i, '');

async function loadMammoth(): Promise<Mammoth> {
  // The browser build is UMD. Bundled, it exports itself as a CommonJS
  // module (default export) instead of setting window.mammoth.
  const module = await import('mammoth/mammoth.browser.js') as { default?: unknown } & Partial<Mammoth>;
  const candidates = [module.default, module, (window as { mammoth?: unknown }).mammoth];
  const mammoth = candidates.find((value): value is Mammoth => Boolean(value) && typeof (value as Mammoth).convertToHtml === 'function');
  if (!mammoth) throw new Error('The Word importer failed to load.');
  return mammoth;
}

export async function fileToHtml(file: File): Promise<string> {
  if (!isImportable(file)) throw new Error('AT Drive: Docs can import Markdown (.md) and Word (.docx) files.');
  if (/\.docx$/i.test(file.name)) {
    const mammoth = await loadMammoth();
    return (await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() })).value;
  }
  const { marked } = await import('marked');
  return marked.parse(await file.text());
}
