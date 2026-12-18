// Making a copy of one of your own documents: the same text and images (its
// blobs are already in your account, as the shared page's Make a copy
// assumes for your own documents), folder and tags, titled "Copy of …", with
// a fresh undo history and its own dates. Sharing isn't copied: the copy
// starts private.

const titleOf = (record: Record<string, unknown>) => {
  const content = record.document as Record<string, unknown> | undefined;
  const pick = (value: unknown) => (typeof value === 'string' && value.trim() && value !== 'Untitled' ? value.trim() : '');
  return pick(record.title) || pick(content?.title) || 'Untitled document';
};

export function copyOfRecord(record: Record<string, unknown>, now: string): Record<string, unknown> {
  const content = record.document && typeof record.document === 'object' ? record.document as Record<string, unknown> : {};
  const title = `Copy of ${titleOf(record)}`;
  const { editorHistory: _history, ...rest } = record;
  return { ...rest, createdAt: now, updatedAt: now, title, document: { ...content, title } };
}
