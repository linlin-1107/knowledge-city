# 记忆宫殿 · 构图四步（主地貌 → 引用骨架 → 地标落位 → 偏好罩层）

版本：产品逻辑规格 | 日期：2026-05-17

将「个人风景画」生成拆为四步，缩略图与全屏插画**共用同一管线**，仅细节层级（LOD）不同。不推翻 `dispatch` 入库流程；在已有 `buildings` / `edges` / 索引之上增加**场景合成规则**。

前置阅读：[世界语法](scene-grammar.md) · 信号来源：[wire-signals.md](wire-signals.md) · 验收：[diff-examples.md](diff-examples.md)

---

## 总览

```mermaid
flowchart LR
  S1[步骤1 定主地貌] --> S2[步骤2 铺引用骨架]
  S2 --> S3[步骤3 填地标]
  S3 --> S4[步骤4 偏好罩层]
  S4 --> OUT[ScenePainting]
```

| 步骤 | 回答的问题 | 差异化权重 |
|------|------------|------------|
| 1 定主地貌 | 画面中心与地平线形状 | 资料构成（区占比） |
| 2 铺引用骨架 | 可走路径与构图轴线 | 资料拓扑（edges） |
| 3 填地标 | 每个记忆落在哪里、长多高、多亮 | 单文件体量 + 时间沉积 |
| 4 偏好罩层 | 谁在看、什么情绪 | 偏好签名（同资料可不同气质） |

---

## 步骤 1：定主地貌

### 目的

根据库内 **`district_id` 占比** 决定画面 1～2 个主地貌，设定构图重心、天空留白比例、河流/天际线是否贯穿。

### 输入

| 字段 / 信号 | 来源 | 说明 |
|-------------|------|------|
| `buildings[].districtId` | SQLite `buildings` | 每条入库文件的分区 |
| `buildings[].buildingLevel` | 同上 | 可选：按体量加权占比 |
| 文件字节（可选） | 导入 meta / 未来 `size` 字段 | `count` 或 `bytes` 两种加权模式 |
| `indexed_assets` 计数 | `get_index_stats` → `indexedPhotoCount` | 盘外照片倾向强化 **住宅区近景路标层**，不参与 district 占比时可单独加「生活层」权重 |
| `district_anchor` | `dispatch::district_anchor` | 各地貌默认区域中心 |

### 计算（逻辑）

1. 统计六区占比 `share[d]`（默认按建筑条数；可选按 `building_level` 或文件大小代理加权）。
2. 取 `share` 最高的 1～2 个 `district_id` 为 `primaryBiome` / `secondaryBiome`。
3. 映射到**构图模板**（非随机）：

| 主地貌 | 构图重心 / 地平线 |
|--------|------------------|
| `library` | 画中偏下台地、书卷丘陵；天空留白少、结构感强 |
| `artgallery` | 侧向展廊、竖画框；色块多、活泼 |
| `residential` 或 高 `indexedPhotoCount` | 近景小径密、灯点多；远景区偏空 |
| `datariver` | 曲流贯穿全图，他区地标沿河岸排布 |
| `office` | 天际线棱柱群，偏城市缩略图 |
| `observatory` | 远景高台、画面上方星轨带 |

### 输出 `BiomeLayout`

| 字段 | 类型 | 说明 |
|------|------|------|
| `primaryBiome` | `KnowledgeDistrict` | 主地貌 id |
| `secondaryBiome` | `KnowledgeDistrict \| null` | 次地貌 |
| `shares` | `Record<districtId, number>` | 0–1 占比 |
| `horizonShape` | enum | `plateau` \| `skyline` \| `river_valley` \| `gallery_slope` \| `stargazer_ridge` |
| `centerNorm` | `{ x: number, y: number }` | 0–1 画布重心（归一化） |
| `skyReserve` | number | 0–1，上方留白比例 |
| `photoPathDensity` | number | 由 `indexedPhotoCount` 推导的近景路标密度 |

---

