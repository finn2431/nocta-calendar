/**
 * Touch hardening.
 *
 * On iPadOS a long press starts text selection and the callout menu even when
 * the element has `user-select: none` in some cases. These document-level
 * guards make the whole chrome non-selectable while keeping inputs editable.
 */
const EDITABLE = 'input, textarea, select, [contenteditable="true"], [contenteditable=""]'

function isEditable(target: EventTarget | null): boolean {
  const node = target as HTMLElement | null
  return Boolean(node?.closest?.(EDITABLE))
}

let installed = false

export function installTouchGuards(): void {
  if (installed || typeof document === 'undefined') return
  installed = true

  const block = (event: Event) => {
    if (isEditable(event.target)) return
    event.preventDefault()
  }

  // Selection and native drag must never start outside a text field.
  document.addEventListener('selectstart', block, { capture: true })
  document.addEventListener('dragstart', block, { capture: true })

  // The long-press callout / context menu is the other half of the gesture we
  // are trying to use. Keep it for inputs (paste/copy) only.
  document.addEventListener('contextmenu', block, { capture: true })

  // iOS sometimes starts a selection without a selectstart event (e.g. when the
  // long press begins on a link or image). Clear it as it happens.
  const clearSelection = () => {
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed) return
    const anchor = selection.anchorNode
    const element =
      anchor?.nodeType === Node.ELEMENT_NODE
        ? (anchor as HTMLElement)
        : anchor?.parentElement || null
    if (element?.closest?.(EDITABLE)) return
    selection.removeAllRanges()
  }
  document.addEventListener('selectionchange', clearSelection, { passive: true })
}
