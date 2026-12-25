#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
config_home="${XDG_CONFIG_HOME:-$HOME/.config}"
target_dir="$config_home/opencode/plugins/session-tokens"

mkdir -p "$target_dir"
for file in plugin.toml init.ts tui.tsx; do
  cp "$script_dir/$file" "$target_dir/$file"
done

echo "已安装到 $target_dir"
echo "包含：plugin.toml、init.ts（Desktop 右侧栏面板）、tui.tsx（TUI 侧栏）"
echo "OpenCode TUI 会自动发现并热重载插件。"
echo "Desktop 首次加载或更新文件后需在信任弹窗中点击「启用」，然后在会话右侧栏「+」中选择「Token 用量」。"
