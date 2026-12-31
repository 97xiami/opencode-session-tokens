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

type ContentPart = {
  type?: string
  text?: string
  state?: {
    input?: unknown
  }
}

type SessionMessage = {
  id?: string
  type?: string
  tokens?: TokenInfo
  content?: ContentPart[]
  time?: {
    created?: number
    firstToken?: number
    streamed?: number
    completed?: number
  }
}

type SessionSnapshot = {
  tokens?: TokenInfo
}

const PAGE_SIZE = 200
const TPS_INTERVAL = 250

function formatCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0"
  if (value >= 1_000_000_000) return `${Number((value / 1_000_000_000).toFixed(2))}B`
  if (value >= 1_000_000) return `${Number((value / 1_000_000).toFixed(2))}M`
  if (value >= 1_000) return `${Number((value / 1_000).toFixed(1))}K`
  return Math.round(value).toLocaleString("en-US")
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

function estimateTextTokens(text: string): number {
  let ascii = 0
  let other = 0
  for (const ch of text) {
    if ((ch.codePointAt(0) ?? 0) < 128) ascii++
    else other++
  }
  return ascii / 4 + other
}

function outputTokens(message: SessionMessage): number {
  if (message.tokens) return (message.tokens.output ?? 0) + (message.tokens.reasoning ?? 0)
  let estimated = 0
  for (const part of message.content ?? []) {
    if (part.type === "text" || part.type === "reasoning") {
      if (typeof part.text === "string") estimated += estimateTextTokens(part.text)
      continue
    }
    if (part.type !== "tool") continue
    const input = part.state?.input
    if (typeof input === "string") {
      estimated += estimateTextTokens(input)
    } else if (input && typeof input === "object") {
      try {
        estimated += estimateTextTokens(JSON.stringify(input))
      } catch {}
    }
  }
  return estimated
}

function formatTps(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return "0.0 t/s"
  return `${value.toFixed(1)} t/s`
}

async function countMessages(
  ctx: Context,
  sessionID: string,
  type: "user" | "assistant",
  current: () => boolean
): Promise<number | undefined> {
  let count = 0
  let cursor: string | undefined
  const seen = new Set<string>()
  while (true) {
    if (!current()) return undefined
    const response = await ctx.client.message.list({
      sessionID,
      limit: PAGE_SIZE,
      type,
      ...(cursor ? { cursor } : { order: "desc" as const }),
    })
    if (!current()) return undefined
    const data = response.data ?? []
    count += data.length
    const next = response.cursor?.next ?? undefined
    if (!next || next === cursor || seen.has(next)) return count
    seen.add(next)
    cursor = next
  }
}

function TokenFooter(props: { context: Context; sessionID: string }) {
  const ctx = props.context
  const session = () => ctx.data.session.get(props.sessionID) as unknown as SessionSnapshot | undefined
  const tokens = () => session()?.tokens
  const messages = () => (ctx.data.session.message.list(props.sessionID) ?? []) as SessionMessage[]
  const latestKey = createMemo(() => {
    const list = messages()
    const last = list[list.length - 1]
    if (!last) return ""
    return `${list.length}:${last.id ?? ""}:${last.type ?? ""}`
  })

  const [userCount, setUserCount] = createSignal<number | null>(null)
  const [assistantCount, setAssistantCount] = createSignal<number | null>(null)
  const [countFailed, setCountFailed] = createSignal(false)
  const [now, setNow] = createSignal(Date.now())
  const latestAssistant = createMemo(() => {
    const list = messages()
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].type === "assistant") return list[i]
    }
    return undefined
  })
  const streaming = createMemo(() => {
    const message = latestAssistant()
    return !!message && message.time?.completed === undefined
  })
  createEffect(() => {
    if (!streaming()) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), TPS_INTERVAL)
    onCleanup(() => clearInterval(timer))
  })
  const tps = createMemo(() => {
    if (!streaming()) return 0
    const message = latestAssistant()
    if (!message) return 0
    const time = message.time ?? {}
    const start = time.firstToken ?? time.created
    if (!start) return 0
    const end = Math.max(time.streamed ?? 0, now())
    if (end <= start) return 0
    const tokens = outputTokens(message)
    if (tokens <= 0) return 0
    return tokens / ((end - start) / 1000)
  })

  let countRequest = 0
  let countedSession = ""
  let countedKey = ""
  createEffect(() => {
    const sessionID = props.sessionID
    const key = latestKey()
    if (sessionID === countedSession && key === countedKey) return
    countedSession = sessionID
    countedKey = key
    const request = ++countRequest
    setUserCount(null)
    setAssistantCount(null)
    setCountFailed(false)
    if (!key) return
    const current = () => request === countRequest
    void Promise.all([
      countMessages(ctx, sessionID, "user", current),
      countMessages(ctx, sessionID, "assistant", current),
    ])
      .then(([users, assistants]) => {
        if (!current() || users === undefined || assistants === undefined) return
        setUserCount(users)
        setAssistantCount(assistants)
      })
      .catch(() => {
        if (current()) setCountFailed(true)
      })
  })
  onCleanup(() => {
    countRequest++
  })

  const countText = (value: number | null) =>
    countFailed() ? "?" : value === null ? "…" : String(value)
  const roundsText = () => {
    if (countFailed()) return "?"
    return `${countText(userCount())}+${countText(assistantCount())}`
  }
  return (
    <box width="100%" paddingLeft={2} paddingRight={2} flexShrink={0}>
      <text>
        <span style={{ fg: ctx.theme.text.muted }}>累计 </span>
        <span style={{ fg: ctx.theme.text.base }}>{formatCount(totalTokens(tokens()))}</span>
        <span style={{ fg: ctx.theme.text.muted }}> · 轮数 </span>
        <span style={{ fg: ctx.theme.text.base }}>{roundsText()}</span>
        <span style={{ fg: ctx.theme.text.muted }}> · TPS </span>
        <span
          style={{ fg: tps() > 0 ? ctx.theme.hue.accent[400] : ctx.theme.text.muted }}
        >
          {formatTps(tps())}
        </span>
      </text>
    </box>
  )
}

export default Plugin.define({
  id: "session-tokens",
  setup(context) {
    return context.ui.slot({
      append: "session.composer.top",
      render: (input) =>
        input.sessionID ? <TokenFooter context={context} sessionID={input.sessionID} /> : null,
    })
  },
})
