import type { BuildingDto, ProjectDto } from './tauriCity'

/** 四大区域 id（用户主导分类，非自动流动） */
export type FourDistrictId = 'working' | 'maintenance' | 'inspiration' | 'exile'

export interface FourDistrictMeta {
  id: FourDistrictId
  title: string
  subtitle: string
  emoji: string
  accent: string
}

export const FOUR_DISTRICTS: FourDistrictMeta[] = [
  {
    id: 'working',
    title: '工作项目',
    subtitle: '合同 · 方案 · 交付物 · 安全可靠',
    emoji: '🏢',
    accent: '#6b9fd4',
  },
  {
    id: 'maintenance',
    title: '养护区域',
    subtitle: '课程 · 教程 · 书籍 · 持续成长',
    emoji: '📚',
    accent: '#7cb88a',
  },
  {
    id: 'inspiration',
    title: '灵感区域',
    subtitle: '随手记 · 图片 · 音视频 · 零摩擦',
    emoji: '💡',
    accent: '#c49ae0',
  },
  {
    id: 'exile',
    title: '放逐区域',
    subtitle: '暂存 · 90 天后自动清理 · 可召回',
    emoji: '🗂️',
    accent: '#9aa8b8',
  },
]

export interface DistrictItem {
  kind: 'building' | 'project'
  id: string
  title: string
  meta?: string
  highlight?: boolean
  /** 项目文件数 / 建筑体量 */
  fileCount?: number
  buildingLevel?: number
  starlight?: number
  createdAt?: number
  /** 养护区学习进度 0–100（启发式） */
  progress?: number
  /** 放逐区剩余天数（启发式） */
  daysRemaining?: number
}

export interface DistrictBucket {
  meta: FourDistrictMeta
  items: DistrictItem[]
  projectCount: number
  fileHint: number
}

/** 入库建筑 → 四大区域（启发式，后续可改为用户手动归类） */
export function classifyBuildingDistrict(b: BuildingDto): FourDistrictId {
  if (b.tags.includes('笔记')) return 'inspiration'
  switch (b.districtId) {
    case 'office':
    case 'tower':
    case 'datariver':
    case 'river':
      return 'working'
    case 'library':
      return 'maintenance'
    case 'artgallery':
    case 'gallery':
    case 'observatory':
      return 'inspiration'
    case 'residential':
    default:
      return 'exile'
  }
}

export function buildDistrictBuckets(
  buildings: BuildingDto[],
  projects: ProjectDto[],
  highlightIds: Set<string>,
): DistrictBucket[] {
  const buckets = new Map<FourDistrictId, DistrictItem[]>()
  for (const d of FOUR_DISTRICTS) {
    buckets.set(d.id, [])
  }

  for (const p of projects) {
    buckets.get('working')!.push({
      kind: 'project',
      id: p.id,
      title: p.title,
      meta: `${p.statusLabel} · ${p.fileCount} 个文件`,
      fileCount: p.fileCount,
      createdAt: p.lastActivityAt || p.createdAt,
    })
  }

  const now = Date.now()
  for (const b of buildings) {
    const zone = classifyBuildingDistrict(b)
    const ageDays = Math.floor((now - b.createdAt) / 86_400_000)
    buckets.get(zone)!.push({
      kind: 'building',
      id: b.id,
      title: b.title,
      meta: b.districtName,
      highlight: highlightIds.has(b.id),
      buildingLevel: b.buildingLevel,
      starlight: b.starlight,
      createdAt: b.createdAt,
      progress: Math.min(100, Math.round((b.starlight / 5) * 100 + b.buildingLevel * 8)),
      daysRemaining: zone === 'exile' ? Math.max(0, 90 - ageDays) : undefined,
    })
  }

  return FOUR_DISTRICTS.map((meta) => {
    const items = buckets.get(meta.id) ?? []
    const projectCount = items.filter((i) => i.kind === 'project').length
    const fileHint =
      meta.id === 'working'
        ? projects.reduce((n, p) => n + p.fileCount, 0) + items.filter((i) => i.kind === 'building').length
        : items.length
    return { meta, items, projectCount, fileHint }
  })
}
