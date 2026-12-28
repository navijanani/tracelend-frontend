import * as Dialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import { copy } from '../copy';

function Shell({ open, onOpenChange, title, description, children }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content className="dialog-in panel fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 p-6 shadow-pop">
          <Dialog.Title className="display text-xl">{title}</Dialog.Title>
          <Dialog.Description className="mt-2 text-soft">{description}</Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ConfirmDialog({ open, title, body, confirmLabel, onConfirm, onCancel, busy }: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
}) {
  return (
    <Shell open={open} onOpenChange={(o) => !o && onCancel()} title={title} description={body}>
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" className="btn" onClick={onCancel}>{copy.settings.danger.cancel}</button>
        <button type="button" className="btn btn-danger" disabled={busy} onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </Shell>
  );
}

/** Shows a new API key once. Closing it discards the key from memory. */
export function KeyOnceDialog({ secret, onDone }: { secret: string | null; onDone: () => void }) {
  return (
    <Shell open={secret !== null} onOpenChange={() => undefined} title={copy.settings.keys.shownOnceTitle} description={copy.settings.keys.shownOnceBody}>
      <div className="mt-4 break-all rounded border border-line bg-sunken px-3 py-2 font-mono text-[13px]" data-testid="new-key">{secret}</div>
      <div className="mt-6 flex justify-end gap-2">
        <button
          type="button"
          className="btn"
          onClick={() => { if (secret) void navigator.clipboard?.writeText(secret).catch(() => undefined); }}
        >
          {copy.settings.keys.copyKey}
        </button>
        <button type="button" className="btn btn-primary" onClick={onDone}>{copy.settings.keys.done}</button>
      </div>
    </Shell>
  );
}

/** Shows a secret once (M11a: a webhook's signing secret). Closing it discards it from memory. */
export function ShownOnceDialog({ secret, title, body, onDone }: { secret: string | null; title: string; body: string; onDone: () => void }) {
  return (
    <Shell open={secret !== null} onOpenChange={() => undefined} title={title} description={body}>
      <div className="mt-4 break-all rounded border border-line bg-sunken px-3 py-2 font-mono text-[13px]" data-testid="shown-once">{secret}</div>
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" className="btn" onClick={() => { if (secret) void navigator.clipboard?.writeText(secret).catch(() => undefined); }}>
          {copy.settings.keys.copyKey}
        </button>
        <button type="button" className="btn btn-primary" onClick={onDone}>{copy.settings.keys.done}</button>
      </div>
    </Shell>
  );
}
