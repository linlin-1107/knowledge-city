/** 入职默认城市气质：按星期映射文案与雾颜色（和部占位） */

export interface SeasonSkin {
  label: string
  zhulongIntro: string
  fogColor: string
}

export function getSeasonSkin(): SeasonSkin {
  const d = new Date().getDay()
  const skins: SeasonSkin[] = [
    {
      label: '周一 · 江南园林晨光',
      zhulongIntro:
        '今早的城市带着水汽与青砖味道——适合把晦涩文档放进图书馆，把灵感放进艺术馆。',
      fogColor: '#b8d4e8',
    },
    {
      label: '周二 · 浅雾码头',
      zhulongIntro: '潮水声很轻，塔楼的玻璃反光拉长——代码与提案适合落在工作塔楼。',
      fogColor: '#c9d6e2',
    },
    {
      label: '周三 · 丘陵晨光',
      zhulongIntro: '丘陵上的住宅区安静，适合复习；河流区适合音视频资料。',
      fogColor: '#cde3d8',
    },
    {
      label: '周四 · 几何晴空',
      zhulongIntro: '边界哨塔的线条变得锋利——敏感资料记得落在哨塔影线里。',
      fogColor: '#d4dce8',
    },
    {
      label: '周五 · 市集霓虹',
      zhulongIntro: '周五的城市更有电流感，分享与演示文件可在艺术馆闪亮登场。',
      fogColor: '#e2cfe8',
    },
    {
      label: '周六 · 中东几何纹样',
      zhulongIntro: '周六启用几何纹样天穹——漫游回顾本周沉积的知识碎片。',
      fogColor: '#ead9c4',
    },
    {
      label: '周日 · 静湖暮色',
      zhulongIntro: '暮色沉降，住宅区灯火温柔——适合整理笔记与星光回响。',
      fogColor: '#cfd8f0',
    },
  ]
  return skins[d] ?? skins[0]
}
