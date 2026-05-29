import type { ReactNode } from 'react'
import styles from './ZhulongFloat.module.css'

export interface ZhulongFloatProps {
  open: boolean
  onToggle: () => void
  title: string
  badge?: string
  busy?: boolean
  isTauri?: boolean
  stageProgress?: number
  children?: ReactNode
  footer?: ReactNode
}

/** 烛龙头像浮窗：默认收起，点击展开对话 */
export function ZhulongFloat({
  open,
  onToggle,
  title,
  badge,
  busy = false,
  isTauri = true,
  stageProgress,
  children,
  footer,
}: ZhulongFloatProps) {
  return (
    <div className={[styles.wrap, open ? styles.wrapOpen : ''].filter(Boolean).join(' ')}>
      {open ? (
        <div className={styles.panel} role="dialog" aria-label="小烛龙对话">
          <header className={styles.panelHeader}>
            <img
              className={styles.headerAvatar}
              src="/zhulong-logo.png"
              alt=""
              width={32}
              height={32}
            />
            <div className={styles.headerText}>
              <span className={styles.headerTitle}>{title}</span>
              {badge != null ? <span className={styles.headerBadge}>{badge}</span> : null}
            </div>
            <button
              type="button"
              className={styles.closeBtn}
              aria-label="收起烛龙"
              onClick={onToggle}
            >
              ×
            </button>
          </header>
          {stageProgress != null && isTauri ? (
            <div className={styles.growthBar} aria-hidden>
              <div
                className={styles.growthFill}
                style={{ width: `${Math.round(stageProgress * 100)}%` }}
              />
            </div>
          ) : null}
          {!isTauri ? (
            <p className={styles.hint}>完整记忆与成长需在桌面版中使用。</p>
          ) : null}
          <div className={styles.body}>{children}</div>
          {footer ? <footer className={styles.footer}>{footer}</footer> : null}
        </div>
      ) : null}

      <button
        type="button"
        className={[styles.fab, open ? styles.fabActive : '', busy ? styles.fabBusy : '']
          .filter(Boolean)
          .join(' ')}
        aria-label={open ? '收起小烛龙' : '打开小烛龙'}
        aria-expanded={open}
        onClick={onToggle}
      >
        <img className={styles.fabImg} src="/zhulong-logo.png" alt="小烛龙" width={48} height={48} />
        {!open && badge != null ? <span className={styles.fabDot}>{badge}</span> : null}
      </button>
    </div>
  )
}

export function ZhulongChatBubbles({
  messages,
}: {
  messages: Array<{ id: string; role: 'user' | 'zhulong'; text: string }>
}) {
  return (
    <div className={styles.chat}>
      {messages.map((m) => (
        <div
          key={m.id}
          className={m.role === 'user' ? styles.bubbleUser : styles.bubbleDragon}
        >
          <span className={styles.bubbleRole}>{m.role === 'user' ? 'YOU' : '烛龙'}</span>
          <div style={{ whiteSpace: 'pre-wrap' }}>{m.text}</div>
        </div>
      ))}
    </div>
  )
}

export function ZhulongChatInput({
  draft,
  onDraftChange,
  onSend,
  onQuickHelp,
  busy,
}: {
  draft: string
  onDraftChange: (v: string) => void
  onSend: () => void
  onQuickHelp?: () => void
  busy?: boolean
}) {
  return (
    <div className={styles.dragonRow}>
      {onQuickHelp ? (
        <div className={styles.btnRow}>
          <button type="button" className={styles.btn} disabled={busy} onClick={onQuickHelp}>
            新手怎么用？
          </button>
        </div>
      ) : null}
      <textarea
        className={styles.textarea}
        rows={2}
        value={draft}
        placeholder="和小烛龙说点什么…"
        onChange={(e) => onDraftChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            onSend()
          }
        }}
      />
      <button type="button" className={styles.btnPrimary} onClick={onSend} disabled={busy}>
        发送
      </button>
    </div>
  )
}
