import type { FourDistrictId } from './fourDistricts'

/** 区域材质主题（背景 / 卡片 / 粒子） */
export interface DistrictTheme {
  id: FourDistrictId
  keywords: string
  metaphor: string
  tagline: string
}

export const DISTRICT_THEMES: Record<FourDistrictId, DistrictTheme> = {
  maintenance: {
    id: 'maintenance',
    keywords: '自然',
    metaphor: '图书馆 · 花园',
    tagline: '草地藤蔓 · 柔和光影',
  },
  working: {
    id: 'working',
    keywords: '建筑',
    metaphor: '塔楼 · 方盒',
    tagline: '混凝土玻璃 · 规整道路',
  },
  inspiration: {
    id: 'inspiration',
    keywords: '科技',
    metaphor: '气泡 · 流光',
    tagline: '半透明发光 · 渐变粒子',
  },
  exile: {
    id: 'exile',
    keywords: '荒原',
    metaphor: '石碑 · 枯枝',
    tagline: '沙土风化石 · 可唤醒暂存',
  },
}

/** 2×2 布局顺序见 districtLayout.DISTRICT_GRID_ORDER */
export { DISTRICT_GRID_ORDER } from './districtLayout'
