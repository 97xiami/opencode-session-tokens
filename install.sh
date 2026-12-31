#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
config_home="${XDG_CONFIG_HOME:-$HOME/.config}"
target_dir="$config_home/opencode/plugins/session-tokens"

mkdir -p "$target_dir"
for file in plugin.toml init.ts; do
  rm -f "$target_dir/$file"
done
cp "$script_dir/tui.tsx" "$target_dir/tui.tsx"

echo "已安装到 $target_dir"
echo "仅包含：tui.tsx（TUI 底部信息行）"
echo "OpenCode TUI 会自动发现并热重载插件。"
