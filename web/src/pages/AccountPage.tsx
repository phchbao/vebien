import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../sync/api';
import { deleteAccount, fetchMe, signIn, signOut, syncNow, useSync } from '../sync/sync';
import { syncText } from '../sync/SyncStatus';
import { GoogleButton } from './GoogleButton';

export default function AccountPage() {
  const { account, phase } = useSync();
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-4 pb-12">
      <header className="flex items-center gap-2">
        <Link to="/" className="btn border-0" aria-label="Về trang đầu">←</Link>
        <h1 className="text-2xl font-bold">Tài khoản</h1>
      </header>
      {(!account || phase === 'signed-out') && <SignInSection again={account !== null} />}
      {account && <AccountSection />}
    </main>
  );
}

function SignInSection({ again }: { again: boolean }) {
  const [clientId, setClientId] = useState<string | null | undefined>();
  const [message, setMessage] = useState('');
  useEffect(() => {
    let current = true;
    fetchMe().then(({ googleClientId }) => current && setClientId(googleClientId), () => current && setMessage('Không kết nối được máy chủ. Kiểm tra mạng rồi mở lại trang này.'));
    return () => {
      current = false;
    };
  }, []);
  const receive = (credential: string) => {
    setMessage('Đang đăng nhập…');
    signIn(credential).then(() => setMessage(''), () => setMessage('Đăng nhập chưa thành công. Hãy thử lại.'));
  };
  return (
    <section className="space-y-3">
      <p>{again ? 'Phiên đăng nhập đã hết. Đăng nhập lại để tiếp tục đồng bộ.' : 'Đăng nhập để mở thiết kế trên mọi máy của bạn. Không đăng nhập vẫn dùng được, thiết kế chỉ nằm trên máy này.'}</p>
      {clientId && <GoogleButton clientId={clientId} onCredential={receive} />}
      {clientId === null && <p role="status" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-950">Đăng nhập chưa được bật.</p>}
      {message && <p role="status" className="text-sm">{message}</p>}
      <p className="text-sm text-stone-600">Máy chủ lưu mã tài khoản Google, email, tên hiển thị, các thiết kế và ảnh trong đó. Thiết kế đang có trên máy này sẽ được thêm vào tài khoản.</p>
    </section>
  );
}

const failureText = (error: unknown) =>
  error instanceof ApiError && error.status === 401 ? 'Cần đăng nhập lại trước khi làm việc này.' : 'Chưa làm được. Cần có mạng, hãy thử lại.';

function AccountSection() {
  const state = useSync();
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setFailure('');
    await work().catch((error: unknown) => setFailure(failureText(error)));
    setBusy(false);
  };
  const leave = () => {
    const unsynced = state.pending > 0 ? `\n\n${state.pending} thay đổi chưa đồng bộ được giữ ẩn trên máy, và hiện lại khi bạn đăng nhập lại.` : '';
    if (window.confirm(`Đăng xuất? Các thiết kế đã đồng bộ sẽ được gỡ khỏi máy này nhưng vẫn còn trong tài khoản.${unsynced}`)) void run(signOut);
  };
  const erase = () => {
    if (window.confirm('Xóa tài khoản? Mọi thiết kế và ảnh trên máy chủ sẽ bị xóa, không khôi phục lại được. Thiết kế đang có trên máy này vẫn ở lại máy.')) void run(deleteAccount);
  };
  return (
    <section className="space-y-4">
      <div className="rounded-xl border border-stone-200 bg-white p-3">
        <p className="font-medium">{state.account?.name}</p>
        <p className="text-sm text-stone-600">{state.account?.email}</p>
        <p role="status" className="mt-2 text-sm">{syncText(state)}</p>
      </div>
      {failure && <p role="alert" className="text-sm text-red-700">{failure}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" disabled={busy || state.phase === 'syncing'} onClick={() => void run(() => syncNow(true))}>Đồng bộ ngay</button>
        <button type="button" className="btn" disabled={busy} onClick={leave}>Đăng xuất</button>
        <button type="button" className="btn text-red-800" disabled={busy} onClick={erase}>Xóa tài khoản</button>
      </div>
    </section>
  );
}
