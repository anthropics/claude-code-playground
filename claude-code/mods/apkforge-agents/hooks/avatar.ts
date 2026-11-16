// Pixel-art forge robots: the avatar of each run in the ApkForge pane. A task
// (opencode) swings a hammer; a subagent holds a magnifier. Frames change with
// the clock while a run works: the antenna blinks, the eyes blink, the tool moves.

export type Mood = 'running' | 'done' | 'failed'
export type Tool = 'hammer' | 'lens'

// Pixel keys: . empty, d outline, w visor, e eye, b body (the run's tint),
// a antenna light, t tool metal, h tool handle.
const BASE = [
  '.....a.......',
  '.....d.......',
  '..ddddddd....',
  '..dwwwwwd....',
  '..dwewewd....',
  '..dwwwwwd....',
  '..ddddddd....',
  '.dbbbbbbbd...',
  '.dbbbbbbbd...',
  '.dbbbbbbbd...',
  '..dd...dd....',
]

// Each tool frame paints over BASE: [row, col, key].
const HAMMER_UP: Array<[number, number, string]> = [
  [4, 10, 't'], [4, 11, 't'], [4, 12, 't'], [5, 10, 't'], [5, 11, 't'], [5, 12, 't'],
  [6, 11, 'h'], [7, 11, 'h'], [8, 10, 'h'], [8, 9, 'd'],
]
const HAMMER_DOWN: Array<[number, number, string]> = [
  [8, 10, 'h'], [8, 11, 'h'], [8, 9, 'd'], [7, 12, 't'], [8, 12, 't'], [9, 12, 't'], [9, 11, 'h'],
]
const LENS_A: Array<[number, number, string]> = [
  [5, 10, 't'], [5, 11, 't'], [6, 9, 't'], [6, 12, 't'], [7, 9, 't'], [7, 12, 't'], [8, 10, 't'], [8, 11, 't'],
  [6, 10, 'w'], [6, 11, 'w'], [7, 10, 'w'], [7, 11, 'w'], [9, 9, 'h'], [8, 9, 'd'],
]
const LENS_B: Array<[number, number, string]> = [
  [4, 10, 't'], [4, 11, 't'], [5, 9, 't'], [5, 12, 't'], [6, 9, 't'], [6, 12, 't'], [7, 10, 't'], [7, 11, 't'],
  [5, 10, 'w'], [5, 11, 'w'], [6, 10, 'w'], [6, 11, 'w'], [8, 9, 'h'], [8, 8, 'd'],
]

/** The sprite rows for one frame: tool pose, blinking eyes, mood. */
export function spriteRows(tool: Tool, mood: Mood, frame: number): string[] {
  const rows = BASE.map(r => r.split(''))
  const pose = tool === 'hammer' ? (mood === 'running' && frame % 2 === 1 ? HAMMER_DOWN : HAMMER_UP) : mood === 'running' && frame % 2 === 1 ? LENS_B : LENS_A
  for (const [r, c, k] of pose) {
    const row = rows[r]
    if (row && c < row.length) row[c] = k
  }
  const eyes: Array<[number, number]> = [[4, 4], [4, 6]]
  for (const [r, c] of eyes) {
    const row = rows[r]
    if (!row) continue
    if (mood === 'failed') row[c] = 'x'
    else if (mood === 'done') {
      // Happy eyes: the pupil moves up a row, an arc.
      row[c] = 'w'
      const above = rows[r - 1]
      if (above) above[c] = 'e'
    } else if (frame % 6 === 5) row[c] = 'w' // a blink
  }
  if (mood !== 'running' || frame % 2 === 1) {
    const top = rows[0]
    if (top) top[5] = mood === 'running' ? 'A' : '.'
  }
  return rows.map(r => r.join(''))
}

const PALETTE = (tint: string, mood: Mood): Record<string, string> => ({
  d: '#1f2328',
  w: '#e9eef2',
  e: '#1f2328',
  x: '#e5484d',
  b: mood === 'failed' ? '#8b8f94' : tint,
  a: '#ffd166',
  A: '#ff8a3d',
  t: '#b7c0c8',
  h: '#8a5a3b',
})

/** The sprite as SVG rects, at (x, y) with `px` pixels per cell. */
export function spriteSvg(rows: string[], tint: string, mood: Mood, x: number, y: number, px: number): string {
  const pal = PALETTE(tint, mood)
  let out = ''
  rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      const fill = pal[row[c] ?? '.']
      if (fill) out += `<rect x="${x + c * px}" y="${y + r * px}" width="${px}" height="${px}" fill="${fill}"/>`
    }
  })
  return out
}

