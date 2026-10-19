import { app } from '../../scripts/app.js';
import { api } from '../../scripts/api.js';
import { preserveNodeSize } from './node_size.js';

const NODE = 'BasementLivePreview';
const views = new Set();
const style = document.createElement('link');
style.rel = 'stylesheet';
style.href = new URL('./live_preview.css', import.meta.url).href;
document.head.append(style);

export function samplerSources(graph, prefix = [], ancestors = new Set(), labels = []) {
  if (!graph || ancestors.has(graph)) return [];
  const visited = new Set(ancestors).add(graph);
  const result = [];
  for (const node of graph._nodes || []) {
    const path = [...prefix, String(node.id)];
    const title = node.title || node.comfyClass || node.type || 'Sampler';
    const name = [...labels, title].join(' › ');
    if (node.subgraph) {
      result.push(...samplerSources(node.subgraph, path, visited, [...labels, title]));
    } else if (node.outputs?.some(output => output.type === 'LATENT') &&
      (/sampl/i.test(node.comfyClass || node.type || '') || node.inputs?.some(input => input.type === 'MODEL'))) {
      result.push({ id: path.join(':'), label: `${name} #${path.join(':')}` });
    }
  }
  return result;
}

export function attachLivePreview(node) {
  preserveNodeSize(node);
  node.properties ||= {};
  const root = document.createElement('div');
  root.className = 'basement-live-preview';
  const tools = document.createElement('div');
  tools.className = 'basement-live-preview-tools';
  const source = document.createElement('select');
  source.setAttribute('aria-label', 'Sampler to preview');
  const refresh = document.createElement('button');
  refresh.type = 'button';
  refresh.textContent = '↻';
  refresh.title = 'Refresh sampler list';
  refresh.setAttribute('aria-label', 'Refresh sampler list');
  const clear = document.createElement('button');
  clear.type = 'button';
  clear.textContent = 'Clear';
  tools.append(source, refresh, clear);
  const stage = document.createElement('div');
  stage.className = 'basement-live-preview-stage';
  const image = document.createElement('img');
  image.alt = 'Live denoising preview';
  image.hidden = true;
  const placeholder = document.createElement('span');
  placeholder.textContent = 'Waiting for a sampler preview. Enable live previews in ComfyUI, then queue your workflow.';
  stage.append(image, placeholder);
  const footer = document.createElement('div');
  footer.className = 'basement-live-preview-footer';
  const status = document.createElement('span');
  status.textContent = 'Waiting';
  status.setAttribute('role', 'status');
  const progress = document.createElement('progress');
  progress.setAttribute('aria-label', 'Sampler progress');
  progress.max = 1;
  progress.value = 0;
  footer.append(status, progress);
  root.append(tools, stage, footer);
  const widget = node.addDOMWidget('live_preview', 'div', root, {
    serialize: false, hideInPanel: true, getMinHeight: () => 220,
  });
  const layoutSize = widget.computeLayoutSize.bind(widget);
  widget.computeLayoutSize = (...args) => ({ ...layoutSize(...args), minWidth: 320 });
  let samplers = [];
  let executing = null;
  let job = null;
  let imageURL = null;
  let frame = null;
  let pending = null;
  let cached = false;
  const tagged = new WeakSet();
  const graph = () => node.graph?.rootGraph || app.rootGraph || app.graph;
  const activeGraph = () => !app.rootGraph || graph() === app.rootGraph;
  const selected = () => node.properties.basementPreviewSampler || '';

  function refreshSources() {
    samplers = samplerSources(graph());
    const automatic = document.createElement('option');
    automatic.value = '';
    automatic.textContent = 'Follow active sampler';
    source.replaceChildren(automatic, ...samplers.map(sampler => {
      const option = document.createElement('option');
      option.value = sampler.id;
      option.textContent = sampler.label;
      return option;
    }));
    if (selected() && !samplers.some(sampler => sampler.id === selected())) {
      const missing = document.createElement('option');
      missing.value = selected();
      missing.textContent = `Missing sampler #${selected()}`;
      source.append(missing);
    }
    source.value = selected();
  }
  function matches(ids) {
    if (!activeGraph()) return false;
    const values = ids.filter(id => id != null).map(String);
    return selected() ? values.includes(selected()) : values.some(id => samplers.some(sampler => sampler.id === id));
  }
  function sameJob(id) { return !job || id == null || String(id) === job; }
  function clearImage() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    pending = null;
    image.hidden = true;
    image.removeAttribute('src');
    placeholder.hidden = false;
    placeholder.textContent = 'Waiting for a sampler preview. Enable live previews in ComfyUI, then queue your workflow.';
    if (imageURL) URL.revokeObjectURL(imageURL);
    imageURL = null;
    progress.max = 1;
    progress.value = 0;
  }
  function show(blob) {
    if (!(blob instanceof Blob)) return;
    pending = blob;
    cached = false;
    if (!progress.value) status.textContent = 'Live preview';
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      const previous = imageURL;
      imageURL = URL.createObjectURL(pending);
      pending = null;
      image.src = imageURL;
      image.hidden = false;
      placeholder.hidden = true;
      if (previous) URL.revokeObjectURL(previous);
    });
  }
  const listeners = {
    execution_start(event) {
      if (!activeGraph()) return;
      job = event.detail?.prompt_id != null ? String(event.detail.prompt_id) : null;
      executing = null;
      cached = false;
      clearImage();
      refreshSources();
      status.textContent = 'Waiting for sampler';
    },
    executing(event) {
      if (!activeGraph()) return;
      const detail = event.detail;
      executing = detail == null ? null : String(typeof detail === 'object' ? detail.display_node || detail.node : detail);
      if (executing != null) refreshSources();
    },
    execution_cached(event) {
      const data = event.detail;
      if (!data || !sameJob(data.prompt_id) || !matches(data.nodes || [])) return;
      cached = true;
      status.textContent = 'Sampler cached · no new preview';
      placeholder.textContent = 'The sampler used cached results, so no denoising preview was generated.';
    },
    b_preview_with_metadata(event) {
      const data = event.detail;
      if (!(data?.blob instanceof Blob)) return;
      tagged.add(data.blob);
      if (!sameJob(data.jobId) || !matches([data.displayNodeId, data.nodeId])) return;
      show(data.blob);
    },
    b_preview(event) {
      if (event.detail instanceof Blob && !tagged.has(event.detail) && matches([executing])) show(event.detail);
    },
    progress(event) {
      const data = event.detail;
      if (!data || !sameJob(data.prompt_id) || !matches([data.display_node, data.node])) return;
      if (!(data.max > 0)) return;
      progress.max = data.max;
      progress.value = data.value;
      status.textContent = `${data.value} / ${data.max} steps`;
    },
    progress_state(event) {
      const data = event.detail;
      if (!data || !sameJob(data.prompt_id)) return;
      for (const [id, state] of Object.entries(data.nodes || {})) {
        const ids = [state.display_node_id, state.node_id, id];
        if (!matches(ids) || state.state === 'pending') continue;
        if (state.max > 0) {
          progress.max = state.max;
          progress.value = state.value;
        }
        if (state.state === 'running') status.textContent = `${state.value} / ${state.max} steps`;
        else if (state.state === 'finished') status.textContent = 'Complete';
        else if (state.state === 'error') status.textContent = 'Sampling failed';
      }
    },
    execution_success(event) {
      if (activeGraph() && sameJob(event.detail?.prompt_id)) {
        status.textContent = imageURL || pending ? 'Complete' : cached ? 'Sampler cached · no new preview' : 'No preview received';
      }
    },
    execution_interrupted(event) { if (activeGraph() && sameJob(event.detail?.prompt_id)) status.textContent = 'Interrupted'; },
    execution_error(event) { if (activeGraph() && sameJob(event.detail?.prompt_id)) status.textContent = 'Execution failed'; },
  };
  for (const [type, listener] of Object.entries(listeners)) api.addEventListener(type, listener);
  source.onfocus = refreshSources;
  refresh.onclick = refreshSources;
  source.onchange = () => {
    node.properties.basementPreviewSampler = source.value;
    cached = false;
    clearImage();
    status.textContent = 'Waiting for sampler';
    node.graph?.change();
  };
  clear.onclick = () => { clearImage(); status.textContent = 'Cleared'; };
  for (const type of ['pointerdown', 'keydown', 'wheel']) root.addEventListener(type, event => event.stopPropagation());
  const configure = node.onConfigure;
  node.onConfigure = function () { const result = configure?.apply(this, arguments); refreshSources(); return result; };
  const view = { refreshSources };
  views.add(view);
  widget.onRemove = () => {
    for (const [type, listener] of Object.entries(listeners)) api.removeEventListener(type, listener);
    clearImage();
    views.delete(view);
    node.__basementLivePreview = false;
    root.remove();
  };
  refreshSources();
  return widget;
}

app.registerExtension({
  name: 'Basement.LivePreview',
  nodeCreated(node) {
    if (node.comfyClass !== NODE || node.__basementLivePreview) return;
    node.__basementLivePreview = true;
    attachLivePreview(node);
    node.serialize_widgets = true;
    node.setSize([Math.max(node.size[0], 520), Math.max(node.size[1], 400)]);
  },
  afterConfigureGraph() { for (const view of views) view.refreshSources(); },
});
