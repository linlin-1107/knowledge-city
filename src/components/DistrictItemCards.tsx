import { useCallback, useState } from 'react'

import type { DistrictItem, FourDistrictId } from '../lib/fourDistricts'
import { FileContextMenu } from './FileContextMenu'
import styles from './DistrictItemCards.module.css'

const CARD_CLASS: Record<FourDistrictId, string> = {
  maintenance: styles.cardMaintenance,
  working: styles.cardWorking,
  inspiration: styles.cardInspiration,
  exile: styles.cardExile,
}

function itemTilt(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0
  return ((Math.abs(h) % 7) - 3) * 0.4
}

interface DistrictItemCardsProps {
  districtId: FourDistrictId
  items: DistrictItem[]
  expanded: boolean
  limit?: number
  onItemClick: (item: DistrictItem) => void
  onItemDelete?: (item: DistrictItem) => void
}

const EMPTY_HINT: Record<FourDistrictId, string> = {
  maintenance: '课程、教材与书籍会落在这片花园里。',
  working: '项目与交付物会排列在塔楼区。',
  inspiration: '随手记与灵感碎片会漂浮在此。',
  exile: '暂存文件如石碑半埋沙中，可唤醒召回。',
}

/** 材质差异化文件卡片 */
export function DistrictItemCards({
  districtId,
  items,
  expanded,
  limit = 5,
  onItemClick,
  onItemDelete,
}: DistrictItemCardsProps) {
  const shown = expanded ? items : items.slice(0, limit)
  const [menu, setMenu] = useState<{ x: number; y: number; item: DistrictItem } | null>(null)

  const closeMenu = useCallback(() => setMenu(null), [])

  if (shown.length === 0) {
    return <p className={styles.emptyHint}>{EMPTY_HINT[districtId]}</p>
  }

  return (
    <>
      <ul className={styles.list}>
        {shown.map((item) => (
          <li key={`${item.kind}-${item.id}`}>
            <button
              type="button"
              className={[
                styles.card,
                CARD_CLASS[districtId],
                item.highlight ? styles.cardHighlight : '',
              ]
                .filter(Boolean)
                .join(' ')}
              style={
                districtId === 'inspiration'
                  ? { transform: `rotate(${itemTilt(item.id)}deg)` }
                  : districtId === 'exile'
                    ? { transform: `rotate(${itemTilt(item.id) * 0.5}deg) translateY(3px)` }
                    : undefined
              }
              onClick={(e) => {
                e.stopPropagation()
                onItemClick(item)
              }}
              onContextMenu={(e) => {
                if (!onItemDelete) return
                e.preventDefault()
                e.stopPropagation()
                setMenu({ x: e.clientX, y: e.clientY, item })
              }}
            >
              <span className={styles.cardTitle}>
                {item.kind === 'project' ? '📁 ' : ''}
                {item.title}
              </span>
              {item.meta ? <span className={styles.cardMeta}>{item.meta}</span> : null}
            </button>
          </li>
        ))}
        {!expanded && items.length > limit ? (
          <li className={styles.moreHint}>还有 {items.length - limit} 项…</li>
        ) : null}
      </ul>
      {menu && onItemDelete ? (
        <FileContextMenu
          x={menu.x}
          y={menu.y}
          label={menu.item.kind === 'project' ? '移到回收站（整个事项文件夹）' : '移到回收站'}
          onDelete={() => onItemDelete(menu.item)}
          onClose={closeMenu}
        />
      ) : null}
    </>
  )
}