/** A small terminal sprite: 7×4 pixels drawn as two rows of half blocks. */
export function miniRows(tool: Tool, mood: Mood, frame: number): string[] {
  const eye = mood === 'failed' ? 'x' : mood === 'done' ? 'w' : frame % 6 === 5 ? 'w' : 'e'
  const light = mood === 'running' ? (frame % 2 ? 'A' : 'a') : '.'
  const toolTop = tool === 'hammer' ? (mood === 'running' && frame % 2 ? '.' : 't') : 't'
  const toolBot = tool === 'hammer' ? (mood === 'running' && frame % 2 ? 't' : 'h') : 'h'
  return [`...${light}...`, `.d${eye}w${eye}d${toolTop}`, `.dwwwd${toolBot}`, `.bbbbb.`]
}

/** Pairs of mini rows as [fg, bg] colors per terminal cell (upper half block). */
export function miniCells(rows: string[], tint: string, mood: Mood): Array<Array<{ fg?: string; bg?: string }>> {
  const pal = PALETTE(tint, mood)
  const out: Array<Array<{ fg?: string; bg?: string }>> = []
  for (let r = 0; r < rows.length; r += 2) {
    const top = rows[r] ?? ''
    const bot = rows[r + 1] ?? ''
    const line: Array<{ fg?: string; bg?: string }> = []
    for (let c = 0; c < Math.max(top.length, bot.length); c++) {
      line.push({ fg: pal[top[c] ?? '.'], bg: pal[bot[c] ?? '.'] })
    }
    out.push(line)
  }
  return out
}

const FONT = 'ui-sans-serif, -apple-system, Segoe UI, Roboto, sans-serif'

/** Escape text for SVG. */
export function xml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Cut `s` to about `maxW` pixels at `size`, with an ellipsis. */
export function fit(s: string, size: number, maxW: number): string {
  const max = Math.max(1, Math.floor(maxW / (size * 0.56)))
  return s.length <= max ? s : s.slice(0, Math.max(1, max - 1)) + '…'
}

export type Card = {
  title: string
  role: string
  roleColor: string
  meta: string
  left: string
  right: string
  pct: number
  tint: string
  mood: Mood
  tool: Tool
  frame: number
}

export const CARD_H = 66

const STYLE = `<style>.t{fill:#e8eaed}.s{fill:#9aa0a6}.k{fill:#3c4043}.ln{stroke:#3c4043}
@media (prefers-color-scheme: light){.t{fill:#1f2328}.s{fill:#5f6368}.k{fill:#e3e5e8}.ln{stroke:#e3e5e8}}</style>`

/** One run as a card: avatar, title, role and model, progress text, stats, bar, status mark. */
export function cardSvg(W: number, c: Card): string {
  const textX = 50
  const textW = W - textX - 24
  const fillW = Math.round((textW * Math.max(0, Math.min(100, c.pct))) / 100)
  const barColor = c.mood === 'failed' ? '#e5484d' : c.tint
  const mark =
    c.mood === 'running'
      ? `<circle cx="${W - 10}" cy="14" r="${c.frame % 2 ? 4 : 3}" fill="${c.tint}"/>`
      : c.mood === 'done'
        ? `<path d="M${W - 16} 14 l4 4 l8 -9" stroke="#3fb950" stroke-width="2" fill="none"/>`
        : `<path d="M${W - 15} 9 l9 9 M${W - 6} 9 l-9 9" stroke="#e5484d" stroke-width="2"/>`
  const rightW = Math.min(textW * 0.55, c.right.length * 11 * 0.56 + 4)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${CARD_H}" viewBox="0 0 ${W} ${CARD_H}">${STYLE}
${spriteSvg(spriteRows(c.tool, c.mood, c.frame), c.tint, c.mood, 4, 12, 3)}
<text class="t" x="${textX}" y="18" font-family="${FONT}" font-size="13" font-weight="600">${xml(fit(c.title, 13, textW - 6))}</text>
<text x="${textX}" y="34" font-family="${FONT}" font-size="11"><tspan fill="${c.roleColor}">${xml(c.role)}</tspan><tspan class="s"> ${xml(fit(c.meta, 11, textW - c.role.length * 7))}</tspan></text>
<text class="t" x="${textX}" y="49" font-family="${FONT}" font-size="11">${xml(fit(c.left, 11, textW - rightW - 8))}</text>
<text class="s" x="${textX + textW}" y="49" text-anchor="end" font-family="${FONT}" font-size="11">${xml(c.right)}</text>
<rect class="k" x="${textX}" y="55" width="${textW}" height="4" rx="2"/><rect x="${textX}" y="55" width="${fillW}" height="4" rx="2" fill="${barColor}"/>
${mark}
<line class="ln" x1="0" y1="${CARD_H - 0.5}" x2="${W}" y2="${CARD_H - 0.5}"/></svg>`
}
