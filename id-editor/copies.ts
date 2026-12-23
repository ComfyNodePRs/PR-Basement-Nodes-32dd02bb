import type { Row } from './graph'

export const EDITOR = 'BasementNodeIDEditor'
export type Prompt = Record<string, { class_type: string; inputs: Record<string, unknown> }>
export type Changes = Record<string, string>

export function renamePrompt(prompt: Prompt, changes: Changes): Prompt {
  // Only top-level keys and direct API input links are IDs. String widgets,
  // metadata and ComfyUI's wrapped array literals must stay byte-for-byte intact.
  const nodes = Object.entries(prompt).filter(([, node]) => node.class_type !== EDITOR)
  if (!nodes.length) throw Error('This workflow has no executable nodes.')
  const keys = new Set(nodes.map(([id]) => id))
  const next = (id: string) => Object.hasOwn(changes, id) ? changes[id] : id
  const result: Prompt = Object.create(null)
  for (const [id, node] of nodes) {
    const key = next(id)
    if (Object.hasOwn(result, key)) throw Error('Duplicate API ID ' + key)
    const copy = structuredClone(node)
    for (const input of Object.values(copy.inputs)) {
      if (!Array.isArray(input) || input.length !== 2 || !Number.isInteger(input[1])) continue
      const from = String(input[0])
      if (!keys.has(from)) throw Error('Broken API link from #' + from + ' to #' + id)
      if (from !== next(from)) input[0] = next(from)
    }
    result[key] = copy
  }
  return result
}

// Reject stale edits without treating panning or moving nodes as ID changes.
export function topology(graph: any): string {
  return JSON.stringify([graph, ...(graph.definitions?.subgraphs ?? [])].map(g => [
    g.id, g.nodes.map((n: any) => [n.id, n.type, n.title, n.mode]), g.links, g.floatingLinks
  ]))
}

export function withoutEditor(graph: any) {
  const g = structuredClone(graph)
  for (const scope of [g, ...(g.definitions?.subgraphs ?? [])]) {
    scope.nodes = scope.nodes.filter((n: any) => n.type !== EDITOR)
  }
  return g
}

export function newId(): string {
  // crypto.randomUUID is unavailable over HTTP on a LAN.
  if (crypto.randomUUID) return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  return Array.from(bytes, (b, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') +
    b.toString(16).padStart(2, '0')).join('')
}

export function shortName(name?: string) {
  return (name || 'Workflow').split(/[\\/]/).pop()!.replace(/\.json$/i, '').slice(0, 97)
}

export function validName(name: string) {
  const s = name.trim()
  return !!s && !/[<>:"/\\|?*\x00-\x1f]/.test(s) && !/^\.+$|\.$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s)
}

export function rowChanges(rows: Row[], edits: Changes) {
  return rows.filter(row => edits[row.key] && edits[row.key] !== row.id)
}

export function download(name: string, value: unknown) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], {type: 'application/json'}))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}
