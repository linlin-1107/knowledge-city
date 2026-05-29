import { useCallback, useEffect, useMemo, useState } from 'react'

import {
  buildDistrictBuckets,
  type FourDistrictId,
  type DistrictItem,
} from '../lib/fourDistricts'
import {
  computeDistrictGridLayout,
  computeDistrictMobileGridRows,
  computeDistrictUsageWeights,
  DISTRICT_GRID_ORDER,
} from '../lib/districtLayout'
import { DISTRICT_THEMES } from '../lib/districtThemes'
import type { BuildingDto, ProjectDto } from '../lib/tauriCity'
import { DistrictAtmosphere } from './DistrictAtmosphere'
import { DistrictScene, districtVisualTagline } from './districtScenes'
import styles from './FourDistrictsBoard.module.css'

const EMPTY_BOOST: Record<FourDistrictId, number> = {
  working: 0,
  inspiration: 0,
  maintenance: 0,
  exile: 0,
}

export interface FourDistrictsBoardProps {
  buildings: BuildingDto[]
  projects: ProjectDto[]
  searchHighlightIds?: string[]
  fogColorHex?: string
  skyColorHex?: string
  particleDensity?: number
  riverRipples?: unknown[]
  onPickBuilding: (id: string) => void
  onPickProject: (id: string) => void
  onItemDelete?: (item: DistrictItem) => void
  onCreateInspiration?: () => void
  onAddWorkingFolder?: () => void
  onQuickNoteSave?: (title: string, body: string) => Promise<void>
  quickNoteBusy?: boolean
  focusDistrict?: FourDistrictId | null
}

const ZONE_CLASS: Record<FourDistrictId, string> = {
  working: styles.zoneWorking,
  inspiration: styles.zoneInspiration,
  exile: styles.zoneExile,
  maintenance: styles.zoneMaintenance,
}

