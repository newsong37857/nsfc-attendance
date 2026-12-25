'use client'

import { useEffect, useRef } from 'react'

/** Asks before taking someone off the list, so a stray tap can't undo a check-in. */
export default function ConfirmUndoDialog({ name, onClose }: { name: string; onClose: (undo: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
  }, [])

  return (
    <dialog
      ref={dialog}
      aria-labelledby="undo-title"
      onClose={(e) => onClose(e.currentTarget.returnValue === 'undo')}
      className="checkin-dialog m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl bg-white p-6 text-[#10454f]"
    >
      <h1 id="undo-title" className="text-2xl font-bold leading-tight">{name} is checked in</h1>
      <p className="mt-2 text-xl">Checked in by mistake? You can undo it.</p>
      <form method="dialog" className="mt-6 grid gap-3">
        <button value="keep" autoFocus className="checkin-focus min-h-16 rounded-2xl bg-[#1f6d73] text-xl font-semibold text-white">
          Keep checked in
        </button>
        <button value="undo" className="checkin-focus min-h-16 rounded-2xl border-2 border-[#9b1c1c] text-xl font-semibold text-[#9b1c1c]">
          Undo check-in
        </button>
      </form>
    </dialog>
  )
}
