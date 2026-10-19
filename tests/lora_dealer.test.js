import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from './comfy_api_stub.js';
import { addDealer, copyLoadersToDealer } from '../web/lora_dealer.js';
import { capturePreset, readPreset } from '../web/lora_dealer_state.js';

function createDealer(properties = { dealerGroups: [{ id: 'a', name: 'Helpers' }, { id: 'b', name: 'People' }] }) {
  const node = { properties, size: [740, 540], widgets: [], comfyClass: 'BasementLoraDealer',
    graph: { change: vi.fn(), links: new Map() }, setDirtyCanvas: vi.fn(),
    setSize(size) { this.size = size; },
    addDOMWidget(name, type, element, options) {
      document.body.append(element);
      const widget = Object.defineProperty({ name, element, callback: vi.fn(), computeLayoutSize: () => ({ minWidth: 0, minHeight: 260 }) }, 'value', { get: options.getValue, set: options.setValue });
      this.widgets.push(widget);
      return widget;
    },
  };
  const { widget } = addDealer(node);
  widget.value = [
    { name: 'helper.safetensors', active: false, strength: 0.7, clipStrength: 0, group: 'a' },
    { name: 'person.safetensors', active: true, strength: 1.2, clipStrength: 1.2, group: 'b' },
  ];
  const root = widget.element;
  const click = text => [...root.querySelectorAll('button')].find(button => button.textContent === text).click();
  return { node, widget, root, click };
}

