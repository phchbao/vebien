import { Link } from 'react-router-dom';
import type { IssueCode } from '../storage/db';
import type { SyncNotice } from './engine';
import { dismissNotice, useSync, type SyncState } from './sync';

export const ISSUE_TEXTS: Record<IssueCode, string> = {
  'design-limit': 'Chỉ có trên máy này: tài khoản đã đủ 50 thiết kế. Xóa bớt để đồng bộ.',
  'picture-limit': 'Chỉ có trên máy này: tài khoản đã đủ 200 MB ảnh. Xóa bớt ảnh để đồng bộ.',
  'service-full': 'Chỉ có trên máy này: kho ảnh chung đang đầy, hãy thử lại sau.',
  'picture-lost': 'Chưa đồng bộ được: thiếu một ảnh trên máy này. Xóa ảnh đó rồi thêm lại.',
  refused: 'Chưa đồng bộ được: máy chủ không nhận thiết kế này. Thử xóa ảnh mới thêm gần nhất.',
};

export function syncText({ phase, pending }: SyncState): string {
  switch (phase) {
    case 'syncing': return 'Đang đồng bộ…';
    case 'offline': return pending > 0 ? `Mất mạng, ${pending} thay đổi chờ đồng bộ` : 'Mất mạng';
    case 'signed-out': return 'Cần đăng nhập lại để đồng bộ';
    case 'error': return 'Chưa đồng bộ được, sẽ tự thử lại';
    case 'idle': return pending > 0 ? `${pending} thay đổi chờ đồng bộ` : 'Đã đồng bộ';
  }
}

const DOTS: Record<SyncState['phase'], string> = {
  idle: 'bg-teal-600', syncing: 'bg-sky-500', offline: 'bg-stone-400', 'signed-out': 'bg-amber-500', error: 'bg-amber-500',
};

/** In a narrow toolbar only the dot is visible; the text stays available to screen readers. */
export function SyncStatus({ compact = false }: { compact?: boolean }) {
  const state = useSync();
  if (!state.account) return compact ? null : <Link to="/tai-khoan" className="btn">Đăng nhập</Link>;
  const waiting = state.phase === 'idle' && state.pending > 0;
  return (
    <Link to="/tai-khoan" className="btn border-0 bg-transparent" title={syncText(state)}>
      <span aria-hidden="true" className={`size-2.5 rounded-full ${waiting ? 'bg-amber-500' : DOTS[state.phase]}`} />
      <span role="status" className={compact ? 'sr-only' : ''}>{syncText(state)}</span>
    </Link>
  );
}

function NoticeText({ notice }: { notice: SyncNotice }) {
  switch (notice.kind) {
    case 'conflict':
      return <>“{notice.name}” đã được sửa ở cả máy này và máy khác. Bản sửa trên máy này được giữ thành một bản sao. <Link className="font-medium underline" to={`/thiet-ke/${notice.copyId}`} onClick={() => dismissNotice(notice)}>Mở bản sao</Link></>;
    case 'restored':
      return <>“{notice.name}” vừa được sửa ở máy khác nên chưa bị xóa. Nếu vẫn muốn xóa, hãy xóa lại.</>;
    case 'updated':
      return <>“{notice.name}” vừa được cập nhật từ máy khác.</>;
  }
}

export function SyncNotices() {
  const { notices } = useSync();
  if (notices.length === 0) return null;
  return (
    <div role="alert" className="space-y-px">
      {notices.map((notice, index) => (
        <p key={index} className="flex items-center gap-2 bg-amber-100 px-3 py-1 text-sm text-amber-950">
          <span className="flex-1"><NoticeText notice={notice} /></span>
          <button type="button" className="min-h-11 px-2 font-medium" onClick={() => dismissNotice(notice)}>Đã hiểu</button>
        </p>
      ))}
    </div>
  );
}
