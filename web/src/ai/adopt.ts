import { resizeSign } from '../editor/geometry';
import { LIMITS, type Component, type Design } from '../model/design';
import { designFromBrief, type Brief } from '../model/starter';

/** The words as they are on the sign now; line breaks inside a text are only layout. Null when there are too many. */
export function briefFromDesign(design: Design): Brief | null {
  const texts = design.components.flatMap((item) => (item.kind === 'text' ? [item.text.replace(/\s*\n\s*/g, ' ').trim()] : [])).filter(Boolean);
  const lines = texts.length > 0 ? texts : design.lines;
  return lines.length > LIMITS.maxLines ? null : { sign: design.sign, lines, style: design.style };
}

/** Takes over a suggestion's look. The person's own pictures stay, behind the words if they were behind before. */
export function adoptSuggestion(design: Design, suggestion: Design): Design {
  const { widthMm, heightMm } = design.sign;
  const { background, lines, components } = resizeSign(suggestion, widthMm, heightMm);
  const firstText = design.components.findIndex(({ kind }) => kind === 'text');
  const isPicture = (item: Component) => item.kind === 'picture';
  const behind = design.components.filter((item, index) => isPicture(item) && (firstText < 0 || index < firstText));
  const inFront = design.components.filter((item) => isPicture(item) && !behind.includes(item));
  return { ...design, background, lines, components: [...behind, ...components, ...inFront].slice(0, LIMITS.maxComponents) };
}

/** Without ids, which are made anew each time, the order of the fields, which storage changes, and rounding differences below a tenth of a millimetre. */
const looksOf = ({ background, components }: Design) =>
  JSON.stringify([background, components.map((item) => Object.entries({ ...item, id: '' }).sort(([a], [b]) => (a < b ? -1 : 1)))], (_, value: unknown) => (typeof value === 'number' ? Math.round(value * 10) : value));

/** True when the design holds work that adopting a suggestion would replace. */
export function isEdited(design: Design, suggestions: Design[]): boolean {
  const { sign, lines, style } = design;
  const untouched = [designFromBrief({ sign, lines, style }), ...suggestions];
  return !untouched.some((candidate) => looksOf(adoptSuggestion(design, candidate)) === looksOf(design));
}
