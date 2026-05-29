import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { convertFileSrc } from '@tauri-apps/api/core'
import { FourDistrictsBoard, type RiverRipple } from './components/FourDistrictsBoard'
import {
  ZhulongChatBubbles,
  ZhulongChatInput,
  ZhulongFloat,
} from './components/ZhulongFloat'
import styles from './KnowledgeCityApp.module.css'
import { applyPaletteToRoot } from './lib/palette'
import {
  loadPersona,
  loadPersonaForApp,
  savePersonaForApp,
} from './lib/personaStorage'
import type { Persona } from './lib/types'
import {
  type ZhulongProfileDto,
  type ZhulongSnapshotDto,
  zhulongAddGrowthXp,
  zhulongAppendMessage,
  zhulongApplyMemoryOps,
  zhulongGrantDailyLogin,
  zhulongLoadSnapshot,
  zhulongSearchMessages,
} from './lib/zhulongMemory'
import { getZhulongMoodSkin } from './lib/zhulongMoodSkin'
import {
  createNoteBuilding,
  updateNoteBuilding,
  deepseekZhulongChat,
  deleteBuilding,
  deleteProjectToTrash,
  getBuildingDetail,
  getCityRoot,
  getProjectStats,
  importPaths,
  isTauri,
  listBuildings,
  listEdges,
  listProjectFiles,
  listProjects,
  openBuildingBlob,
  registerProjectFolder,
  runMaintenanceNow,
  setCityRoot,
  suggestCityRoot,
  type BuildingDto,
  type EdgeDto,
  type ProjectDto,
  type ZhulongRuntimeContext,
} from './lib/tauriCity'
import type { DistrictItem, FourDistrictId } from './lib/fourDistricts'
import { blobViewerKind } from './lib/blobViewer'
import {
  getZhulongOnboardingFallbackReply,
  interpretStyleChat,
  isZhulongOnboardingQuestion,
} from './lib/xiaolongBrain'

interface FlipState {
  buildingId: string
  title: string
  note: string
  /** 磁盘上 blob 绝对路径；无原件时为 null */
  originalPath: string | null
}

interface ChatMsg {
  id: string
  role: 'user' | 'zhulong'
  text: string
}

const ONBOARD_KEY = 'kc_onboard_v1'

