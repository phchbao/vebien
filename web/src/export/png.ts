import { rasterize, type PreparedDesign } from '../scene/raster';

const SIZES_PX = [4096, 2048, 1024];

/** Falls back to smaller sizes on devices that cannot hold the large canvas. */
export async function pngFromDesign(prepared: PreparedDesign): Promise<Blob> {
  for (const size of SIZES_PX) {
    const blob = await rasterize(prepared, size)
      .then((canvas) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png')))
      .catch(() => null);
    if (blob) return blob;
  }
  throw new Error('The device cannot create the picture');
}
