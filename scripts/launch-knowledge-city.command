#!/usr/bin/env bash
# 双击或在终端执行：启动知识城市（Tauri 桌面壳）
# 若希望桌面快捷方式显示烛龙图标：用「知识城市.app」；其内部会打开「终端」再跑 npm（与访达直接 exec 不同，可继承 nvm / Rust 等 PATH）。
# 本 .command 在访达里通常显示为脚本图标，功能等价。
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
exec npm run desktop:dev
