# 记忆宫殿 · 可复用信号盘点（wire-signals）

版本：与当前代码对齐 | 日期：2026-05-17

本文列出场景合成（[compose-rules.md](compose-rules.md)）可直接消费的**已有或近线数据**，标明来源、字段、用于哪一步、以及当前 UI 是否已使用。

---

## 1. 信号总表

| 信号 | 存储/模块 | 构图步骤 | 现状（画面） | 优先级 |
|------|-----------|----------|--------------|--------|
| 分区 `district_id` 占比 | SQLite `buildings` | 1 | 仅矩形填色 | P0 |
| 引用边 `edges` | SQLite | 2 | 有连线，未分 golden | P0 |
| `starlight` / `initial_heat` | SQLite | 3 | 未映射发光 | P0 |
| `material_id` | SQLite + `dispatch.rs` | 3 | 未用 | P0 |
| `building_level` | SQLite + `dispatch.rs` | 1 加权、3 体量 | 未用 | P0 |
| `Persona` | `localStorage` | 4 | 部分 CSS 变量 | P1 |
| `SeasonSkin` | `seasonalCity.ts` | 4 | 天幕 `fogColor` | P1 |
| `indexed_assets` | SQLite + `photo_index.rs` | 1 近景、3 路标 | 仅统计文案 | P1 |
| `pos_x` / `pos_z` | SQLite | 2–3 初值 | 2D 布局用 | P0 |
| `created_at` / `last_open_at` | SQLite | 3 沉积 | 未用 | P2 |
| `tags` / `snippet` / `title` | SQLite | 3 变体 | 列表用 | P2 |
| 搜索高亮 id 集 | 前端 state | 3 临时增亮 | 部分 | P2 |

---

## 2. district 占比（步骤 1）

### 来源

- **表**：`buildings.district_id`, `buildings.district_name`
- **分类规则**：`src-tauri/src/dispatch.rs` · `src/lib/ruleClassifier.ts`
- **展示名**：`DISTRICT_DISPLAY`

### 字段

| 字段 | 类型 | 说明 |
|------|------|------|
| `district_id` | string | `residential` \| `office` \| `library` \| `artgallery` \| `datariver` \| `observatory` |
| `district_name` | string | 中文区名，与 id 冗余存储便于导出 |

### 派生信号

```text
share[d] = count(buildings where district_id = d) / total
// 或 bytes 加权（需 size 字段；当前可用 building_level 代理）
primaryBiome = argmax(share)
```

### 前端获取

- `list_buildings` → `BuildingDto.districtId`（`tauriCity.ts`）

### 锚点与槽位

| API | 路径 | 用途 |
|-----|------|------|
| `district_anchor(id)` | `dispatch.rs` | 区中心世界坐标 |
| `slot_offset(slot)` | `dispatch.rs` | 区内网格偏移 |
| 入库写入 | `ingest.rs` / `commands.rs` | `pos_x`, `pos_z` |

### 旧 id 兼容

| 存档 id | 映射到 |
|---------|--------|
| `tower` | `office` |
| `gallery` | `artgallery` |
| `river` | `datariver` |
| `outpost` | `observatory` |

`CityBoard2D` 的 `DISTRICT_FACE` 已包含新旧 id 色值。

---

## 3. edges（步骤 2）

### 来源

- **表**：`edges`
- **写入**：`add_citation_edge(from_id, to_id)` → `edge_type='citation'`, `is_golden=1`

### 字段

| DB 列 | DTO (`EdgeDto`) | 说明 |
|-------|-----------------|------|
| `id` | `id` | |
| `from_building` | `fromBuilding` | |
| `to_building` | `toBuilding` | |
| `edge_type` | `edgeType` | 当前引用为 citation |
| `is_golden` | `isGolden` | 1 → 光桥 |
| `created_at` | （列表未暴露） | 可扩展 DTO |

### 副作用

- 添加 golden 引用 → 被引用建筑 `starlight += 1`

### 前端获取

- `list_edges()` → `KnowledgeCityApp` state → `CityBoard2D` `edges` prop

