import type { Persona } from './types'
import {
  isTauri,
  tcInvoke,
} from './tauriCity'

/** 与 Rust MemoryOpDto 对齐 */
export interface ZhulongMemoryOp {
  target: 'user' | 'city'
  action: 'add' | 'replace' | 'remove'
  content?: string
  oldText?: string
}

export interface ZhulongProfileDto {
  xp: number
  stage: number
  stageLabel: string
  stageProgress: number
  nextThreshold: number | null
}

export interface ZhulongSnapshotDto {
  userEntries: string[]
  cityEntries: string[]
  personaJson: string
  profile: ZhulongProfileDto
  memoryUsage: {
    userChars: number
    userLimit: number
    cityChars: number
    cityLimit: number
  }
  memoryBlock: string
}

export interface GrowthResultDto {
  xp: number
  stage: number
  stageLabel: string
  leveledUp: boolean
  previousStage: number
}

export async function zhulongLoadSnapshot(): Promise<ZhulongSnapshotDto> {
  return tcInvoke('zhulong_load_snapshot')
}

export async function zhulongAppendMessage(
  role: string,
  content: string,
): Promise<void> {
  return tcInvoke('zhulong_append_message', { role, content })
}

export async function zhulongSearchMessages(
  query: string,
  limit = 5,
): Promise<string[]> {
  return tcInvoke('zhulong_search_messages', { query, limit })
}

export async function zhulongApplyMemoryOps(
  ops: ZhulongMemoryOp[],
): Promise<void> {
  if (ops.length === 0) return
  return tcInvoke('zhulong_apply_memory_ops', { ops })
}

export async function zhulongAddGrowthXp(
  delta: number,
  reason: string,
): Promise<GrowthResultDto | null> {
  if (!isTauri || delta <= 0) return null
  return tcInvoke('zhulong_add_growth_xp', { delta, reason })
}

export async function zhulongLoadPersonaFromCity(): Promise<Persona | null> {
  if (!isTauri) return null
  try {
    const raw = await tcInvoke<string>('zhulong_load_persona')
    const parsed = JSON.parse(raw) as Partial<Persona>
    return parsed as Persona
  } catch {
    return null
  }
}

export async function zhulongSavePersonaToCity(persona: Persona): Promise<void> {
  if (!isTauri) return
  await tcInvoke('zhulong_save_persona', {
    personaJson: JSON.stringify(persona),
  })
}

export async function zhulongGrantDailyLogin(): Promise<GrowthResultDto | null> {
  if (!isTauri) return null
  return tcInvoke('zhulong_grant_daily_login')
}

/** 浏览器预览：内存型 USER 条目（不跨会话） */
const BROWSER_USER_KEY = 'kc-zhulong-user-entries-v1'

export function loadBrowserUserEntries(): string[] {
  try {
    const raw = localStorage.getItem(BROWSER_USER_KEY)
    if (!raw) return []
    return JSON.parse(raw) as string[]
  } catch {
    return []
  }
}

export function saveBrowserUserEntries(entries: string[]): void {
  localStorage.setItem(BROWSER_USER_KEY, JSON.stringify(entries.slice(0, 12)))
}
