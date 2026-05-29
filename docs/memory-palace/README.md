# 记忆宫殿 · 场景合成产品规格

根据「每人风景画为何不同」计划落地的文档集，**不修改**入库与 `dispatch` 分类逻辑，只定义共享世界语法、构图管线、验收样例与可复用信号。

| 文档 | 对应待办 | 说明 |
|------|----------|------|
| [scene-grammar.md](scene-grammar.md) | scene-grammar-doc | 六地貌 + 地标词典 + 连接法则（与 dispatch 一一对应） |
| [compose-rules.md](compose-rules.md) | compose-rules | 构图四步及输入/输出字段 |
| [diff-examples.md](diff-examples.md) | diff-examples | 5 个 Persona 验收画面描述 |
| [wire-signals.md](wire-signals.md) | wire-signals | district、edges、starlight、material_id、Persona、seasonalCity、indexed_assets 等 |

实现入口建议：`src/lib/sceneCompose.ts` + 扩展 `CityBoard2D.tsx`。
