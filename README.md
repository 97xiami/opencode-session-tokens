# opencode-session-tokens

OpenCode V2 TUI 侧栏插件，显示当前会话的累计 Token 用量和最近 10 次对话的消耗记录。

## 功能

- **累计 / 输入 / 输出 / 推理 / 缓存**：基于会话持久化的 `tokens` 字段，会话压缩后累计值不会回退；`缓存` 显示缓存命中率。
- **对话数 / 每轮平均**：统计当前会话的用户提问次数和平均每轮消耗。
- **费用**：会话存在费用数据时显示。
- **对话记录**：按用户提问聚合助手与压缩阶段的 Token 消耗，显示最近 10 次记录（最新在上）和提问预览，并随当前回合实时更新。
- **中文界面**：侧栏标签为简体中文，预览会清理 Markdown 标记并按显示宽度截断。
- 所有数据来自本地 OpenCode 会话与消息记录，不会调用模型、不消耗 Token。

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

需要 OpenCode V2 TUI（已在 `v2.6.7` 验证）。

```bash
./install.sh
```

或手动复制：

```bash
mkdir -p ~/.config/opencode/plugins/session-tokens
cp tui.tsx ~/.config/opencode/plugins/session-tokens/tui.tsx
```

OpenCode TUI 会自动发现 `~/.config/opencode/plugins/` 下的本地插件并热重载，无需修改 `opencode.json`。

## 限制

- 仅支持 OpenCode TUI；desktop 和 web 使用各自的前端插件接口，不支持此插件。
- 对话记录默认加载最近 10 次提问所需的历史消息，超长会话不会加载全部历史。
- 依赖 `@opencode/plugin/tui` 与 SolidJS 运行时，接口随 OpenCode 版本变化时可能需要适配。

## 开发与验证

插件为单文件 `tui.tsx`，修改后 OpenCode TUI 会自动热重载。提交前可用 OpenCode TUI 打开会话检查侧栏渲染，并确认日志中没有插件加载错误。

## 许可证

MIT
