import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { extension, app } from './comfy_app_stub.js';
import { api } from './comfy_api_stub.js';
import { applyPreset, thumbnailUrl, sceneSnapshot, livePreview } from '../web/scene_prompts.js';

describe('scene preset controls', () => {
  beforeEach(() => { app.graph = { setDirtyCanvas: vi.fn() }; });
  afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); api.fetchApi.mockReset(); });

  async function mountPreset() {
    class Node {
      constructor() {
        this.size = [390, 600];
        this.widgets = Object.entries({ kind: 'character', preset_name: 'Alice', description: 'Blue coat', lora_name: 'None', strength_model: 1, strength_clip: 1, thumbnail: '' }).map(([name, value]) => ({ name, value }));
      }
      addDOMWidget(name, type, root) { document.body.append(root); }
      computeSize() { return [390, 600]; }
      setSize() {}
    }
    await extension.current.beforeRegisterNodeDef(Node, { name: 'BasementScenePreset' });
    const node = new Node();
    node.onNodeCreated();
    return node;
  }

  it('filters thumbnail library by kind and loads the chosen card', async () => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
    api.fetchApi.mockResolvedValue({ ok: true, json: async () => [
      { kind: 'character', preset_name: 'Robin', description: 'Green coat', lora_name: 'None', strength_model: .5, strength_clip: .5, thumbnail: 'robin.png' },
      { kind: 'location', preset_name: 'Beach', description: 'On a beach', lora_name: 'None' },
      { kind: 'lighting', preset_name: 'Golden hour', description: 'golden hour glow', lora_name: 'None', thumbnail: 'golden.webp' },
    ] });
    const node = await mountPreset();
    [...document.querySelectorAll('button')].find(el => el.textContent === 'Choose preset').click();
    await vi.waitFor(() => expect(document.querySelectorAll('.scene-card')).toHaveLength(1));
    expect(document.querySelector('.scene-card img').src).toContain('robin.png');
    [...document.querySelectorAll('.scene-tabs button')].find(el => el.textContent === 'Lighting').click();
    expect(document.querySelectorAll('.scene-card')).toHaveLength(1);
    expect(document.querySelector('.scene-card').textContent).toContain('Golden hour');
    [...document.querySelectorAll('.scene-tabs button')].find(el => el.textContent === 'Characters').click();
    document.querySelector('.scene-card').click();
    expect(node.widgets.find(w => w.name === 'preset_name').value).toBe('Robin');
    expect(node.widgets.find(w => w.name === 'strength_model').value).toBe(.5);
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('requires explicit overwrite and sends the full snapshot on save', async () => {
    const node = await mountPreset();
    const snapshot = Object.fromEntries(node.widgets.map(w => [w.name, w.value]));
    api.fetchApi.mockResolvedValueOnce({ ok: true, json: async () => [snapshot] });
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const save = [...document.querySelectorAll('button')].find(el => el.textContent === 'Save preset');
    save.click();
    await vi.waitFor(() => expect(window.confirm).toHaveBeenCalledOnce());
    expect(api.fetchApi).toHaveBeenCalledTimes(1);
    api.fetchApi.mockResolvedValueOnce({ ok: true, json: async () => [] }).mockResolvedValueOnce({ ok: true, json: async () => snapshot });
    save.click();
    await vi.waitFor(() => expect(api.fetchApi).toHaveBeenCalledTimes(3));
    const options = api.fetchApi.mock.calls[2][1];
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body)).toEqual(snapshot);
  });

  it('uploads thumbnail to the configured input folder through ComfyUI', async () => {
    const node = await mountPreset();
    api.fetchApi.mockResolvedValue({ ok: true, json: async () => ({ subfolder: 'basement-scenes', name: 'alice.png' }) });
    const upload = document.querySelector('input[type=file]');
    const file = new File(['image'], 'alice.png', { type: 'image/png' });
    Object.defineProperty(upload, 'files', { value: [file] });
    upload.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(node.widgets.find(w => w.name === 'thumbnail').value).toBe('basement-scenes/alice.png'));
    expect(api.fetchApi.mock.calls[0][0]).toBe('/upload/image');
    expect(api.fetchApi.mock.calls[0][1].body.get('image').name).toBe('alice.png');
    expect(document.querySelector('.scene-selected-art img').src).toContain('alice.png');
  });

  it('loads description, thumbnail and LoRA strengths as one snapshot', () => {
    const node = { widgets: ['preset_name', 'kind', 'description', 'lora_name', 'strength_model', 'strength_clip', 'thumbnail'].map(name => ({ name, value: '' })), sceneRefresh: vi.fn() };
    const preset = { preset_name: 'Alice', kind: 'character', description: 'Red coat', lora_name: 'alice.safetensors', strength_model: .7, strength_clip: .6, thumbnail: 'basement-scenes/alice.png' };
    applyPreset(node, preset);
    expect(Object.fromEntries(node.widgets.map(w => [w.name, w.value]))).toEqual(preset);
    expect(node.sceneRefresh).toHaveBeenCalledOnce();
  });

  it('supports input thumbnail subfolders and encoded filenames', async () => {
    const { api } = await import('./comfy_api_stub.js');
    api.apiURL = path => path;
    const url = thumbnailUrl('basement-scenes/Alice & Bob.png');
    expect(url).toContain('filename=Alice+%26+Bob.png');
    expect(url).toContain('subfolder=basement-scenes');
    expect(url).toContain('type=input');
  });

  it('does not attach thumbnail controls to action batchers', async () => {
    class Node { constructor() { this.size = [200, 200]; this.widgets = []; } addDOMWidget = vi.fn(); computeSize = () => [200, 200]; setSize = vi.fn(); }
    await extension.current.beforeRegisterNodeDef(Node, { name: 'BasementActionBatcher' });
    const node = new Node();
    node.onNodeCreated();
    expect(node.addDOMWidget).not.toHaveBeenCalled();
  });

  it('preserves existing execution callbacks without replacing a live preview with stale output', async () => {
    const previous = vi.fn();
    class Node { constructor() { this.size = [200, 200]; } onExecuted = previous; addDOMWidget = vi.fn(); computeSize = () => [200, 200]; setSize = vi.fn(); }
    // Real LiteGraph callbacks live on the prototype.
    delete Node.prototype.onExecuted;
    Node.prototype.onExecuted = previous;
    await extension.current.beforeRegisterNodeDef(Node, { name: 'BasementSceneComposer' });
    const node = new Node();
    delete node.onExecuted;
    node.onNodeCreated();
    node.scenePreview.value = 'Current live text';
    node.onExecuted({ scene_preview: ['<script>test</script>', 'second'] });
    expect(previous).toHaveBeenCalledOnce();
    expect(node.scenePreview.value).toBe('Current live text');
    expect(node.scenePreview.readOnly).toBe(true);
    node.onRemoved();
  });
});

