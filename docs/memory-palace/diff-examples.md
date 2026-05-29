# 记忆宫殿 · Persona 验收样例（预期画面描述）

版本：验收标准 | 日期：2026-05-17

以下 5 个虚构用户用于**人工/自动化验收**：同一套世界语法下，因**资料构成、引用拓扑、偏好**不同，生成的 `ScenePainting` 描述应明显可区分。实现时可将「必检项」勾选对勾表。

规格依据：[世界语法](scene-grammar.md) · [构图四步](compose-rules.md) · [信号清单](wire-signals.md)

---

## 验收总则

| # | 规则 | 说明 |
|---|------|------|
| A | 非随机换皮 | 相同输入快照 → 相同构图描述（允许 LOD 细节差异） |
| B | 资料优先 | 改库内分区占比或边拓扑，画面主次变化 **先于** 仅改 `paletteId` |
| C | 偏好次优先 | 同库、同边，改 Persona → 气质变、地貌主次不变 |
| D | 路径可见 | 存在 `is_golden` 边时，验收文案中必须出现「光桥」或等价主路径 |
| E | 照片索引 | `indexedPhotoCount` 显著大于 `buildings` 数时，近景路标层必须被提及 |

---

## 样例 1：小白换机（照片党）

| 维度 | 设定 |
|------|------|
| **人物** | 刚换电脑，外接盘约 2 万张 `.jpg`/`.heic`，几乎无 PDF/代码入库 |
| **buildings** | 0～少量（仅随手拖入的说明 txt） |
| **indexed_assets** | `indexedPhotoCount` ≈ 20_000，`watchRootCount` ≥ 1 |
| **edges** | 无 |
| **Persona** | 默认：`paletteId=aurora`, `density=airy`, `motion=full` |
| **SeasonSkin** | 任意（如周日静湖暮色） |

### 预期画面（必达描述）

- **主地貌**：`residential` 或「生活近景层」主导；`library` / `office` 天际几乎空白。
- **构图**：天阔、河（`datariver`）细弱或仅远景一丝；画面上方留白大（`skyReserve` 高）。
- **地标**：入库建筑极少时，画面主体为近景 **密布路标灯/石灯**（来自 `indexed_assets`，非建筑矩形）。
- **骨架**：`skeletonKind = none`，无放射光桥。
- **气质**：极光晨雾、疏朗间距；整体像 **「生活相册宫殿」**。

### 必检项

- [ ] 近景灯点密度与 `indexedPhotoCount` 正相关
- [ ] 远景区无图书馆台地、无工作塔群
- [ ] 无金色光桥

---

## 样例 2：研究生（论文党）

| 维度 | 设定 |
|------|------|
| **人物** | 大量 `.pdf` + `.md` 笔记，引用链 A→B→C→D 为主 |
| **buildings** | ≥ 80 条，`library` 占比 > 55%，少量 `office` |
| **edges** | 链状 golden 边 ≥ 3，连接同一笔记链 |
| **Persona** | `bamboo`, `density=cozy`, `motion=reduced` |
| **indexed_assets** | 低（< 100） |

### 预期画面（必达描述）

- **主地貌**：`library` 台地居中，书卷丘陵与廊柱为视觉中心。
- **构图**：结构感强、天空留白少；次要 `office` 棱柱贴天际线一侧。
- **骨架**：`skeletonKind = chain`，**沿河岸或台地边缘一串亭榭**，段间为 **光桥**。
- **地标**：`stone_library` 为主；链中心节点 `building_level` 较高、`starlight` 偏高 → 更亮。
- **气质**：青绿晨雾（bamboo + 季节偏冷），廊柱略密（cozy）；静帧无强动效 → **「论文走廊宫殿」**。

### 必检项

- [ ] 主区为 library，非 artgallery
- [ ] 可见连续光桥 ≥ 2
- [ ] cozy 下地标间距小于 airy 对照组（同库仅改 density）

---

## 样例 3：设计师（灵感画廊）

