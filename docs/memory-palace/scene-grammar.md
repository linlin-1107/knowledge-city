# 记忆宫殿 · 世界语法（六地貌 + 地标词典 + 连接法则）

版本：与 `dispatch.rs` / `ruleClassifier.ts` 对齐 | 日期：2026-05-17

本文固化**全用户共享**的「世界语法」：同一套语义地貌、地标原型与连接画法。入库分区仍由地部分类器决定；场景合成只负责**怎么画**，不改变 `district_id` 归属逻辑。

相关文档：[构图四步](compose-rules.md) · [可复用信号](wire-signals.md) · [Persona 验收样例](diff-examples.md)

---

## 1. 设计原则

| 原则 | 说明 |
|------|------|
| 与 dispatch 一一对应 | 六个 `district_id` 与 `DISTRICT_DISPLAY` 中文名、锚点、扩展名/关键词规则同源 |
| 地标 ≠ 矩形贴纸 | 每个入库文件对应一种**地标剪影**（由 `material_id` + `building_level` 表达体量） |
| 关系可走路径 | `edges` 表中的边在画面里表现为光桥、小径或缆索，而非后台连线 |
| 旧存档兼容 | 历史 id `tower` / `gallery` / `river` / `outpost` 分别映射到 office / artgallery / datariver / observatory |

---

## 2. 六大语义地貌（与 dispatch 分区对照）

横构图风景画中，六个地貌在画面上**必须可辨认**（地貌意象 + 分区底色），而不只是 `CityBoard2D` 的矩形填色。

| `district_id` | `district_name`（SQLite） | 画面意象（近→远） | 主要接纳资料 | 扩展名入口（节选） | 关键词入口（节选） |
|---------------|--------------------------|------------------|--------------|-------------------|-------------------|
| `residential` | 住宅区 | 近景小径、庭院、灯火 | 日记、生活、旅行、照片感 | （无专属 ext，默认落区） | 日记、感悟、心情、旅行、照片、生活、recipe |
| `office` | 工作塔楼 | 中景棱柱、玻璃反光 | 代码、文档、会议、合同 | `.py` `.ts` `.go` `.docx` `.pptx` `.xlsx` … | 代码、算法、接口、部署、需求、合同、报价、会议纪要、bug |
| `library` | 图书馆 | 台阶、廊柱、书卷丘陵 | PDF、教材、论文、长文 | `.pdf` `.epub` `.md` `.txt` … | 论文、摘要、参考文献、教材、课件、讲义、定理 |
| `artgallery` | 艺术馆 | 展廊、画框、音波/色块 | 图片、音频、设计 | `.png` `.jpg` `.psd` `.mp3` `.svg` … | 乐谱、曲谱、和声、配色、设计稿、画、排练 |
| `datariver` | 数据河流 | 贯穿画面的曲流、浅滩 | 表格、JSON、报表 | `.csv` `.json` `.xml` `.tsv` | 数据集、统计、报表、指标、KPI |
| `observatory` | 观星台 | 远景高台、星轨 | 链接、收藏、灵感 | `.url` `.webloc` `.html` `.htm` | 收藏、书签、稍后看、inspiration |

**分类优先级**（与 `classify_file` 一致）：扩展名命中 → 否则文件名 + 正文前 500 字关键词计分 → 默认 `residential`。

**布局锚点**（`district_anchor`，世界坐标米制，场景合成可归一化到 2D）：

| `district_id` | `pos` 锚点 (x, z) |
|---------------|-------------------|
| `residential` | (-32, 14) |
| `office` | (22, 8) |
| `library` | (-18, -22) |
| `artgallery` | (12, -26) |
| `datariver` | (-6, 34) |
| `observatory` | (36, -32) |

槽位内偏移：`slot_offset(slot)` → 7 列网格，格距约 5.2m（入库时 `pos_x/z = anchor + offset`）。

---

## 3. 地标原型词典（`material_id`）

入库时由 `material_for(district_id, ext)` 写入 `buildings.material_id`。画面层将 `material_id` 映射为**固定剪影族**，体量由 `building_level`（1–5，来自 `building_level(file_size_bytes)`）控制高矮与占地。

