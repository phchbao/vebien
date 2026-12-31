import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { APP_NAME } from '../appName';
import { formatLength } from '../model/dimensions';
import { onChange } from '../storage/changes';
import { deleteDesign, listDesigns, type StoredDesign } from '../storage/db';
import { useSync } from '../sync/sync';
import { ISSUE_TEXTS, SyncNotices, SyncStatus } from '../sync/SyncStatus';
import { BriefForm } from './BriefForm';

export function HomePage() {
  const [designs, setDesigns] = useState<StoredDesign[]>([]);
  const { account } = useSync();
  useEffect(() => {
    const refresh = () => void listDesigns().then(setDesigns, () => undefined);
    refresh();
    return onChange(refresh);
  }, []);

  const remove = async ({ id, design }: StoredDesign) => {
    const scope = account ? ' trên mọi máy của bạn' : '';
    if (window.confirm(`Xóa "${design.name}"${scope}? Không khôi phục lại được.`)) await deleteDesign(id);
  };
  return (
    <main className="mx-auto max-w-2xl space-y-8 p-4 pb-12">
      <SyncNotices />
      <header>
        <div className="flex items-center justify-between">
          <p className="text-lg font-bold text-teal-800">{APP_NAME}</p>
          <SyncStatus />
        </div>
        <h1 className="text-2xl font-bold">Bạn cần làm biển gì?</h1>
      </header>
      <BriefForm />
      {designs.length > 0 && (
        <section aria-labelledby="saved">
          <h2 id="saved" className="mb-2 text-lg font-semibold">{account ? 'Thiết kế của bạn' : 'Thiết kế trên máy này'}</h2>
          <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
            {designs.map((stored) => (
              <li key={stored.id} className="flex items-center gap-2 px-3 py-2">
                <Link to={`/thiet-ke/${stored.id}`} className="min-w-0 flex-1 py-1">
                  <span className="block truncate font-medium">{stored.design.name}</span>
                  <span className="text-sm text-stone-600">
                    {formatLength(stored.design.sign.widthMm)} × {formatLength(stored.design.sign.heightMm)} · {new Date(stored.updatedAt).toLocaleDateString('vi-VN')}
                  </span>
                  {account && stored.issue && <span className="block text-sm text-amber-900">{ISSUE_TEXTS[stored.issue.code]}</span>}
                </Link>
                <button type="button" className="btn" onClick={() => void remove(stored)} aria-label={`Xóa ${stored.design.name}`}>Xóa</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
