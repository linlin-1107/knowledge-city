import type { DistrictBucket, FourDistrictId } from './fourDistricts'

/** 2×2 布局：上排工作+灵感，下排养护+放逐（左养护、右放逐） */
export const DISTRICT_GRID_ORDER: FourDistrictId[] = [
  'working',
  'inspiration',
  'maintenance',
  'exile',
]

const ALL_DISTRICTS: FourDistrictId[] = ['working', 'maintenance', 'inspiration', 'exile']

/** 单区在 2×2 网格中允许的最大面积占比 */
export const MAX_DISTRICT_AREA_SHARE = 0.68

/** 基准权重（四区等权时各占 25%） */
const BASE_WEIGHT = 1

function blendWeights(
  raw: Record<FourDistrictId, number>,
  uniform: Record<FourDistrictId, number>,
  t: number,
): Record<FourDistrictId, number> {
  const out = {} as Record<FourDistrictId, number>
  for (const id of ALL_DISTRICTS) {
    out[id] = raw[id] * t + uniform[id] * (1 - t)
  }
  return out
}

/** 2×2 网格下各区实际面积占比 */
export function computeDistrictAreas(
  weights: Record<FourDistrictId, number>,
): Record<FourDistrictId, number> {
  const total = weights.working + weights.inspiration + weights.maintenance + weights.exile
  if (total <= 0) {
    return { working: 0.25, inspiration: 0.25, maintenance: 0.25, exile: 0.25 }
  }
  const colLeft = weights.working + weights.maintenance
  const colRight = weights.inspiration + weights.exile
  const rowTop = weights.working + weights.inspiration
  const rowBottom = weights.maintenance + weights.exile
  const inv = 1 / total
  return {
    working: colLeft * inv * rowTop * inv,
    inspiration: colRight * inv * rowTop * inv,
    maintenance: colLeft * inv * rowBottom * inv,
    exile: colRight * inv * rowBottom * inv,
  }
}

/** 将热度权重向等权混合，保证单区面积不超过上限 */
export function softenDistrictWeights(
  raw: Record<FourDistrictId, number>,
  maxAreaShare = MAX_DISTRICT_AREA_SHARE,
): Record<FourDistrictId, number> {
  const uniform = Object.fromEntries(
    ALL_DISTRICTS.map((id) => [id, BASE_WEIGHT]),
  ) as Record<FourDistrictId, number>

  const maxArea = (w: Record<FourDistrictId, number>) =>
    Math.max(...Object.values(computeDistrictAreas(w)))

  if (maxArea(raw) <= maxAreaShare) return raw

  let lo = 0
  let hi = 1
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    const blended = blendWeights(raw, uniform, mid)
    if (maxArea(blended) > maxAreaShare) {
      hi = mid
    } else {
      lo = mid
    }
  }
  return blendWeights(raw, uniform, lo)
}

/** 窄屏单列：限制单区高度占比上限 */
export function softenDistrictWeightsForMobile(
  raw: Record<FourDistrictId, number>,
  maxShare = MAX_DISTRICT_AREA_SHARE,
): Record<FourDistrictId, number> {
  const uniform = Object.fromEntries(
    ALL_DISTRICTS.map((id) => [id, BASE_WEIGHT]),
  ) as Record<FourDistrictId, number>

  const maxShareOf = (w: Record<FourDistrictId, number>) => {
    const total = ALL_DISTRICTS.reduce((s, id) => s + w[id], 0)
    if (total <= 0) return 0.25
    return Math.max(...ALL_DISTRICTS.map((id) => w[id] / total))
  }

  if (maxShareOf(raw) <= maxShare) return raw

  let lo = 0
  let hi = 1
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    const blended = blendWeights(raw, uniform, mid)
    if (maxShareOf(blended) > maxShare) {
      hi = mid
    } else {
      lo = mid
    }
  }
  return blendWeights(raw, uniform, lo)
}

/** 根据文件数量、星光与近期互动估算使用热度（未压缩的原始值） */
export function computeDistrictUsageWeights(
  buckets: DistrictBucket[],
  interactionBoost: Partial<Record<FourDistrictId, number>> = {},
): Record<FourDistrictId, number> {
  const now = Date.now()
  const bucketMap = new Map(buckets.map((b) => [b.meta.id, b]))
  const weights = {} as Record<FourDistrictId, number>

  for (const id of ALL_DISTRICTS) {
    const bucket = bucketMap.get(id)
    if (!bucket) {
      weights[id] = BASE_WEIGHT
      continue
    }

    let score = BASE_WEIGHT
    for (const item of bucket.items) {
      if (item.kind === 'building') {
        score += 0.35
        score += (item.starlight ?? 0) * 0.45
        score += (item.buildingLevel ?? 1) * 0.08
        if (item.createdAt) {
          const ageHours = (now - item.createdAt) / 3_600_000
          score += Math.max(0, 0.6 - ageHours * 0.008)
        }
      } else {
        score += Math.max(0.35, (item.fileCount ?? 1) * 0.25)
        if (item.createdAt) {
          const ageHours = (now - item.createdAt) / 3_600_000
          score += Math.max(0, 0.5 - ageHours * 0.006)
        }
      }
    }

    if (id === 'working') {
      score += bucket.fileHint * 0.04
    }

    score += (interactionBoost[id] ?? 0) * 0.35
    weights[id] = Math.max(BASE_WEIGHT * 0.85, score)
  }

  return weights
}

export interface DistrictGridLayout {
  gridTemplateColumns: string
  gridTemplateRows: string
  /** 各区面积占比 0–1 */
  shares: Record<FourDistrictId, number>
}

/** 将四区热度映射为 2×2 网格行列比例（单区面积 ≤ 68%） */
export function computeDistrictGridLayout(
  rawWeights: Record<FourDistrictId, number>,
): DistrictGridLayout {
  const weights = softenDistrictWeights(rawWeights)
  const colLeft = weights.working + weights.maintenance
  const colRight = weights.inspiration + weights.exile
  const rowTop = weights.working + weights.inspiration
  const rowBottom = weights.maintenance + weights.exile
  const shares = computeDistrictAreas(weights)

  return {
    gridTemplateColumns: `${colLeft}fr ${colRight}fr`,
    gridTemplateRows: `${rowTop}fr ${rowBottom}fr`,
    shares,
  }
}

/** 窄屏单列：按顺序纵向分配高度（单区 ≤ 68%） */
export function computeDistrictMobileGridRows(
  rawWeights: Record<FourDistrictId, number>,
): string {
  const weights = softenDistrictWeightsForMobile(rawWeights)
  return DISTRICT_GRID_ORDER.map((id) => `${weights[id]}fr`).join(' ')
}