describe('Basement Lora Dealer', () => {
  beforeEach(() => {
    document.body.replaceChildren();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
    HTMLElement.prototype.hidePopover = vi.fn();
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    api.fetchApi.mockResolvedValue({ ok: true, json: async () => ({ success: false }) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('uses one toolbar and hides all group headings in active-only view', () => {
    const { root, widget, click } = createDealer();
    expect(root.querySelectorAll('.basement-lora-tools')).toHaveLength(1);
    expect(root.querySelectorAll('.dealer-group')).toHaveLength(2);
    const saved = widget.value;
    click('Active only');
    expect(root.querySelectorAll('.dealer-group')).toHaveLength(0);
    expect(root.querySelectorAll('.basement-lora-card')).toHaveLength(1);
    expect(root.querySelector('.basement-lora-card').dataset.name).toBe('person.safetensors');
    expect(widget.value).toEqual(saved);
    root.querySelector('.basement-lora-controls button[aria-pressed]').click();
    expect(root.querySelectorAll('.basement-lora-card')).toHaveLength(0);
    click('Show all');
    expect(root.querySelectorAll('.dealer-group')).toHaveLength(2);
    expect(widget.value[1].active).toBe(false);
    widget.onRemove();
  });
  it('always offers a way to show disabled LoRAs after the last active card is turned off', () => {
    const { node, root, widget, click } = createDealer();
    node.properties.dealerGroups.forEach(group => { group.collapsed = true; });
    click('Active only');
    root.querySelector('.basement-lora-controls button[aria-pressed]').click();
    const toolbar = root.querySelector('.basement-lora-tools');
    expect(toolbar.querySelector('button[aria-label="Show all LoRAs"]').textContent).toBe('Show all');
    expect(root.querySelector('.dealer-empty button').textContent).toBe('Show all LoRAs');
    root.querySelector('.dealer-empty button').click();
    expect(node.properties.basementLoraActiveOnly).toBe(false);
    expect(node.properties.dealerGroups.every(group => group.collapsed === false)).toBe(true);
    expect(root.querySelectorAll('.basement-lora-card')).toHaveLength(2);
    expect(root.querySelector('.basement-lora-controls button[aria-pressed]').textContent).toBe('Off');
    root.querySelector('.basement-lora-controls button[aria-pressed]').click();
    expect(widget.value[0]).toMatchObject({ active: true, strength: 0.7, clipStrength: 0 });
    widget.onRemove();
  });

  it('customizes groups, moves LoRAs, and preserves values when a group is removed', () => {
    const { root, widget, node, click } = createDealer();
    const name = root.querySelector('input[aria-label="Group name"]');
    name.value = 'My helpers';
    name.dispatchEvent(new Event('change'));
    expect(node.properties.dealerGroups[0].name).toBe('My helpers');
    click('+ Group');
    expect(root.querySelectorAll('.dealer-group')).toHaveLength(3);
    root.querySelector('button[aria-label="Options for helper.safetensors"]').click();
    const move = root.querySelector('select[aria-label="Move LoRA to group"]');
    move.value = 'b';
    move.dispatchEvent(new Event('change'));
    expect(widget.value.find(entry => entry.name === 'helper.safetensors')).toMatchObject({ group: 'b', active: false, strength: 0.7, clipStrength: 0 });
    click('Remove group · keep LoRAs');
    expect(root.querySelectorAll('.dealer-group')).toHaveLength(2);
    expect(widget.value).toHaveLength(2);
    widget.onRemove();
  });

  it('keeps the flat execution order aligned with group order and sends to the selected group', () => {
    const { widget, node, click } = createDealer();
    click('Move down');
    expect(widget.value.map(entry => entry.group)).toEqual(['b', 'a']);
    node.properties.dealerTargetGroup = 'b';
    widget.value = [...widget.value, { name: 'new.safetensors', active: true, strength: -2, clipStrength: 0 }];
    expect(widget.value.map(entry => entry.name)).toEqual(['person.safetensors', 'new.safetensors', 'helper.safetensors']);
    expect(widget.value[1]).toMatchObject({ group: 'b', strength: -2, clipStrength: 0 });
    widget.onRemove();
  });
  it('moves a dragged LoRA to a group without changing its toggle or strengths', () => {
    const { root, widget } = createDealer();
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { getData: () => '0' } });
    root.querySelectorAll('.dealer-group-head')[1].dispatchEvent(drop);
    expect(widget.value.find(entry => entry.name === 'helper.safetensors')).toMatchObject({ group: 'b', active: false, strength: 0.7, clipStrength: 0 });
    expect(root.querySelectorAll('.dealer-group')[1].querySelectorAll('.basement-lora-card')).toHaveLength(2);
    widget.onRemove();
  });
  it('allows the same LoRA in separate groups with independent settings', async () => {
    const { node, root, widget } = createDealer();
    node.properties.dealerTargetGroup = 'b';
    api.fetchApi.mockImplementation(async url => ({ ok: true, json: async () => url.includes('relative-paths')
      ? { success: true, relative_paths: ['helper.safetensors'] } : { folders: [], success: false } }));
    root.querySelector('button[aria-label="Find LoRAs"]').click();
    await vi.waitFor(() => expect(root.querySelector('.basement-lora-results button')).not.toBeNull());
    const result = root.querySelector('.basement-lora-results button');
    expect(result.disabled).toBe(false);
    result.click();
    expect(widget.value.filter(entry => entry.name === 'helper.safetensors')).toHaveLength(2);
    expect(widget.value.find(entry => entry.group === 'a')).toMatchObject({ active: false, strength: 0.7, clipStrength: 0 });
    expect(widget.value.find(entry => entry.group === 'b' && entry.name === 'helper.safetensors')).toMatchObject({ active: true, strength: 1, clipStrength: 1 });
    widget.onRemove();
  });

  it('round-trips presets and restores a saved workflow without losing inactive LoRAs', () => {
    const { widget, node, root, click } = createDealer();
    const saved = capturePreset(node, widget.value);
    click('Presets…');
    root.querySelector('input[aria-label="Preset name"]').value = 'Portrait';
    click('Save preset');
    widget.value = [];
    click('Portrait');
    expect(widget.value).toEqual(saved.loras);
    const decoded = readPreset(JSON.parse(JSON.stringify(saved)));
    expect(decoded.loras[0]).toMatchObject({ active: false, clipStrength: 0 });
    const copy = createDealer(JSON.parse(JSON.stringify(node.properties)));
    copy.widget.value = saved.loras;
    expect(copy.widget.value).toEqual(saved.loras);
    expect(copy.root.querySelectorAll('.dealer-group')).toHaveLength(2);
    expect(() => readPreset({ groups: [] })).toThrow('preset');
    copy.widget.onRemove();
    widget.onRemove();
  });

  it('copies selected loaders in connection order without changing the originals', () => {
    const original = [{ name: 'same', active: false, strength: 0.7, clipStrength: 0 }];
    const first = { id: 1, title: 'Helper', pos: [200, 0], size: [200, 400], comfyClass: 'BasementLoraLoader', inputs: [{ name: 'model', link: 10 }], widgets: [{ name: 'loras', value: original }] };
    const second = { id: 2, title: 'Body', pos: [0, 0], size: [200, 400], comfyClass: 'BasementLoraLoader', inputs: [{ name: 'model', link: 11 }], widgets: [{ name: 'loras', value: [{ name: 'same', active: true, strength: 1 }] }] };
    const dealer = { pos: [], properties: {}, inputs: [{ name: 'model' }], widgets: [{ name: 'loras' }], setDirtyCanvas: vi.fn() };
    const connect = vi.fn();
    const graph = { links: new Map([[10, { origin_id: 9, origin_slot: 0 }], [11, { origin_id: 1, origin_slot: 0 }]]), add: vi.fn(), change: vi.fn(), getNodeById: () => ({ connect }) };
    first.graph = graph;
    second.graph = graph;
    vi.stubGlobal('LiteGraph', { createNode: () => dealer });
    copyLoadersToDealer(first, [second, first]);
    expect(dealer.properties.dealerGroups.map(group => group.name)).toEqual(['Helper', 'Body']);
    expect(dealer.widgets[0].value).toHaveLength(2);
    expect(dealer.widgets[0].value[0]).toMatchObject(original[0]);
    expect(original[0]).not.toHaveProperty('group');
    expect(connect).toHaveBeenCalledWith(0, dealer, 0);
    vi.unstubAllGlobals();
  });
});