describe('live scene preview', () => {
  let control;
  const response = data => ({ ok: true, json: async () => data });
  function node(type, data, upstream = {}) {
    const inputs = Object.keys(upstream).map(name => ({ name, link: 1 }));
    return { type, comfyClass: type, inputs, widgets: Object.entries(data).map(([name, value]) => ({ name, value })),
      getInputNode: slot => upstream[inputs[slot].name] };
  }
  function fixture() {
    const character = node('BasementScenePreset', { preset_name: 'Alice', description: 'Blue coat', lora_name: 'None', strength_model: 1, strength_clip: 1 });
    const actions = node('BasementActionBatcher', { actions: 'waves\nsits', separator: 'one per line' });
    const composer = node('BasementSceneComposer', { pairing: 'matching rows', output_mode: 'all prompts in one run', index: 0, prepend: '', middle: '', postpend: '' }, { character_a: character, actions_a: actions });
    return { character, actions, composer, preview: document.createElement('textarea'), status: document.createElement('span') };
  }
  beforeEach(() => { vi.useFakeTimers(); api.fetchApi.mockReset(); });
  afterEach(() => { control?.dispose(); control = null; vi.useRealTimers(); });

  it('updates on typing, preset selection, index and wiring changes without queueing', async () => {
    const f = fixture();
    api.fetchApi.mockResolvedValue(response({ prompts: ['Blue coat\nwaves', 'Blue coat\nsits'], count: 2 }));
    control = livePreview(f.composer, f.preview, f.status);
    await vi.advanceTimersByTimeAsync(0);
    expect(f.preview.value).toBe('1. Blue coat\nwaves\n\n2. Blue coat\nsits');
    expect(f.status.textContent).toBe('Live · 2 prompts');
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.fetchApi).toHaveBeenCalledTimes(1);
    const actionsWidget = f.actions.widgets.find(w => w.name === 'actions');
    actionsWidget.inputEl = { value: 'walks' };
    api.fetchApi.mockResolvedValue(response({ prompts: ['Red coat\nwalks'], count: 1 }));
    applyPreset(f.character, { description: 'Red coat' });
    await vi.advanceTimersByTimeAsync(200);
    expect(f.preview.value).toBe('1. Red coat\nwalks');
    const payload = JSON.parse(api.fetchApi.mock.calls.at(-1)[1].body);
    expect(payload.actions_a.actions).toBe('walks');
    expect(payload.character_a.description).toBe('Red coat');
    f.composer.widgets.find(w => w.name === 'index').value = 3;
    f.composer.widgets.find(w => w.name === 'output_mode').value = 'cycle one per queued run';
    api.fetchApi.mockResolvedValue(response({ prompts: ['next'], count: 2 }));
    await vi.advanceTimersByTimeAsync(200);
    expect(f.status.textContent).toBe('Live · prompt 2 of 2');
    f.composer.inputs[0].link = null;
    await vi.advanceTimersByTimeAsync(200);
    expect(JSON.parse(api.fetchApi.mock.calls.at(-1)[1].body).character_a).toBeNull();
    expect(api.fetchApi.mock.calls.every(([url]) => url === '/basement/scene-preview')).toBe(true);
  });

  it('follows reroutes and connected Primitive text', () => {
    const f = fixture();
    const primitive = node('PrimitiveNode', { value: 'new action' });
    const actions = node('BasementActionBatcher', { separator: 'one per line' }, { actions: primitive });
    const reroute = node('Reroute', {}, { '': actions });
    const composer = node('BasementSceneComposer', {}, { actions_a: reroute });
    expect(sceneSnapshot(composer).actions_a.actions).toBe('new action');
    const circular = node('Reroute', {}, { '': null });
    circular.getInputNode = () => circular;
    expect(() => sceneSnapshot(node('BasementSceneComposer', {}, { actions_a: circular }))).toThrow('circular');
  });

  it('ignores stale responses and stops polling after disposal', async () => {
    const f = fixture();
    let resolveFirst;
    api.fetchApi.mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }));
    control = livePreview(f.composer, f.preview, f.status);
    f.composer.widgets.find(w => w.name === 'prepend').value = 'updated';
    api.fetchApi.mockResolvedValue(response({ prompts: ['updated'], count: 1 }));
    await vi.advanceTimersByTimeAsync(200);
    resolveFirst(response({ prompts: ['obsolete'], count: 1 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(f.preview.value).toBe('1. updated');
    control.dispose();
    f.composer.widgets.find(w => w.name === 'prepend').value = 'after removal';
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.fetchApi).toHaveBeenCalledTimes(2);
  });

  it('shows composition errors and recovers on the next edit', async () => {
    const f = fixture();
    api.fetchApi.mockResolvedValue({ ok: false, json: async () => ({ error: 'Action lists have 2 and 3 entries.' }) });
    control = livePreview(f.composer, f.preview, f.status);
    await vi.advanceTimersByTimeAsync(0);
    expect(f.status.textContent).toContain('2 and 3');
    expect(f.preview.value).toBe('');
    f.composer.widgets.find(w => w.name === 'pairing').value = 'all combinations';
    api.fetchApi.mockResolvedValue(response({ prompts: ['recovered'], count: 6 }));
    await vi.advanceTimersByTimeAsync(200);
    expect(f.preview.value).toBe('1. recovered');
    expect(f.status.textContent).toBe('Live · 6 prompts');
  });
});
