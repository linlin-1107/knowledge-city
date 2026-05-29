import { useState, type KeyboardEvent, type MouseEvent } from 'react'

import type { DistrictItem, FourDistrictId } from '../lib/fourDistricts'
import { DISTRICT_THEMES } from '../lib/districtThemes'
import { DistrictItemCards } from './DistrictItemCards'
import styles from './districtScenes.module.css'

interface SceneProps {
  items: DistrictItem[]
  expanded: boolean
  onItemClick: (item: DistrictItem) => void
  onItemDelete?: (item: DistrictItem) => void
  onQuickNoteSave?: (title: string, body: string) => Promise<void>
  quickNoteBusy?: boolean
}

function titleFromQuickNote(body: string): string {
  const firstLine = body.trim().split('\n')[0]?.trim() ?? ''
  if (firstLine.length >= 2 && firstLine.length <= 40) return firstLine
  const now = new Date()
  const hh = String(now.getHours()).padStart(2, '0')
  const mm = String(now.getMinutes()).padStart(2, '0')
  return `随手记 ${hh}:${mm}`
}

/** 灵感区快速随手记 */
export function InspirationQuickCapture({
  expanded,
  busy,
  onSave,
  variant = 'neon',
}: {
  expanded: boolean
  busy?: boolean
  onSave: (title: string, body: string) => Promise<void>
  variant?: 'neon' | 'garden'
}) {
  const [draft, setDraft] = useState('')

  const handleSave = async (e: MouseEvent | KeyboardEvent) => {
    e.stopPropagation()
    const body = draft.trim()
    if (!body || busy) return
    await onSave(titleFromQuickNote(body), body)
    setDraft('')
  }

  return (
    <div
      className={[
        styles.quickCaptureBar,
        variant === 'garden' ? styles.quickCaptureBarGarden : '',
        variant === 'neon' ? styles.quickCaptureBarNeon : '',
        expanded ? styles.quickCaptureBarExpanded : '',
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <textarea
        className={styles.quickCaptureInput}
        rows={expanded ? 2 : 1}
        value={draft}
        placeholder="✏️ 随手记…"
        disabled={busy}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            void handleSave(e)
          }
        }}
      />
      <button
        type="button"
        className={styles.quickCaptureBtn}
        disabled={busy || !draft.trim()}
        onClick={(e) => void handleSave(e)}
      >
        保存
      </button>
    </div>
  )
}

/** 区域内容：材质差异化卡片列表 */
export function DistrictScene({
  districtId,
  items,
  expanded,
  onItemClick,
  onItemDelete,
  onQuickNoteSave,
  quickNoteBusy,
}: SceneProps & { districtId: FourDistrictId }) {
  return (
    <div className={styles.sceneStack}>
      <DistrictItemCards
        districtId={districtId}
        items={items}
        expanded={expanded}
        limit={expanded ? 999 : 4}
        onItemClick={onItemClick}
        onItemDelete={onItemDelete}
      />
      {districtId === 'inspiration' && onQuickNoteSave ? (
        <InspirationQuickCapture
          expanded={expanded}
          busy={quickNoteBusy}
          onSave={onQuickNoteSave}
          variant="neon"
        />
      ) : null}
    </div>
  )
}

export function districtVisualTagline(id: FourDistrictId): string {
  const t = DISTRICT_THEMES[id]
  return `${t.metaphor} · ${t.tagline}`
}
