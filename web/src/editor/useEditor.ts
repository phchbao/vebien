import { useCallback, useEffect, useReducer, useRef } from 'react';
import type { Design } from '../model/design';
import { commit, historyOf, redo, undo, type History } from '../model/history';
import { saveDesign, type StoredDesign } from '../storage/db';
import { notify } from '../sync/sync';

const SAVE_DELAY_MS = 400;
const MERGE_WINDOW_MS = 1000;

interface State {
  history: History<Design>;
  /** Shown while a gesture is running; not part of the history yet. */
  preview: Design | null;
  mergeKey: string | null;
  changedAt: number;
}
type Action =
  | { type: 'change'; design: Design; mergeKey: string | null; at: number }
  | { type: 'preview'; design: Design | null }
  | { type: 'undo' }
  | { type: 'redo' };

function reduce(state: State, action: Action): State {
  switch (action.type) {
    case 'preview':
      return { ...state, preview: action.design };
    case 'undo':
      return { ...state, history: undo(state.history), preview: null, mergeKey: null };
    case 'redo':
      return { ...state, history: redo(state.history), preview: null, mergeKey: null };
    case 'change': {
      // Typing or dragging a colour slider is one step in the history, not dozens.
      const merges = action.mergeKey !== null && action.mergeKey === state.mergeKey && action.at - state.changedAt < MERGE_WINDOW_MS;
      const history = merges ? { ...state.history, present: action.design, future: [] } : commit(state.history, action.design);
      return { history, preview: null, mergeKey: action.mergeKey, changedAt: action.at };
    }
  }
}

export function useEditor({ design: initial, pulledVersion }: StoredDesign, onSaveError: () => void) {
  const [state, dispatch] = useReducer(reduce, { history: historyOf(initial), preview: null, mergeKey: null, changedAt: 0 });
  const { present } = state.history;
  const unsaved = useRef<Design | null>(null);
  const saved = useRef(initial);

  const flush = useCallback(() => {
    const design = unsaved.current;
    if (!design) return;
    unsaved.current = null;
    saved.current = design;
    saveDesign(design, pulledVersion).then(({ id }) => {
      if (id !== design.id) notify({ kind: 'conflict', name: design.name, copyId: id });
    }).catch(onSaveError);
  }, [onSaveError, pulledVersion]);

  useEffect(() => {
    if (present === saved.current) return;
    unsaved.current = present;
    const timer = setTimeout(flush, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [present, flush]);

  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && flush();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);

  return {
    design: state.preview ?? present,
    canUndo: state.history.past.length > 0,
    canRedo: state.history.future.length > 0,
    change: useCallback((design: Design, mergeKey: string | null = null) => dispatch({ type: 'change', design, mergeKey, at: Date.now() }), []),
    preview: useCallback((design: Design | null) => dispatch({ type: 'preview', design }), []),
    undo: useCallback(() => dispatch({ type: 'undo' }), []),
    redo: useCallback(() => dispatch({ type: 'redo' }), []),
  };
}
export type Editor = ReturnType<typeof useEditor>;
