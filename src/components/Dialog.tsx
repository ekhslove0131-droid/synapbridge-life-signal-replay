import { useEffect, useRef, type ReactNode } from 'react';
import { X } from '@phosphor-icons/react';
import type { Locale } from '../data/types';
import { copy } from '../ui';

export function Dialog({ title, children, locale, onClose, wide = false }: {
  title: string; children: ReactNode; locale: Locale; onClose: () => void; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement as HTMLElement | null;
    dialog.showModal();
    const onCancel = (event: Event) => { event.preventDefault(); closeRef.current(); };
    dialog.addEventListener('cancel', onCancel);
    return () => { dialog.removeEventListener('cancel', onCancel); dialog.close(); previous?.focus(); };
  }, []);
  return <dialog ref={ref} className={`sb-dialog${wide ? ' sb-dialog--wide' : ''}`} aria-labelledby="sb-dialog-title"
    onClick={(event) => { if (event.target === event.currentTarget) {
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onClose();
    } }}>
    <div className="sb-dialog-heading"><h2 id="sb-dialog-title">{title}</h2>
      <button type="button" className="sb-icon-button" aria-label={copy(locale, '닫기', 'Close')} onClick={onClose}><X size={24} /></button>
    </div>
    <div className="sb-dialog-body">{children}</div>
  </dialog>;
}
