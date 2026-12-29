import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from './controls';
export default function Dialog({
  title,
  busy,
  close,
  children,
}: {
  title: string;
  busy?: boolean;
  close: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      className="m-auto max-h-[90dvh] w-[min(540px,94vw)] space-y-4 overflow-auto rounded-xl p-5 text-xs text-[#172019] backdrop:bg-black/30 [overflow-wrap:anywhere]"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">{title}</h2>
        <Button variant="ghost" disabled={busy} onClick={close}>
          Close
        </Button>
      </div>
      {children}
    </dialog>
  );
}
