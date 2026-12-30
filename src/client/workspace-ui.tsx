import { useEffect, useRef, useState } from 'react'

export function VellumMark({ large = false }: { large?: boolean }) {
  return (
    <img
      className={'vellum-mark' + (large ? ' is-large' : '')}
      src="/vellum-mark.png"
      alt=""
      aria-hidden="true"
      width={large ? 48 : 32}
      height={large ? 48 : 32}
      draggable={false}
    />
  )
}

export function VellumBrand({ compact = false }: { compact?: boolean }) {
  return <span className={'vellum-brand' + (compact ? ' is-compact' : '')}><VellumMark /><span className="vellum-wordmark">VELLUM</span></span>
}

export function LoadingScreen({ message = 'Opening workspace…' }: { message?: string }) {
  return <main className="setup-screen"><p className="workspace-loading">{message}</p></main>
}

export function usePopoverDismissal(refs: Array<{ current: HTMLElement | null }>, open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node | null
      if (target && refs.every((ref) => !ref.current?.contains(target))) onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('pointerdown', handlePointerDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('pointerdown', handlePointerDown)
    }
  }, [open, onClose, refs])
}

export function SegmentedIndicator({ containerRef, activeSelector, className = '', inset = 3, activeKey }: { containerRef: { current: HTMLElement | null }; activeSelector: string; className?: string; inset?: number; activeKey?: string | number }) {
  const [style, setStyle] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const update = () => {
      const active = container.querySelector<HTMLElement>(activeSelector)
      if (!active) { setStyle(null); return }
      const c = container.getBoundingClientRect()
      const a = active.getBoundingClientRect()
      setStyle({ x: a.left - c.left + inset, y: a.top - c.top + inset, w: Math.max(0, a.width - inset * 2), h: Math.max(0, a.height - inset * 2) })
    }
    update()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    ro?.observe(container)
    for (const child of Array.from(container.children)) if (child instanceof HTMLElement) ro?.observe(child)
    window.addEventListener('resize', update)
    return () => { ro?.disconnect(); window.removeEventListener('resize', update) }
  }, [containerRef, activeSelector, inset, activeKey])
  if (!style) return null
  return <span className={'segmented-indicator ' + className} style={{ width: style.w, height: style.h, transform: `translate(${style.x}px, ${style.y}px)` }} aria-hidden="true" />
}

export function NavIndicator({ containerRef }: { containerRef: { current: HTMLElement | null } }) {
  const [style, setStyle] = useState<{ x: number; w: number } | null>(null)
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const update = () => {
      const active = container.querySelector<HTMLElement>('[aria-current="page"], [aria-selected="true"].is-active, .is-active')
      if (!active) { setStyle(null); return }
      const c = container.getBoundingClientRect()
      const a = active.getBoundingClientRect()
      const pad = 12
      setStyle({ x: a.left - c.left + pad, w: Math.max(0, a.width - pad * 2) })
    }
    update()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    ro?.observe(container)
    for (const child of Array.from(container.children)) if (child instanceof HTMLElement) ro?.observe(child)
    window.addEventListener('resize', update)
    return () => { ro?.disconnect(); window.removeEventListener('resize', update) }
  }, [containerRef])
  if (!style) return null
  return <span className="nav-tab-indicator" style={{ width: style.w, transform: `translateX(${style.x}px)` }} aria-hidden="true" />
}

export function AnimatedNumber({ value, className = '' }: { value: number; className?: string }) {
  const [display, setDisplay] = useState(value)
  const prev = useRef(value)
  useEffect(() => {
    const from = prev.current
    const to = value
    if (from === to) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce) { prev.current = to; setDisplay(to); return }
    const duration = 220
    let raf = 0
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      setDisplay(Math.round(from + (to - from) * eased))
      if (t < 1) raf = requestAnimationFrame(tick)
      else prev.current = to
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  useEffect(() => { prev.current = value }, [])
  return <span className={className}>{display}</span>
}
