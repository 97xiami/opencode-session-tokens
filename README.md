# opencode-session-tokens

OpenCode V2 的 TUI 会话 Token 用量插件，在底部信息行显示当前会话的关键 Token 统计。

## 功能

- **累计**：当前会话累计 Token 用量，压缩后不会回退。
- **轮数**：显示为 `轮数 用户数+助手数`，例如 `轮数 4+123`。
- **TPS**：流式输出时根据已生成内容实时估算每秒 Token 数，非流式时显示 `0.0 t/s`。
- **底部信息行**：通过 TUI 的 `session.composer.top` 插槽在输入框上方单独显示一行，标签与数值分色，流式输出时 TPS 高亮；上下文与缓存由 TUI 自带区域展示，插件不再重复。
- 所有数据来自本地 OpenCode 会话与消息记录，不会调用模型、不消耗 Token；刷新期间保留上一次数据，避免界面闪烁。

## 示例

```text
累计 40.93M · 轮数 15+186 · TPS 86.4 t/s
```

## 安装

需要 OpenCode V2（已在 `v2.7.0` 验证）。

```bash
./install.sh
```

脚本会把 `tui.tsx` 安装到 `~/.config/opencode/plugins/session-tokens/`，并清理旧版 Desktop 面板遗留的 `init.ts` 和 `plugin.toml`。

在 `~/.config/opencode/cli.json` 中隐藏右侧栏：

```json
{
  "$schema": "https://opencode.ai/v2/cli.json",
  "session": {
    "sidebar": "hide"
  }
}
```

如果 `cli.json` 已有其他配置，只需合并 `session.sidebar` 设置。

也可以手动复制：

```bash
mkdir -p ~/.config/opencode/plugins/session-tokens
cp tui.tsx ~/.config/opencode/plugins/session-tokens/
rm -f ~/.config/opencode/plugins/session-tokens/init.ts ~/.config/opencode/plugins/session-tokens/plugin.toml
```

### TUI

OpenCode TUI 会自动发现 `~/.config/opencode/plugins/` 下的本地插件并热重载，无需修改 `opencode.json`。

## 限制

- 仅支持 OpenCode V2；仅提供 TUI 底部信息行，不包含 Desktop 面板。
- 轮数需要分页读取当前会话的完整消息列表。
- TUI 端依赖 `@opencode/plugin/tui` 与 SolidJS 运行时。

## 开发与验证

- `tui.tsx`：TUI 实现，修改后由 TUI 自动热重载。
- 提交前至少验证 TUI 底部信息行能完整显示累计、轮数和 TPS，并确认刷新期间旧数据不会清空。

## 许可证

MIT
