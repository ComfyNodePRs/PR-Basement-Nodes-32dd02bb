import { app } from '../../scripts/app.js'
import { api } from '../../scripts/api.js'
import { backup } from './backup'
import { planGraph } from './graph'
import { download, newId, renamePrompt, shortName, topology, validName, withoutEditor, type Changes } from './copies'

export type Destination = 'api' | 'workflow'
export type Snapshot = { graph: any; stamp: string; name: string }

export function editorHost(active: () => boolean) {
  function read(): Snapshot {
    if (!active()) throw Error('Add the editor to the main workflow canvas.')
    // Use the same JSON boundary as ComfyUI. Vue widgets can contain proxies
    // which cannot be passed directly to structuredClone.
    const graph = JSON.parse(JSON.stringify(app.rootGraph.serialize()))
    const name = shortName(app.extensionManager?.workflow?.activeWorkflow?.filename)
    return {graph, name, stamp: topology(graph)}
  }

  function check(stamp: string) {
    const live = read()
    if (live.stamp !== stamp) throw Error('The graph changed. Refresh the list and review the IDs again.')
    return live
  }

  function locate(path: string) {
    if (!active()) return
    const target = app.canvas.graph.getNodeById(path.split(':')[0])
    if (target) app.canvas.centerOnNode(target)
  }

  function subscribe(onChange: () => void) {
    const events = app.rootGraph?.events
    let frame = 0
    const changed = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => { if (active()) onChange() })
    }
    const names = ['node:added', 'node:removed', 'configured']
    for (const name of names) events?.addEventListener(name, changed)
    return () => {
      cancelAnimationFrame(frame)
      for (const name of names) events?.removeEventListener(name, changed)
    }
  }

  async function create(stamp: string, edits: Changes, destination: Destination, name: string) {
    const source = check(stamp)
    const base = shortName(name.trim()).trim()
    if (!validName(name) || !validName(base)) throw Error('Use a filename without slashes or special characters.')
    const plan = planGraph(source.graph, edits)
    if (Object.keys(plan.errors).length) throw Error('Resolve the highlighted IDs first.')
    const original = withoutEditor(source.graph)
    const snapshot = { name: source.name + ' - original.json', graph: original }
    if (destination === 'api') {
      const {output} = await app.graphToPrompt()
      check(stamp)
      const next = renamePrompt(JSON.parse(JSON.stringify(output)), plan.renames)
      if (!Object.keys(output).some(id => plan.renames[id])) {
        throw Error('No edited nodes are executable. Save an editable copy instead.')
      }
      await backup(snapshot)
      download(base.replace(/\.api$/i, '') + '.api.json', next)
      return 'API copy downloaded'
    }
    const copy = { ...plan.apply(newId()), revision: 0 }
    await backup(snapshot)
    const path = 'workflows/' + base + '.json'
    const result = await api.storeUserData(path, copy, {
      overwrite: false, stringify: true, throwOnError: false
    })
    if (result.status === 409) throw Error('That filename already exists. Choose a new name.')
    if (!result.ok) throw Error('ComfyUI could not save the copy (HTTP ' + result.status + ').')
    const store = app.extensionManager?.workflow
    try {
      await store?.syncWorkflows?.()
    } catch {
      return 'Copy saved. Refresh the Workflows list.'
    }
    return 'Saved in Workflows as ' + base + '.json'
  }
  return {read, check, locate, create, subscribe}
}
export type Host = ReturnType<typeof editorHost>
