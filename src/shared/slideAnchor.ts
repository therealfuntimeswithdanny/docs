// What a comment on a shared presentation is on: a slide, or one thing on it.
// Both keep their ids however they're moved, so the ids are all it remembers.
// It says nothing else about the slide: the comment is a public record, and
// would go on saying it after the slide is skipped or changed.

export type SlideAnchor = { id: string; item?: string };

const idOf = (value: unknown) => (typeof value === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(value) ? value : undefined);

// Read from someone else's record.
export function slideAnchorFrom(value: unknown): SlideAnchor | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const [id, item] = [idOf(raw.id), idOf(raw.item)];
  return id ? { id, ...(item ? { item } : {}) } : undefined;
}
