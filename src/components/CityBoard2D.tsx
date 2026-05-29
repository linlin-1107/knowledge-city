import { useMemo } from 'react'

import type { RiverRipple } from '../lib/cityRipple'
import type { BuildingDto, EdgeDto, ProjectDto } from '../lib/tauriCity'
import { CityWorldShader } from './CityWorldShader'
import styles from './CityBoard2D.module.css'

export type { RiverRipple } from '../lib/cityRipple'

/** 与地部分区配色一致，偏纪念碑谷 pastel */
const DISTRICT_FACE: Record<string, string> = {
  residential: '#f6dcc8',
  office: '#c8daf5',
  artgallery: '#e6d2f7',
  library: '#cfe4c8',
  observatory: '#ddd4f5',
  datariver: '#bfe8f0',
  tower: '#c8daf5',
  gallery: '#e6d2f7',
  river: '#bfe8f0',
  outpost: '#d4dce8',
}

export interface CityBoard2DProps {
  buildings: BuildingDto[]
  edges: EdgeDto[]
  selectedIds: string[]
  searchHighlightIds?: string[]
  spawnTs: Record<string, number>
  fogColorHex: string
  skyColorHex: string
  /** 粒子密度系数（烛龙成长 / Persona） */
  particleDensity?: number
  riverRipples?: RiverRipple[]
  /** 事项/项目文件夹：映射到城市画布上的旗帜标记 */
  projects?: ProjectDto[]
  selectedProjectId?: string | null
  onPickProject?: (id: string) => void
  onPickBuilding: (id: string) => void
}

function layoutNorm(buildings: BuildingDto[]) {
  if (buildings.length === 0) {
    return { minX: 0, maxX: 1, minZ: 0, maxZ: 1 }
  }
  let minX = buildings[0].posX
  let maxX = buildings[0].posX
  let minZ = buildings[0].posZ
  let maxZ = buildings[0].posZ
  for (const b of buildings) {
    minX = Math.min(minX, b.posX)
    maxX = Math.max(maxX, b.posX)
    minZ = Math.min(minZ, b.posZ)
    maxZ = Math.max(maxZ, b.posZ)
  }
  const padX = Math.max((maxX - minX) * 0.12, 6)
  const padZ = Math.max((maxZ - minZ) * 0.12, 6)
  return {
    minX: minX - padX,
    maxX: maxX + padX,
    minZ: minZ - padZ,
    maxZ: maxZ + padZ,
  }
}

function toNorm(
  posX: number,
  posZ: number,
  box: ReturnType<typeof layoutNorm>,
): { nx: number; ny: number } {
  const spanX = box.maxX - box.minX || 1
  const spanZ = box.maxZ - box.minZ || 1
  const nx = ((posX - box.minX) / spanX) * 86 + 7
  const ny = (1 - (posZ - box.minZ) / spanZ) * 72 + 14
  return { nx, ny }
}

/**
 * 城市画布：底层 WebGL + 中层建筑块/连线 + （顶层 HUD 在 App 内）
 */
