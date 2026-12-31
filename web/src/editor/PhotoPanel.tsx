import { useState } from 'react';
import { LIMITS, PHOTO_PURPOSES, type Design, type PhotoPurpose } from '../model/design';
import type { Swatch } from '../color/palette';
import type { StoredPicture } from '../storage/db';
import { Swatches } from './ColorField';
import { PictureButton } from './PictureButton';
import type { Editor } from './useEditor';

export const PURPOSE_LABELS: Record<PhotoPurpose, string> = {
  surroundings: 'Nơi treo biển, nội thất', neighbour: 'Biển hàng xóm', existing: 'Biển đang có của quán',
};

export function PhotoPanel({ design, editor, pictureUrls }: { design: Design; editor: Editor; pictureUrls: Map<string, string> }) {
  const [purpose, setPurpose] = useState<PhotoPurpose>('surroundings');
  const full = design.photos.length >= LIMITS.maxGuidancePhotos;
  const add = ({ id }: StoredPicture, palette: Swatch[]) =>
    editor.change({ ...design, photos: [...design.photos, { pictureId: id, purpose, palette }] });
  return (
    <div className="space-y-3">
      <p className="text-sm text-stone-700">Ảnh ở đây chỉ để chọn màu cho hợp, không hiện trên biển. Chụp càng sát tấm biển hoặc bức tường cần so, màu càng đúng.</p>
      <label className="block text-sm font-medium">Ảnh chụp gì?
        <select className="field font-normal" value={purpose} onChange={(event) => setPurpose(event.target.value as PhotoPurpose)}>
          {PHOTO_PURPOSES.map((value) => <option key={value} value={value}>{PURPOSE_LABELS[value]}</option>)}
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <PictureButton label="Chọn ảnh" disabled={full} onPicture={add} />
        <PictureButton label="Chụp ảnh" camera disabled={full} onPicture={add} />
      </div>
      <ul className="space-y-3">
        {design.photos.map((photo, index) => (
          <li key={`${photo.pictureId}-${index}`} className="flex items-start gap-3">
            <img src={pictureUrls.get(photo.pictureId)} alt="" className="h-20 w-24 rounded-lg object-cover" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{PURPOSE_LABELS[photo.purpose]}</p>
              <Swatches colors={photo.palette.map(({ color }) => color)} label="Màu chính trong ảnh" />
            </div>
            <button type="button" className="btn" aria-label={`Bỏ ảnh ${PURPOSE_LABELS[photo.purpose]}`}
              onClick={() => editor.change({ ...design, photos: design.photos.filter((_, other) => other !== index) })}>Bỏ</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
