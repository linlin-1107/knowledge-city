/**
 * 兼容层：新逻辑在 ruleClassifier；此处保留旧 import 路径。
 */
import type { KnowledgeRegion } from './types'
import {
  DISTRICT_DISPLAY,
  classify,
  type KnowledgeDistrict,
} from './ruleClassifier'

export {
  classify,
  buildingLevel,
  getExtensionLower,
  DISTRICT_DISPLAY,
  type KnowledgeDistrict,
} from './ruleClassifier'

/** 六大分区（展示用） */
export const KNOWLEDGE_REGIONS: KnowledgeRegion[] = (
  Object.keys(DISTRICT_DISPLAY) as KnowledgeDistrict[]
).map((id) => ({
  id,
  name: DISTRICT_DISPLAY[id],
  extHints: [],
}))

/** 仅按扩展名快速占位（无正文时与 classify 扩展名分支一致） */
export function regionByExtension(ext: string | undefined): KnowledgeRegion {
  const e = (ext ?? '').toLowerCase().replace(/^\./, '')
  const filename = e.length > 0 ? `x.${e}` : 'x'
  const id = classify(filename, '')
  return { id, name: DISTRICT_DISPLAY[id], extHints: [] }
}
