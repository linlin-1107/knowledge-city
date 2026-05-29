import { invoke } from '@tauri-apps/api/core'

/** 是否在 Tauri WebView 内（浏览器直连时为 false） */
export const isTauri =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

export async function tcInvoke<T>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T> {
  if (!isTauri) {
    throw new Error('请在桌面壳（npm run desktop:dev）中使用本地库功能')
  }
  return invoke<T>(cmd, args)
}

/** 规整拖入路径（少数情况下会带 file:// 前缀） */
export function normalizeImportPath(raw: string): string {
  const t = raw.trim()
  if (!t.toLowerCase().startsWith('file:')) return t
  try {
    const u = new URL(t)
    return decodeURIComponent(u.pathname)
  } catch {
    return t
  }
}

/** 建筑摘要（与 Rust serde camelCase 对齐） */
export interface BuildingDto {
  id: string
  districtId: string
  districtName: string
  title: string
  materialId: string
  starlight: number
  initialHeat: number
  /** 1–5：文件体量（规则分类器，与 meta.building_level 一致） */
  buildingLevel: number
  tags: string[]
  snippet: string | null
  posX: number
  posZ: number
  createdAt: number
}

export interface EdgeDto {
  id: string
  fromBuilding: string
  toBuilding: string
  edgeType: string
  isGolden: boolean
}

export interface ProjectFileHitDto {
  path: string
  displayTitle: string
  projectId: string
  snippet: string
}

export interface SearchAssistDto {
  expanded: string[]
  zhulongHint: string
  hits: BuildingDto[]
  projectHits: ProjectFileHitDto[]
}

export async function suggestCityRoot(): Promise<string> {
  return tcInvoke('suggest_city_root')
}

export async function getCityRoot(): Promise<string | null> {
  return tcInvoke('get_city_root')
}

export async function setCityRoot(path: string): Promise<void> {
  return tcInvoke('set_city_root', { path })
}

export interface IndexStatsDto {
  indexedPhotoCount: number
  watchRootCount: number
  personalFileCount: number
  personalZoneCount: number
}

export interface PersonalScanReportDto {
  mode: string
  zonesScanned: number
  filesUpdated: number
  totalIndexed: number
}

export async function getIndexStats(): Promise<IndexStatsDto> {
  return tcInvoke('get_index_stats')
}

/** 手动触发 macOS 个人数据区全量重扫 */
export async function rescanPersonalData(): Promise<PersonalScanReportDto> {
  return tcInvoke('rescan_personal_data')
}

export async function addWatchRoot(path: string): Promise<void> {
  return tcInvoke('add_watch_root', { path: normalizeImportPath(path) })
}

export async function removeWatchRoot(path: string): Promise<void> {
  return tcInvoke('remove_watch_root', { path: normalizeImportPath(path) })
}

export async function listWatchRoots(): Promise<string[]> {
  return tcInvoke('list_watch_roots_cmd')
}

/** 对目录内照片扩展名再全量扫描并写入 indexed_assets */
export async function scanIndexedDirectory(path: string): Promise<number> {
  return tcInvoke('scan_indexed_directory', {
    path: normalizeImportPath(path),
  })
}

export async function importPaths(paths: string[]): Promise<string[]> {
  const pathsNorm = paths.map(normalizeImportPath)
  return tcInvoke('import_paths', { paths: pathsNorm })
}

export async function listBuildings(): Promise<BuildingDto[]> {
  return tcInvoke('list_buildings')
}

export async function listEdges(): Promise<EdgeDto[]> {
  return tcInvoke('list_edges')
}

export async function addCitationEdge(
  fromId: string,
  toId: string,
): Promise<void> {
  return tcInvoke('add_citation_edge', { fromId, toId })
}

export async function searchAssist(query: string): Promise<SearchAssistDto> {
  return tcInvoke('search_assist', { query })
}

export async function runMaintenanceNow(): Promise<string> {
  return tcInvoke('run_maintenance_now')
}

export async function exportCityZip(destPath: string): Promise<void> {
  return tcInvoke('export_city_zip', { destPath })
}

export interface BuildingDetailPayload {
  meta: Record<string, unknown>
  note: string
  /** 原始 blob 绝对路径；无 blob 时为 null */
  originalPath?: string | null
}

