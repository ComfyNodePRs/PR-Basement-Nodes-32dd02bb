import { beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from './comfy_app_stub.js';
import { markManagerTarget, receiveManagerLoras } from '../web/basement_lora_manager_bridge.js';

function target(id, graph) {
  return { id, comfyClass: 'BasementLoraLoader', graph, properties: {}, setDirtyCanvas: vi.fn(),
    widgets: [{ name: 'loras', value: [{ name: 'off', active: false, strength: 0.6, clipStrength: 0 }], callback: vi.fn() }] };
}

describe('LoRA Manager handoff', () => {
  let root, child, main, nested;
  beforeEach(() => {
    root = { id: 'root', _nodes: [], change: vi.fn(), _subgraphs: new Map() };
    child = { id: 'child', _nodes: [], change: vi.fn() };
    main = target(7, root);
    nested = target(7, child);
    root._nodes.push(main, { id: 8, comfyClass: 'Lora Loader (LoraManager)', widgets: [] });
    child._nodes.push(nested);
    root._subgraphs.set('child', child);
    app.graph = root;
  });
  it('marks the target without changing its node type', () => {
    markManagerTarget(main);
    expect(main.properties.lm_marker_role).toBe('basement_lora_target');
    expect(main.comfyClass).toBe('BasementLoraLoader');
  });
  it('also registers and sends to the Dealer without changing its type', () => {
    main.comfyClass = 'BasementLoraDealer';
    markManagerTarget(main);
    expect(main.properties.lm_marker_role).toBe('basement_lora_target');
    receiveManagerLoras({ node_id: 7, graph_id: 'root', lora_code: '<lora:dealer:0.8:0>', mode: 'append' });
    expect(main.widgets[0].value[1]).toMatchObject({ name: 'dealer', strength: 0.8, clipStrength: 0 });
    expect(main.comfyClass).toBe('BasementLoraDealer');
  });
  it('replaces only the selected Dealer group and leaves other groups intact', () => {
    main.comfyClass = 'BasementLoraDealer';
    main.properties.dealerGroups = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
    main.properties.dealerTargetGroup = 'b';
    main.widgets[0].value = [{ name: 'same', group: 'a', active: false, strength: 0.2, clipStrength: 0 }, { name: 'old', group: 'b', active: true }];
    receiveManagerLoras({ node_id: 7, graph_id: 'root', lora_code: '<lora:same:0.8:0>', mode: 'replace' });
    expect(main.widgets[0].value).toHaveLength(2);
    expect(main.widgets[0].value[0]).toMatchObject({ name: 'same', group: 'a', active: false, strength: 0.2, clipStrength: 0 });
    expect(main.widgets[0].value[1]).toMatchObject({ name: 'same', group: 'b', active: true, strength: 0.8, clipStrength: 0 });
  });
  it('appends to the selected subgraph target and preserves disabled entries and zero CLIP', () => {
    receiveManagerLoras({ node_id: 7, graph_id: 'child', lora_code: '<lora:new:0.8:0>', mode: 'append' });
    expect(main.widgets[0].value).toHaveLength(1);
    expect(nested.widgets[0].value).toHaveLength(2);
    expect(nested.widgets[0].value[0]).toMatchObject({ active: false, clipStrength: 0 });
    expect(nested.widgets[0].value[1]).toMatchObject({ name: 'new', strength: 0.8, clipStrength: 0 });
    expect(child.change).toHaveBeenCalledOnce();
  });
  it('replaces only the explicit target', () => {
    receiveManagerLoras({ id: '7', graph_id: 'root', lora_code: '<lora:replacement:1>', mode: 'replace' });
    expect(main.widgets[0].value.map(item => item.name)).toEqual(['replacement']);
    expect(nested.widgets[0].value[0].name).toBe('off');
  });
  it('broadcasts only to enabled Basement nodes', () => {
    nested.mode = 4;
    receiveManagerLoras({ id: -1, lora_code: '<lora:new:1>', mode: 'append' });
    expect(main.widgets[0].value).toHaveLength(2);
    expect(nested.widgets[0].value).toHaveLength(1);
  });
});
