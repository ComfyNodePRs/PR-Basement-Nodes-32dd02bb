import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from './comfy_app_stub.js';
import { api } from './comfy_api_stub.js';
import { attachLivePreview, samplerSources } from '../web/live_preview.js';

function sampler(id, title = 'KSampler') {
  return { id, title, comfyClass: 'KSampler', inputs: [{ type: 'MODEL' }], outputs: [{ type: 'LATENT' }] };
}
const emit = (type, detail) => api.dispatchEvent(new CustomEvent(type, { detail }));

describe('Basement Live Preview', () => {
  let frames, widgets, graph, created, revoked;
  const flush = () => { const pending = [...frames.values()]; frames.clear(); for (const callback of pending) callback(); };
  function create(source = '') {
    const node = { properties: { basementPreviewSampler: source }, graph, setSize: vi.fn(), setDirtyCanvas: vi.fn(),
      addDOMWidget(name, type, element, options) {
        document.body.append(element);
        return { name, element, options, computeLayoutSize: () => ({ minWidth: 0, minHeight: 220 }) };
      },
    };
    const widget = attachLivePreview(node);
    widgets.push(widget);
    return { node, widget, root: widget.element, image: widget.element.querySelector('img') };
  }
  beforeEach(() => {
    widgets = [];
    frames = new Map();
    let frame = 0, url = 0;
    vi.stubGlobal('requestAnimationFrame', callback => { frames.set(++frame, callback); return frame; });
    vi.stubGlobal('cancelAnimationFrame', id => frames.delete(id));
    created = vi.fn(() => `blob:preview-${++url}`);
    revoked = vi.fn();
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = created;
      static revokeObjectURL = revoked;
    });
    graph = { _nodes: [sampler(1, 'First'), sampler(2, 'Second')], change: vi.fn() };
    graph.rootGraph = graph;
    app.rootGraph = graph;
    app.graph = graph;
    api.addEventListener.mockClear();
    api.removeEventListener.mockClear();
  });
  afterEach(() => { for (const widget of widgets) widget.onRemove(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

  it('finds sampler instance paths in subgraphs without confusing repeated local IDs', () => {
    const child = { _nodes: [sampler(79, 'Detail')] };
    graph._nodes.push({ id: 146, title: 'Left', subgraph: child }, { id: 200, title: 'Right', subgraph: child });
    child._nodes.push({ id: 9, subgraph: graph });
    expect(samplerSources(graph).map(source => source.id)).toEqual(['1', '2', '146:79', '200:79']);
    const { root } = create('146:79');
    expect(root.querySelector('select').value).toBe('146:79');
  });

  it('routes metadata frames to the selected sampler and suppresses the duplicate legacy event', () => {
    const { image } = create('1');
    emit('execution_start', { prompt_id: 'job' });
    emit('executing', '1');
    const wrong = new Blob(['wrong']);
    emit('b_preview_with_metadata', { blob: wrong, nodeId: '2', displayNodeId: '2', jobId: 'job' });
    emit('b_preview', wrong);
    flush();
    expect(created).not.toHaveBeenCalled();
    const right = new Blob(['right']);
    emit('b_preview_with_metadata', { blob: right, nodeId: '1', displayNodeId: '1', jobId: 'job' });
    emit('b_preview', right);
    flush();
    expect(created).toHaveBeenCalledOnce();
    expect(created).toHaveBeenCalledWith(right);
    expect(image.hidden).toBe(false);
  });

  it('coalesces frames, rejects stale jobs and releases the old frame', () => {
    const { image, root } = create('1');
    emit('execution_start', { prompt_id: 'new' });
    const stale = new Blob(['stale']);
    emit('b_preview_with_metadata', { blob: stale, displayNodeId: '1', jobId: 'old' });
    const first = new Blob(['first']), latest = new Blob(['latest']);
    emit('b_preview_with_metadata', { blob: first, displayNodeId: '1', jobId: 'new' });
    emit('b_preview_with_metadata', { blob: latest, displayNodeId: '1', jobId: 'new' });
    flush();
    expect(created).toHaveBeenCalledOnce();
    expect(created).toHaveBeenCalledWith(latest);
    emit('b_preview_with_metadata', { blob: first, displayNodeId: '1', jobId: 'new' });
    flush();
    expect(revoked).toHaveBeenCalledWith('blob:preview-1');
    expect(image.getAttribute('src')).toBe('blob:preview-2');
    [...root.querySelectorAll('button')].find(button => button.textContent === 'Clear').click();
    expect(revoked).toHaveBeenCalledWith('blob:preview-2');
    expect(image.hidden).toBe(true);
  });

  it('supports older preview events, remembers the source, and displays step progress', () => {
    const { node, root } = create();
    emit('executing', '2');
    emit('b_preview', new Blob(['legacy']));
    flush();
    expect(created).toHaveBeenCalledOnce();
    const select = root.querySelector('select');
    select.value = '1';
    select.dispatchEvent(new Event('change'));
    expect(node.properties.basementPreviewSampler).toBe('1');
    emit('progress', { node: '2', value: 9, max: 20 });
    expect(root.querySelector('progress').value).toBe(0);
    emit('progress', { node: '1', value: 4, max: 20 });
    expect(root.querySelector('[role=status]').textContent).toBe('4 / 20 steps');
    emit('progress_state', { nodes: { '1': { state: 'finished', value: 20, max: 20 } } });
    expect(root.querySelector('[role=status]').textContent).toBe('Complete');
  });

  it('does not fall back to another sampler when the chosen sampler is missing', () => {
    const { root, image } = create('missing');
    expect(root.querySelector('select').selectedOptions[0].textContent).toContain('Missing sampler');
    emit('executing', '1');
    emit('b_preview', new Blob(['wrong']));
    flush();
    expect(image.hidden).toBe(true);
    expect(created).not.toHaveBeenCalled();
  });
  it('distinguishes cached sampling and ignores events for an inactive workflow', () => {
    const { root, image } = create('1');
    emit('execution_start', { prompt_id: 'job' });
    emit('execution_cached', { prompt_id: 'job', nodes: ['1'] });
    emit('execution_success', { prompt_id: 'job' });
    expect(root.querySelector('[role=status]').textContent).toContain('Sampler cached');
    app.rootGraph = { _nodes: [sampler(1)] };
    emit('b_preview_with_metadata', { blob: new Blob(['other-workflow']), displayNodeId: '1', jobId: 'job' });
    flush();
    expect(image.hidden).toBe(true);
    expect(created).not.toHaveBeenCalled();
  });

  it('removes listeners and cancels pending preview work when the node is removed', () => {
    const { widget } = create('1');
    emit('b_preview_with_metadata', { blob: new Blob(['frame']), displayNodeId: '1' });
    expect(frames.size).toBe(1);
    widget.onRemove();
    widgets = [];
    expect(frames.size).toBe(0);
    expect(api.removeEventListener).toHaveBeenCalledTimes(api.addEventListener.mock.calls.length);
    emit('b_preview_with_metadata', { blob: new Blob(['after']), displayNodeId: '1' });
    flush();
    expect(created).not.toHaveBeenCalled();
  });
});
