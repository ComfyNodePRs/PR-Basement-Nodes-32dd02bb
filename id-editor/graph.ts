export interface Row {
  key: string
  id: string
  name: string
  type: string
  scope: string
  paths: string[]
  container: boolean
}

export interface Wire {
  from: string
  to: string
  nextFrom: string
  nextTo: string
  label: string
}

type Id = number | string
type Link = [Id, Id, number, Id, number, ...unknown[]] | {
  origin_id: Id; origin_slot: number; target_id: Id; target_slot: number
}
type CanvasNode = {
  id: Id; title?: string; type: string
  inputs?: {name: string}[]; outputs?: {name: string}[]
  properties?: {
    proxyWidgets?: [Id, ...unknown[]][]
    previewExposures?: {sourceNodeId: Id}[]
    basementPreviewSampler?: Id
  }
}
type Graph = {
  id?: string; name?: string; last_node_id?: number; state?: {lastNodeId?: number}
  nodes: CanvasNode[]; links?: Link[]; floatingLinks?: Link[]
  definitions?: {subgraphs?: Graph[]}
  widgets?: {id: Id}[]
  groups?: {nodes?: Id[]}[]
  extra?: {
    comfyui_mcp?: {workflow_uuid?: string}
    linearData?: {inputs?: [Id, ...unknown[]][]; outputs?: Id[]}
    ue_links?: {upstream: Id; downstream: Id; controller: Id}[]
  }
}

const EDITOR = 'BasementNodeIDEditor'
const join = (prefix: string, id: Id) => prefix ? prefix + ':' + id : String(id)
const asId = (id: Id, next?: string) => next === undefined ? id : typeof id === 'number' ? Number(next) : next

function graphs(graph: Graph): Graph[] {
  if (!Array.isArray(graph?.nodes)) throw new Error('Expected an editable ComfyUI workflow.')
  return [graph, ...(graph.definitions?.subgraphs ?? []).flatMap(graphs)]
}

function createScope(graph: Graph, index: number) {
  const name = index === 0 ? 'Main' : graph.name || 'Subgraph ' + index
  const nodes = new Map<string, CanvasNode>()
  for (const node of graph.nodes) {
    const id = String(node?.id)
    if (typeof node?.type !== 'string' || !node.type ||
        !(typeof node.id === 'string' || Number.isSafeInteger(node.id)) ||
        !id || id.includes(':') || nodes.has(id)) {
      throw new Error('Invalid or duplicate source ID in ' + name + ' (#' + id + ').')
    }
    nodes.set(id, node)
  }
  const changes = new Map<string, string>()
  const replace = (id: Id) => asId(id, changes.get(String(id)))
  return { graph, name, nodes, changes, replace, rows: [] as Row[] }
}
type Scope = ReturnType<typeof createScope>

function describePort(scope: Scope, id: Id, field: 'inputs' | 'outputs', slot: number) {
  const node = scope.nodes.get(String(id))
  const name = node?.title || node?.type || (String(id) === '-10' ? 'Input' : 'Output')
  return name + ' · ' + (node?.[field]?.[slot]?.name || 'slot ' + slot)
}

function visitWires(scope: Scope, before: string, after: string, wires: Wire[]) {
  for (const list of [scope.graph.links, scope.graph.floatingLinks]) {
    for (const link of list ?? []) {
      const [src, out, dst, input] = Array.isArray(link)
        ? [link[1], link[2], link[3], link[4]]
        : [link.origin_id, link.origin_slot, link.target_id, link.target_slot]
      for (const id of [src, dst]) {
        if (scope.nodes.get(String(id))?.type === EDITOR) throw new Error('Disconnect the ID editor before exporting.')
        if (scope.nodes.has(String(id)) || list === scope.graph.floatingLinks) continue
        if (String(id) !== '-10' && String(id) !== '-20') {
          throw new Error('Missing link endpoint #' + id + ' in ' + scope.name + '.')
        }
      }
      const from = join(before, src), to = join(before, dst)
      const nextFrom = join(after, scope.replace(src)), nextTo = join(after, scope.replace(dst))
      if (from !== nextFrom || to !== nextTo) {
        const label = describePort(scope, src, 'outputs', out) + ' → ' + describePort(scope, dst, 'inputs', input)
        wires.push({from, to, nextFrom, nextTo, label})
      }
    }
  }
}

