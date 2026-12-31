import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { pictureIdsOf, type Design } from '../model/design';
import { usePictureUrls } from '../pictures/usePictureUrls';
import { fontIdsOf } from '../scene/scene';
import { loadDesign, type StoredDesign } from '../storage/db';
import { onChange } from '../storage/changes';
import { notify } from '../sync/sync';
import { SyncNotices, SyncStatus } from '../sync/SyncStatus';
import { useFonts } from '../text/fonts';
import { addComponent, duplicateOf, nudge, removeComponent } from './actions';
import { AddPanel } from './AddPanel';
import { CheckPanel } from './CheckPanel';
import { ExportPanel } from './ExportPanel';
import { PhotoPanel } from './PhotoPanel';
import { PropertyPanel } from './PropertyPanel';
import { SignCanvas } from './SignCanvas';
import { LayerPanel, SizePanel } from './SizePanel';
import { SuggestPanel } from './SuggestPanel';
import { useAi, type Ai } from './useAi';
import { useEditor, type Editor } from './useEditor';

const TABS = { suggest: 'Gợi ý', add: 'Thêm', photos: 'Ảnh', check: 'Màu', layers: 'Lớp', size: 'Cỡ biển', export: 'Xuất tệp' };
type Tab = keyof typeof TABS;

export default function EditorPage() {
  const { designId = '' } = useParams();
  const [design, setDesign] = useState<StoredDesign | null | undefined>(undefined);
  useEffect(() => {
    let shown: StoredDesign | null | undefined;
    let current = true;
    const reload = () => void loadDesign(designId).catch(() => null).then((loaded) => {
      // The editor holds the newest state itself; only a version from another device replaces it.
      if (!current || (shown && loaded && shown.pulledVersion === loaded.pulledVersion)) return;
      if (shown && loaded) notify({ kind: 'updated', name: loaded.design.name });
      shown = loaded;
      setDesign(loaded);
    });
    reload();
    const stop = onChange(reload);
    return () => {
      current = false;
      stop();
    };
  }, [designId]);
  if (design === undefined) return <p className="p-6">Đang mở…</p>;
  if (design === null) return <><SyncNotices /><p className="p-6">Không tìm thấy thiết kế này. Có thể nó đã bị xóa ở máy khác. <Link className="text-teal-800 underline" to="/">Về trang đầu</Link></p></>;
  return <EditorScreen key={`${design.id}:${design.pulledVersion}`} initial={design} />;
}

function useShortcuts(editor: Editor, selectedId: string | null, onSelect: (id: string | null) => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest('input, textarea, select')) return;
      const { design } = editor;
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        const item = design.components.find(({ id }) => id === selectedId);
        const command = { z: event.shiftKey ? editor.redo : editor.undo, y: editor.redo, d: () => item && editor.change(addComponent(design, duplicateOf(item, design))) }[key];
        if (command) event.preventDefault();
        return command?.();
      }
      if (!selectedId) return;
      const step = design.sign.widthMm / (event.shiftKey ? 20 : 200);
      const [dx, dy] = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] }[key] ?? [0, 0];
      if (dx || dy) {
        event.preventDefault();
        editor.change(nudge(design, selectedId, dx ?? 0, dy ?? 0), `${selectedId}:nudge`);
      }
      if (key === 'escape') onSelect(null);
      if (key === 'delete' || key === 'backspace') {
        editor.change(removeComponent(design, selectedId));
        onSelect(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editor, selectedId, onSelect]);
}

function EditorScreen({ initial }: { initial: StoredDesign }) {
  const [saveFailed, setSaveFailed] = useState(false);
  const editor = useEditor(initial, useCallback(() => setSaveFailed(true), []));
  const { design } = editor;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('suggest');
  const [flagged, setFlagged] = useState<string[]>([]);
  const fonts = useFonts(fontIdsOf(design));
  const pictureUrls = usePictureUrls(pictureIdsOf(design));
  const ai = useAi(editor);
  useShortcuts(editor, selectedId, setSelectedId);

  const selected = design.components.find(({ id }) => id === selectedId);
  const open = (next: Tab) => {
    setSelectedId(null);
    setFlagged([]);
    setTab(next);
  };
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center gap-1 border-b border-stone-200 bg-white px-2 py-1">
        <Link to="/" className="btn border-0" aria-label="Về trang đầu">←</Link>
        <h1 className="min-w-0 flex-1 truncate font-semibold">{design.name}</h1>
        <SyncStatus compact />
        <button type="button" className="btn" disabled={!editor.canUndo} onClick={editor.undo} aria-label="Hoàn tác">↶</button>
        <button type="button" className="btn" disabled={!editor.canRedo} onClick={editor.redo} aria-label="Làm lại">↷</button>
      </header>
      <SyncNotices />
      {saveFailed && <p role="alert" className="bg-red-100 px-3 py-2 text-sm text-red-900">Không lưu được trên máy này. Hãy xuất tệp trước khi đóng.</p>}
      {fonts.failed && <p role="alert" className="bg-red-100 px-3 py-2 text-sm text-red-900">Chưa tải được font chữ. Kiểm tra mạng rồi mở lại.</p>}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div className="min-h-0 min-w-0 flex-1">
          <SignCanvas design={design} pictureUrls={pictureUrls} fontsReady={fonts.ready} selectedId={selectedId} flaggedIds={flagged} onSelect={setSelectedId} onPreview={editor.preview} onCommit={editor.change} />
        </div>
        <aside className="flex h-[45%] flex-col border-t border-stone-200 bg-white md:h-auto md:w-88 md:border-t-0 md:border-l">
          <nav className="flex shrink-0 overflow-x-auto border-b border-stone-200" aria-label="Công cụ">
            {Object.entries(TABS).map(([key, label]) => (
              <button key={key} type="button" aria-current={!selected && tab === key} onClick={() => open(key as Tab)}
                className="min-h-11 flex-1 border-b-2 border-transparent px-2.5 text-sm font-medium whitespace-nowrap text-stone-700 aria-[current=true]:border-teal-700 aria-[current=true]:text-teal-900">{label}</button>
            ))}
          </nav>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {selected
              ? <PropertyPanel design={design} item={selected} editor={editor} onSelect={setSelectedId} />
              : <TabContent tab={tab} design={design} editor={editor} ai={ai} pictureUrls={pictureUrls} onSelect={setSelectedId} onFlag={setFlagged} />}
          </div>
        </aside>
      </div>
      <div ref={ai.holder} className="fixed bottom-4 left-1/2 z-10 -translate-x-1/2" />
    </div>
  );
}

interface TabContentProps {
  tab: Tab;
  design: Design;
  editor: Editor;
  ai: Ai;
  pictureUrls: Map<string, string>;
  onSelect: (id: string) => void;
  onFlag: (ids: string[]) => void;
}

function TabContent({ tab, design, editor, ai, pictureUrls, onSelect, onFlag }: TabContentProps) {
  switch (tab) {
    case 'suggest': return <SuggestPanel design={design} editor={editor} ai={ai} />;
    case 'add': return <AddPanel design={design} editor={editor} onSelect={onSelect} />;
    case 'photos': return <PhotoPanel design={design} editor={editor} pictureUrls={pictureUrls} />;
    case 'check': return <CheckPanel design={design} editor={editor} ai={ai} onFlag={onFlag} />;
    case 'layers': return <LayerPanel design={design} onSelect={onSelect} />;
    case 'size': return <SizePanel key={`${design.sign.widthMm}x${design.sign.heightMm}`} design={design} editor={editor} />;
    case 'export': return <ExportPanel design={design} />;
  }
}