### 派生

- 拓扑：`star` / `chain` / `mesh` / `none`
- `goldenSegments` vs `weakSegments`（见 [scene-grammar.md](scene-grammar.md) §4）

---

## 4. starlight 与 initial_heat（步骤 3）

### 来源

- **表**：`buildings.starlight`, `buildings.initial_heat`
- **事件**：`star_events`（增量日志）
- **维护**：`maintenance::decay_starlight`（周期衰减）

### 字段

| 字段 | DTO | 典型值 |
|------|-----|--------|
| `starlight` | `starlight` | 引用累积，默认 0 |
| `initial_heat` | `initialHeat` | 新导入约 0.7–0.9 |

### 派生

```text
glow = normalize(starlight * w1 + initial_heat * w2)  // 产品可调权重
```

### 前端获取

- `BuildingDto` via `list_buildings`

---

## 5. material_id（步骤 3）

### 来源

- 入库时 `dispatch::classify_file` 第三返回值写入 `buildings.material_id`

### 枚举（当前实现）

| `material_id` | 条件 |
|---------------|------|
| `warm_home` | residential |
| `metal_glass` | office |
| `stone_library` | library |
| `flow_wave` | datariver |
| `steel_watch` | observatory |
| `canvas_wall` | artgallery，非音频 ext |
| `music_staff` | artgallery + 音频 ext |

### DTO

- `BuildingDto.materialId`

### 画面映射

见 [scene-grammar.md](scene-grammar.md) §3 地标词典。

---

## 6. building_level（步骤 1 可选加权、步骤 3 体量）

### 来源

- `dispatch::building_level(file_size_bytes)` → 入库 `buildings.building_level`（1–5）
- 前端镜像：`ruleClassifier.buildingLevel`

### 阈值

| level | 文件大小 |
|-------|----------|
| 1 | < 10 KB |
| 2 | < 100 KB |
| 3 | < 1 MB |
| 4 | < 10 MB |
| 5 | ≥ 10 MB |

### DTO

- `BuildingDto.buildingLevel`

---

## 7. Persona（步骤 4）

### 来源

- **存储（桌面）**：`{cityRoot}/.city/zhulong/persona.json` + `USER.md`；浏览器回退 `localStorage` key `kc-persona-v1`
- **模块**：`src/lib/personaStorage.ts`、`src-tauri/src/zhulong_memory.rs`
- **类型**：`src/lib/types.ts` → `Persona`

### 字段

| 字段 | 取值 | 风景画作用 |
|------|------|------------|
| `nickname` | string | 题跋/称呼 |
| `paletteId` | aurora \| ember \| bamboo \| noir \| mist | 色温、雾、高光 |
| `radius` | sharp \| soft \| pill | 形状硬软 |
| `density` | airy \| cozy | 间距、留白 |
| `motion` | full \| reduced | 动效开关 |
| `dragonVoice` | warm \| crisp \| poetic | 文案语气（可选） |

### 相关实现

- `applyPaletteToRoot(paletteId)` — `palette.ts`
- `KnowledgeCityApp`：`data-density`, `data-radius`, `data-motion` on root

### 注意

- 桌面壳下 Persona 与 `USER.md` 随 KnowledgeCity 存档迁移；纯浏览器模式不保证跨会话。

---

## 7b. ZhulongProfile / zhulong_messages（烛龙成长与记忆）

| 信号 | 来源 | 用途 |
|------|------|------|
| `zhulong_profile.xp` / `stage` | SQLite | HUD 成长条、阶段名（幼烛/灵烛/明烛/烛照） |
| `USER.md` 条目 | `.city/zhulong/` | 本地烛龙 / DeepSeek system 偏好块 |
| `CITY.md` 条目 | 同上 | 常搜、主地貌（维护任务写入） |
| `zhulong_messages` + FTS | SQLite | 「上次说过」类检索 |

---

## 8. seasonalCity（步骤 4）

### 来源

- **模块**：`src/lib/seasonalCity.ts`
- **API**：`getSeasonSkin(): SeasonSkin`