// Only rewrite schema-defined references. Widget literals, link IDs, slot indices,
// titles and custom extension data can all happen to equal a node ID.
type References = {
  root: Scope; definitions: Map<string, Scope>; byGraphId: Map<string, Scope>
  byNodeId: Map<string, Scope>; renames: Record<string, string>; maxId: number; copyUuid?: string
}
function rewrite(graph: Graph, scope: Scope, refs: References) {
  const { root, definitions, byGraphId, renames, maxId, copyUuid } = refs
  const {replace} = scope
  if (scope === root && copyUuid) {
    graph.id = copyUuid
    const metadata = graph.extra?.comfyui_mcp
    if (metadata?.workflow_uuid) metadata.workflow_uuid = copyUuid
  }
  const editor = (id: Id) => scope.nodes.get(String(id))?.type === EDITOR
  graph.nodes = graph.nodes.filter(node => node.type !== EDITOR)
  for (const node of graph.nodes) {
    node.id = replace(node.id)
    const props = node.properties
    if (!props) continue
    const child = definitions.get(node.type)
    if (child) {
      for (const entry of props.proxyWidgets ?? []) entry[0] = child.replace(entry[0])
      for (const item of props.previewExposures ?? []) item.sourceNodeId = child.replace(item.sourceNodeId)
    }
    const sampler = props.basementPreviewSampler
    if (sampler != null) props.basementPreviewSampler = asId(sampler, renames[sampler])
  }
  for (const link of [...graph.links ?? [], ...graph.floatingLinks ?? []]) {
    if (Array.isArray(link)) {
      link[1] = replace(link[1])
      link[3] = replace(link[3])
    } else {
      link.origin_id = replace(link.origin_id)
      link.target_id = replace(link.target_id)
    }
  }
  for (const item of graph.widgets ?? []) item.id = replace(item.id)
  for (const group of graph.groups ?? []) {
    if (Array.isArray(group.nodes)) group.nodes = group.nodes.filter(id => !editor(id)).map(replace)
  }
  for (const link of graph.extra?.ue_links ?? []) {
    link.upstream = replace(link.upstream)
    link.downstream = replace(link.downstream)
    link.controller = replace(link.controller)
  }
  function localRef(id: Id, preferred: Scope) {
    const key = String(id)
    const owner = preferred.nodes.has(key) ? preferred : refs.byNodeId.get(key)
    if (owner?.nodes.get(key)?.type === EDITOR) return null
    return owner ? owner.replace(id) : asId(id, renames[key])
  }
  const linearRef = (id: Id): Id | null => {
    // App Mode uses the root graph UUID even for widgets owned by a subgraph.
    const [graphId, localId, ...rest] = String(id).split(':')
    const owner = byGraphId.get(graphId)
    if (owner && localId) {
      const nextId = localRef(localId, owner)
      if (nextId === null) return null
      const uuid = owner === root && copyUuid ? copyUuid : graphId
      return [uuid, nextId, ...rest].join(':')
    }
    return localRef(id, scope)
  }
  const app = graph.extra?.linearData
  if (app?.inputs) app.inputs = app.inputs.filter(entry => {
    const ref = linearRef(entry[0])
    if (ref === null) return false
    entry[0] = ref
    return true
  })
  if (app?.outputs) app.outputs = app.outputs.map(linearRef).filter((id): id is Id => id !== null)
  if (graph.state) graph.state.lastNodeId = Math.max(graph.state.lastNodeId ?? 0, maxId)
  if ('last_node_id' in graph || !graph.state) graph.last_node_id = Math.max(graph.last_node_id ?? 0, maxId)
}

export function planGraph(workflow: Graph, edits: Record<string, string> = {}) {
  const scopes = graphs(workflow).map(createScope)
  const definitions = new Map<string, Scope>()
  const byGraphId = new Map<string, Scope>()
  const byNodeId = new Map<string, Scope>()
  for (const scope of scopes) {
    const id = scope.graph.id
    if ((scope !== scopes[0] && !id) || (id && byGraphId.has(id))) throw new Error('Invalid or duplicate graph ID.')
    if (id) {
      byGraphId.set(id, scope)
      if (scope !== scopes[0]) definitions.set(id, scope)
    }
  }
  const errors: Record<string, string> = Object.create(null)
  const renames: Record<string, string> = Object.create(null)
  const wires: Wire[] = []
  // ComfyUI deduplicates local IDs across definitions on import. Detect final
  // collisions globally, after all edits, so swaps require no temporary ID.
  const owners = new Map<string, Row | null>()
  let maxId = 0
  for (const scope of scopes) {
    for (const [id, node] of scope.nodes) {
      byNodeId.set(id, scope)
      const key = (scope.graph.id || 'main') + ':' + id
      const child = definitions.get(node.type)
      const name = node.title || child?.name || node.type
      const row = node.type === EDITOR ? null : {
        key, id, name, type: node.type, scope: scope.name, paths: [], container: !!child
      }
      if (row) scope.rows.push(row)
      const edit = row && edits[key]?.trim()
      if (edit && edit !== id) {
        if (!/^[1-9]\d*$/.test(edit) || !Number.isSafeInteger(Number(edit) + 1)) {
          errors[key] = 'Enter a positive whole ID without leading zeros.'
        } else scope.changes.set(id, edit)
      }
      const next = scope.changes.get(id) ?? id
      if (Number.isSafeInteger(Number(next))) maxId = Math.max(maxId, Number(next))
      const owner = owners.get(next)
      if (owner !== undefined) {
        if (owner) errors[owner.key] = 'ID ' + next + ' is also used by ' + name + '.'
        if (row) errors[key] = 'ID ' + next + ' is also used by ' + (owner?.name || 'the editor') + '.'
      } else owners.set(next, row)
    }
    scope.rows.sort((a, b) => Number(a.id) - Number(b.id))
  }

  // One definition can be instantiated repeatedly. Each instance contributes
  // its own execution paths, but there is only one editable row per local ID.
  const stack = new Set<Scope>()
  function visit(scope: Scope, before: string, after: string) {
    if (stack.has(scope)) throw new Error('Circular subgraph definition.')
    stack.add(scope)
    visitWires(scope, before, after, wires)
    for (const row of scope.rows) {
      const path = join(before, row.id)
      const next = join(after, scope.replace(row.id))
      row.paths.push(path)
      if (next !== path) renames[path] = next
      const child = definitions.get(row.type)
      if (child) visit(child, path, next)
    }
    stack.delete(scope)
  }
  visit(scopes[0], '', '')
  const rows = scopes.flatMap(scope => scope.rows)
  function apply(copyUuid?: string) {
    if (Object.keys(errors).length) throw new Error('Resolve the highlighted IDs before exporting.')
    if (copyUuid && byGraphId.has(copyUuid)) throw new Error('Use a fresh workflow ID for the copy.')
    const copy = structuredClone(workflow)
    const refs = {root: scopes[0], definitions, byGraphId, byNodeId, renames, maxId, copyUuid}
    graphs(copy).forEach((graph, index) => rewrite(graph, scopes[index], refs))
    return copy
  }
  return {rows, errors, wires, renames, apply}
}
