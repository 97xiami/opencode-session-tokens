# opencode-session-tokens

OpenCode V2 的会话 Token 用量插件，在 Desktop 会话右侧栏和 TUI 侧栏显示当前会话的累计 Token 用量与最近 10 次对话记录。

## 功能

- **累计 / 输入 / 输出 / 推理 / 缓存**：基于会话持久化的 `tokens` 字段，会话压缩后累计值不会回退；`缓存` 显示缓存命中率。
- **对话数 / 每轮平均**：统计当前会话的用户提问次数和平均每轮消耗。
- **费用**：会话存在费用数据时显示。
- **对话记录**：按用户提问聚合助手与压缩阶段的 Token 消耗，显示最近 10 次记录（最新在上）和提问预览，并随当前回合实时更新。
- **Desktop 右侧栏面板**：打开会话时自动在右侧栏显示「Token 用量」标签页，无需手动打开；关闭该标签页后不会再次弹出（每个会话本次运行首次显示一次），仍可从右侧栏「+」重新打开。
- **TUI 侧栏**：通过 TUI 的 `sidebar.content` 插槽显示，与 Desktop 面板使用一致的统计与中文格式化规则。
- **中文界面**：侧栏标签为简体中文，预览会清理 Markdown 标记并按显示宽度截断。
- 所有数据来自本地 OpenCode 会话与消息记录，不会调用模型、不消耗 Token；刷新期间保留上一次数据，避免界面闪烁。

## 示例

```text
Token 用量
累计                             40.93M
输入                              3.45M
输出                            292.5K
推理                            279.9K
缓存                              91.5%
对话数                               15
每轮平均                          2.73M

对话记录
#15 为什么需要下载apk…         385.6K
#14 能不能优化构建速度…        619.5K
#13 不要因为会话压缩重…        18.78M
```

## 安装

需要 OpenCode V2（已在 `v2.6.7` 验证；Desktop 插件接口 `contract = "1.22"`），插件版本 `1.1.1`。

```bash
./install.sh
```

脚本会把以下文件安装到 `~/.config/opencode/plugins/session-tokens/`：

- `plugin.toml`：插件清单，同时供 Desktop 与 TUI 发现插件
- `init.ts`：Desktop 右侧栏「Token 用量」面板
- `tui.tsx`：TUI 侧栏 Token 用量

也可以手动复制：

```bash
mkdir -p ~/.config/opencode/plugins/session-tokens
cp plugin.toml init.ts tui.tsx ~/.config/opencode/plugins/session-tokens/
```

### Desktop

1. 首次加载或更新本地插件文件后，OpenCode Desktop 会弹出信任窗口，确认来源为本地 `session-tokens` 后点击「启用」。
2. 打开会话时，「Token 用量」会自动显示在右侧栏；关闭标签页后不会自动再次弹出，可随时点击右侧栏「+」重新选择「Token 用量」。
3. 修改插件文件后需重新确认信任或重载窗口。

### TUI

OpenCode TUI 会自动发现 `~/.config/opencode/plugins/` 下的本地插件并热重载，无需修改 `opencode.json`。

## 限制

- 仅支持 OpenCode V2；Desktop 依赖 `contract = "1.22"` 的 GUI 插件接口（`AddPanel`），Web 不支持；接口随 OpenCode 版本变化时可能需要适配。
- Desktop 面板自动显示后，关闭标签页不会被强制重新打开；如需再次查看可从右侧栏「+」重新打开。
- 对话记录默认加载最近 10 次提问所需的历史消息，超长会话不会加载全部历史（Desktop 面板对最近记录与对话数统计设有分页上限）。
- TUI 端依赖 `@opencode/plugin/tui` 与 SolidJS 运行时。

## 开发与验证

- `tui.tsx`：TUI 实现，修改后由 TUI 自动热重载。
- `init.ts`：Desktop 面板实现，修改后运行 `./install.sh` 并在 Desktop 重新启用；可在会话右侧栏核对渲染结果与 `journalctl --user` 中的插件日志。
- 提交前至少分别验证 TUI 侧栏与 Desktop 右侧栏面板能正常显示当前会话数据，并确认刷新期间旧数据不会清空。

## 许可证

MIT