/** 四大区域 · 材质差异化微环境 */
export function FourDistrictsBoard({
  buildings,
  projects,
  searchHighlightIds = [],
  onPickBuilding,
  onPickProject,
  onItemDelete,
  onCreateInspiration,
  onAddWorkingFolder,
  onQuickNoteSave,
  quickNoteBusy,
  focusDistrict,
}: FourDistrictsBoardProps) {
  const [focused, setFocused] = useState<FourDistrictId | null>(null)
  const [interactionBoost, setInteractionBoost] = useState(EMPTY_BOOST)
  const [layoutTick, setLayoutTick] = useState(0)
  const [narrow, setNarrow] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 720px)').matches,
  )

  useEffect(() => {
    if (focusDistrict != null) {
      setFocused(focusDistrict)
    }
  }, [focusDistrict])

  // 实时衰减互动加成，驱动区域比例缓慢回落
  useEffect(() => {
    const timer = window.setInterval(() => {
      setLayoutTick((t) => t + 1)
      setInteractionBoost((prev) => {
        let changed = false
        const next = { ...prev }
        for (const id of DISTRICT_GRID_ORDER) {
          const v = next[id]
          if (v > 0.08) {
            next[id] = v * 0.9
            changed = true
          } else if (v > 0) {
            next[id] = 0
            changed = true
          }
        }
        return changed ? next : prev
      })
    }, 1200)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 720px)')
    const onChange = () => setNarrow(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const bumpDistrictUsage = useCallback((districtId: FourDistrictId) => {
    setInteractionBoost((prev) => ({
      ...prev,
      [districtId]: (prev[districtId] ?? 0) + 1.2,
    }))
  }, [])

  const highlight = useMemo(
    () => new Set(searchHighlightIds),
    [searchHighlightIds],
  )

  const buckets = useMemo(
    () => buildDistrictBuckets(buildings, projects, highlight),
    [buildings, projects, highlight],
  )

  const bucketMap = useMemo(
    () => new Map(buckets.map((b) => [b.meta.id, b])),
    [buckets],
  )

  const gridLayout = useMemo(() => {
    void layoutTick
    const weights = computeDistrictUsageWeights(buckets, interactionBoost)
    return computeDistrictGridLayout(weights)
  }, [buckets, interactionBoost, layoutTick])

  const gridStyle = useMemo(() => {
    if (focused) {
      return {
        gridTemplateColumns: '1fr 1fr',
        gridTemplateRows: '1fr 1fr',
      }
    }
    if (narrow) {
      const weights = computeDistrictUsageWeights(buckets, interactionBoost)
      return {
        gridTemplateColumns: '1fr',
        gridTemplateRows: computeDistrictMobileGridRows(weights),
      }
    }
    return {
      gridTemplateColumns: gridLayout.gridTemplateColumns,
      gridTemplateRows: gridLayout.gridTemplateRows,
    }
  }, [buckets, focused, gridLayout, interactionBoost, layoutTick, narrow])

  const handleItemClick = (item: DistrictItem, districtId: FourDistrictId) => {
    bumpDistrictUsage(districtId)
    if (item.kind === 'project') {
      onPickProject(item.id)
      setFocused('working')
      return
    }
    onPickBuilding(item.id)
    setFocused(districtId)
  }

  const renderActions = (districtId: FourDistrictId) => {
    if (districtId === 'working' && onAddWorkingFolder) {
      return (
        <button
          type="button"
          className={styles.actionBtn}
          onClick={(e) => {
            e.stopPropagation()
            onAddWorkingFolder()
          }}
        >
          添加事项文件夹
        </button>
      )
    }
    if (districtId === 'inspiration' && onCreateInspiration) {
      return (
        <button
          type="button"
          className={styles.actionBtn}
          onClick={(e) => {
            e.stopPropagation()
            onCreateInspiration()
          }}
        >
          新建长文笔记
        </button>
      )
    }
    return null
  }

  return (
    <div className={styles.cityScene}>
      <div
        className={[styles.grid, focused ? styles.gridFocused : ''].filter(Boolean).join(' ')}
        style={gridStyle}
        role="tablist"
        aria-label="四大区域"
      >
        {DISTRICT_GRID_ORDER.map((districtId) => {
          const bucket = bucketMap.get(districtId)
          if (!bucket) return null
          const { meta, items, fileHint } = bucket
          const isExpanded = focused === districtId
          const isDimmed = focused != null && !isExpanded
          const theme = DISTRICT_THEMES[districtId]

          return (
            <div
              key={districtId}
              role="tab"
              tabIndex={0}
              aria-selected={isExpanded}
              className={[
                styles.zone,
                ZONE_CLASS[districtId],
                isExpanded ? styles.zoneExpanded : '',
                isDimmed ? styles.zoneDimmed : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => {
                bumpDistrictUsage(districtId)
                setFocused(isExpanded ? null : districtId)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  bumpDistrictUsage(districtId)
                  setFocused(isExpanded ? null : districtId)
                }
              }}
            >
              <DistrictAtmosphere districtId={districtId} active={isExpanded || focused == null} />

              {isExpanded ? (
                <button
                  type="button"
                  className={styles.closeBtn}
                  aria-label="收起"
                  onClick={(e) => {
                    e.stopPropagation()
                    setFocused(null)
                  }}
                >
                  ×
                </button>
              ) : null}

              <header className={styles.zoneHeader}>
                <div className={styles.zoneTitles}>
                  <span className={styles.zoneKeyword}>{theme.keywords}</span>
                  <h2 className={styles.zoneTitle}>{meta.title}</h2>
                  <p className={styles.zoneTagline}>{districtVisualTagline(districtId)}</p>
                </div>
                <span className={styles.zoneBadge} title="区域占比（随使用频率变化）">
                  {fileHint}
                  {!focused ? (
                    <span className={styles.zoneShare}>
                      {' '}
                      · {Math.round((gridLayout.shares[districtId] ?? 0.25) * 100)}%
                    </span>
                  ) : null}
                </span>
              </header>

              <div className={styles.zoneBody}>
                <DistrictScene
                  districtId={districtId}
                  items={items}
                  expanded={isExpanded}
                  onItemClick={(item) => handleItemClick(item, districtId)}
                  onItemDelete={onItemDelete}
                  onQuickNoteSave={districtId === 'inspiration' ? onQuickNoteSave : undefined}
                  quickNoteBusy={districtId === 'inspiration' ? quickNoteBusy : undefined}
                />
              </div>

              {isExpanded ? (
                <footer className={styles.zoneFooter}>{renderActions(districtId)}</footer>
              ) : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export type { RiverRipple } from '../lib/cityRipple'
