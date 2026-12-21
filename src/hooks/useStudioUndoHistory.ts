import { useCallback, useEffect, useRef, useState } from 'react';

interface UndoHistoryOptions<T> {
  limit?: number;
  debounceMs?: number;
  enableKeyboard?: boolean;
  serialize?: (value: T) => string;
}

/**
 * Lightweight snapshot-based Undo / Redo hook for studio style & state.
 * Works cleanly with mobile buttons and desktop Ctrl+Z / Ctrl+Shift+Z.
 */
export function useStudioUndoHistory<T>(
  currentValue: T,
  onRestore: (value: T) => void,
  options?: UndoHistoryOptions<T>
) {
  const limit = options?.limit ?? 25;
  const debounceMs = options?.debounceMs ?? 380;
  const enableKeyboard = options?.enableKeyboard ?? true;
  const serialize = options?.serialize ?? ((v: T) => JSON.stringify(v));

  const pastRef = useRef<T[]>([]);
  const futureRef = useRef<T[]>([]);
  const lastSerializedRef = useRef<string>(serialize(currentValue));
  const lastSnapshotRef = useRef<T>(currentValue);
  const restoringRef = useRef(false);
  const [, bump] = useState(0);

  const onRestoreRef = useRef(onRestore);
  onRestoreRef.current = onRestore;

  useEffect(() => {
    const nextSerialized = serialize(currentValue);
    if (restoringRef.current) {
      restoringRef.current = false;
      lastSerializedRef.current = nextSerialized;
      lastSnapshotRef.current = currentValue;
      return;
    }
    if (nextSerialized === lastSerializedRef.current) return;

    const timer = window.setTimeout(() => {
      if (nextSerialized === lastSerializedRef.current) return;
      pastRef.current = [...pastRef.current.slice(-(limit - 1)), lastSnapshotRef.current];
      futureRef.current = [];
      lastSerializedRef.current = nextSerialized;
      lastSnapshotRef.current = currentValue;
      bump((n) => n + 1);
    }, debounceMs);

    return () => window.clearTimeout(timer);
  }, [currentValue, debounceMs, limit, serialize]);

  const undo = useCallback(() => {
    if (pastRef.current.length === 0) return;
    const previous = pastRef.current[pastRef.current.length - 1];
    pastRef.current = pastRef.current.slice(0, -1);
    futureRef.current = [lastSnapshotRef.current, ...futureRef.current.slice(0, limit - 1)];
    restoringRef.current = true;
    onRestoreRef.current(previous);
    bump((n) => n + 1);
  }, [limit]);

  const redo = useCallback(() => {
    if (futureRef.current.length === 0) return;
    const next = futureRef.current[0];
    futureRef.current = futureRef.current.slice(1);
    pastRef.current = [...pastRef.current.slice(-(limit - 1)), lastSnapshotRef.current];
    restoringRef.current = true;
    onRestoreRef.current(next);
    bump((n) => n + 1);
  }, [limit]);

  useEffect(() => {
    if (!enableKeyboard) return;
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          redo();
        } else {
          undo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [enableKeyboard, undo, redo]);

  return {
    undo,
    redo,
    canUndo: pastRef.current.length > 0,
    canRedo: futureRef.current.length > 0,
    historyDepth: pastRef.current.length,
  };
}
