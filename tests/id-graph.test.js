import { describe, it, expect } from 'vitest'
import { planGraph } from '../id-editor/graph.ts'

function canvas() {
  return {
    id: 'main', last_node_id: 500, last_link_id: 99,
    nodes: [
      { id: 1, type: 'EmptyLatentImage', title: 'Latent', outputs: [{ name: 'LATENT', links: [1] }] },
      { id: '2', type: 'KSampler', inputs: [{ name: 'latent', link: 1 }], widgets_values: [1, '1', '2'] },
      { id: 3, type: 'BasementNodeIDEditor' },
    ],
    links: [[1, '1', 0, 2, 0, 'LATENT']],
    floatingLinks: [{id: 4, origin_id: 1, origin_slot: 0, target_id: -1, target_slot: -1}],
    groups: [{nodes: [1, '2']}],
    extra: {
      linearData: { inputs: [['main:2:seed', 'seed', {height: 42}], [2, 'steps']], outputs: ['2'] },
      ue_links: [{upstream: '1', downstream: 2, controller: 1, downstream_slot: 1}],
      unknown: { label: 1, nested: ['1'] },
    },
  }
}

function nested() {
  const w = canvas()
  const container = id => ({
    id, type: 'outer',
    properties: { proxyWidgets: [['11', 'steps']], previewExposures: [{sourceNodeId: '11'}] },
  })
  w.nodes.push(container(5), container(6))
  w.nodes[0].properties = { basementPreviewSampler: '5:11:12' }
  w.definitions = {
    subgraphs: [
      {
        id: 'outer', name: 'Detail', state: {lastNodeId: 13},
        nodes: [{id: 11, type: 'inner'}],
        widgets: [{id: 11, name: 'steps'}],
        links: [
          {id: 1, origin_id: -10, origin_slot: 0, target_id: 11, target_slot: 0},
          {id: 2, origin_id: 11, origin_slot: 0, target_id: -20, target_slot: 0},
        ],
        definitions: { subgraphs: [{
          id: 'inner', name: 'Sampler', state: {lastNodeId: 900},
          nodes: [{id: 12, type: 'KSampler'}], links: [[12, -10, 0, '12', 0, 'MODEL']],
        }] },
      },
    ],
  }
  w.extra.linearData.inputs.push(['inner:12:seed', 'seed'])
  return w
}

