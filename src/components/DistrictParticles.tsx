import { useEffect, useRef } from 'react'

import type { FourDistrictId } from '../lib/fourDistricts'
import styles from './DistrictParticles.module.css'

interface DistrictParticlesProps {
  districtId: FourDistrictId
  /** 区域展开或处于焦点时粒子更活跃 */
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
}

function spawnParticle(
  districtId: FourDistrictId,
  w: number,
  h: number,
  active: boolean,
): Particle {
  const boost = active ? 1.4 : 1
  const base = {
    x: Math.random() * w,
    y: Math.random() * h,
    size: 1,
    life: 0,
    maxLife: 120,
    hue: 200,
  }

  switch (districtId) {
    case 'working':
      return {
        ...base,
        x: Math.random() * w,
        y: h + 4,
        vx: (Math.random() - 0.5) * 0.3 * boost,
        vy: -(0.4 + Math.random() * 0.8) * boost,
        size: 1.5 + Math.random() * 2,
        maxLife: 180 + Math.random() * 120,
        hue: 205 + Math.random() * 20,
      }
    case 'inspiration':
      return {
        ...base,
        vx: (Math.random() - 0.5) * 0.6 * boost,
        vy: (Math.random() - 0.5) * 0.6 * boost,
        size: 2 + Math.random() * 3,
        maxLife: 90 + Math.random() * 60,
        hue: 15 + Math.random() * 280,
      }
    case 'maintenance':
      return {
        ...base,
        x: Math.random() * w,
        y: h + 6,
        vx: (Math.random() - 0.5) * 0.15,
        vy: -(0.2 + Math.random() * 0.5) * boost,
        size: 2 + Math.random() * 4,
        maxLife: 220 + Math.random() * 100,
        hue: 165 + Math.random() * 25,
      }
    case 'exile':
    default:
      return {
        ...base,
        x: Math.random() * w,
        y: h + 10,
        vx: (Math.random() - 0.5) * 0.2,
        vy: -(0.15 + Math.random() * 0.35) * boost,
        size: 40 + Math.random() * 80,
        maxLife: 300 + Math.random() * 200,
        hue: 270 + Math.random() * 30,
      }
  }
}

/** 各区域 Canvas 粒子层（数据流 / 霓虹 / 气泡 / 雾气） */
export function DistrictParticles({ districtId, active = false }: DistrictParticlesProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const particlesRef = useRef<Particle[]>([])
  const rafRef = useRef<number>(0)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return undefined

    const ctx = canvas.getContext('2d')
    if (!ctx) return undefined

    const resize = () => {
      const parent = canvas.parentElement
      if (!parent) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = parent.clientWidth * dpr
      canvas.height = parent.clientHeight * dpr
      canvas.style.width = `${parent.clientWidth}px`
      canvas.style.height = `${parent.clientHeight}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas.parentElement!)

    const maxCount =
      districtId === 'exile' ? 8 : districtId === 'working' ? 28 : districtId === 'inspiration' ? 18 : 14
    const targetCount = active ? maxCount : Math.floor(maxCount * 0.55)

    particlesRef.current = Array.from({ length: targetCount }, () =>
      spawnParticle(districtId, canvas.width, canvas.height, active),
    )

    const tick = () => {
      const w = canvas.parentElement?.clientWidth ?? 300
      const h = canvas.parentElement?.clientHeight ?? 200
      ctx.clearRect(0, 0, w, h)

      for (let i = 0; i < particlesRef.current.length; i++) {
        let p = particlesRef.current[i]
        p.life++
        p.x += p.vx
        p.y += p.vy

        const t = p.life / p.maxLife
        const alpha =
          districtId === 'exile'
            ? (1 - t) * 0.12
            : districtId === 'working'
              ? (1 - t) * 0.55
              : (1 - Math.abs(t - 0.5) * 2) * 0.45

        if (districtId === 'exile') {
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size)
          grad.addColorStop(0, `hsla(${p.hue}, 30%, 55%, ${alpha})`)
          grad.addColorStop(1, 'hsla(270, 20%, 40%, 0)')
          ctx.fillStyle = grad
          ctx.beginPath()
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
          ctx.fill()
        } else if (districtId === 'working') {
          ctx.fillStyle = `hsla(${p.hue}, 80%, 70%, ${alpha})`
          ctx.beginPath()
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
          ctx.fill()
          if (Math.random() < 0.02 * (active ? 1.5 : 1)) {
            ctx.strokeStyle = `hsla(${p.hue}, 70%, 60%, ${alpha * 0.4})`
            ctx.lineWidth = 0.5
            ctx.beginPath()
            ctx.moveTo(p.x, p.y)
            ctx.lineTo(p.x + p.vx * 20, p.y + p.vy * 20)
            ctx.stroke()
          }
        } else {
          ctx.fillStyle = `hsla(${p.hue}, ${districtId === 'inspiration' ? 90 : 60}%, ${districtId === 'inspiration' ? 65 : 55}%, ${alpha})`
          ctx.beginPath()
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
          ctx.fill()
        }

        if (
          p.life >= p.maxLife ||
          p.y < -20 ||
          p.y > h + 30 ||
          p.x < -20 ||
          p.x > w + 20
        ) {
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
    <canvas
      ref={canvasRef}
      className={styles.canvas}
      aria-hidden
    />
  )
}
