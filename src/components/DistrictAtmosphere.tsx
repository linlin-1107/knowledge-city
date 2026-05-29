import { useEffect, useRef } from 'react'

import type { FourDistrictId } from '../lib/fourDistricts'
import styles from './DistrictAtmosphere.module.css'

interface DistrictAtmosphereProps {
  districtId: FourDistrictId
  active?: boolean
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  life: number
  maxLife: number
  hue: number
  sat: number
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function paintNoise(ctx: CanvasRenderingContext2D, w: number, h: number, alpha: number) {
  const n = Math.floor((w * h) / 600)
  for (let i = 0; i < n; i++) {
    const v = Math.random() > 0.5 ? 255 : 0
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha})`
    ctx.fillRect(Math.random() * w, Math.random() * h, 1, 1)
  }
}

function drawMaintenanceStatic(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const g = ctx.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, '#e8f4dc')
  g.addColorStop(0.55, '#d4e8c4')
  g.addColorStop(1, '#f0ead8')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)

  ctx.strokeStyle = 'rgba(90, 140, 70, 0.12)'
  ctx.lineWidth = 1
  const step = 48
  for (let x = 0; x < w; x += step) {
    ctx.beginPath()
    ctx.moveTo(x, h * 0.55)
    ctx.lineTo(x + step * 0.3, h)
    ctx.stroke()
  }

  const rnd = mulberry32(42)
  for (let i = 0; i < 28; i++) {
    const x = rnd() * w
    const y = h * 0.5 + rnd() * h * 0.45
    ctx.strokeStyle = `rgba(70, 130, 55, ${0.15 + rnd() * 0.2})`
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.quadraticCurveTo(x + 4, y - 10 - rnd() * 8, x + 8, y - 6)
    ctx.stroke()
  }
}

function drawWorkingStatic(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const g = ctx.createLinearGradient(0, 0, w, h)
  g.addColorStop(0, '#2a3440')
  g.addColorStop(0.5, '#3d4a58')
  g.addColorStop(1, '#5a6878')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)

  ctx.strokeStyle = 'rgba(140, 180, 220, 0.1)'
  ctx.lineWidth = 0.5
  const grid = 32
  for (let x = 0; x < w; x += grid) {
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, h)
    ctx.stroke()
  }
  for (let y = 0; y < h; y += grid) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(w, y)
    ctx.stroke()
  }

  const rnd = mulberry32(7)
  for (let i = 0; i < 6; i++) {
    const bx = rnd() * w * 0.8 + w * 0.05
    const by = h * 0.15 + rnd() * h * 0.25
    const bw = 12 + rnd() * 20
    const bh = 20 + rnd() * 35
    ctx.fillStyle = `rgba(180, 200, 220, ${0.06 + rnd() * 0.06})`
    ctx.fillRect(bx, by + bh, bw, -bh)
  }

  ctx.strokeStyle = 'rgba(200, 220, 240, 0.15)'
  ctx.setLineDash([6, 8])
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(0, h * 0.72)
  ctx.lineTo(w, h * 0.72)
  ctx.stroke()
  ctx.setLineDash([])
}

function drawInspirationStatic(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const g = ctx.createLinearGradient(0, 0, w, h)
  g.addColorStop(0, '#1a1030')
  g.addColorStop(0.45, '#2a1850')
  g.addColorStop(1, '#0f2040')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)

  const rnd = mulberry32(99)
  for (let i = 0; i < 3; i++) {
    const cx = rnd() * w
    const cy = rnd() * h
    const r = 40 + rnd() * 80
    const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
    rg.addColorStop(0, `rgba(${100 + rnd() * 100}, ${80 + rnd() * 80}, 255, 0.08)`)
    rg.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = rg
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.fill()
  }
}

function drawExileStatic(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const g = ctx.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, '#6a5a48')
  g.addColorStop(0.5, '#8a7868')
  g.addColorStop(1, '#5a5048')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)

  ctx.strokeStyle = 'rgba(60, 50, 45, 0.25)'
  ctx.lineWidth = 1
  const rnd = mulberry32(13)
  for (let i = 0; i < 12; i++) {
    const x1 = rnd() * w
    const y1 = h * 0.55 + rnd() * h * 0.35
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x1 + (rnd() - 0.5) * 40, y1 + (rnd() - 0.5) * 20)
    ctx.stroke()
  }

  const drawBranch = (x: number, y: number, s: number) => {
    ctx.strokeStyle = 'rgba(50, 42, 38, 0.45)'
    ctx.lineWidth = 2 * s
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x - 15 * s, y - 35 * s)
    ctx.moveTo(x, y - 12 * s)
    ctx.lineTo(x + 18 * s, y - 28 * s)
    ctx.stroke()
  }
  drawBranch(w * 0.2, h * 0.78, 1)
  drawBranch(w * 0.75, h * 0.82, 0.8)
}

function drawStaticLayer(ctx: CanvasRenderingContext2D, w: number, h: number, id: FourDistrictId) {
  ctx.clearRect(0, 0, w, h)
  switch (id) {
    case 'maintenance':
      drawMaintenanceStatic(ctx, w, h)
      break
    case 'working':
      drawWorkingStatic(ctx, w, h)
      break
    case 'inspiration':
      drawInspirationStatic(ctx, w, h)
      break
    case 'exile':
      drawExileStatic(ctx, w, h)
      break
  }
  paintNoise(ctx, w, h, id === 'working' ? 0.04 : 0.06)
}

function spawnParticle(id: FourDistrictId, w: number, h: number, active: boolean): Particle {
  const boost = active ? 1.3 : 1
  switch (id) {
    case 'maintenance':
      return {
        x: Math.random() * w,
        y: -5,
        vx: (Math.random() - 0.5) * 0.4,
        vy: 0.3 + Math.random() * 0.5,
        size: 3 + Math.random() * 4,
        life: 0,
        maxLife: 200 + Math.random() * 100,
        hue: 90 + Math.random() * 30,
        sat: 50,
      }
    case 'working':
      return {
        x: Math.random() * w,
        y: h + 2,
        vx: (Math.random() - 0.5) * 0.2,
        vy: -(0.3 + Math.random() * 0.5) * boost,
        size: 1 + Math.random() * 1.5,
        life: 0,
        maxLife: 120 + Math.random() * 80,
        hue: 210,
        sat: 70,
      }
    case 'inspiration': {
      const hues = [180, 280, 320, 45]
      return {
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.35 * boost,
        vy: (Math.random() - 0.5) * 0.35 * boost,
        size: 2 + Math.random() * 3,
        life: 0,
        maxLife: 100 + Math.random() * 60,
        hue: hues[Math.floor(Math.random() * hues.length)],
        sat: 85,
      }
    }
    case 'exile':
    default:
      return {
        x: Math.random() * w,
        y: -5,
        vx: (Math.random() - 0.5) * 0.25 + 0.1,
        vy: 0.2 + Math.random() * 0.35,
        size: 1 + Math.random() * 2,
        life: 0,
        maxLife: 180 + Math.random() * 120,
        hue: 35,
        sat: 25,
      }
  }
}

function particleCount(id: FourDistrictId, active: boolean): number {
  const base = { maintenance: 12, working: 18, inspiration: 22, exile: 16 }[id]
  return active ? base : Math.floor(base * 0.55)
}

let ripplePhase = 0

/** 区域 Canvas 氛围：渐变底纹 + 地面 + 粒子 */
export function DistrictAtmosphere({ districtId, active = false }: DistrictAtmosphereProps) {
  const staticRef = useRef<HTMLCanvasElement>(null)
  const animRef = useRef<HTMLCanvasElement>(null)
  const particlesRef = useRef<Particle[]>([])
  const rafRef = useRef(0)

  useEffect(() => {
    const staticCanvas = staticRef.current
    const animCanvas = animRef.current
    if (!staticCanvas || !animCanvas) return undefined

    const sctx = staticCanvas.getContext('2d')
    const actx = animCanvas.getContext('2d')
    if (!sctx || !actx) return undefined

    const resize = () => {
      const parent = staticCanvas.parentElement
      if (!parent) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const pw = parent.clientWidth
      const ph = parent.clientHeight
      for (const c of [staticCanvas, animCanvas]) {
        c.width = pw * dpr
        c.height = ph * dpr
        c.style.width = `${pw}px`
        c.style.height = `${ph}px`
      }
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      actx.setTransform(dpr, 0, 0, dpr, 0, 0)
      drawStaticLayer(sctx, pw, ph, districtId)
    }

    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(staticCanvas.parentElement!)

    const count = particleCount(districtId, active)
    particlesRef.current = Array.from({ length: count }, () =>
      spawnParticle(districtId, staticCanvas.parentElement!.clientWidth, staticCanvas.parentElement!.clientHeight, active),
    )

    const tick = () => {
      const w = staticCanvas.parentElement?.clientWidth ?? 300
      const h = staticCanvas.parentElement?.clientHeight ?? 200
      actx.clearRect(0, 0, w, h)

      if (districtId === 'inspiration') {
        ripplePhase += 0.008
        for (let i = 0; i < 2; i++) {
          const cx = w * (0.3 + i * 0.4)
          const cy = h * 0.65
          const r = 30 + ((ripplePhase + i * 1.5) % 3) * 25
          actx.strokeStyle = `rgba(120, 200, 255, ${0.12 * (1 - ((ripplePhase + i) % 3) / 3)})`
          actx.lineWidth = 1
          actx.beginPath()
          actx.arc(cx, cy, r, 0, Math.PI * 2)
          actx.stroke()
        }
      }

      for (let i = 0; i < particlesRef.current.length; i++) {
        const p = particlesRef.current[i]
        p.life++
        p.x += p.vx
        p.y += p.vy
        const t = p.life / p.maxLife
        let alpha =
          districtId === 'exile'
            ? (1 - t) * 0.35
            : districtId === 'inspiration'
              ? (1 - Math.abs(t - 0.5) * 2) * 0.55
              : (1 - t) * 0.5

        if (districtId === 'exile') {
          actx.fillStyle = `hsla(${p.hue}, ${p.sat}%, 55%, ${alpha})`
          actx.fillRect(p.x, p.y, p.size, p.size)
        } else if (districtId === 'maintenance') {
          actx.fillStyle = `hsla(${p.hue}, ${p.sat}%, 45%, ${alpha})`
          actx.beginPath()
          actx.ellipse(p.x, p.y, p.size, p.size * 0.6, 0.5, 0, Math.PI * 2)
          actx.fill()
        } else {
          actx.fillStyle = `hsla(${p.hue}, ${p.sat}%, ${districtId === 'working' ? 75 : 65}%, ${alpha})`
          actx.beginPath()
          actx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
          actx.fill()
        }

        if (p.life >= p.maxLife || p.x < -20 || p.x > w + 20 || p.y < -20 || p.y > h + 20) {
          particlesRef.current[i] = spawnParticle(districtId, w, h, active)
        }
      }

      rafRef.current = requestAnimationFrame(tick)
    }

    rafRef.current = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(rafRef.current)
      ro.disconnect()
    }
  }, [districtId, active])

  return (
    <div className={styles.wrap} aria-hidden>
      <canvas ref={staticRef} className={styles.layer} />
      <canvas ref={animRef} className={styles.layer} />
    </div>
  )
}
