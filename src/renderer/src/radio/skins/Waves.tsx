import { useEffect, useRef } from 'react'
import { soundLevels, useRadio } from '../store'

/**
 * The sound as a row of bars that rise and fall with what is actually playing: low notes on the
 * left, high on the right. Silent, it rests as a row of dots. It is drawn in the text colour
 * around it, so any skin can drop it in; give it a size with `className`.
 */
export default function Waves(props: {
  /** How many bars; fewer for a small one. */
  bars?: number
  className?: string
}): React.JSX.Element {
  const bars = props.bars ?? 28
  const canvas = useRef<HTMLCanvasElement>(null)
  const playing = useRadio((s) => s.status === 'playing')

  useEffect(() => {
    const el = canvas.current
    const pen = el?.getContext('2d')
    if (!el || !pen) return
    const levels = new Uint8Array(128)
    /** Each bar's height, 0 to 1, eased towards the sound so it falls back gently. */
    const heights = new Float32Array(bars)
    // Someone who asked for less motion gets the bars at rest, which the status text explains.
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let frame = 0

    const draw = (): void => {
      const scale = window.devicePixelRatio || 1
      const width = el.clientWidth
      const height = el.clientHeight
      if (el.width !== Math.round(width * scale) || el.height !== Math.round(height * scale)) {
        el.width = Math.round(width * scale)
        el.height = Math.round(height * scale)
      }
      pen.setTransform(scale, 0, 0, scale, 0, 0)
      pen.clearRect(0, 0, width, height)
      pen.fillStyle = getComputedStyle(el).color

      const live = playing && !still && soundLevels(levels)
      const step = width / bars
      const thick = Math.max(2, Math.min(6, step * 0.55))
      let moving = false
      for (let i = 0; i < bars; i++) {
        // Only the lower third of the range (up to about 8 kHz) is drawn: above it most
        // stations carry next to nothing. The low notes, where most of the sound is, are spread
        // over more bars, and the quieter high ones are lifted so the whole row moves.
        const across = i / bars
        const at = 1 + Math.floor(across ** 1.7 * 46)
        const target = live ? Math.min(1, (levels[at] / 255) ** 2 * (0.75 + across * 0.9)) : 0
        heights[i] += (target - heights[i]) * (target > heights[i] ? 0.5 : 0.18)
        if (heights[i] > 0.01) moving = true
        const tall = Math.max(thick, heights[i] * height)
        pen.beginPath()
        pen.roundRect(i * step + (step - thick) / 2, (height - tall) / 2, thick, tall, thick / 2)
        pen.fill()
      }
      // Drawing stops once the sound has and the bars have settled.
      if (live || moving) frame = requestAnimationFrame(draw)
    }

    draw()
    const resized = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      draw()
    })
    resized.observe(el)
    return () => {
      cancelAnimationFrame(frame)
      resized.disconnect()
    }
  }, [bars, playing])

  return <canvas ref={canvas} className={props.className} aria-hidden />
}
