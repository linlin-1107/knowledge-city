import {
  KNOWLEDGE_REGIONS,
  classify,
  buildingLevel,
  DISTRICT_DISPLAY,
  type KnowledgeDistrict,
} from './regions'
import type { KbDocMeta, Persona } from './types'
import type { ZhulongMemoryOp } from './zhulongMemory'

/** 读取 UTF-8 片段供关键词分类（与地部「前 500 字」对齐） */
async function readSnippet500(file: File): Promise<string> {
  const cap = Math.min(file.size, 2000)
  if (cap === 0) return ''
  const buf = await file.slice(0, cap).arrayBuffer()
  const raw = new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(buf))
  return [...raw].slice(0, 500).join('')
}

/** 前端截取片段做演示哈希（接入天部后替换为全文件 SHA-256） */
export async function ingestShortHash(file: File): Promise<string> {
  const slice = file.slice(0, Math.min(file.size, 4096))
  const buf = await slice.arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', buf)
  const arr = Array.from(new Uint8Array(digest))
  return arr.slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('')
}

export interface DispatchResult {
  regionId: string
  regionName: string
  brief: string
  ingestHash: string
  /** 体量 1–5，与地部 building_level 一致 */
  buildingLevel: 1 | 2 | 3 | 4 | 5
}

/** 自动派发：扩展名 + 文件名/正文片段关键词（零网络，与 Rust dispatch 对齐） */
export async function dispatchFile(file: File): Promise<DispatchResult> {
  const snippet = await readSnippet500(file)
  const regionId = classify(file.name, snippet)
  const regionName = DISTRICT_DISPLAY[regionId]
  const lvl = buildingLevel(file.size)
  const ingestHash = await ingestShortHash(file)
  const ext =
    file.name.includes('.') ? file.name.split('.').pop()?.toLowerCase() ?? '' : ''
  const brief =
    ext.length > 0
      ? `规则分类：.${ext} + 片段关键词 →「${regionName}」，体量 ${lvl} 级`
      : `无扩展名：按关键词 →「${regionName}」，体量 ${lvl} 级`
  return {
    regionId,
    regionName,
    brief,
    ingestHash,
    buildingLevel: lvl,
  }
}

/** 检索辅助：扩展同义词 / 拆词（人部占位，后续接向量模型） */
export function expandSearchQuery(raw: string): string[] {
  const t = raw.trim()
  if (!t) return []
  const synonyms: Record<string, string[]> = {
    transformer: ['Transformer', '注意力', 'attention'],
    attention: ['Attention', 'Transformer'],
    笔记: ['备忘录', '随手记', 'draft'],
    pdf: ['PDF', '文书'],
    图片: ['艺术馆', 'png', 'jpg', 'svg'],
    音频: ['艺术馆', 'mp3', 'wav', 'flac'],
    幻灯片: ['ppt', 'pptx', '工作塔楼', 'office'],
  }
  const bag = new Set<string>()
  bag.add(t)
  const lower = t.toLowerCase()
  Object.entries(synonyms).forEach(([k, vals]) => {
    if (lower.includes(k)) vals.forEach((v) => bag.add(v))
  })
  t.split(/[\s,/，、]+/).forEach((x) => {
    if (x.length > 1) bag.add(x)
  })
  return [...bag]
}

export interface SearchAssist {
  expanded: string[]
  zhulongLine: string
  scores: { id: string; score: number }[]
}

/** 结合扩展词对条目打分（文件名 + 标签 + 分区名） */
export function assistSearchRanking(
  query: string,
  docs: KbDocMeta[],
): SearchAssist {
  const expanded = expandSearchQuery(query)
  const needles = expanded.map((s) => s.toLowerCase())
  const scores = docs.map((d) => {
    const hay = `${d.name} ${d.tags.join(' ')} ${regionLabel(d.regionId)}`.toLowerCase()
    let score = 0
    needles.forEach((n) => {
      if (!n) return
      if (hay.includes(n)) score += n.length > 4 ? 3 : 2
    })
    if (query.trim() && d.name.toLowerCase().includes(query.trim().toLowerCase())) {
      score += 5
    }
    return { id: d.id, score }
  })
  const zhulongLine =
    expanded.length > 1
      ? `小烛龙：我在检索里帮你并联了 ${expanded.slice(0, 5).join(' · ')}${expanded.length > 5 ? ' …' : ''}，可按芯片再收窄范围。`
      : '小烛龙：可以直接输入文件名片段或主题词；我会顺便联想常用同义词。'
  return { expanded, zhulongLine, scores }
}

function regionLabel(regionId: string): string {
  if (regionId in DISTRICT_DISPLAY) {
    return DISTRICT_DISPLAY[regionId as KnowledgeDistrict]
  }
  const legacy: Record<string, string> = {
    tower: '工作塔楼',
    gallery: '艺术馆',
    river: '数据河流',
    outpost: '观星台',
    studio: '工作室',
    study: '书房',
    salon: '客厅',
    foyer: '门厅',
  }
  return legacy[regionId] ?? KNOWLEDGE_REGIONS.find((r) => r.id === regionId)?.name ?? ''
}

const voiceLine = (persona: Persona, kind: 'theme' | 'upload' | 'search') => {
  const n = persona.nickname
  const pools: Record<Persona['dragonVoice'], Record<typeof kind, string>> = {
    warm: {
      theme: `${n}，界面气质我已记在心底啦，随时可以再微调。`,
      upload: `${n}，新来的文件我已经安顿好了，想用检索随时叫我。`,
      search: `${n}，这几个词汇我也并行看了一眼，看看列表里有没有你想要的体感。`,
    },
    crisp: {
      theme: '主题参数已更新。需要预设一键切换可以说调色盘名称。',
      upload: '派发完成。可在分区视图核对归属。',
      search: '扩展检索词如下；列表按相关度排序。',
    },
    poetic: {
      theme: `${n}，像换了一阵风掠过橱窗——这层光影属于你此刻的心境。`,
      upload: `${n}，纸页落在长廊的这一侧，静待你踱步来读。`,
      search: `${n}，灯火替你多看了几个谐音与别名，或许能在暗影里捞到遗忘的词。`,
    },
  }
  return pools[persona.dragonVoice][kind]
}

