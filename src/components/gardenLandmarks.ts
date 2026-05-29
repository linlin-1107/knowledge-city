import type { FourDistrictId } from '../lib/fourDistricts'

/** 与插画 viewBox 1000×700 对齐的交互轮廓（仅热区+描边，不绘制画面） */
export interface LandmarkShape {
  id: FourDistrictId
  /** 点击热区 */
  hit: string
  /** 悬停发光描边 */
  glow: string
  /** 数量角标锚点 */
  badgeX: number
  badgeY: number
}

export const GARDEN_LANDMARKS: LandmarkShape[] = [
  {
    id: 'working',
    hit: 'M 72 395 C 95 285 175 245 255 255 C 315 262 355 295 368 365 L 105 385 L 88 285 L 198 215 L 312 285 L 292 365 L 125 365 L 125 278 L 198 255 L 278 278 L 278 365 Z',
    glow: 'M 88 285 L 198 215 L 312 285 L 292 365 L 125 365 L 125 278 L 198 255 L 278 278 L 278 365 L 105 385 L 72 395 C 88 320 140 248 248 252 C 320 258 360 310 368 365',
    badgeX: 195,
    badgeY: 235,
  },
  {
    id: 'inspiration',
    hit: 'M 585 325 C 598 235 645 198 692 198 C 745 198 795 238 808 318 C 795 345 745 358 692 358 C 640 358 592 345 585 325 Z M 625 275 C 655 232 728 232 758 275 L 758 305 C 728 328 655 328 625 305 Z',
    glow: 'M 585 325 C 598 235 645 198 692 198 C 745 198 795 238 808 318 C 795 345 745 358 692 358 C 640 358 592 345 585 325 Z M 625 275 C 655 232 728 232 758 275 L 758 305 C 728 328 655 328 625 305 Z',
    badgeX: 692,
    badgeY: 188,
  },
  {
    id: 'exile',
    hit: 'M 55 575 C 42 530 52 468 125 448 C 205 428 295 448 325 505 C 345 548 315 585 205 592 C 95 598 62 585 55 575 Z',
    glow: 'M 55 575 C 42 530 52 468 125 448 C 205 428 295 448 325 505 C 345 548 315 585 205 592 C 95 598 62 585 55 575 Z',
    badgeX: 175,
    badgeY: 520,
  },
  {
    id: 'maintenance',
    hit: 'M 592 532 C 592 428 648 382 702 382 C 756 382 812 428 812 532 Z M 742 328 L 818 322 L 802 395 L 748 402 Z',
    glow: 'M 592 532 C 592 428 648 382 702 382 C 756 382 812 428 812 532 Z M 742 328 L 818 322 L 802 395 L 748 402 Z',
    badgeX: 702,
    badgeY: 548,
  },
]

export const GARDEN_LABEL: Record<FourDistrictId, string> = {
  working: '项目',
  inspiration: '灵感',
  maintenance: '养护',
  exile: '放逐',
}