export default function KnowledgeCityApp() {
  const [persona, setPersona] = useState<Persona>(() => loadPersona())
  const [zhulongProfile, setZhulongProfile] = useState<ZhulongProfileDto | null>(
    null,
  )
  const memorySnapshotRef = useRef<ZhulongSnapshotDto | null>(null)
  const [cityRoot, setCityRootState] = useState<string | null>(null)
  const [buildings, setBuildings] = useState<BuildingDto[]>([])
  const [edges, setEdges] = useState<EdgeDto[]>([])
  const [guideOpen, setGuideOpen] = useState(
    () => localStorage.getItem(ONBOARD_KEY) !== '1',
  )
  const [personaOpen, setPersonaOpen] = useState(false)
  const [modalPersona, setModalPersona] = useState<Persona>(() => loadPersona())
  const [flip, setFlip] = useState<FlipState | null>(null)
  const [zhulongOpen, setZhulongOpen] = useState(false)
  const [messages, setMessages] = useState<ChatMsg[]>([])
  const [dragonDraft, setDragonDraft] = useState('')
  const [busy, setBusy] = useState(false)
  /** null = 新建；有值 = 编辑该笔记建筑 id */
  const [noteEditingId, setNoteEditingId] = useState<string | null>(null)
  const [noteTitle, setNoteTitle] = useState('')
  const [noteBody, setNoteBody] = useState('')
  const [noteOpen, setNoteOpen] = useState(false)
  const [searchHighlightIds, setSearchHighlightIds] = useState<string[]>([])
  /** 保存笔记后请求聚焦某区域 */
  const [focusDistrict, setFocusDistrict] = useState<FourDistrictId | null>(null)
  const highlightTimerRef = useRef<number | null>(null)
  /** 数据河涟漪队列 */
  const [riverRipples, setRiverRipples] = useState<RiverRipple[]>([])
  /** 事项/项目文件夹（个人数据区自动发现 + 监控） */
  const [projects, setProjects] = useState<ProjectDto[]>([])

  const moodSkin = useMemo(
    () => getZhulongMoodSkin(zhulongProfile, persona),
    [zhulongProfile, persona],
  )

  const reloadZhulongSnapshot = useCallback(async () => {
    if (!isTauri) return
    try {
      const snap = await zhulongLoadSnapshot()
      memorySnapshotRef.current = snap
      setZhulongProfile(snap.profile)
      const fromJson = JSON.parse(snap.personaJson) as Partial<Persona>
      setPersona((p) => ({ ...p, ...fromJson }))
    } catch (e) {
      console.error('zhulong snapshot', e)
    }
  }, [])

  useEffect(() => {
    applyPaletteToRoot(persona.paletteId)
    void savePersonaForApp(persona)
  }, [persona])

  useEffect(() => {
    void loadPersonaForApp().then((p) => setPersona(p))
  }, [])

  /** 仅在没有历史消息时写入导语；勿随 persona/成长变化清空对话（否则会像「窗口被关掉」） */
  useEffect(() => {
    const seed = moodSkin.zhulongIntro
    if (!seed) return
    setMessages((prev) => {
      if (prev.length > 0) return prev
      return [{ id: 'w', role: 'zhulong', text: seed }]
    })
  }, [moodSkin.zhulongIntro])

  const pushDragon = useCallback((text: string) => {
    setMessages((m) => [...m, { id: crypto.randomUUID(), role: 'zhulong', text }])
  }, [])
  const pushUser = useCallback((text: string) => {
    setMessages((m) => [...m, { id: crypto.randomUUID(), role: 'user', text }])
  }, [])

  const refreshProjects = useCallback(async () => {
    if (!isTauri) return
    try {
      const ps = await listProjects()
      setProjects(ps)
    } catch (e) {
      console.error('refreshProjects', e)
    }
  }, [])

  const refreshAll = useCallback(async () => {
    if (!isTauri) return
    setSearchHighlightIds([])
    try {
      const [bs, es, ps] = await Promise.all([
        listBuildings(),
        listEdges(),
        listProjects(),
      ])
      setBuildings(bs)
      setEdges(es)
      setProjects(ps)
    } catch (e) {
      console.error('refreshAll', e)
      pushDragon(`刷新城市列表失败，建筑不会更新：${String(e)}`)
    }
  }, [pushDragon])

  // 客户端静默触发「子时」衰减（每小时检视一次；当日仅执行一回）
  useEffect(() => {
    if (!isTauri) return
    const timer = window.setInterval(() => {
      const now = new Date()
      if (now.getHours() !== 3) return
      const key = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`
      const prev = localStorage.getItem('kc_auto_decay_day')
      if (prev === key) return
      localStorage.setItem('kc_auto_decay_day', key)
      void runMaintenanceNow().catch(() => {})
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [])

  // 小白模式：启动时若无存档，自动在用户主目录创建并绑定 KnowledgeCity（无需先「选文件夹」）
  useEffect(() => {
    void (async () => {
      if (!isTauri) return
      try {
        let root = await getCityRoot()
        if (root == null || root === '') {
          const def = await suggestCityRoot()
          await setCityRoot(def)
          root = await getCityRoot()
          pushDragon(
            '资料位置已自动准备好（在你电脑用户文件夹里的 KnowledgeCity）。把文件拖进本窗口即可导入。',
          )
        }
        setCityRootState(root)
        if (root) {
          await refreshAll()
          await reloadZhulongSnapshot()
          try {
            const stats = await getProjectStats()
            if (stats.projectCount > 0) {
              pushDragon(
                `已在个人数据区发现 ${stats.projectCount} 个事项文件夹，共登记 ${stats.totalFiles} 个文件（不复制原件）。可在桌面/文稿中按规则自动识别，或手动添加事项文件夹。`,
              )
            }
          } catch {
            /* 统计可选 */
          }
          const daily = await zhulongGrantDailyLogin()
          if (daily?.leveledUp) {
            pushDragon(
              `烛火升了一阶，现在是「${daily.stageLabel}」。我会更懂你的城。`,
            )
          }
        }
      } catch (e) {
        setCityRootState(null)
        pushDragon(
          `未能自动准备资料夹，请检查用户目录权限后重启应用。\n原因：${String(e)}`,
        )
      }
    })()
  }, [isTauri, pushDragon, refreshAll, reloadZhulongSnapshot])

  // 事项文件夹：定期刷新列表（后台扫描完成后更新 file_count）
  useEffect(() => {
    if (!isTauri || !cityRoot) return undefined
    const t = window.setInterval(() => {
      void refreshProjects()
    }, 45_000)
    return () => window.clearInterval(t)
  }, [isTauri, cityRoot, refreshProjects])

  // v0.2：桌面壳内将文件拖入窗口即可导入（系统级 file-drop）
  useEffect(() => {
    if (!isTauri) return undefined
    let unlisten: (() => void) | undefined
    let cancelled = false
    void (async () => {
      const { getCurrentWebview } = await import('@tauri-apps/api/webview')
      if (cancelled) return
      unlisten = await getCurrentWebview().onDragDropEvent((event) => {
        if (event.payload.type !== 'drop') return
        const paths = event.payload.paths
        if (paths.length === 0) return
        void (async () => {
          setBusy(true)
          try {
            await importPaths(paths)
            pushDragon(`已拖入 ${paths.length} 个文件并开始派发（天部占位解析）。`)
            await refreshAll()
            await reloadZhulongSnapshot()
          } catch (e) {
            pushDragon(`拖入导入失败：${String(e)}`)
          } finally {
            setBusy(false)
          }
        })()
      })
    })()
    return () => {
      cancelled = true
      unlisten?.()
    }
  }, [isTauri, pushDragon, refreshAll, reloadZhulongSnapshot])

  const handleAddProjectFolder = async () => {
    if (!isTauri) return
    try {
      const { open } = await import('@tauri-apps/plugin-dialog')
      const picked = await open({ directory: true, multiple: false })
      if (picked == null || Array.isArray(picked)) return
      const folderName = picked.split(/[/\\]/).pop() ?? '新事项'
      const title = window.prompt('事项名称', folderName) ?? folderName
      if (!title.trim()) return
      await registerProjectFolder(picked, title.trim(), 'in_progress')
      pushDragon(`已监控事项文件夹「${title.trim()}」，新文件将自动登记。`)
      await refreshProjects()
    } catch (e) {
      pushDragon(`添加事项文件夹失败：${String(e)}`)
    }
  }

  const handlePickProject = useCallback(
    async (id: string) => {
      if (!isTauri) return
      try {
        const files = await listProjectFiles(id, 30)
        const p = projects.find((x) => x.id === id)
        const title = p?.title ?? '事项'
        const preview = files
          .slice(0, 8)
          .map((f) => `· ${f.displayTitle}`)
          .join('\n')
        pushDragon(
          files.length === 0
            ? `「${title}」暂无登记文件。`
            : `「${title}」最近文件：\n${preview}${files.length > 8 ? `\n…共 ${files.length} 个` : ''}`,
        )
        setZhulongOpen(true)
      } catch (e) {
        pushDragon(`读取事项文件失败：${String(e)}`)
      }
    },
    [projects, pushDragon],
  )

  const handleItemDelete = useCallback(
    async (item: DistrictItem) => {
      if (!isTauri) {
        pushDragon('删除功能请在桌面版（npm run desktop:dev）中使用。')
        return
      }
      const { confirm } = await import('@tauri-apps/plugin-dialog')
      const message =
        item.kind === 'project'
          ? `确定将事项文件夹「${item.title}」整体移到回收站吗？可从系统回收站恢复。`
          : `确定将「${item.title}」移到回收站吗？可从系统回收站恢复。`
      const ok = await confirm(message, {
        title: '移到回收站',
        kind: 'warning',
      })
      if (!ok) return
      setBusy(true)
      try {
        if (item.kind === 'building') {
          await deleteBuilding(item.id)
        } else {
          await deleteProjectToTrash(item.id)
        }
        if (flip?.buildingId === item.id) setFlip(null)
        pushDragon(`已将「${item.title}」移入回收站。`)
        await refreshAll()
        await reloadZhulongSnapshot()
      } catch (e) {
        pushDragon(`删除失败：${String(e)}`)
      } finally {
        setBusy(false)
      }
    },
    [flip?.buildingId, pushDragon, refreshAll, reloadZhulongSnapshot],
  )

  const flipAssetSrc = useMemo(() => {
    if (!flip?.originalPath || !isTauri) return null
    try {
      return convertFileSrc(flip.originalPath)
    } catch {
      return null
    }
  }, [flip?.originalPath])

  const flipKind = useMemo(
    () => blobViewerKind(flip?.originalPath ?? null),
    [flip?.originalPath],
  )

  // 新建筑入库时向数据河推涟漪（首次加载仅登记 id，不泛涟漪）
  const seenRippleRef = useRef(new Set<string>())
  const rippleBootstrappedRef = useRef(false)
  useEffect(() => {
    if (!rippleBootstrappedRef.current) {
      for (const b of buildings) seenRippleRef.current.add(b.id)
      rippleBootstrappedRef.current = true
      return
    }
    const newRipples: RiverRipple[] = []
    for (const b of buildings) {
      if (!seenRippleRef.current.has(b.id)) {
        seenRippleRef.current.add(b.id)
        newRipples.push({
          id: b.id,
          label: b.title,
          districtId: b.districtId,
          timestamp: b.createdAt,
        })
      }
    }
    if (newRipples.length > 0) {
      setRiverRipples((prev) => [...prev, ...newRipples])
    }
  }, [buildings])

  const handleBuildingPick = (id: string) => {
    void openFlip(id)
  }

  const openFlip = async (id: string) => {
    if (!isTauri) return
    try {
      const det = await getBuildingDetail(id)
      const title = String((det.meta.title as string) ?? id)
      const op = det.originalPath
      const originalPath =
        typeof op === 'string' && op.length > 0 ? op : null
      setFlip({ buildingId: id, title, note: det.note, originalPath })
      void zhulongAddGrowthXp(0.5, '打开建筑').then((g) => {
        if (g?.leveledUp) {
          setZhulongProfile((prev) =>
            prev ? { ...prev, stage: g.stage, stageLabel: g.stageLabel, xp: g.xp } : prev,
          )
          pushDragon(`烛火成长：${g.stageLabel}。`)
        } else if (g) {
          setZhulongProfile((prev) => (prev ? { ...prev, xp: g.xp } : prev))
        }
      })
    } catch {
      pushDragon('读取建筑详情失败')
    }
  }

  const handleOpenBlobExternally = async () => {
    if (!flip || !isTauri) return
    setBusy(true)
    try {
      await openBuildingBlob(flip.buildingId)
    } catch (e) {
      pushDragon(`用系统应用打开失败：${String(e)}`)
    } finally {
      setBusy(false)
    }
  }

  const handleDragonSend = async (presetText?: string) => {
    const text = (presetText ?? dragonDraft).trim()
    if (!text) return
    setDragonDraft('')

    pushUser(text)

    const userEntries = memorySnapshotRef.current?.userEntries ?? []
    const res = interpretStyleChat(text, persona, userEntries)
    const effectivePersona = res.next ?? persona
    if (res.next) setPersona(res.next)

    if (isTauri && res.memoryOps?.length) {
      try {
        await zhulongApplyMemoryOps(res.memoryOps)
        await reloadZhulongSnapshot()
      } catch (e) {
        pushDragon(`写入偏好记忆失败：${String(e)}`)
      }
    }

    const turns = [
      ...messages.map((m) => ({
        role: m.role,
        content: m.text,
      })),
      { role: 'user' as const, content: text },
    ]

    let memoryContextExtra = ''
    if (isTauri && /上次|以前|还记得|说过/i.test(text)) {
      try {
        const hits = await zhulongSearchMessages(text.replace(/[?？。]/g, ' '), 3)
        if (hits.length > 0) {
          memoryContextExtra = `\n相关旧对话摘录：${hits.map((h) => h.slice(0, 80)).join(' | ')}`
        }
      } catch {
        /* 检索失败则忽略 */
      }
    }

    const runtimeContext: ZhulongRuntimeContext = {
      cityRootBound: Boolean(cityRoot && cityRoot.length > 0),
      cityRootPath: cityRoot,
      buildingCount: buildings.length,
      edgeCount: edges.length,
      currentQuery: '',
      activeProjects: projects
        .filter((p) => p.status === 'in_progress' || p.status === 'active')
        .map((p) => ({
          title: p.title,
          status: p.status,
          statusLabel: p.statusLabel,
          fileCount: p.fileCount,
        })),
    }

    setBusy(true)
    let assistantReply = ''
    try {
      if (isTauri) {
        try {
          await zhulongAppendMessage('user', text)
        } catch (e) {
          pushDragon(`对话存档失败（不影响本次回复）：${String(e)}`)
        }
        const memBlock =
          (memorySnapshotRef.current?.memoryBlock ?? '') + memoryContextExtra
        try {
          assistantReply = await deepseekZhulongChat(
            JSON.stringify(effectivePersona),
            turns,
            runtimeContext,
            memBlock || null,
          )
          pushDragon(assistantReply)
        } catch {
          /* 未配置密钥或网络错误：回退本地烛龙 / 内置摘要 */
          if (isZhulongOnboardingQuestion(text)) {
            assistantReply = getZhulongOnboardingFallbackReply()
          } else {
            assistantReply = res.reply
          }
          pushDragon(assistantReply)
        }
        if (assistantReply) {
          try {
            await zhulongAppendMessage('assistant', assistantReply)
          } catch {
            /* 助手消息入库失败可忽略 */
          }
        }
        const growth = await zhulongAddGrowthXp(0.5, '烛龙对话')
        if (growth?.leveledUp) {
          setZhulongProfile((prev) =>
            prev
              ? {
                  ...prev,
                  stage: growth.stage,
                  stageLabel: growth.stageLabel,
                  xp: growth.xp,
                  stageProgress: 0,
                }
              : prev,
          )
          pushDragon(`烛火升阶为「${growth.stageLabel}」，我会更懂这座城与你的习惯。`)
        } else if (growth) {
          setZhulongProfile((prev) => (prev ? { ...prev, xp: growth.xp } : prev))
        }
        return
      }
      if (isZhulongOnboardingQuestion(text)) {
        pushDragon(getZhulongOnboardingFallbackReply())
      } else {
        pushDragon(res.reply)
      }
    } finally {
      setBusy(false)
    }
  }

  const openCreateNote = () => {
    setNoteEditingId(null)
    setNoteTitle('')
    setNoteBody('')
    setNoteOpen(true)
  }

  const openEditNote = (buildingId: string, title: string, body: string) => {
    setNoteEditingId(buildingId)
    setNoteTitle(title)
    setNoteBody(body)
    setNoteOpen(true)
  }

  const flashNoteHighlight = useCallback((buildingId: string) => {
    setSearchHighlightIds([buildingId])
    if (highlightTimerRef.current != null) {
      window.clearTimeout(highlightTimerRef.current)
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setSearchHighlightIds([])
    }, 3000)
  }, [])

  /** 保存笔记核心逻辑；quick 模式用于灵感区快速输入条 */
  const saveNoteCore = useCallback(
    async (
      title: string,
      body: string,
      editingId: string | null = null,
      options?: { quick?: boolean },
    ): Promise<string | null> => {
      if (!isTauri) {
        pushDragon('笔记功能需在桌面壳（npm run desktop:dev）里使用。')
        return null
      }
      if (!cityRoot) {
        pushDragon('请稍候资料夹准备好后再保存笔记。')
        return null
      }
      const trimmedTitle = title.trim()
      if (!trimmedTitle) {
        pushDragon('请填写标题后再保存。')
        return null
      }
      setBusy(true)
      try {
        if (editingId) {
          await updateNoteBuilding(editingId, trimmedTitle, body)
          await refreshAll()
          return editingId
        }
        const id = await createNoteBuilding(trimmedTitle, body)
        await refreshAll()
        setFocusDistrict('inspiration')
        flashNoteHighlight(id)
        if (options?.quick) {
          pushDragon(`「${trimmedTitle}」已放进灵感区域。`)
          setZhulongOpen(true)
        }
        return id
      } catch (e) {
        pushDragon(`保存失败：${String(e)}`)
        return null
      } finally {
        setBusy(false)
      }
    },
    [cityRoot, flashNoteHighlight, pushDragon, refreshAll],
  )

  const handleQuickNoteSave = useCallback(
    async (title: string, body: string) => {
      await saveNoteCore(title, body, null, { quick: true })
    },
    [saveNoteCore],
  )

  const saveNote = async () => {
    const title = noteTitle.trim()
    if (!title) {
      pushDragon('请填写「标题」后再保存。')
      return
    }
    const editingId = noteEditingId
    const id = await saveNoteCore(title, noteBody, editingId)
    if (id == null) return
    setNoteOpen(false)
    setNoteEditingId(null)
    if (editingId) {
      pushDragon(`笔记「${title}」已保存。`)
      if (flip?.buildingId === editingId) {
        setFlip({ buildingId: editingId, title, note: noteBody, originalPath: null })
      }
    } else {
      pushDragon(`笔记「${title}」已创建，可在灵感区域查看。`)
    }
  }

  const dismissGuide = () => {
    localStorage.setItem(ONBOARD_KEY, '1')
    setGuideOpen(false)
  }

  useEffect(() => {
    if (personaOpen) setModalPersona(persona)
  }, [personaOpen, persona])

  const skyBlend =
    persona.paletteId === 'noir' ? '#050810' : `${moodSkin.fogColor}33`

  return (
    <div
      className={styles.shell}
      data-density={persona.density}
      data-radius={persona.radius}
      data-motion={persona.motion}
    >
      {!isTauri ? (
        <div className={styles.banner}>
          v0.2 目标含「纯浏览器免安装」；当前为<strong>预览壳</strong>，本地库与拖入导入请在桌面运行{' '}
          <code>npm run desktop:dev</code>。对齐说明见仓库 <code>docs/v0.2-C-product-alignment.md</code>。
        </div>
      ) : null}

      <div className={styles.cityWrap}>
        <FourDistrictsBoard
          buildings={buildings}
          projects={projects}
          searchHighlightIds={searchHighlightIds}
          fogColorHex={moodSkin.fogColor}
          skyColorHex={skyBlend}
          particleDensity={moodSkin.particleDensity}
          riverRipples={riverRipples}
          onPickBuilding={handleBuildingPick}
          onPickProject={handlePickProject}
          onItemDelete={handleItemDelete}
          onCreateInspiration={openCreateNote}
          onAddWorkingFolder={() => void handleAddProjectFolder()}
          onQuickNoteSave={handleQuickNoteSave}
          quickNoteBusy={busy}
          focusDistrict={focusDistrict}
        />
      </div>

      {guideOpen ? (
        <div className={styles.guide}>
          <p className={styles.guideTitle}>欢迎来到知识城市</p>
          <p className={styles.guideBody}>
            不用先找文件夹：打开软件后会自动在你电脑里建好保存位置。主画面为<strong>四大区域</strong>（工作 / 养护 / 灵感 / 放逐）；<strong>灵感区域底部</strong>可直接随手记，保存后会以光泡出现。左下角<strong>烛龙头像</strong>点击即可与小烛龙对话。
          </p>
          <p className={styles.guideSkin}>{moodSkin.label}</p>
          <button type="button" className={styles.btnPrimary} onClick={dismissGuide}>
            知道了
          </button>
        </div>
      ) : null}

      <ZhulongFloat
        open={zhulongOpen}
        onToggle={() => setZhulongOpen((o) => !o)}
        title={
          zhulongProfile ? `小烛龙 · ${zhulongProfile.stageLabel}` : '小烛龙'
        }
        badge={
          zhulongProfile ? `${Math.floor(zhulongProfile.xp)}` : undefined
        }
        busy={busy}
        isTauri={isTauri}
        stageProgress={zhulongProfile?.stageProgress}
        footer={
          <ZhulongChatInput
            draft={dragonDraft}
            onDraftChange={setDragonDraft}
            onSend={() => void handleDragonSend()}
            onQuickHelp={() =>
              void handleDragonSend('新手怎么用？请根据内置说明分步讲解。')
            }
            busy={busy}
          />
        }
      >
        <ZhulongChatBubbles messages={messages} />
      </ZhulongFloat>

      {flip ? (
        <div className={styles.overlay} role="presentation" onMouseDown={() => setFlip(null)}>
          <div
            className={`${styles.modal} ${flip.originalPath ? styles.modalReader : ''}`}
            role="dialog"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <h2>{flip.title}</h2>

            {flip.originalPath && isTauri && flipAssetSrc && flipKind === 'pdf' ? (
              <iframe
                title="PDF 原件"
                src={flipAssetSrc}
                className={styles.pdfFrame}
              />
            ) : null}

            {flip.originalPath && isTauri && flipAssetSrc && flipKind === 'image' ? (
              <img
                src={flipAssetSrc}
                alt=""
                className={styles.readerImg}
              />
            ) : null}

            {flip.originalPath && isTauri && flipAssetSrc && flipKind === 'html' ? (
              <iframe
                title="HTML 预览"
                src={flipAssetSrc}
                className={styles.pdfFrame}
                sandbox="allow-scripts allow-same-origin"
              />
            ) : null}

            {flip.originalPath && (flipKind === 'ebook' || flipKind === 'none') ? (
              <p className={styles.readerHint}>
                {flipKind === 'ebook'
                  ? 'EPUB / MOBI 等电子书由系统阅读器打开体验最佳；亦可点击下方在访达中查看原件。'
                  : '此格式暂不在窗口内嵌预览，请用系统应用打开原件。'}
              </p>
            ) : null}

            {!isTauri ? (
              <p className={styles.readerHint}>
                浏览器预览壳无法读取本地 PDF；请使用桌面版（npm run desktop:dev）阅读原件。
              </p>
            ) : null}

            {flip.originalPath && isTauri ? (
              <div className={styles.readerActions}>
                <button
                  type="button"
                  className={styles.btnPrimary}
                  disabled={busy}
                  onClick={() => void handleOpenBlobExternally()}
                >
                  用系统应用打开原件
                </button>
              </div>
            ) : null}

            {!flip.originalPath ? (
              <div className={styles.readerActions}>
                <button
                  type="button"
                  className={styles.btnPrimary}
                  disabled={busy}
                  onClick={() => openEditNote(flip.buildingId, flip.title, flip.note)}
                >
                  编辑笔记
                </button>
              </div>
            ) : null}

            <details className={styles.noteDetails} open={!flip.originalPath}>
              <summary>{flip.originalPath ? '摘要与 note.md' : '笔记正文'}</summary>
              <pre className={styles.notePre}>{flip.note || '（暂无正文）'}</pre>
            </details>

            <button type="button" className={styles.btn} onClick={() => setFlip(null)}>
              关闭
            </button>
          </div>
        </div>
      ) : null}

      {noteOpen ? (
        <div className={styles.overlay} role="presentation" onMouseDown={() => setNoteOpen(false)}>
          <div className={styles.modal} role="dialog" onMouseDown={(e) => e.stopPropagation()}>
            <h2>{noteEditingId ? '编辑笔记' : '新建笔记建筑'}</h2>
            <input
              className={styles.input}
              placeholder="标题"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
            />
            <textarea
              className={styles.textarea}
              rows={12}
              placeholder="Markdown 正文"
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
            />
            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.btn}
                onClick={() => {
                  setNoteOpen(false)
                  setNoteEditingId(null)
                }}
              >
                取消
              </button>
              <button
                type="button"
                className={styles.btnPrimary}
                disabled={busy}
                onClick={() => void saveNote()}
              >
                {noteEditingId ? '保存' : '创建'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {personaOpen ? (
        <div className={styles.overlay} role="presentation" onMouseDown={() => setPersonaOpen(false)}>
          <div className={styles.modal} role="dialog" onMouseDown={(e) => e.stopPropagation()}>
            <h2>千人千面</h2>
            <label className={styles.field}>
              称呼
              <input
                value={modalPersona.nickname}
                onChange={(e) =>
                  setModalPersona((p) => ({ ...p, nickname: e.target.value }))
                }
              />
            </label>
            <label className={styles.field}>
              调色盘
              <select
                value={modalPersona.paletteId}
                onChange={(e) =>
                  setModalPersona((p) => ({
                    ...p,
                    paletteId: e.target.value as Persona['paletteId'],
                  }))
                }
              >
                <option value="aurora">极光</option>
                <option value="ember">琥珀</option>
                <option value="bamboo">竹林</option>
                <option value="noir">深墨</option>
                <option value="mist">雾蓝</option>
              </select>
            </label>
            <label className={styles.field}>
              语气
              <select
                value={modalPersona.dragonVoice}
                onChange={(e) =>
                  setModalPersona((p) => ({
                    ...p,
                    dragonVoice: e.target.value as Persona['dragonVoice'],
                  }))
                }
              >
                <option value="warm">亲切</option>
                <option value="crisp">干练</option>
                <option value="poetic">诗意</option>
              </select>
            </label>
            <div className={styles.modalActions}>
              <button type="button" className={styles.btn} onClick={() => setPersonaOpen(false)}>
                取消
              </button>
              <button
                type="button"
                className={styles.btnPrimary}
                onClick={() => {
                  void (async () => {
                    setPersona(modalPersona)
                    await savePersonaForApp(modalPersona)
                    if (isTauri) await reloadZhulongSnapshot()
                    setPersonaOpen(false)
                    pushDragon(`${modalPersona.nickname}，气质已写入偏好记忆。`)
                  })()
                }}
              >
                保存
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
