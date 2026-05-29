/**
 * 规则分类器 —— 零 AI、零网络（与 Rust dispatch 语义对齐，供浏览器侧预览）
 */

export type KnowledgeDistrict =
  | 'residential' // 住宅区
  | 'office' // 工作塔楼
  | 'artgallery' // 艺术馆
  | 'library' // 图书馆
  | 'datariver' // 数据河流
  | 'observatory' // 观星台

/** 分区中文名（与 SQLite / meta 写入一致） */
export const DISTRICT_DISPLAY: Record<KnowledgeDistrict, string> = {
  residential: '住宅区',
  office: '工作塔楼',
  artgallery: '艺术馆',
  library: '图书馆',
  datariver: '数据河流',
  observatory: '观星台',
}

// 第一层：扩展名（最快）
const EXT_RULES: Record<string, KnowledgeDistrict> = {
  '.py': 'office',
  '.js': 'office',
  '.ts': 'office',
  '.go': 'office',
  '.rs': 'office',
  '.java': 'office',
  '.cpp': 'office',
  '.c': 'office',
  '.tsx': 'office',
  '.jsx': 'office',
  '.kt': 'office',
  '.swift': 'office',
  '.cs': 'office',
  '.rb': 'office',
  '.php': 'office',
  '.h': 'office',
  '.docx': 'office',
  '.pptx': 'office',
  '.xlsx': 'office',
  '.pdf': 'library',
  '.mp3': 'artgallery',
  '.wav': 'artgallery',
  '.flac': 'artgallery',
  '.mid': 'artgallery',
  '.midi': 'artgallery',
  '.musicxml': 'artgallery',
  '.png': 'artgallery',
  '.jpg': 'artgallery',
  '.jpeg': 'artgallery',
  '.svg': 'artgallery',
  '.psd': 'artgallery',
  '.ai': 'artgallery',
  '.webp': 'artgallery',
  '.gif': 'artgallery',
  '.heic': 'artgallery',
  '.csv': 'datariver',
  '.tsv': 'datariver',
  '.json': 'datariver',
  '.xml': 'datariver',
  '.url': 'observatory',
  '.webloc': 'observatory',
  '.epub': 'library',
  '.mobi': 'library',
  '.md': 'library',
  '.txt': 'library',
  '.html': 'observatory',
  '.htm': 'observatory',
}

// 第二层：关键词（文件名 + 正文前 500 字）
const KEYWORD_RULES: Record<KnowledgeDistrict, string[]> = {
  residential: ['日记', '感悟', '心情', '旅行', '照片', '生活', 'recipe'],
  office: [
    '代码',
    '算法',
    '接口',
    '部署',
    '需求',
    '合同',
    '报价',
    '会议纪要',
    'bug',
  ],
  artgallery: ['乐谱', '曲谱', '和声', '配色', '设计稿', '画', '排练'],
  library: ['论文', '摘要', '参考文献', '教材', '课件', '讲义', '定理'],
  datariver: ['数据集', '统计', '报表', '指标', 'KPI'],
  observatory: ['收藏', '书签', '稍后看', 'inspiration'],
}

export function getExtensionLower(filename: string): string {
  const i = filename.lastIndexOf('.')
  if (i < 0) return ''
  return filename.slice(i).toLowerCase()
}

/** 与地部 classify_file 一致：先扩展名，再关键词，默认住宅区 */
export function classify(filename: string, contentSnippet: string): KnowledgeDistrict {
  const ext = getExtensionLower(filename)
  const byExt = EXT_RULES[ext]
  if (byExt) return byExt

  const head = [...contentSnippet].slice(0, 500).join('')
  const text = `${filename} ${head}`
  let best: KnowledgeDistrict = 'residential'
  let bestScore = 0
  const order: KnowledgeDistrict[] = [
    'residential',
    'office',
    'artgallery',
    'library',
    'datariver',
    'observatory',
  ]
  for (const region of order) {
    const kws = KEYWORD_RULES[region]
    const score = kws.filter((kw) => text.includes(kw)).length
    if (score > bestScore) {
      bestScore = score
      best = region
    }
  }
  return best
}

/** 基于文件大小决定建筑规模 1–5 */
export function buildingLevel(fileSizeBytes: number): 1 | 2 | 3 | 4 | 5 {
  if (fileSizeBytes < 10_000) return 1
  if (fileSizeBytes < 100_000) return 2
  if (fileSizeBytes < 1_000_000) return 3
  if (fileSizeBytes < 10_000_000) return 4
  return 5
}
