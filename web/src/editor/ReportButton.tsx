import { useState } from 'react';
import { REPORT_REASONS, type ReportRequest } from '../ai/contract';

type Reason = ReportRequest['reason'];
const REASON_LABELS: Record<Reason, string> = { offensive: 'Phản cảm', wrong: 'Sai nội dung', other: 'Khác' };

export function ReportButton({ what, onReport }: { what: string; onReport: (reason: Reason) => Promise<void> }) {
  const [state, setState] = useState<'closed' | 'open' | 'busy' | 'sent' | 'failed'>('closed');
  const send = (reason: Reason) => {
    setState('busy');
    onReport(reason).then(() => setState('sent'), () => setState('failed'));
  };
  if (state === 'sent') return <p role="status" className="text-sm text-stone-700">Đã ghi nhận báo cáo. Cảm ơn bạn.</p>;
  if (state === 'closed') return <button type="button" className="btn" aria-label={`Báo cáo ${what}`} onClick={() => setState('open')}>Báo cáo</button>;
  return (
    <div role="group" aria-label={`Lý do báo cáo ${what}`} className="flex w-full flex-wrap items-center gap-2">
      <span className="text-sm">Vì sao?</span>
      {REPORT_REASONS.map((reason) => <button key={reason} type="button" className="btn" disabled={state === 'busy'} onClick={() => send(reason)}>{REASON_LABELS[reason]}</button>)}
      <button type="button" className="btn border-0" onClick={() => setState('closed')}>Thôi</button>
      {state === 'failed' && <p role="alert" className="text-sm text-red-700">Chưa gửi được báo cáo. Hãy thử lại sau.</p>}
    </div>
  );
}
