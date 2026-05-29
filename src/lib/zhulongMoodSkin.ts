import type { SeasonSkin } from './seasonalCity'
import { getSeasonSkin } from './seasonalCity'
import type { Persona } from './types'
import type { ZhulongProfileDto } from './zhulongMemory'

export interface ZhulongMoodSkin extends SeasonSkin {
  /** 雾浓度系数 0.7–1.15 */
  fogIntensity: number
  /** 粒子密度系数 */
  particleDensity: number
}

const STAGE_INTRO: Record<number, string> = {
  0: '我还刚点亮烛芯，会陪你一点点把资料安顿进这座城。',
  1: '烛火稳了些——你的习惯和语气我都记得更清楚了。',
  2: '城与我都更熟络了；需要时我会提起你常搜的主题和主地貌。',
  3: '烛照四方——这座城的脉络与你的偏好，都已刻进我的记忆里。',
}

/** 成长阶段 + Persona 叠加天幕气质 */
export function getZhulongMoodSkin(
  profile: ZhulongProfileDto | null,
  persona: Persona,
): ZhulongMoodSkin {
  const base = getSeasonSkin()
  const stage = profile?.stage ?? 0
  const stageLine = STAGE_INTRO[stage] ?? STAGE_INTRO[0]
  const zhulongIntro = `${persona.nickname}，${base.zhulongIntro} ${stageLine}`

  let fogIntensity = 1.0 - stage * 0.06
  let fogColor = base.fogColor
  if (persona.paletteId === 'noir') {
    fogColor = '#3a4258'
    fogIntensity *= 1.1
  } else if (persona.paletteId === 'ember') {
    fogColor = '#e8cfc0'
  }
  if (stage >= 2) {
    fogIntensity *= 0.92
  }

  const particleDensity = 0.85 + stage * 0.08 + (persona.density === 'cozy' ? 0.05 : 0)

  return {
    label: `${base.label} · ${profile?.stageLabel ?? '幼烛'}`,
    zhulongIntro,
    fogColor,
    fogIntensity: Math.min(1.15, Math.max(0.7, fogIntensity)),
    particleDensity: Math.min(1.25, particleDensity),
  }
}
