import { concatTransformationMatrix, drawSvgPath, PDFDocument, popGraphicsState, pushGraphicsState, rgb, scale, type PDFImage } from 'pdf-lib';
import { rgbFromHex } from '../color/color';
import type { PreparedDesign } from '../scene/raster';
import type { SceneItem } from '../scene/scene';
import { printScale } from './summary';

const POINTS_PER_MM = 72 / 25.4;

function fillOf(hex: string) {
  const [r, g, b] = rgbFromHex(hex);
  return rgb(r / 255, g / 255, b / 255);
}

const NO_STROKE = { borderColor: undefined, borderWidth: 0 };

/** One page at real size (or 1:10), with every text and shape as a filled outline. */
export async function pdfFromDesign({ design, scene, hrefs }: PreparedDesign): Promise<Uint8Array> {
  const { widthMm, heightMm } = design.sign;
  const pointsPerMm = POINTS_PER_MM / printScale(design.sign);
  const pdf = await PDFDocument.create();
  pdf.setTitle(design.name);
  const page = pdf.addPage([widthMm * pointsPerMm, heightMm * pointsPerMm]);

  const images = new Map<string, PDFImage>();
  for (const [id, href] of hrefs) {
    images.set(id, href.startsWith('data:image/png') ? await pdf.embedPng(href) : await pdf.embedJpg(href));
  }
  page.drawRectangle({ x: 0, y: 0, width: page.getWidth(), height: page.getHeight(), color: fillOf(design.background) });
  // From here on: millimetres with y pointing down, as in the scene.
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(pointsPerMm, 0, 0, -pointsPerMm, 0, page.getHeight()));
  const drawItem = (item: SceneItem) => {
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...item.matrix));
    if (item.kind === 'path') {
      // drawSvgPath flips y itself; this flip cancels it.
      page.pushOperators(scale(1, -1), ...drawSvgPath(item.d, { x: 0, y: 0, scale: 1, color: fillOf(item.color), ...NO_STROKE }));
    } else {
      const image = images.get(item.pictureId);
      if (image) {
        page.pushOperators(concatTransformationMatrix(1, 0, 0, -1, 0, item.h));
        page.drawImage(image, { x: 0, y: 0, width: item.w, height: item.h });
      }
    }
    page.pushOperators(popGraphicsState());
  };
  scene.forEach(drawItem);
  page.pushOperators(popGraphicsState());
  return pdf.save();
}
