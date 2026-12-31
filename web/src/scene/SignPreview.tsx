import type { Design } from '../model/design';
import { outlineOf } from '../text/fonts';
import { sceneFromDesign } from './scene';

/** A small, fixed picture of a design without pictures. Its fonts have to be loaded. */
export function SignPreview({ design, label }: { design: Design; label: string }) {
  const { widthMm, heightMm } = design.sign;
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${widthMm} ${heightMm}`} className="mx-auto block max-h-60 w-full overflow-hidden">
      <rect width={widthMm} height={heightMm} fill={design.background} />
      {sceneFromDesign(design, outlineOf).map((item) => item.kind === 'path' && <path key={item.id} d={item.d} fill={item.color} transform={`matrix(${item.matrix.join(' ')})`} />)}
    </svg>
  );
}
