import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'

interface HoldToTalkOptions {
  onClick: () => void
  onHoldStart: () => void
  onHoldEnd: () => void
  holdDelay?: number
}

/**
 * Distinguishes a normal tap/click from a deliberate hold. Uses pointer capture
 * so releasing still ends the hold after the AI command bar opens above it.
 */
export function useHoldToTalk({
  onClick,
  onHoldStart,
  onHoldEnd,
  holdDelay = 240,
}: HoldToTalkOptions) {
  const [holding, setHolding] = useState(false)
  const timer = useRef<number | null>(null)
  const held = useRef(false)
  const suppressClick = useRef(false)

  const clearTimer = () => {
    if (timer.current) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
  }

  /**
   * While a finger is down, block text selection, the iOS callout and native
   * drag. Without this, a long press on iOS selects the label and the gesture
   * never reaches the hold threshold.
   */
  const block = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
  }

  const addGuards = () => {
    document.addEventListener('selectstart', block, { capture: true })
    document.addEventListener('contextmenu', block, { capture: true })
    document.addEventListener('dragstart', block, { capture: true })
  }

  const removeGuards = () => {
    document.removeEventListener('selectstart', block, { capture: true })
    document.removeEventListener('contextmenu', block, { capture: true })
    document.removeEventListener('dragstart', block, { capture: true })
  }

  useEffect(() => {
    return () => {
      clearTimer()
      removeGuards()
    }
  }, [])

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    clearTimer()
    suppressClick.current = false
    addGuards()
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Pointer capture is best-effort.
    }
    timer.current = window.setTimeout(() => {
      held.current = true
      suppressClick.current = true
      setHolding(true)
      onHoldStart()
    }, holdDelay)
  }

  const release = (event?: PointerEvent<HTMLButtonElement>) => {
    clearTimer()
    removeGuards()
    if (held.current) {
      held.current = false
      setHolding(false)
      onHoldEnd()
    }
    if (event) {
      try {
        event.currentTarget.releasePointerCapture(event.pointerId)
      } catch {
        // ignore
      }
    }
  }

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (suppressClick.current) {
      suppressClick.current = false
      event.preventDefault()
      event.stopPropagation()
      return
    }
    onClick()
  }

  return {
    holding,
    handlers: {
      onPointerDown,
      onPointerUp: release,
      onPointerCancel: release,
      onClick: handleClick,
      onContextMenu: (event: MouseEvent<HTMLButtonElement>) => event.preventDefault(),
    },
  }
}
