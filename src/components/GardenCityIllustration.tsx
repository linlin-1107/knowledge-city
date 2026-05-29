import type { FourDistrictId } from '../lib/fourDistricts'
import { GARDEN_LABEL, GARDEN_LANDMARKS } from './gardenLandmarks'
import styles from './GardenCityIllustration.module.css'

interface GardenCityIllustrationProps {
  counts: Record<FourDistrictId, number>
  focused: FourDistrictId | null
  hovered: FourDistrictId | null
  dimmed: boolean
  onSelect: (id: FourDistrictId) => void
  onHover: (id: FourDistrictId | null) => void
}

const GLOW_CLASS: Record<FourDistrictId, string> = {
  working: styles.glowWorking,
  inspiration: styles.glowInspiration,
  maintenance: styles.glowMaintenance,
  exile: styles.glowExile,
}

/** 插画为视觉层 + SVG 物体轮廓交互（不手绘丑图） */
export function GardenCityIllustration({
  counts,
  focused,
  hovered,
  dimmed,
  onSelect,
  onHover,
}: GardenCityIllustrationProps) {
  return (
    <div className={styles.sceneRoot}>
      <div className={styles.artLayer} aria-hidden>
        <img
          className={styles.artImage}
          src="/city-garden-map.png"
          alt=""
          draggable={false}
        />
        <div className={styles.artGrain} />
      </div>

      <div className={[styles.dimVeil, dimmed ? styles.dimVeilOn : ''].filter(Boolean).join(' ')} aria-hidden />

      <svg
        className={styles.hitLayer}
        viewBox="0 0 1000 700"
        preserveAspectRatio="xMidYMid slice"
        aria-label="知识城市四大区域"
      >
        {GARDEN_LANDMARKS.map(({ id, hit, glow, badgeX, badgeY }) => {
          const active = focused === id || hovered === id
          const faded = dimmed && !active
          return (
            <g
              key={id}
              className={[
                styles.landmark,
                faded ? styles.landmarkFaded : '',
                active ? styles.landmarkActive : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => onSelect(id)}
              onMouseEnter={() => onHover(id)}
              onMouseLeave={() => onHover(null)}
              role="button"
              tabIndex={0}
              aria-label={`${GARDEN_LABEL[id]}，${counts[id]} 项`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelect(id)
                }
              }}
            >
              <path className={styles.hitArea} d={hit} />
              <path
                className={[styles.glowStroke, GLOW_CLASS[id]].filter(Boolean).join(' ')}
                d={glow}
              />
              <g className={styles.countBadge} transform={`translate(${badgeX}, ${badgeY})`}>
                <rect x="-22" y="-14" width="44" height="22" rx="11" className={styles.badgeBg} />
                <text className={styles.badgeText} textAnchor="middle" dy="4">
                  {counts[id]}
                </text>
              </g>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