### 字段

| 字段 | 说明 |
|------|------|
| `label` | 如「周一 · 江南园林晨光」 |
| `zhulongIntro` | 烛龙导语 |
| `fogColor` | hex，雾与天幕 |

### 前端使用

- `KnowledgeCityApp`：`skin = getSeasonSkin()` → `CityBoard2D` `fogColorHex` / 天幕渐变
- 与 `persona.paletteId` 组合（如 noir 时 sky 偏暗）

---

## 9. indexed_assets（步骤 1 近景、步骤 3 路标）

### 来源

- **表**：`indexed_assets`（`db.rs` migrate）
- **写入**：`photo_index::upsert_indexed_file`, `scan_directory_recursive`
- **监控**：`watch_roots` + FSEvents（见 `photo_index.rs`）

### 表字段

| 列 | 说明 |
|----|------|
| `path` | 主键，盘外绝对路径 |
| `filename` | |
| `ext` | 小写扩展名 |
| `size_bytes` | |
| `modified_at` | unix 秒 |
| `idx_kind` | 默认 `image` |
| `scanned_at` | |
| `extra_json` | 预留 |

### IPC / DTO

| API | 返回 |
|-----|------|
| `get_index_stats` | `IndexStatsDto { indexedPhotoCount, watchRootCount }` |
| `scan_indexed_directory` | 新增条数 |
| `add_watch_root` / `list_watch_roots` | 监控根 |

### 与 buildings 关系

- 照片**不复制**进 `buildings/`，仅登记路径
- 合成层：`indexedPhotoCount` → `photoPathDensity`（住宅区路标灯）
- 分类器对盘外照片**不跑** `classify_file`（注释见 `photo_index.rs`）

---

## 10. 其他可用建筑字段（步骤 3 辅助）

| 字段 | DTO | 用途 |
|------|-----|------|
| `id` | `id` | 边端点、点击 |
| `title` | `title` | 变体关键词 |
| `snippet` | `snippet` | 与文件名一起复现关键词规则 |
| `tags` | `tags` | JSON 数组，未来标签地貌 |
| `created_at` | `createdAt` | 沉积 |
| `last_open_at` | （未暴露 DTO） | 可扩展 |
| `pos_x`, `pos_z` | `posX`, `posZ` | 布局初值 |

---

## 11. 数据流示意

```mermaid
flowchart TB
  subgraph sqlite [SQLite main.db]
    B[buildings]
    E[edges]
    IA[indexed_assets]
  end
  subgraph rust [Tauri]
    D[dispatch classify]
    PI[photo_index]
    CMD[commands list_*]
  end
  subgraph fe [前端]
    APP[KnowledgeCityApp]
    P[Persona localStorage]
    S[seasonalCity]
    COMPOSE[sceneCompose 待实现]
    BOARD[CityBoard2D]
  end
  D --> B
  PI --> IA
  B --> CMD
  E --> CMD
  CMD --> APP
  IA --> CMD
  APP --> COMPOSE
  P --> COMPOSE
  S --> COMPOSE
  COMPOSE --> BOARD
```

---

## 12. 缺口与扩展建议（非本迭代实现）

| 缺口 | 影响 | 建议 |
|------|------|------|
| `last_open_at` 未进 DTO | 无法按打开频率发光 | 扩展 `BuildingDto` |
| 边 `created_at` 未进 DTO | 新光桥高亮 | 扩展 `EdgeDto` |
| 无聚合 API `district_shares` | 前端每次全量算 | 可选 `get_city_composition_stats` |
| 浏览器无 SQLite | 信号不全 | 桌面壳为完整信号源；见烛龙面板提示 |
| 纯浏览器模式无 SQLite | 信号不全 | 桌面壳为完整信号源 |

---

## 13. 文档索引

| 文档 | 内容 |
|------|------|
| [scene-grammar.md](scene-grammar.md) | 六地貌、地标词典、连接法则 |
| [compose-rules.md](compose-rules.md) | 四步输入输出 |
| [diff-examples.md](diff-examples.md) | Persona 验收描述 |
