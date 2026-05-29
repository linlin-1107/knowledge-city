import { useEffect, useRef } from 'react'

import styles from './FileContextMenu.module.css'

interface FileContextMenuProps {
  x: number
  y: number
  label: string
  onDelete: () => void
  onClose: () => void
}

/** 文件卡片右键菜单 */
export function FileContextMenu({ x, y, label, onDelete, onClose }: FileContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onClose, true)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onClose, true)
    }
  }, [onClose])

  return (
    <div
      ref={ref}
      className={styles.menu}
      style={{ left: x, top: y }}
      role="menu"
    >
      <button
        type="button"
        className={styles.menuItemDanger}
        role="menuitem"
        onClick={() => {
          onDelete()
          onClose()
        }}
      >
        {label}
      </button>
    </div>
  )
}