| 维度 | 设定 |
|------|------|
| **人物** | 大量 `.png`/`.psd`/`.svg`，少量 `.url` 收藏 |
| **buildings** | `artgallery` > 45%，`observatory` 10–20%，其余稀疏 |
| **edges** | 星状：一个核心 moodboard 连 5+ 资源，`is_golden=1` |
| **Persona** | `aurora`, `density=airy`, `motion=full` |
| **indexed_assets** | 中等 |

### 预期画面（必达描述）

- **主地貌**：`artgallery` 占画面半边，竖向 **画框墙 / canvas_wall**；`music_staff` 仅在有音频时出现。
- **远景**：`observatory` 高台与星轨带。
- **骨架**：`skeletonKind = star`，中心画框最高亮，**放射状光桥**。
- **气质**：霓虹雾、高光动效（motion=full）→ **「灵感画廊宫殿」**。

### 必检项

- [ ] 侧向展廊色块明显，非图书馆台地
- [ ] 星状光桥从单一 hub 放射
- [ ] observatory 出现在画面上方远景

---

## 样例 4：数据分析师（河流主导）

| 维度 | 设定 |
|------|------|
| **人物** | `.csv` `.json` 报表为主，KPI 关键词多 |
| **buildings** | `datariver` > 50%，`office` 次之 |
| **edges** | 弱连接为主，`is_golden` 少 |
| **Persona** | `noir`, `density=cozy` |
| **indexed_assets** | 低 |

### 预期画面（必达描述）

- **主地貌**：**曲流贯穿全图**，`flow_wave` 水碑与刻度浅滩沿河分布。
- **构图**：其他区地标 **沿河岸排布**，非均匀网格。
- **骨架**：`mesh` 或 `none`，淡线多于光桥。
- **气质**：深墨夜、紧凑（noir + cozy）→ **「数据河谷宫殿」**。

### 必检项

- [ ] 河流为视觉主轴（horizonShape = river_valley）
- [ ] 关键词变体含刻度浅滩意象（数据集/KPI）
- [ ] 金色光桥不是主视觉（≤ 1 条或很弱）

---

## 样例 5：对照组（同库、不同偏好）

| 维度 | 设定 |
|------|------|
| **人物** | 小王与小李各 50 个 PDF，分区均为 `library` 主导 |
| **buildings** | 相同快照（复制库或固定 seed） |
| **edges** | 相同 |
| **小王 Persona** | `bamboo`, `density=airy` |
| **小李 Persona** | `noir`, `density=cozy` |
| **indexed_assets** | 均为 0 |

### 预期画面（必达描述）

| 检查项 | 小王 | 小李 |
|--------|------|------|
| 主地貌 | library 台地居中 | library 台地居中（**同**） |
| 骨架 | 同边集 → 同 `spinePath` | 同 |
| 色温 | 青绿晨雾 | 深墨夜 |
| 疏密 | 台地稀疏、留白多 | 廊柱密集、留白少 |
| 一句话 | 竹林疏朗论文台地 | 墨夜紧凑论文台地 |

### 必检项

- [ ] `primaryBiome` 两人一致
- [ ] `atmosphere.paletteId` / `spacingMul` 不同
- [ ] 地标 `districtId` 分布 histogram 一致

---

## 自动化验收建议（可选）

| 断言 | 输入 | 期望 |
|------|------|------|
| `primaryBiome` | 样例 1 快照 | `residential` 或 photo-layer 标志 |
| `skeletonKind` | 样例 2 快照 | `chain` |
| `hubCount` | 样例 3 快照 | ≥ 1 且 golden 边 ≥ 3 |
| `horizonShape` | 样例 4 快照 | `river_valley` |
| `spacingMul` | 样例 5 小王 vs 小李 | 小王 > 小李 |

---

## 与计划原文的对照

| 计划人物 | 本文档 |
|----------|--------|
| 小白换机 | 样例 1 |
| 研究生 | 样例 2 |
| 设计师 | 样例 3 |
| （补充）数据分析师 | 样例 4 |
| 同库不同偏好 | 样例 5 |
