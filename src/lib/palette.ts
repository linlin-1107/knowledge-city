import type { Persona } from './types'

/** 根据调色盘注入 :root CSS 变量，实现千人千面基底 */
export function applyPaletteToRoot(paletteId: Persona['paletteId']) {
  const root = document.documentElement
  const palettes: Record<
    Persona['paletteId'],
    Record<string, string>
  > = {
    aurora: {
      '--kc-bg0': '#060a14',
      '--kc-bg1': '#0c1628',
      '--kc-panel': 'rgba(18, 36, 62, 0.72)',
      '--kc-border': 'rgba(120, 200, 255, 0.22)',
      '--kc-text': '#e8f2ff',
      '--kc-muted': 'rgba(200, 224, 255, 0.55)',
      '--kc-accent': '#6ee7ff',
      '--kc-accent2': '#a78bfa',
      '--kc-dragon': '#fbbf24',
      '--kc-glow': 'rgba(110, 231, 255, 0.12)',
    },
    ember: {
      '--kc-bg0': '#120807',
      '--kc-bg1': '#1f100c',
      '--kc-panel': 'rgba(48, 22, 18, 0.75)',
      '--kc-border': 'rgba(251, 146, 60, 0.28)',
      '--kc-text': '#fff3eb',
      '--kc-muted': 'rgba(255, 220, 200, 0.55)',
      '--kc-accent': '#fb923c',
      '--kc-accent2': '#f472b6',
      '--kc-dragon': '#fcd34d',
      '--kc-glow': 'rgba(251, 146, 60, 0.14)',
    },
    bamboo: {
      '--kc-bg0': '#071210',
      '--kc-bg1': '#0e1c18',
      '--kc-panel': 'rgba(16, 42, 34, 0.74)',
      '--kc-border': 'rgba(134, 239, 172, 0.22)',
      '--kc-text': '#ecfdf5',
      '--kc-muted': 'rgba(200, 240, 215, 0.52)',
      '--kc-accent': '#6ee7b7',
      '--kc-accent2': '#a3e635',
      '--kc-dragon': '#fde047',
      '--kc-glow': 'rgba(110, 231, 183, 0.12)',
    },
    noir: {
      '--kc-bg0': '#050508',
      '--kc-bg1': '#0a0a10',
      '--kc-panel': 'rgba(22, 22, 30, 0.82)',
      '--kc-border': 'rgba(148, 163, 184, 0.18)',
      '--kc-text': '#f1f5f9',
      '--kc-muted': 'rgba(203, 213, 225, 0.48)',
      '--kc-accent': '#94a3b8',
      '--kc-accent2': '#38bdf8',
      '--kc-dragon': '#e2e8f0',
      '--kc-glow': 'rgba(148, 163, 184, 0.1)',
    },
    mist: {
      '--kc-bg0': '#0b0f12',
      '--kc-bg1': '#121920',
      '--kc-panel': 'rgba(30, 40, 52, 0.72)',
      '--kc-border': 'rgba(186, 230, 253, 0.16)',
      '--kc-text': '#f0f9ff',
      '--kc-muted': 'rgba(191, 219, 254, 0.5)',
      '--kc-accent': '#7dd3fc',
      '--kc-accent2': '#c4b5fd',
      '--kc-dragon': '#fef08a',
      '--kc-glow': 'rgba(125, 211, 252, 0.1)',
    },
  }
  const vars = palettes[paletteId]
  Object.entries(vars).forEach(([k, v]) => root.style.setProperty(k, v))
}
