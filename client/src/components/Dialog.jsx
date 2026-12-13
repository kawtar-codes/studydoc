import { useEffect, useRef } from 'react'
import './Dialog.css'

// A modal window built on the browser's own <dialog> element:
// showModal() traps the keyboard focus inside it, greys out the page
// and closes on Escape, with no extra library.
export default function Dialog({ open, onClose, title, children, wide = false, size }) {
  const ref = useRef(null)

  useEffect(() => {
    const dialog = ref.current
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  // A click on the grey backdrop (outside the box) closes it too
  function handleClick(event) {
    if (event.target === ref.current) onClose()
  }

  return (
    <dialog
      ref={ref}
      className={`dialog${wide ? ' dialog--wide' : ''}${size === 'xl' ? ' dialog--xl' : ''}`}
      onClose={onClose}
      onClick={handleClick}
      aria-labelledby="dialog-title"
    >
      {open && (
        <div className="dialog-body">
          <h2 id="dialog-title" className="dialog-title">
            {title}
          </h2>
          {children}
        </div>
      )}
    </dialog>
  )
}