| `material_id` | 所属地貌 | 地标剪影（产品意象） | 触发条件 |
|---------------|----------|---------------------|----------|
| `warm_home` | 住宅区 | 小屋、庭院门、暖灯 | `district_id = residential` |
| `metal_glass` | 工作塔楼 | 玻璃棱柱、办公塔 | `district_id = office` |
| `stone_library` | 图书馆 | 石阶、书脊丘陵、卷轴亭 | `district_id = library` |
| `canvas_wall` | 艺术馆 | 画框墙、展廊色块 | `artgallery` 且非音频扩展名 |
| `music_staff` | 艺术馆 | 五线谱墙、音波竖条 | `artgallery` 且 ext 为 `.mp3` `.wav` `.flac` `.mid` `.midi` `.musicxml` |
| `flow_wave` | 数据河流 | 水碑、刻度浅滩、曲流岸 | `district_id = datariver` |
| `steel_watch` | 观星台 | 望远镜亭、星轨支架 | `district_id = observatory` |

### 3.1 地标变体（不改变分区）

在 `material_id` 确定后，可用**标题/文件名关键词**微调剪影细节（可选实现，不改变 `district_id`）：

| 关键词线索 | 变体（示例） |
|------------|--------------|
| 乐谱、曲谱 | 艺术馆 → 强化 `music_staff` 纹理 |
| 日记、旅行 | 住宅区 → 灯笼、邮戳纹理 |
| 数据集、KPI | 数据河流 → 刻度浅滩、网格浅滩 |
| 论文 vs 合同 | 已由关键词把 PDF 倾向 `library` vs `office`，地标类型已不同 |

### 3.2 体量与发光

| 字段 | 作用 |
|------|------|
| `building_level` 1–5 | 地标高度、阴影长度、近景占地 |
| `starlight` | 被引用、检索关注等累积 → 地标外发光强度 |
| `initial_heat` | 新入库默认热度（ingest 约 0.7–0.9）→ 与 starlight 叠加决定「刚放入」亮度 |
| `created_at` / `last_open_at` | 沉积感：越早略淡、越新描边越清晰（见构图文档步骤 3） |

### 3.3 盘外照片（非 `buildings` 行）

`indexed_assets` 中的照片**不入库复制**，在合成层可落成住宅区近景 **路标灯/石灯**（密度由 `indexedPhotoCount` 驱动），与 `warm_home` 地标并存。详见 [wire-signals.md](wire-signals.md)。

---

## 4. 连接法则（`edges` 表）

知识关系在风景里必须**可行走、可辨认**。

| 字段 | 含义 | 画面表现 |
|------|------|----------|
| `from_building` / `to_building` | 有向关系端点 | 路径起点 / 终点地标 |
| `edge_type` | 关系类型 | 当前引用入库为 `citation`（`add_citation_edge`） |
| `is_golden` | 是否金色引用 | `1` → **光桥**（高亮、略粗、暖金）；`0` → **淡线小径或缆索** |
| `created_at` | 建立时间 | 可选：新光桥略亮 |

**拓扑与骨架**（产品规则，实现见 [compose-rules.md](compose-rules.md) 步骤 2）：

| 拓扑形态 | 画面骨架 |
|----------|----------|
| 星状（一度多引用） | 中心高塔 + 放射状光桥 |
| 链状（A→B→C） | 沿河岸或山脊的一串亭榭 / 连续光桥 |
| 稀疏 / 无边 | 仅地貌主调，无强路径，留白与雾更多 |

引用创建时：`starlight` 对被引用建筑 +1（`add_citation_edge`），与地标发光规则一致。

---

## 5. 与现有 UI 的对照（现状 → 目标）

| 能力 | 现状 | 世界语法要求 |
|------|------|----------------|
| 分区展示 | `CityBoard2D` 矩形 + `DISTRICT_FACE` 色 | 地貌意象 + 地标剪影 |
| 材质 | DB 有 `material_id`，画面未用 | 按词典画剪影 |
| 边 | 已有 `edgeLines`，金色边未区分强弱 | `is_golden` 驱动光桥 vs 淡线 |
| 偏好 | `Persona` + `seasonalCity` 部分进入天幕 | 全图气质罩层（步骤 4） |

---

## 6. 代码索引（实现溯源）

| 模块 | 路径 |
|------|------|
| Rust 分类与材质 | `src-tauri/src/dispatch.rs` |
| 前端规则对齐 | `src/lib/ruleClassifier.ts` |
| 分区展示名 | `DISTRICT_DISPLAY` |
| 建筑/边 DTO | `src/lib/tauriCity.ts` · `commands.rs` |
| 2D 底板（待升级） | `src/components/CityBoard2D.tsx` |
