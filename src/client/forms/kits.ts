import { blobCid } from './blobRef.ts';
import { type FormLook, lookFrom } from './look.ts';

// Brand kits: branding saved once and applied to forms. A kit is a private
// cc.coffeencode.drive.brandKit record. Applying one copies it into the form's
// look and notes the kit's key on the form, so the form can be offered the
// kit's later changes. Pure functions only.

// What every kit sets, and what it sets if its owner says so.
const ALWAYS = ['brand', 'logo', 'accent', 'headingFont', 'bodyFont'] as const;
export const KIT_PARTS = {
  banner: ['cover'],
  background: ['background', 'pattern', 'mode', 'backdrop'],
  shapes: ['corners', 'cards', 'buttons', 'strip'],
  layout: ['textSize', 'align', 'width'],
} as const satisfies Record<string, ReadonlyArray<keyof FormLook>>;
export type KitPart = keyof typeof KIT_PARTS;
export const KIT_PART_IDS = Object.keys(KIT_PARTS) as KitPart[];

export type BrandKit = { rkey: string; name: string; include: KitPart[]; look: FormLook; createdAt: string };
export const MAX_KIT_NAME = 100;

const fieldsOf = (include: readonly KitPart[]): Array<keyof FormLook> => [...ALWAYS, ...include.flatMap((part) => KIT_PARTS[part])];

// Only what a kit with these parts sets.
export function kitLook(look: FormLook | undefined, include: readonly KitPart[]): FormLook {
  const fields = fieldsOf(include);
  return lookFrom(Object.fromEntries(Object.entries(look ?? {}).filter(([field]) => fields.includes(field as keyof FormLook)))) ?? {};
}

export function kitFrom(rkey: string, value: Record<string, unknown>): BrandKit {
  const include = KIT_PART_IDS.filter((part) => Array.isArray(value.include) && value.include.includes(part));
  const name = typeof value.name === 'string' ? value.name.trim().slice(0, MAX_KIT_NAME) : '';
  return { rkey, name: name || 'Untitled kit', include, look: kitLook(lookFrom(value.look), include), createdAt: typeof value.createdAt === 'string' ? value.createdAt : '' };
}

export const kitRecord = (kit: BrandKit, now: string): Record<string, unknown> => ({
  createdAt: kit.createdAt || now, updatedAt: now, name: kit.name.trim().slice(0, MAX_KIT_NAME) || 'Untitled kit', include: kit.include, look: kitLook(kit.look, kit.include),
});

// A form's look with a kit applied. What the kit sets is replaced, even by
// nothing, and the rest is left alone.
export function applyKit(look: FormLook | undefined, kit: Pick<BrandKit, 'include' | 'look'>): FormLook | undefined {
  const next: FormLook = { ...look };
  for (const field of fieldsOf(kit.include)) delete next[field];
  return lookFrom({ ...next, ...kitLook(kit.look, kit.include) });
}

// A look as text to compare. A PDS may give a record's fields in another order,
// and a blob is the same if its CID is.
export function lookKey(look: FormLook | undefined): string {
  const plain = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(plain);
    if (!value || typeof value !== 'object') return value;
    const cid = blobCid(value);
    if (cid) return cid;
    return Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, plain(v)]);
  };
  return JSON.stringify(plain(look ?? {}));
}

// Whether applying the kit would change a form's look.
export const kitChanges = (look: FormLook | undefined, kit: Pick<BrandKit, 'include' | 'look'>) => lookKey(applyKit(look, kit)) !== lookKey(look);
