import plugin from "@opencode/plugin"
import ui from "@opencode/ui"

type TokenInfo = {
  input: number
  output: number
  reasoning: number
  cache?: {
    read?: number
    write?: number
  }
}

type Turn = {
  preview: string
  total: number
}

type RawMessage = {
  id?: string
  type?: string
  text?: string
  tokens?: unknown
}

type MessagePage = {
  data?: RawMessage[]
  cursor?: {
    next?: string | null
  }
}

type SessionResponse = {
  data?: {
    tokens?: unknown
    cost?: unknown
  }
}

type Snapshot = {
  tokens: TokenInfo
  cost: number
  turns: Turn[]
  totalUsers: number | null
  countFailed: boolean
}

const PANEL_ID = "tokens"
const RECENT_TURNS = 10
const PREVIEW_WIDTH = 18
const PAGE_SIZE = 200
const MAX_RECENT_PAGES = 40
const MAX_COUNT_PAGES = 100

function emptyTokens(): TokenInfo {
  return { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0
}

function normalizeTokens(raw: unknown): TokenInfo {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const cache = obj.cache && typeof obj.cache === "object" ? (obj.cache as Record<string, unknown>) : {}
  return {
    input: num(obj.input),
    output: num(obj.output),
    reasoning: num(obj.reasoning),
    cache: { read: num(cache.read), write: num(cache.write) },
  }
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
  ) {
    return 2
  }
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

function resourceError(action: string, error: string | undefined): string {
  const detail = typeof error === "string" && error.length > 0 ? error : "请求失败"
  return `${action}失败：${detail}`
}

function averageText(totalUsers: number | null, countFailed: boolean, total: number): string {
  if (countFailed) return "?"
  if (totalUsers === null) return "…"
  if (totalUsers <= 0) return "0"
  return formatCount(total / totalUsers)
}

function statRow(label: string, value: string, accent = false): UiNode {
  return ui.row({ w: "full", gap: 12, align: "center" }, [
    ui.text(label, { size: 12, color: "text-weak", grow: 1 }),
    ui.text(value, {
      size: 12,
      color: accent ? "text-strong" : "text-base",
      weight: accent ? "semibold" : "regular",
      tabular: true,
    }),
  ])
}

function errorBanner(key: string, message: string): UiNode {
  return ui.col(
    {
      key,
      w: "full",
      px: 10,
      py: 8,
      radius: 6,
      fill: "status-danger-bg",
    },
    [
      ui.text(message, {
        size: 11,
        color: "status-danger",
        wrap: true,
      }),
    ]
  )
}

export default plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server")
  const Sessions = ctx.GetService("Sessions")
  const Layout = ctx.GetService("Layout")
  const snapshots = new Map<string, Snapshot>()
  const autoOpened = new Set<string>()

  const showPanel = (sessionId: string | undefined) => {
    if (!sessionId || autoOpened.has(sessionId)) return
    autoOpened.add(sessionId)
    if (Layout.PanelState(PANEL_ID, sessionId) === "visible") return
    Layout.OpenPanel(PANEL_ID, { sessionId, transition: "none" })
  }

  ctx.AddPanel({
    id: PANEL_ID,
    title: "Token 用量",
    description: "当前会话的 Token 用量和最近 10 条对话记录",
    icon: "window-analytics",
    order: 35,
    first: true,
    mobile: {
      title: "Token 用量",
      order: 35,
      kind: "tab",
      icon: "window-analytics",
    },
    render: (view, props) => {
      const sid = props.sessionId
      const session = sid ? Sessions.Get(sid) : null
      const sessionVersion = session ? session.version : 0
      const baseVersion = `${sid}:${sessionVersion}`
      const encodedSid = sid ? Server.EncodeUri(sid) : ""
      const cached = sid ? snapshots.get(sid) : undefined

      let tokens = cached ? cached.tokens : emptyTokens()
      let cost = cached ? cached.cost : 0
      let turns = cached ? cached.turns : []
      let totalUsers = cached ? cached.totalUsers : null
      let countFailed = cached ? cached.countFailed : false
      let detailError = ""
      let recentError = ""

      const detailStamp: string[] = []
      const recentStamp: string[] = []
      const countStamp: string[] = []

      if (sid) {
        const detail = Server.Resource<SessionResponse>(
          `/api/session/${encodedSid}`,
          baseVersion
        )
        detailStamp.push(`${detail.generation}:${detail.status}:${detail.error ?? ""}`)
        if (detail.status === "error") {
          detailError = resourceError("读取 Token 用量", detail.error)
        } else {
          const data = detail.json?.data
          if (data && typeof data === "object") {
            tokens = normalizeTokens(data.tokens)
            cost = num(data.cost)
          } else if (detail.status !== "loading") {
            detailError = "读取 Token 用量失败：响应格式不正确"
          }
        }

        const recentList: Turn[] = []
        let recentDone = false
        let recentBlocked = false
        let cursor: string | null = null
        const seenCursors = new Set<string>()
        let acc = 0

        for (let pageIndex = 0; pageIndex < MAX_RECENT_PAGES; pageIndex++) {
          const query = cursor
            ? `limit=${PAGE_SIZE}&cursor=${Server.EncodeUri(cursor)}`
            : `limit=${PAGE_SIZE}&order=desc`
          const res = Server.Resource<MessagePage>(
            `/api/session/${encodedSid}/message?${query}`,
            baseVersion
          )
          recentStamp.push(`${res.generation}:${res.status}:${res.error ?? ""}`)
          if (res.status === "error") {
            recentError = resourceError("读取对话记录", res.error)
            recentBlocked = true
            break
          }
          const data = res.json?.data
          if (!Array.isArray(data)) {
            if (res.status === "loading") {
              recentBlocked = true
            } else {
              recentError = "读取对话记录失败：响应格式不正确"
              recentBlocked = true
            }
            break
          }
          let reached = false
          for (const message of data) {
            if (!message || typeof message !== "object") continue
            if (message.type === "user") {
              recentList.push({
                preview: typeof message.text === "string" ? message.text : "",
                total: acc,
              })
              acc = 0
              if (recentList.length >= RECENT_TURNS) {
                reached = true
                break
              }
            } else if (message.type === "assistant" || message.type === "compaction") {
              if (message.tokens !== undefined && message.tokens !== null) {
                acc += totalTokens(normalizeTokens(message.tokens))
              }
            }
          }
          if (reached) {
            recentDone = true
            break
          }
          if (res.status === "loading") {
            recentBlocked = true
            break
          }
          const next = res.json?.cursor?.next
          if (typeof next !== "string" || next.length === 0) {
            recentDone = true
            break
          }
          if (next === cursor || seenCursors.has(next)) {
            recentDone = true
            break
          }
          seenCursors.add(next)
          cursor = next
        }
        if (recentDone || !recentBlocked) {
          turns = recentList
        }

        let countValue = 0
        let countDone = false
        let countBlocked = false
        let countError = false
        let countCursor: string | null = null
        const countSeen = new Set<string>()

        for (let pageIndex = 0; pageIndex < MAX_COUNT_PAGES; pageIndex++) {
          const query = countCursor
            ? `limit=${PAGE_SIZE}&type=user&cursor=${Server.EncodeUri(countCursor)}`
            : `limit=${PAGE_SIZE}&type=user&order=desc`
          const res = Server.Resource<MessagePage>(
            `/api/session/${encodedSid}/message?${query}`,
            baseVersion
          )
          countStamp.push(`${res.generation}:${res.status}:${res.error ?? ""}`)
          if (res.status === "error") {
            countError = true
            break
          }
          const data = res.json?.data
          if (!Array.isArray(data)) {
            if (res.status === "loading") {
              countBlocked = true
            } else {
              countError = true
            }
            break
          }
          countValue += data.length
          const next = res.json?.cursor?.next
          const hasNext =
            typeof next === "string" &&
            next.length > 0 &&
            next !== countCursor &&
            !countSeen.has(next)
          if (!hasNext) {
            countDone = true
            break
          }
          if (res.status === "loading") {
            countBlocked = true
            break
          }
          countSeen.add(next)
          countCursor = next
        }
        if (countDone) {
          totalUsers = countValue
          countFailed = false
        } else if (countError || (!countBlocked && !countDone)) {
          countFailed = true
        }

        snapshots.set(sid, { tokens, cost, turns, totalUsers, countFailed })
      }

      const version = `${baseVersion}:${props.width}:${props.placement}:${detailStamp.join(",")}|${recentStamp.join(",")}|${countStamp.join(",")}`

      return view.Memo("tokens-panel", version, () => {
        const children: UiNode[] = []

        if (!sid) {
          children.push(
            ui.col({ key: "tokens-empty", w: "full", py: 32, gap: 6, align: "center" }, [
              ui.text("未打开会话", { size: 13, weight: "medium", color: "text-base" }),
              ui.text("打开一个会话后显示 Token 用量", { size: 12, color: "text-weak" }),
            ])
          )
        } else {
          if (detailError !== "") children.push(errorBanner("tokens-error", detailError))

          const total = totalTokens(tokens)
          const countText = countFailed
            ? "?"
            : totalUsers === null
              ? "…"
              : String(totalUsers)
          const rows: UiNode[] = [
            statRow("累计", formatCount(total), true),
            statRow("输入", formatCount(tokens.input)),
            statRow("输出", formatCount(tokens.output)),
            statRow("推理", formatCount(tokens.reasoning)),
            statRow("缓存", cacheHitRate(tokens)),
            statRow("对话数", countText),
            statRow("每轮平均", averageText(totalUsers, countFailed, total)),
          ]
          if (cost > 0) rows.push(statRow("费用", formatCost(cost)))
          children.push(
            ui.col(
              {
                key: "tokens-stats",
                w: "full",
                px: 12,
                py: 10,
                gap: 6,
                radius: 8,
                fill: "surface-1",
                border: "border-weak",
              },
              rows
            )
          )

          const recordChildren: UiNode[] = [
            ui.text("对话记录", { size: 12, weight: "semibold", color: "text-base" }),
          ]
          if (recentError !== "") {
            recordChildren.push(errorBanner("tokens-records-error", recentError))
          }
          if (turns.length === 0) {
            if (recentError === "") {
              recordChildren.push(
                ui.text("暂无记录", {
                  size: 12,
                  color: "text-weak",
                  py: 4,
                })
              )
            }
          } else {
            const recentTotal = totalUsers ?? turns.length
            turns.forEach((turn, index) => {
              const prefix = recentTotal > 0 ? `#${Math.max(1, recentTotal - index)} ` : ""
              const newest = index === 0
              recordChildren.push(
                ui.row({ key: `tokens-turn-${index}`, w: "full", gap: 8, align: "center" }, [
                  ui.text(`${prefix}${clipText(turn.preview, PREVIEW_WIDTH)}`, {
                    size: 12,
                    color: "text-weak",
                    grow: 1,
                    shrink: true,
                    truncate: true,
                    noWrap: true,
                  }),
                  ui.text(formatCount(turn.total), {
                    size: 12,
                    color: newest ? "text-strong" : "text-base",
                    weight: newest ? "semibold" : "regular",
                    tabular: true,
                  }),
                ])
              )
            })
          }
          children.push(ui.col({ key: "tokens-records", w: "full", gap: 6 }, recordChildren))
        }

        return ui.col(
          {
            key: "tokens-panel-root",
            w: "full",
            h: "full",
            fill: "bg-base",
            scrollY: true,
          },
          [
            ui.col(
              {
                key: "tokens-panel-inner",
                w: "full",
                px: 14,
                py: 12,
                gap: 10,
              },
              children
            ),
          ]
        )
      })
    },
  })

  const routed = Sessions.Routed()
  if (routed) showPanel(routed.id)
  Sessions.RoutedChanged.Connect((session) => {
    if (session) showPanel(session.id)
  })
})