## 步骤 2：铺引用骨架

### 目的

用 `edges` 生成**主路径**（河、山脊、光桥），后续地标沿骨架落位，避免纯网格感。

### 输入

| 字段 / 信号 | 来源 | 说明 |
|-------------|------|------|
| `edges[]` | `list_edges` | `fromBuilding`, `toBuilding`, `edgeType`, `isGolden` |
| `buildings[].id` + `posX/posZ` | SQLite | 当前落位（可作骨架初始点） |
| `BiomeLayout` | 步骤 1 输出 | 河流主地貌时骨架优先沿 `datariver` 锚点走向 |

### 计算（逻辑）

1. 建无向/有向图 `G`（节点 = building id，边权：`isGolden ? 2 : 1`）。
2. 检测连通分量；最大分量或 golden 边子图为主骨架。
3. 分类拓扑 → `skeletonKind`：
   - `star`：存在度数 ≥ 3 的中心或 golden  hub
   - `chain`：最长路径为主链
   - `mesh`：多环或均匀度
   - `none`：边数 = 0
4. 生成 2D 样条或折线 `spinePath[]`（归一化坐标），golden 边对应 `goldenSegments[]`。

### 输出 `RelationSkeleton`

| 字段 | 类型 | 说明 |
|------|------|------|
| `skeletonKind` | `star` \| `chain` \| `mesh` \| `none` | 拓扑类型 |
| `spinePath` | `{ x, y }[]` | 主路径折线/样条采样点 |
| `goldenSegments` | `{ fromId, toId, polyline }[]` | 光桥段 |
| `weakSegments` | 同上 | 淡线小径 |
| `hubBuildingIds` | `string[]` | 星状中心候选 |

---

## 步骤 3：填地标

### 目的

每个入库文件 → 地标原型 + 体量 + 发光；沿步骤 2 骨架与步骤 1 地貌调整最终坐标（可偏离入库网格，但保留可点击映射）。

### 输入

| 字段 / 信号 | 来源 | 说明 |
|-------------|------|------|
| `buildings[]` | `list_buildings` | 全表建筑字段 |
| `material_id` → 剪影 | [scene-grammar.md](scene-grammar.md) | `warm_home` … `steel_watch` |
| `building_level` | 1–5 | 高矮、占地 |
| `starlight`, `initial_heat` | SQLite | 发光强度 |
| `created_at`, `last_open_at` | SQLite | 沉积：早 → 略淡/略远；新 → 描边清晰 |
| `title`, `snippet`, `tags` | SQLite | 地标变体关键词 |
| `RelationSkeleton` | 步骤 2 | 沿骨架偏移落位 |
| `BiomeLayout` | 步骤 1 | 密疏与区带约束 |
| `indexed_assets`（可选） | 照片索引 | 近景路标层，不占用 building id |

### 计算（逻辑）

1. 对每个 building：查 `material_id` → `landmarkKind`；`building_level` → `heightScale`。
2. `glow = f(starlight, initial_heat, searchHighlight?)`  clamp 到产品区间。
3. `depth = g(created_at, now)` → 透明度与尺度微调。
4. 坐标：默认 `normalize(posX, posZ)`；若存在骨架，将节点投影到 `spinePath` 法向偏移（`density` 来自步骤 4 预览或默认）。
5. 照片路标：按 `photoPathDensity` 在 `residential` 近景区撒点，**不**与 building 一一对应。

### 输出 `SceneLandmarks`

| 字段 | 类型 | 说明 |
|------|------|------|
| `landmarks` | `LandmarkPlaced[]` | 见下表 |
| `pathMarkers` | `PathMarker[]` | 盘外照片路标（可选） |
| `bounds` | `{ minX, maxX, minY, maxY }` | 画布包围盒 |

**`LandmarkPlaced` 单条：**