export async function getBuildingDetail(
  id: string,
): Promise<BuildingDetailPayload> {
  return tcInvoke('get_building_detail', { id })
}

/** 用系统默认应用打开该建筑的原件（PDF / EPUB 等） */
export async function openBuildingBlob(id: string): Promise<void> {
  return tcInvoke('open_building_blob', { id })
}

export async function deleteBuilding(id: string): Promise<void> {
  return tcInvoke('delete_building', { id })
}

/** 将已登记的事项文件移入系统回收站 */
export async function deleteProjectFileToTrash(path: string): Promise<void> {
  return tcInvoke('delete_project_file_to_trash', { path: normalizeImportPath(path) })
}

/** 将事项文件夹整体移入系统回收站 */
export async function deleteProjectToTrash(projectId: string): Promise<void> {
  return tcInvoke('delete_project_to_trash', { projectId })
}

export async function createNoteBuilding(
  title: string,
  mdBody: string,
): Promise<string> {
  return tcInvoke('create_note_building', { title, mdBody })
}

/** 修改已创建的笔记建筑（标题 + 正文） */
export async function updateNoteBuilding(
  id: string,
  title: string,
  mdBody: string,
): Promise<void> {
  return tcInvoke('update_note_building', { id, title, mdBody })
}

/** 与 Rust deepseek::LlmTurn 对齐 */
export interface LlmTurnDto {
  role: string
  content: string
}

/** 传给烛龙 DeepSeek 的轻量运行时快照（camelCase JSON） */
export interface ZhulongRuntimeContext {
  cityRootBound: boolean
  cityRootPath: string | null
  buildingCount: number
  edgeCount: number
  currentQuery: string
  activeProjects: Array<{
    title: string
    status: string
    statusLabel: string
    fileCount: number
  }>
}

export interface ProjectDto {
  id: string
  folderPath: string
  title: string
  status: string
  statusLabel: string
  tags: string[]
  discoveredBy: string
  fileCount: number
  lastActivityAt: number
  createdAt: number
}

export interface ProjectFileDto {
  path: string
  projectId: string
  filename: string
  displayTitle: string
  ext: string
  sizeBytes: number
  modifiedAt: number
  snippet: string
}

export interface ProjectStatsDto {
  projectCount: number
  activeCount: number
  inProgressCount: number
  totalFiles: number
}

export async function registerProjectFolder(
  path: string,
  title: string,
  status?: string,
  tags?: string[],
): Promise<string> {
  return tcInvoke('register_project_folder', {
    path: normalizeImportPath(path),
    title,
    status,
    tags,
  })
}

export async function listProjects(): Promise<ProjectDto[]> {
  return tcInvoke('list_projects_cmd')
}

export async function listProjectFiles(
  projectId: string,
  limit?: number,
): Promise<ProjectFileDto[]> {
  return tcInvoke('list_project_files_cmd', { projectId, limit })
}

export async function updateProjectStatus(
  projectId: string,
  status: string,
): Promise<void> {
  return tcInvoke('update_project_status_cmd', { projectId, status })
}

export async function rescanProject(projectId: string): Promise<number> {
  return tcInvoke('rescan_project_cmd', { projectId })
}

export async function getProjectStats(): Promise<ProjectStatsDto> {
  return tcInvoke('get_project_stats_cmd')
}

export async function openProjectFile(path: string): Promise<void> {
  return tcInvoke('open_project_file', { path: normalizeImportPath(path) })
}

/** 烛龙 DeepSeek 对话（需 src-tauri/.env 中 DEEPSEEK_API_KEY；可选 DEEPSEEK_MODEL） */
export async function deepseekZhulongChat(
  personaJson: string,
  turns: LlmTurnDto[],
  runtimeContext?: ZhulongRuntimeContext | null,
  memorySnapshotJson?: string | null,
): Promise<string> {
  return tcInvoke<string>('deepseek_zhulong_chat', {
    personaJson,
    turns,
    runtimeContextJson:
      runtimeContext == null ? undefined : JSON.stringify(runtimeContext),
    memorySnapshotJson: memorySnapshotJson ?? undefined,
  })
}
