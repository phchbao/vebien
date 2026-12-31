import { z } from 'zod';

// The content security policy forbids generated code. Has to run before the first schema is made.
z.config({ jitless: true });

/** All lengths are millimetres at real size; colours are #rrggbb. */
export const LIMITS = {
  minSideMm: 100,
  maxSideMm: 20_000,
  maxComponents: 80,
  maxTextLength: 200,
  maxLines: 8,
  maxGuidancePhotos: 5,
  maxPlacedPictures: 10,
} as const;

export const SIGN_TYPES = ['horizontal', 'vertical', 'banner', 'poster', 'billboard'] as const;
export const CONSTRUCTIONS = ['flat', 'lightbox', 'raised'] as const;
export const STYLES = ['modern', 'traditional', 'cute', 'luxury', 'bold'] as const;
export const PHOTO_PURPOSES = ['surroundings', 'neighbour', 'existing'] as const;

export const colorSchema = z.string().regex(/^#[0-9a-f]{6}$/);
const color = colorSchema;
const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const side = z.number().min(LIMITS.minSideMm).max(LIMITS.maxSideMm);

const box = {
  id,
  x: z.number().finite(),
  y: z.number().finite(),
  w: z.number().positive().max(100_000),
  h: z.number().positive().max(100_000),
  rotation: z.number().min(-360).max(360),
  locked: z.boolean(),
};

/** Text is scaled to the largest size that fits its box, so it can never overflow. */
const textComponent = z.strictObject({
  ...box,
  kind: z.literal('text'),
  text: z.string().min(1).max(LIMITS.maxTextLength),
  fontId: id,
  color,
  align: z.enum(['left', 'center', 'right']),
});
const shapeComponent = z.strictObject({
  ...box,
  kind: z.literal('shape'),
  shape: z.enum(['rect', 'ellipse']),
  /** Corner radius as a share of the shorter side, 0 to 0.5. */
  radius: z.number().min(0).max(0.5),
  color,
});
const iconComponent = z.strictObject({ ...box, kind: z.literal('icon'), iconId: id, color });
const pictureComponent = z.strictObject({
  ...box,
  kind: z.literal('picture'),
  pictureId: id,
  pixelWidth: z.number().int().positive(),
});

const component = z.discriminatedUnion('kind', [textComponent, shapeComponent, iconComponent, pictureComponent]);

export const signSchema = z.strictObject({
  type: z.enum(SIGN_TYPES),
  widthMm: side,
  heightMm: side,
  construction: z.enum(CONSTRUCTIONS),
  depthMm: z.number().min(5).max(1000).nullable(),
});

export const photoColorsSchema = z.strictObject({
  purpose: z.enum(PHOTO_PURPOSES),
  palette: z.array(z.strictObject({ color, share: z.number().min(0).max(1) })).max(8),
});
const guidancePhoto = photoColorsSchema.extend({ pictureId: id });
export const linesSchema = z.array(z.string().min(1).max(LIMITS.maxTextLength)).min(1).max(LIMITS.maxLines);

export const designSchema = z.strictObject({
  version: z.literal(1),
  id,
  name: z.string().min(1).max(120),
  sign: signSchema,
  lines: linesSchema,
  style: z.enum(STYLES),
  background: color,
  /** Drawn in order: the first component is at the back. */
  components: z.array(component).max(LIMITS.maxComponents),
  photos: z.array(guidancePhoto).max(LIMITS.maxGuidancePhotos),
});

export type Design = z.infer<typeof designSchema>;
export type Component = z.infer<typeof component>;
export type Sign = z.infer<typeof signSchema>;
export type SignType = Sign['type'];
export type Style = Design['style'];
export type GuidancePhoto = z.infer<typeof guidancePhoto>;
export type PhotoPurpose = GuidancePhoto['purpose'];

export function newId(): string {
  return crypto.randomUUID();
}

export function updateComponent(design: Design, componentId: string, patch: Partial<Component>): Design {
  return {
    ...design,
    components: design.components.map((item) =>
      item.id === componentId ? ({ ...item, ...patch } as Component) : item,
    ),
  };
}

export function pictureIdsOf(design: Design): string[] {
  const placed = design.components.flatMap((item) => (item.kind === 'picture' ? [item.pictureId] : []));
  return [...placed, ...design.photos.map((photo) => photo.pictureId)];
}
