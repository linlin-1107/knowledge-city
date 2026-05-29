import type { ReactNode } from 'react'
import styles from './HudPanel.module.css'

export type HudPanelSize = 'sm' | 'md' | 'lg'

const SIZE_LABEL: Record<HudPanelSize, string> = {
  sm: '小',
  md: '中',
  lg: '大',
}

const NEXT_SIZE: Record<HudPanelSize, HudPanelSize> = {
  sm: 'md',
  md: 'lg',
  lg: 'sm',
}

export interface HudPanelProps {
  title: string
  badge?: string | number
  collapsed: boolean
  onToggleCollapsed: () => void
  size?: HudPanelSize
  onCycleSize?: () => void
  /** 占满侧栏剩余高度（用于小烛龙） */
  grow?: boolean
  children?: ReactNode
}

export function HudPanel({
  title,
  badge,
  collapsed,
  onToggleCollapsed,
  size = 'md',
  onCycleSize,
  grow = false,
  children,
}: HudPanelProps) {
  const bodyClass = [
    styles.body,
    !grow && size === 'sm' ? styles.bodySm : '',
    !grow && size === 'md' ? styles.bodyMd : '',
    !grow && size === 'lg' ? styles.bodyLg : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <section
      className={[
        styles.panel,
        grow && !collapsed ? styles.panelGrow : '',
        collapsed ? styles.panelCollapsed : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <button type="button" className={styles.header} onClick={onToggleCollapsed}>
        <span className={styles.toggleIcon}>{collapsed ? '▷' : '▾'}</span>
        <span className={styles.title}>{title}</span>
        {badge != null ? <span className={styles.badge}>{badge}</span> : null}
        {!collapsed && onCycleSize ? (
          <span
            role="button"
            tabIndex={0}
            className={styles.sizeBtn}
            title="切换面板大小"
            onClick={(e) => {
              e.stopPropagation()
              onCycleSize()
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                e.stopPropagation()
                onCycleSize()
              }
            }}
          >
            {SIZE_LABEL[size]}
          </span>
        ) : null}
      </button>
      {!collapsed && children != null ? (
        <div className={bodyClass}>{children}</div>
      ) : null}
    </section>
  )
}

export { NEXT_SIZE }
