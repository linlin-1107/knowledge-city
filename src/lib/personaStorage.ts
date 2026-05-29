import type { Persona } from './types'
import { isTauri } from './tauriCity'
import {
  zhulongLoadPersonaFromCity,
  zhulongSavePersonaToCity,
} from './zhulongMemory'

const KEY = 'kc-persona-v1'

export const DEFAULT_PERSONA: Persona = {
  nickname: '主人',
  paletteId: 'aurora',
  radius: 'soft',
  density: 'airy',
  motion: 'full',
  dragonVoice: 'warm',
}

export function loadPersona(): Persona {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return DEFAULT_PERSONA
    const parsed = JSON.parse(raw) as Partial<Persona>
    return { ...DEFAULT_PERSONA, ...parsed }
  } catch {
    return DEFAULT_PERSONA
  }
}

export function savePersona(p: Persona) {
  localStorage.setItem(KEY, JSON.stringify(p))
}

/** 桌面壳：从存档读取 Persona；浏览器仍用 localStorage */
export async function loadPersonaForApp(): Promise<Persona> {
  if (!isTauri) return loadPersona()
  const fromCity = await zhulongLoadPersonaFromCity()
  if (fromCity) {
    const merged = { ...DEFAULT_PERSONA, ...fromCity }
    savePersona(merged)
    return merged
  }
  return loadPersona()
}

/** 桌面壳：写入存档 + localStorage 回退 */
export async function savePersonaForApp(p: Persona): Promise<void> {
  savePersona(p)
  if (isTauri) {
    await zhulongSavePersonaToCity(p)
  }
}
