import { useState, type ChangeEvent } from 'react';
import type { Swatch } from '../color/palette';
import { PictureError, pictureFromFile } from '../pictures/intake';
import type { StoredPicture } from '../storage/db';

interface Props {
  label: string;
  disabled?: boolean;
  camera?: boolean;
  onPicture: (picture: StoredPicture, palette: Swatch[]) => void;
}

export function PictureButton({ label, disabled = false, camera = false, onPicture }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const { picture, palette } = await pictureFromFile(file);
      onPicture(picture, palette);
    } catch (cause) {
      setError(cause instanceof PictureError ? cause.message : 'Không lưu được ảnh. Hãy kiểm tra dung lượng trống của máy.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <label className={`btn ${disabled || busy ? 'pointer-events-none opacity-40' : 'cursor-pointer'} focus-within:outline-2 focus-within:outline-teal-600`}>
        {busy ? 'Đang xử lý…' : label}
        <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" {...(camera ? { capture: 'environment' } : {})} disabled={disabled || busy} onChange={(event) => void choose(event)} />
      </label>
      {error && <p role="alert" className="mt-1 text-sm text-red-700">{error}</p>}
    </div>
  );
}
