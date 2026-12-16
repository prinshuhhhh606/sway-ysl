import { useEffect, useRef } from 'react';

const QUICK_EMOJIS = [
  '😀', '😊', '😂', '🙏', '👍', '🤝',
  '❤️', '🔥', '🎉', '✨', '📦', '🚚',
  '✅', '⏳', '📍', '💬', '💰', '🛍️',
];

export function ChatEmojiPicker({
  open,
  onClose,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (emoji: string) => void;
}) {
  const pickerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onClickOutside = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      ref={pickerRef}
      role="dialog"
      aria-label="Emoji picker"
      className="absolute bottom-14 left-2 z-30 w-64 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5 shadow-2xl"
    >
      <p className="mb-1.5 px-1 text-[10px] font-bold uppercase tracking-wider text-[var(--color-text-subtle)]">
        Quick Reactions
      </p>
      <div className="grid grid-cols-6 gap-1">
        {QUICK_EMOJIS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => onSelect(emoji)}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-base transition hover:bg-[var(--color-surface-soft)]"
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
}
