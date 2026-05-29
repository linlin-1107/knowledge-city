/** 本地知识条目（浏览器端） */
export interface KbDocMeta {
  id: string
  name: string
  mime: string
  size: number
  addedAt: number
  regionId: string
  tags: string[]
  brief: string
  /** 演示用短哈希，接入天部后可改为全文件 SHA-256 */
  ingestHash: string
}

/** IndexedDB 中单条记录的完整形态 */
export interface KbDocRecord extends KbDocMeta {
  blob: Blob
}

/** 城市分区（自动派发目标） */
export interface KnowledgeRegion {
  id: string
  name: string
  /** 命中扩展名即落入该区 */
  extHints: string[]
}

/** 千人千面：交互层气质（仅存浏览器） */
export interface Persona {
  /** 小烛龙如何称呼你 */
  nickname: string
  paletteId: 'aurora' | 'ember' | 'bamboo' | 'noir' | 'mist'
  radius: 'sharp' | 'soft' | 'pill'
  density: 'airy' | 'cozy'
  motion: 'full' | 'reduced'
  /** 小烛龙语气 */
  dragonVoice: 'warm' | 'crisp' | 'poetic'
}
