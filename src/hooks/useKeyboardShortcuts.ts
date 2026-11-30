import { useEffect } from 'react';

/** Returns true when `el` is an interactive form control or contenteditable host. */
export function isDomInputElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName?.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return 'isContentEditable' in el && Boolean((el as HTMLElement).isContentEditable);
}

export interface KeyboardShortcutHandlers {
  isEditorMode: boolean;
  onEscape: () => void;
  onToggleWorldMap: () => void;
}

/**
 * Registers global keyboard shortcuts (`Escape` closes all open modals/menus even when
 * focused inside inputs; `M`/`G` toggles the Strategic World Map when not typing in an input).
 */
export function useKeyboardShortcuts({
  isEditorMode,
  onEscape,
  onToggleWorldMap,
}: KeyboardShortcutHandlers): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onEscape();
        return;
      }
      if (isDomInputElement(e.target as Element | null)) {
        return;
      }
      if ((e.key === 'm' || e.key === 'M' || e.key === 'g' || e.key === 'G') && !isEditorMode) {
        e.preventDefault();
        onToggleWorldMap();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isEditorMode, onEscape, onToggleWorldMap]);
}
