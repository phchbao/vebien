import type { Design } from '../model/design';
import type { SceneItem } from './scene';

/** A standalone SVG of the design. `hrefs` maps picture ids to data URLs or file paths. */
export function svgMarkup(design: Design, scene: SceneItem[], hrefs: Map<string, string>): string {
  const { widthMm: w, heightMm: h } = design.sign;
  const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const items = scene.map((item) => {
    const transform = `transform="matrix(${item.matrix.join(' ')})"`;
    if (item.kind === 'path') return `<path d="${item.d}" fill="${item.color}" ${transform}/>`;
    const href = hrefs.get(item.pictureId);
    return href ? `<image href="${escape(href)}" width="${item.w}" height="${item.h}" preserveAspectRatio="none" ${transform}/>` : '';
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${design.background}"/>${items.join('')}</svg>`;
}
