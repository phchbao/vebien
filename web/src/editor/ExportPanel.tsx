import { useState } from 'react';
import { fileNameOf, printScale, RGB_NOTE, workshopSummary } from '../export/summary';
import type { Design } from '../model/design';
import { prepareDesign } from '../scene/raster';

function download(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

async function fileFrom(design: Design, extension: 'png' | 'pdf'): Promise<Blob> {
  const prepared = await prepareDesign(design);
  if (extension === 'png') return (await import('../export/png')).pngFromDesign(prepared);
  const bytes = await (await import('../export/pdf')).pdfFromDesign(prepared);
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}

export function ExportPanel({ design }: { design: Design }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const summary = workshopSummary(design);
  const save = async (extension: 'png' | 'pdf') => {
    setBusy(true);
    setMessage(null);
    try {
      download(await fileFrom(design, extension), fileNameOf(design, extension));
    } catch {
      setMessage('Chưa tạo được tệp. Hãy thử lại.');
    } finally {
      setBusy(false);
    }
  };
  const copy = () => navigator.clipboard.writeText(summary).then(() => setMessage('Đã chép.'), () => setMessage('Không chép được. Hãy bôi đen và chép tay.'));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void save('pdf')}>Tải PDF gửi xưởng</button>
        <button type="button" className="btn" disabled={busy} onClick={() => void save('png')}>Tải ảnh PNG</button>
      </div>
      <p className="text-sm text-stone-700">
        {printScale(design.sign) === 10 ? 'PDF ở tỷ lệ 1:10 vì biển dài hơn 5,08 m. Nhớ báo xưởng phóng 10 lần.' : 'PDF đúng kích thước thật, tỷ lệ 1:1.'} {RGB_NOTE}
      </p>
      <pre className="rounded-lg bg-stone-100 p-3 font-sans text-sm whitespace-pre-wrap">{summary}</pre>
      <button type="button" className="btn" onClick={() => void copy()}>Chép thông tin cho xưởng</button>
      {message && <p role="status" className="text-sm">{message}</p>}
    </div>
  );
}
