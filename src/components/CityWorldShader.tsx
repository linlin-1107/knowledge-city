import { useEffect, useMemo, useRef } from 'react'

import type { RiverRipple } from '../lib/cityRipple'
import {
  FRAG_SRC,
  FRAG_SRC_ES1,
  VERT_SRC,
  VERT_SRC_ES1,
} from './cityWorldShader.glsl'
import styles from './CityWorldShader.module.css'

const MAX_RIPPLES = 8
const QUAD = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])

function hexToVec3(hex: string): [number, number, number] {
  const h = hex.replace('#', '').trim().slice(0, 6)
  const n = parseInt(h, 16)
  if (Number.isNaN(n)) return [0.9, 0.92, 0.95]
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  src: string,
): WebGLShader | null {
  const sh = gl.createShader(type)
  if (!sh) return null
  gl.shaderSource(sh, src)
  gl.compileShader(sh)
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.error('shader compile', gl.getShaderInfoLog(sh))
    gl.deleteShader(sh)
    return null
  }
  return sh
}

function linkProgram(
  gl: WebGLRenderingContext,
  vs: WebGLShader,
  fs: WebGLShader,
): WebGLProgram | null {
  const prog = gl.createProgram()
  if (!prog) return null
  gl.attachShader(prog, vs)
  gl.attachShader(prog, fs)
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.error('program link', gl.getProgramInfoLog(prog))
    gl.deleteProgram(prog)
    return null
  }
  return prog
}

export interface CityWorldShaderProps {
  fogColorHex: string
  skyColorHex: string
  particleDensity?: number
  riverRipples?: RiverRipple[]
}

/** 底层 WebGL：程序化天空 + 地面 + 数据河 + 粒子 */
export function CityWorldShader({
  fogColorHex,
  skyColorHex,
  particleDensity = 1,
  riverRipples = [],
}: CityWorldShaderProps) {
  const particleScale = Math.min(1.35, Math.max(0.65, particleDensity))
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const ripplesInRef = useRef<RiverRipple[]>([])
  const seenRef = useRef(new Set<string>())

  const skyColors = useMemo(() => {
    const fog = hexToVec3(fogColorHex)
    const top = hexToVec3(skyColorHex)
    const mid: [number, number, number] = [
      (top[0] + fog[0]) / 2,
      (top[1] + fog[1]) / 2,
      (top[2] + fog[2]) / 2,
    ]
    return { top, mid, fog }
  }, [fogColorHex, skyColorHex])

  useEffect(() => {
    for (const r of riverRipples) {
      if (!seenRef.current.has(r.id)) {
        seenRef.current.add(r.id)
        ripplesInRef.current.push(r)
      }
    }
  }, [riverRipples])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const gl2 = canvas.getContext('webgl2', { alpha: false, antialias: false })
    const gl =
      gl2 ?? canvas.getContext('webgl', { alpha: false, antialias: false })
    if (!gl) {
      console.error('WebGL not available')
      return
    }

    const isWebGL2 = gl2 !== null
    const vs = compileShader(
      gl,
      gl.VERTEX_SHADER,
      isWebGL2 ? VERT_SRC : VERT_SRC_ES1,
    )
    const fs = compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      isWebGL2 ? FRAG_SRC : FRAG_SRC_ES1,
    )
    if (!vs || !fs) return

    const prog = linkProgram(gl, vs, fs)
    if (!prog) return

    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, QUAD, gl.STATIC_DRAW)

    const aPos = gl.getAttribLocation(prog, 'a_pos')
    gl.enableVertexAttribArray(aPos)
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

    const uRes = gl.getUniformLocation(prog, 'u_resolution')
    const uTime = gl.getUniformLocation(prog, 'u_time')
    const uSkyTop = gl.getUniformLocation(prog, 'u_skyTop')
    const uSkyMid = gl.getUniformLocation(prog, 'u_skyMid')
    const uSkyFog = gl.getUniformLocation(prog, 'u_skyFog')
    const uRippleCount = gl.getUniformLocation(prog, 'u_rippleCount')
    const uRippleData = gl.getUniformLocation(prog, 'u_rippleData')

    interface ActiveRipple {
      x: number
      y: number
      t0: number
    }
    const active: ActiveRipple[] = []
    let w = 1
    let h = 1
    let raf = 0

    const resize = () => {
      const parent = canvas.parentElement
      if (!parent) return
      const rect = parent.getBoundingClientRect()
      w = Math.max(1, Math.floor(rect.width))
      h = Math.max(1, Math.floor(rect.height))
      const dpr = Math.min(devicePixelRatio || 1, 2)
      canvas.width = w * dpr
      canvas.height = h * dpr
      canvas.style.width = `${w}px`
      canvas.style.height = `${h}px`
      gl.viewport(0, 0, canvas.width, canvas.height)
    }
    resize()

    const ro = new ResizeObserver(resize)
    ro.observe(canvas.parentElement ?? canvas)

    const iv = window.setInterval(() => {
      if (ripplesInRef.current.length === 0) return
      ripplesInRef.current.shift()
      active.push({
        x: 0.12 + Math.random() * 0.76,
        y: 0.08 + Math.random() * 0.18,
        t0: performance.now(),
      })
      if (active.length > 24) active.shift()
    }, Math.max(120, Math.round(180 / particleScale)))

    const rippleUniform = new Float32Array(MAX_RIPPLES * 4)

    const draw = (now: number) => {
      resize()
      const t = now * 0.001
      const aspect = w / Math.max(h, 1)

      gl.useProgram(prog)
      gl.uniform2f(uRes, canvas.width, canvas.height)
      gl.uniform1f(uTime, t)
      gl.uniform3fv(uSkyTop, skyColors.top)
      gl.uniform3fv(uSkyMid, skyColors.mid)
      gl.uniform3fv(uSkyFog, skyColors.fog)

      let count = 0
      for (let i = active.length - 1; i >= 0 && count < MAX_RIPPLES; i--) {
        const rp = active[i]
        const age = (now - rp.t0) / 1000
        if (age > 4.5) {
          active.splice(i, 1)
          continue
        }
        const idx = count * 4
        rippleUniform[idx] = rp.x
        rippleUniform[idx + 1] = rp.y
        rippleUniform[idx + 2] = 0.08 * aspect
        rippleUniform[idx + 3] = age
        count++
      }
      gl.uniform1i(uRippleCount, count)
      gl.uniform4fv(uRippleData, rippleUniform)

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      window.clearInterval(iv)
      gl.deleteProgram(prog)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
      gl.deleteBuffer(buf)
    }
  }, [skyColors, particleScale])

  return (
    <canvas
      ref={canvasRef}
      className={styles.worldCanvas}
      aria-hidden
    />
  )
}