describe('Manual node ID plans', () => {
  it('swaps IDs in one pass, previews links, preserves literals and never edits the source', () => {
    const w = canvas()
    const original = JSON.stringify(w)
    const plan = planGraph(w, {'main:1': '2', 'main:2': '1'})
    expect(plan.errors).toEqual({})
    expect(plan.rows.map(r => r.id)).toEqual(['1', '2'])
    expect(plan.renames).toEqual({'1': '2', '2': '1'})
    expect(plan.wires).toHaveLength(2)
    expect(plan.wires[0]).toMatchObject({ from: '1', to: '2', nextFrom: '2', nextTo: '1' })
    expect(plan.wires[0].label).toContain('LATENT')
    const out = plan.apply()
    expect(out.nodes.map(n => n.id)).toEqual([2, '1'])
    expect(out.nodes[1].widgets_values).toEqual([1, '1', '2'])
    expect(out.nodes[0].outputs[0].links).toEqual([1])
    expect(out.links).toEqual([[1, '2', 0, 1, 0, 'LATENT']])
    expect(out.floatingLinks[0]).toMatchObject({origin_id: 2, target_id: -1})
    expect(out.groups[0].nodes).toEqual([2, '1'])
    expect(out.extra.linearData).toEqual({inputs: [['main:1:seed', 'seed', {height: 42}], [1, 'steps']], outputs:['1']})
    expect(out.extra.ue_links[0]).toEqual({upstream: '2', downstream: 1, controller: 2, downstream_slot: 1})
    expect(out.extra.unknown).toEqual(w.extra.unknown)
    expect(out.last_node_id).toBe(500)
    expect(out.last_link_id).toBe(99)
    out.extra.unknown.label = 50
    expect(plan.apply().extra.unknown.label).toBe(1)
    expect(JSON.stringify(w)).toBe(original)
  })

  it('does nothing when no IDs were changed and strips the editor itself from the copy', () => {
    const plan = planGraph(canvas(), {'main:1': '', 'main:2':'2'})
    expect(plan.wires).toEqual([])
    expect(plan.renames).toEqual({})
    expect(plan.apply().nodes.map(n => n.id)).toEqual([1, '2'])
  })

  it.each(['0', '-1', '01', '2.3', '1e5', '1:4', 'abc', '9007199254740992'])('rejects %s', value => {
    const plan = planGraph(canvas(), {'main:2':value})
    expect(Object.keys(plan.errors)).toEqual(['main:2'])
    expect(plan.apply).toThrow()
  })

  it('blocks collisions with another final ID or the editor', () => {
    const duplicate = planGraph(canvas(), {'main:2': '1'})
    expect(Object.keys(duplicate.errors).sort()).toEqual(['main:1', 'main:2'])
    expect(duplicate.apply).toThrow()
    const reserved = planGraph(canvas(), {'main:2':'3'})
    expect(Object.keys(reserved.errors)).toEqual(['main:2'])
    expect(reserved.apply).toThrow()
  })

  it('remaps a definition once and updates all nested execution paths, slots and previews', () => {
    const w = nested()
    const plan = planGraph(w, {'main:5':'9', 'outer:11':'10', 'inner:12':'600'})
    expect(plan.rows.find(r=>r.id==='11').container).toBe(true)
    expect(plan.rows.find(r=>r.id==='12').paths).toEqual(['5:11:12', '6:11:12'])
    expect(plan.renames).toEqual({
      '5':'9', '5:11':'9:10', '5:11:12':'9:10:600', '6:11':'6:10', '6:11:12':'6:10:600',
    })
    expect(plan.wires).toHaveLength(6)
    const out = plan.apply()
    const outer = out.definitions.subgraphs[0]
    const inner = outer.definitions.subgraphs[0]
    expect(out.nodes[0].properties.basementPreviewSampler).toBe('9:10:600')
    for (const n of out.nodes.filter(n=>n.type==='outer')) {
      expect(n.properties.proxyWidgets).toEqual([['10','steps']])
      expect(n.properties.previewExposures[0].sourceNodeId).toBe('10')
    }
    expect(outer.widgets[0].id).toBe(10)
    expect(outer.links[0]).toMatchObject({origin_id:-10, target_id:10})
    expect(outer.links[1]).toMatchObject({origin_id:10, target_id:-20})
    expect(inner.links[0]).toEqual([12,-10,0,'600',0,'MODEL'])
    expect(out.extra.linearData.inputs[2][0]).toBe('inner:600:seed')
    expect(out.last_node_id).toBe(600)
    expect(outer.state.lastNodeId).toBe(600)
    expect(inner.state.lastNodeId).toBe(900)
    expect(planGraph(out).rows.find(r=>r.id==='600').paths).toEqual(['6:10:600','9:10:600'])
  })

  it('separates copy identity and removes the editor from App Mode and group references', () => {
    const w = nested()
    w.extra.comfyui_mcp = {workflow_uuid: 'old-panel-id'}
    w.extra.linearData.inputs.push(['main:3:editor', 'editor'], ['main:12:seed', 'seed'], [12,'steps'])
    w.extra.linearData.outputs.push('main:2', '3')
    w.groups[0].nodes.push(3)
    const plan = planGraph(w, {'main:2':'44', 'inner:12':'42'})
    const copy = plan.apply('new-uuid')
    expect(copy.id).toBe('new-uuid')
    expect(copy.extra.comfyui_mcp.workflow_uuid).toBe('new-uuid')
    expect(copy.extra.linearData.inputs.map(e => e[0])).toEqual(['new-uuid:44:seed', 44, 'inner:42:seed', 'new-uuid:42:seed',42])
    expect(copy.extra.linearData.outputs).toEqual(['44', 'new-uuid:44'])
    expect(copy.groups[0].nodes).toEqual([1,'44'])
    expect(w.extra.comfyui_mcp.workflow_uuid).toBe('old-panel-id')
    expect(() => plan.apply('inner')).toThrow(/fresh/)
  })

  it('reserves final IDs across root and definitions to avoid ComfyUI reassigning them on import', () => {
    expect(planGraph(nested(), {'inner:12':'1'}).apply).toThrow()
    expect(planGraph(nested(), {'inner:12':'1', 'main:1':'12'}).apply).not.toThrow()
  })

  it('rejects malformed graphs before exporting anything', () => {
    expect(() => planGraph({})).toThrow()
    const w = canvas()
    w.links[0][1] = 40
    expect(() => planGraph(w)).toThrow(/endpoint/i)
    w.links[0][1] = 3
    expect(() => planGraph(w)).toThrow(/disconnect/i)
    const cycle = nested()
    cycle.definitions.subgraphs[0].nodes[0].type = 'outer'
    expect(() => planGraph(cycle)).toThrow(/circular/i)
  })
})