/** 从「记住…」句中提取待写入记忆 */
function extractRememberMemory(
  t: string,
): { target: 'user' | 'city'; content: string } | null {
  const m = t.match(/(?:记住|别忘了|以后都|要记得)[：:，,\s]*(.+)/i)
  if (!m?.[1]) return null
  const body = m[1].trim().slice(0, 200)
  if (body.length < 2) return null
  if (/项目|路径|分区|资料夹|文件夹|地貌|城市/i.test(body)) {
    return { target: 'city', content: body }
  }
  return { target: 'user', content: body }
}

export interface StyleChatResult {
  reply: string
  next?: Persona
  memoryOps?: ZhulongMemoryOp[]
}

/** 本地烛龙回复：拼接 USER 记忆摘要 */
export function formatLocalZhulongReply(
  persona: Persona,
  userEntries: string[],
  base: string,
): string {
  const pref = userEntries.find((e) => e.startsWith('称呼：'))
  const nick = pref?.replace(/^称呼：/, '') ?? persona.nickname
  const hints = userEntries
    .filter((e) => !e.startsWith('界面偏好：'))
    .slice(0, 3)
  const tail =
    hints.length > 0
      ? `\n\n我记得：${hints.join('；')}`
      : ''
  return `${nick}，${base}${tail}`
}

/** 对话驱动千人千面：解析自然语言里的意象 → 修改 persona（本地启发式） */
export function interpretStyleChat(
  text: string,
  persona: Persona,
  userEntries: string[] = [],
): StyleChatResult {
  const t = text.trim()
  const memoryOps: ZhulongMemoryOp[] = []

  if (!t) {
    return {
      reply: `${persona.nickname}，说说你今天想要的氛围：例如「深色」「琥珀暖光」「竹林静谧」。也可以说「记住我讨厌啰嗦」。`,
    }
  }

  const remember = extractRememberMemory(t)
  if (remember) {
    memoryOps.push({
      target: remember.target,
      action: 'add',
      content: remember.content,
    })
    return {
      reply: formatLocalZhulongReply(
        persona,
        userEntries,
        `好，我会把「${remember.content}」写进${remember.target === 'user' ? '你的偏好' : '城市笔记'}，下次见面仍记得。`,
      ),
      memoryOps,
    }
  }

  const next: Persona = { ...persona }
  let touched = false

  if (/深色|黑夜|极简黑/i.test(t)) {
    next.paletteId = 'noir'
    touched = true
  }
  if (/琥珀|暖色|炉火|落日/i.test(t)) {
    next.paletteId = 'ember'
    touched = true
  }
  if (/竹|园林|苔|森/i.test(t)) {
    next.paletteId = 'bamboo'
    touched = true
  }
  if (/雾|灰蓝|雨/i.test(t)) {
    next.paletteId = 'mist'
    touched = true
  }
  if (/极光|霓虹|赛博/i.test(t)) {
    next.paletteId = 'aurora'
    touched = true
  }

  if (/紧凑|密集/i.test(t)) {
    next.density = 'cozy'
    touched = true
  }
  if (/舒展|留白|呼吸/i.test(t)) {
    next.density = 'airy'
    touched = true
  }

  if (/圆润|胶囊/i.test(t)) {
    next.radius = 'pill'
    touched = true
  }
  if (/硬朗|直角/i.test(t)) {
    next.radius = 'sharp'
    touched = true
  }

  if (/诗意|温柔语气/i.test(t)) {
    next.dragonVoice = 'poetic'
    touched = true
  }
  if (/简短|干练/i.test(t)) {
    next.dragonVoice = 'crisp'
    touched = true
  }
  if (/亲切|家常/i.test(t)) {
    next.dragonVoice = 'warm'
    touched = true
  }

  if (/叫我|称呼我是/i.test(t)) {
    const m = t.match(/(?:叫我|称呼我是)\s*([\w\u4e00-\u9fa5]{1,12})/)
    if (m?.[1]) {
      next.nickname = m[1]
      touched = true
      memoryOps.push({
        target: 'user',
        action: 'replace',
        oldText: '称呼：',
        content: `称呼：${m[1]}`,
      })
    }
  }

  const reply = touched
    ? formatLocalZhulongReply(
        next,
        userEntries,
        `${voiceLine(next, 'theme')}（已写入本地偏好记忆。）`,
      )
    : formatLocalZhulongReply(
        persona,
        userEntries,
        `我先记下这句：「${t.slice(0, 120)}${t.length > 120 ? '…' : ''}」。也可以说「深色」「琥珀」「竹林」「舒展」，或「记住……」。`,
      )

  return {
    reply,
    next: touched ? next : undefined,
    memoryOps: memoryOps.length > 0 ? memoryOps : undefined,
  }
}

export function uploadToastMessage(
  fileName: string,
  regionName: string,
  persona: Persona,
): string {
  const tail = voiceLine(persona, 'upload')
  return `「${fileName}」→「${regionName}」。${tail}`
}

export function searchToastMessage(persona: Persona): string {
  return voiceLine(persona, 'search')
}

export {
  getZhulongOnboardingFallbackReply,
  isZhulongOnboardingQuestion,
} from './knowledgeCityPlaybook'
