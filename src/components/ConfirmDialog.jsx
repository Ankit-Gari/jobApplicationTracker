import { useEffect, useRef } from 'react'

/* ─────────────────────────────────────────────────────────────────────────
   Small reusable confirm dialog. Deliberately not window.confirm(): that is
   OS-chrome, unstyleable, and blocks the main thread — which would stall the
   save this dialog is supposed to run alongside.

   Dismissal is never ambiguous: backdrop click and Escape both resolve as
   CANCEL, so a caller only ever proceeds on an explicit confirm. The work
   the caller has already done stays done — this asks about a follow-on
   action, it does not gate what came before it.
   ───────────────────────────────────────────────────────────────────────── */

export default function ConfirmDialog({ open, message, detail, confirmLabel = 'Yes', cancelLabel = 'No', onConfirm, onCancel }) {
  const confirmRef = useRef(null)

  useEffect(() => {
    if (!open) return
    confirmRef.current?.focus()
    const onKey = (e) => { if (e.key === 'Escape') onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onCancel])

  if (!open) return null

  return (
    <div
      data-confirm-backdrop
      onClick={onCancel}
      style={{
        position: 'fixed', inset: 0, zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'color-mix(in srgb, #000 45%, transparent)', padding: 16,
      }}
    >
      <div
        data-confirm role="dialog" aria-modal="true"
        // The backdrop closes; clicks inside must not bubble up to it.
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--color-bg)', color: 'var(--color-text)', border: '2px solid var(--color-text)',
          padding: '18px 20px', maxWidth: 420, width: '100%', display: 'flex', flexDirection: 'column', gap: 10,
        }}
      >
        <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 800, fontSize: 15 }}>{message}</div>
        {detail && (
          <div style={{ fontSize: 12, color: 'color-mix(in srgb, var(--color-text) 60%, transparent)' }}>{detail}</div>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
          <button ref={confirmRef} className="btn btn-primary" data-confirm-yes onClick={onConfirm}>{confirmLabel}</button>
          <button className="btn btn-secondary" data-confirm-no onClick={onCancel}>{cancelLabel}</button>
        </div>
      </div>
    </div>
  )
}