export function CityBoard2D({
  buildings,
  edges,
  selectedIds,
  searchHighlightIds = [],
  spawnTs: _spawnTs,
  fogColorHex,
  skyColorHex,
  particleDensity = 1,
  riverRipples = [],
  projects = [],
  selectedProjectId = null,
  onPickProject,
  onPickBuilding,
}: CityBoard2DProps) {
  const box = useMemo(() => layoutNorm(buildings), [buildings])
  const hit = useMemo(() => new Set(searchHighlightIds), [searchHighlightIds])
  const posById = useMemo(() => {
    const m = new Map<string, { nx: number; ny: number }>()
    for (const b of buildings) {
      m.set(b.id, toNorm(b.posX, b.posZ, box))
    }
    return m
  }, [buildings, box])

  const edgeLines = useMemo(() => {
    return edges
      .map((e) => {
        const a = posById.get(e.fromBuilding)
        const b = posById.get(e.toBuilding)
        if (!a || !b) return null
        return { id: e.id, x1: a.nx, y1: a.ny, x2: b.nx, y2: b.ny, golden: e.isGolden }
      })
      .filter(Boolean) as {
      id: string
      x1: number
      y1: number
      x2: number
      y2: number
      golden: boolean
    }[]
  }, [edges, posById])

  /** 事项旗帜：沿画布上缘分布，办理中事项用暖色 */
  const projectPins = useMemo(() => {
    const n = projects.length
    if (n === 0) return []
    return projects.map((p, i) => ({
      project: p,
      nx: 12 + ((i + 1) / (n + 1)) * 76,
      ny: 10 + (i % 2) * 4,
    }))
  }, [projects])

  return (
    <div className={styles.scene}>
      {/* 底层：WebGL 程序化天空 / 地面 / 数据河 / 粒子 */}
      <CityWorldShader
        fogColorHex={fogColorHex}
        skyColorHex={skyColorHex}
        particleDensity={particleDensity}
        riverRipples={riverRipples}
      />

      {/* 中层：引用连线 */}
      <svg
        className={styles.edgeLayer}
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden
      >
        {edgeLines.map((ln) => (
          <line
            key={ln.id}
            x1={ln.x1}
            y1={ln.y1}
            x2={ln.x2}
            y2={ln.y2}
            className={ln.golden ? styles.edgeLineGolden : styles.edgeLine}
          />
        ))}
      </svg>

      {/* 中层：可点击建筑块 */}
      <div className={styles.tilesLayer}>
        {buildings.map((b) => {
          const p = posById.get(b.id)
          if (!p) return null
          const face =
            DISTRICT_FACE[b.districtId] ?? DISTRICT_FACE.residential
          const lvl =
            b.buildingLevel > 0 && b.buildingLevel < 6 ? b.buildingLevel : 3
          const w = 52 + lvl * 10
          const tileH = 44 + lvl * 8
          const selected = selectedIds.includes(b.id)
          const hl = hit.has(b.id)
          return (
            <button
              key={b.id}
              type="button"
              className={[
                styles.tile,
                selected ? styles.tileSelected : '',
                hl ? styles.tileSearch : '',
              ]
                .filter(Boolean)
                .join(' ')}
              style={{
                left: `${p.nx}%`,
                top: `${p.ny}%`,
                width: w,
                minHeight: tileH,
                ['--tile-face' as string]: face,
              }}
              onClick={() => onPickBuilding(b.id)}
            >
              <span className={styles.tileTitle}>{b.title}</span>
              <span className={styles.tileMeta}>{b.districtName}</span>
            </button>
          )
        })}
      </div>

      {/* 中层：事项/项目旗帜（来自个人数据区文件夹） */}
      <div className={styles.projectLayer} aria-label="事项旗帜">
        {projectPins.map(({ project: p, nx, ny }) => {
          const inProgress = p.status === 'in_progress'
          const selected = selectedProjectId === p.id
          return (
            <button
              key={p.id}
              type="button"
              className={[
                styles.projectPin,
                inProgress ? styles.projectPinProgress : '',
                selected ? styles.projectPinSelected : '',
              ]
                .filter(Boolean)
                .join(' ')}
              style={{ left: `${nx}%`, top: `${ny}%` }}
              onClick={() => onPickProject?.(p.id)}
              title={p.folderPath}
            >
              <span className={styles.projectPinTitle}>{p.title}</span>
              <span className={styles.projectPinMeta}>
                {p.statusLabel} · {p.fileCount} 个文件
              </span>
            </button>
          )
        })}
      </div>

      {buildings.length === 0 && projects.length === 0 ? (
        <div className={styles.empty}>
          这片山谷还在等第一份资料。
          <p className={styles.emptyHint}>
            把文件拖进窗口，建筑会落在这里。
          </p>
        </div>
      ) : null}
    </div>
  )
}
