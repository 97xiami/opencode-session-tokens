import { Plugin } from "@opencode/plugin/tui"
import type { Context } from "@opencode/plugin/tui/context"
import { createEffect, createMemo, createSignal, onCleanup } from "solid-js"

type TokenInfo = {
  input: number
  output: number
  reasoning: number
  cache?: {
    read?: number
    write?: number
  }
}

type TurnMessage = {
  id?: string
  type: string
  text?: string
  tokens?: TokenInfo
}

type Turn = {
  preview: string
  total: number
}

type MessageHistory = {
  list(sessionID: string): unknown[]
  more?: (sessionID: string) => boolean
  loading?: (sessionID: string) => boolean
  loadMore?: (sessionID: string) => Promise<unknown>
}

const RECENT_TURNS = 10
const MAX_PAGES = 40
const PREVIEW_WIDTH = 18

function formatCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0"
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`
  return Math.round(value).toLocaleString("en-US")
}

function formatCost(value: number): string {
  if (value >= 1) return `$${value.toFixed(2)}`
  if (value >= 0.01) return `$${value.toFixed(3)}`
  return `$${value.toFixed(4)}`
}

function totalTokens(tokens: TokenInfo | undefined): number {
  if (!tokens) return 0
  return (
    tokens.input +
    tokens.output +
    tokens.reasoning +
    (tokens.cache?.read ?? 0) +
    (tokens.cache?.write ?? 0)
  )
}

function cacheHitRate(tokens: TokenInfo | undefined): string {
  if (!tokens) return "0%"
  const read = tokens.cache?.read ?? 0
  const write = tokens.cache?.write ?? 0
  const totalInput = tokens.input + read + write
  if (totalInput <= 0) return "0%"
  return `${((read / totalInput) * 100).toFixed(1)}%`
}

function charWidth(ch: string): number {
  const cp = ch.codePointAt(0) ?? 0
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  )
    return 2
  return 1
}

function cleanPrompt(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[^\n]*\n?/g, ""))
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}\s+|[-*+]\s+|>\s+)/gm, "")
    .replace(/\s+/g, " ")
    .trim()
}

function clipText(text: string, maxWidth: number): string {
  const clean = cleanPrompt(text)
  if (!clean) return "（空）"
  let width = 0
  let result = ""
  for (const ch of clean) {
    const w = charWidth(ch)
    if (width + w > maxWidth) return `${result}…`
    result += ch
    width += w
  }
  return result
}

function computeTurns(messages: readonly TurnMessage[]): Turn[] {
  const turns: Turn[] = []
  let current: Turn | undefined
  for (const message of messages) {
    if (message.type === "user") {
      current = { preview: message.text ?? "", total: 0 }
      turns.push(current)
      continue
    }
    if (!current) continue
    if (message.type === "assistant" || message.type === "compaction") {
      current.total += totalTokens(message.tokens)
    }
  }
  return turns
}

function countUsers(messages: readonly TurnMessage[]): number {
  let users = 0
  for (const message of messages) if (message.type === "user") users++
  return users
}

function Row(props: { context: Context; label: string; value: string; accent?: boolean }) {
  const ctx = props.context
  return (
    <box flexDirection="row" justifyContent="space-between" width="100%">
      <text fg={ctx.theme.text.muted}>{props.label}</text>
      <text bold={props.accent} fg={props.accent ? ctx.theme.hue.accent[400] : ctx.theme.text.base}>
        {props.value}
      </text>
    </box>
  )
}

function TokenUsage(props: { context: Context; sessionID: string }) {
  const ctx = props.context
  const message = ctx.data.session.message as MessageHistory
  const session = () => ctx.data.session.get(props.sessionID)
  const tokens = () => session()?.tokens
  const cost = () => session()?.cost ?? 0
  const messages = () => (message.list(props.sessionID) ?? []) as TurnMessage[]
  const turns = createMemo(() => computeTurns(messages()))

  const [userCount, setUserCount] = createSignal<number | null>(null)
  const [countFailed, setCountFailed] = createSignal(false)
  const latestUserID = createMemo(() => {
    const list = messages()
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].type === "user") return list[i].id ?? ""
    }
    return ""
  })

  const recentTurns = createMemo(() => {
    const recent = turns().slice(-RECENT_TURNS)
    const total = userCount() ?? turns().length
    const base = Math.max(0, total - recent.length)
    return recent.map((turn, offset) => ({ ...turn, index: base + offset + 1 })).reverse()
  })
  const averageTurn = createMemo(() => {
    const count = userCount()
    if (!count || count <= 0) return undefined
    return totalTokens(tokens()) / count
  })
  const countText = () => (countFailed() ? "?" : userCount() === null ? "…" : String(userCount()))
  const averageText = () =>
    countFailed() ? "?" : userCount() === null ? "…" : formatCount(averageTurn() ?? 0)

  let countRequest = 0
  let countedSession = ""
  let countedLatest = ""
  createEffect(() => {
    const sessionID = props.sessionID
    const latest = latestUserID()
    if (sessionID === countedSession && latest === countedLatest) return
    countedSession = sessionID
    countedLatest = latest
    const request = ++countRequest
    setUserCount(null)
    setCountFailed(false)
    if (!latest) return
    void (async () => {
      let total = 0
      let cursor: string | undefined
      do {
        const response = await ctx.client.message.list({
          sessionID,
          limit: 200,
          type: "user",
          ...(cursor ? { cursor } : { order: "desc" as const }),
        })
        if (request !== countRequest) return
        total += response.data.length
        cursor = response.cursor.next ?? undefined
      } while (cursor)
      if (request === countRequest) setUserCount(total)
    })().catch(() => {
      if (request === countRequest) setCountFailed(true)
    })
  })

  let activeSession = ""
  let attempts = 0
  let pumping = false
  let disposed = false
  let pumpTimer: ReturnType<typeof setTimeout> | undefined
  onCleanup(() => {
    disposed = true
    countRequest++
    if (pumpTimer !== undefined) clearTimeout(pumpTimer)
  })

  function schedulePump(delay: number) {
    if (disposed) return
    if (pumpTimer !== undefined) clearTimeout(pumpTimer)
    pumpTimer = setTimeout(() => {
      pumpTimer = undefined
      pump()
    }, delay)
  }

  function pump() {
    if (disposed || pumping) return
    const sessionID = props.sessionID
    if (countUsers(messages()) >= RECENT_TURNS) return
    if (!(message.more?.(sessionID) ?? false) || attempts >= MAX_PAGES) return
    if (message.loading?.(sessionID) ?? false) {
      schedulePump(150)
      return
    }
    const loadMore = message.loadMore
    if (!loadMore) return
    pumping = true
    attempts++
    void Promise.resolve(loadMore(sessionID))
      .catch(() => {})
      .finally(() => {
        pumping = false
        if (!disposed) schedulePump(100)
      })
  }

  createEffect(() => {
    const sessionID = props.sessionID
    if (sessionID !== activeSession) {
      activeSession = sessionID
      attempts = 0
    }
    messages()
    message.more?.(sessionID)
    message.loading?.(sessionID)
    if (!pumping) schedulePump(50)
  })

  return (
    <box flexDirection="column" width="100%" marginTop={1}>
      <text bold fg={ctx.theme.text.base}>Token 用量</text>
      <Row context={ctx} label="累计" value={formatCount(totalTokens(tokens()))} accent />
      <Row context={ctx} label="输入" value={formatCount(tokens()?.input ?? 0)} />
      <Row context={ctx} label="输出" value={formatCount(tokens()?.output ?? 0)} />
      <Row context={ctx} label="推理" value={formatCount(tokens()?.reasoning ?? 0)} />
      <Row context={ctx} label="缓存" value={cacheHitRate(tokens())} />
      <Row context={ctx} label="对话数" value={countText()} />
      <Row context={ctx} label="每轮平均" value={averageText()} />
      {cost() > 0 && <Row context={ctx} label="费用" value={formatCost(cost())} />}

      <box flexDirection="column" width="100%" marginTop={1}>
        <text bold fg={ctx.theme.text.base}>对话记录</text>
        {recentTurns().length === 0 ? (
          <text fg={ctx.theme.text.muted}>暂无记录</text>
        ) : (
          recentTurns().map((turn, position) => (
            <Row
              context={ctx}
              label={`#${turn.index} ${clipText(turn.preview, PREVIEW_WIDTH)}`}
              value={formatCount(turn.total)}
              accent={position === 0}
            />
          ))
        )}
      </box>
    </box>
  )
}

export default Plugin.define({
  id: "session-tokens",
  setup(context) {
    return context.ui.slot({
      append: "sidebar.content",
      render: (input) => <TokenUsage context={context} sessionID={input.sessionID} />,
    })
  },
})
