# 知识城市 Knowledge City

本地优先的知识管理桌面应用：把文件、笔记与事项文件夹组织为「四大区域」城市隐喻，由烛龙向导协助检索与对话。

## 功能概览

- **四大区域**：工作项目、灵感、养护、放逐；按使用频率动态调整布局
- **本地存档**：数据保存在用户目录 `~/KnowledgeCity`（可更换路径），不上传云端
- **拖入导入**：桌面版支持将文件拖入窗口入库
- **事项监控**：登记桌面/文稿/下载中的项目文件夹元数据，不复制原件
- **烛龙对话**：本地规则优先；可选配置 DeepSeek API 增强对话（需自行申请密钥）

## 快速开始

### 环境要求

- Node.js 18+
- Rust 1.77+（桌面版）
- macOS / Windows / Linux（Tauri 2）

### 安装与运行

```bash
git clone https://github.com/linlin-1107/knowledge-city.git
cd knowledge-city
npm install
npm run desktop:dev
```

浏览器预览（功能受限，无本地库）：

```bash
npm run dev
```

### 可选：烛龙 DeepSeek 对话

```bash
cp src-tauri/.env.example src-tauri/.env
# 编辑 src-tauri/.env，填入你自己的 DEEPSEEK_API_KEY
```

**切勿将 `.env` 或任何 API 密钥提交到 Git。**

## 项目结构

```
src/              React 前端
src-tauri/        Rust 后端（SQLite、文件系统、Tauri IPC）
docs/             产品与烛龙事实手册
public/           静态资源
```

## 隐私与安全

- 本仓库**不包含**用户数据、API 密钥或本地存档
- 用户数据默认位于 `~/KnowledgeCity/`，已在 `.gitignore` 中排除
- 事项自动发现规则示例见 [`docs/project_auto_rules.example.json`](docs/project_auto_rules.example.json)

## 开源协议

[MIT License](LICENSE)

## 贡献

欢迎 Issue 与 Pull Request。提交前请确认未包含 `.env`、个人路径或真实客户/项目数据。