| 字段 | 类型 | 说明 |
|------|------|------|
| `buildingId` | string | 与 DB 一致 |
| `districtId` | string | |
| `materialId` | string | |
| `landmarkKind` | string | 剪影枚举 |
| `x`, `y` | number | 画布坐标 |
| `heightScale` | number | 来自 `building_level` |
| `glow` | number | 0–1 |
| `alpha` | number | 沉积透明度 |
| `variantHints` | string[] | 关键词变体 |

---

## 步骤 4：偏好罩层

### 目的

同一 `BiomeLayout` + `RelationSkeleton` + `SceneLandmarks` 上，施加**气质滤镜**，不改变分区归属。

### 输入

| 字段 / 信号 | 来源 | 说明 |
|-------------|------|------|
| `Persona.paletteId` | `localStorage` `kc-persona-v1` | aurora / ember / bamboo / noir / mist → 色温、雾、高光 |
| `Persona.density` | 同上 | airy / cozy → 地标间距、河岸宽度、留白 |
| `Persona.radius` | 同上 | sharp / soft / pill → 形状硬软（UI 与地标圆角） |
| `Persona.motion` | 同上 | full / reduced → 动效（缩略图可静帧） |
| `Persona.nickname`, `dragonVoice` | 同上 | 题跋/角标文案（可选） |
| `SeasonSkin` | `getSeasonSkin()` | `label`, `zhulongIntro`, `fogColor` → 天幕与雾 |
| 步骤 1–3 合成结果 | 内存 | 待罩层场景 |

### 计算（逻辑）

1. `paletteId` → 全局 CSS 变量或画布 tint（可参考 `palette.ts`）。
2. `density` → 复调步骤 3 间距系数 `spacingMul`（airy > 1，cozy < 1）。
3. `SeasonSkin.fogColor` + 星期 → 天幕渐变（`CityBoard2D` 已部分使用 `fogColorHex`）。
4. `motion` → 星光粒子、微风开关（reduced 关闭）。

### 输出 `ScenePainting`（最终交付）

| 字段 | 类型 | 说明 |
|------|------|------|
| `biome` | `BiomeLayout` | 步骤 1 |
| `skeleton` | `RelationSkeleton` | 步骤 2 |
| `landmarks` | `SceneLandmarks` | 步骤 3 |
| `atmosphere` | `Atmosphere` | 步骤 4 汇总 |
| `title` | string | 如 `SeasonSkin.label` |
| `caption` | string | 可选题跋 |
| `lod` | `thumbnail` \| `fullscreen` | 分辨率档位 |

**`Atmosphere`：**

| 字段 | 类型 | 说明 |
|------|------|------|
| `paletteId` | Persona['paletteId'] | |
| `fogColor` | string | hex |
| `skyGradient` | string | CSS gradient |
| `spacingMul` | number | 疏朗/紧凑 |
| `motionEnabled` | boolean | |
| `tintMatrix` | optional | 实现可选：3×3 或预设 id |

---

## 管线依赖与缓存建议

| 阶段 | 可缓存键 | 失效条件 |
|------|----------|----------|
| 步骤 1 | `hash(buildings district histogram + indexStats)` | 导入/删除建筑、索引扫描完成 |
| 步骤 2 | `hash(edges + building positions)` | 增删边、建筑移动 |
| 步骤 3 | 步骤 1+2 + buildings 全字段 | 任一建筑 meta 变 |
| 步骤 4 | 步骤 3 + persona + weekday | Persona 或日期变 |

---

## 差异化优先序（实现排期）

1. 资料拓扑（步骤 2）> 主地貌占比（步骤 1）> 偏好（步骤 4）> 单文件装饰变体（步骤 3 关键词）

---

## 与代码的衔接点（建议）

| 步骤 | 建议落点 |
|------|----------|
| 1–3 | 新模块 `src/lib/sceneCompose.ts`（纯函数，可单测） |
| 4 | 复用 `palette.ts`、`seasonalCity.ts`、`personaStorage.ts` |
| 渲染 | 扩展 `CityBoard2D` 或并行 `CityPainting2D` 消费 `ScenePainting` |
