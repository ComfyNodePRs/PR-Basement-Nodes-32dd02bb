import { app } from '../../scripts/app.js';
import { api } from '../../scripts/api.js';
import { mergeEntries, parseLoraText } from './basement_lora_state.js';

const NODES = ['BasementLoraLoader', 'BasementLoraDealer'];

export function getBasementNodes(root = app.graph, visited = new Set()) {
  if (!root || visited.has(root)) return [];
  visited.add(root);
  const nodes = (root._nodes || []).filter(node => NODES.includes(node.comfyClass));
  const children = root._subgraphs instanceof Map ? [...root._subgraphs.values()] : Object.values(root._subgraphs || {});
  for (const child of children) nodes.push(...getBasementNodes(child.graph || child._graph || child, visited));
  return nodes;
}

export function markManagerTarget(node) {
  if (!NODES.includes(node.comfyClass)) return;
  node.properties ||= {};
  // LoRA Manager includes addon targets with a marker in its workflow registry.
  node.properties.lm_marker_role = 'basement_lora_target';
}

export function receiveManagerLoras(message) {
  const id = message.node_id ?? message.id;
  const broadcast = String(id) === '-1';
  if (id == null || !message.lora_code) return;
  const incoming = parseLoraText(message.lora_code);
  for (const node of getBasementNodes()) {
    if (!broadcast && (String(node.id) !== String(id) ||
        (message.graph_id != null && String(node.graph?.id ?? 'root') !== String(message.graph_id)))) continue;
    if (broadcast && (node.mode === 2 || node.mode === 4)) continue;
    const widget = node.widgets?.find(widget => widget.name === 'loras');
    if (!widget) continue;
    if (node.comfyClass === 'BasementLoraDealer') {
      const group = node.properties.dealerTargetGroup || node.properties.dealerGroups?.[0]?.id;
      const added = incoming.map(entry => ({ ...entry, group }));
      const previous = widget.value;
      const contents = previous.filter(entry => entry.group === group);
      widget.value = [...previous.filter(entry => entry.group !== group),
        ...(message.mode === 'replace' ? added : mergeEntries(contents, added))];
    } else {
      widget.value = message.mode === 'replace' ? incoming : mergeEntries(widget.value, incoming);
    }
    widget.callback?.(widget.value);
    node.graph?.change();
    node.setDirtyCanvas?.(true, true);
  }
}

app.registerExtension({
  name: 'Basement.LoRAManagerBridge',
  setup() {
    api.addEventListener('lora_code_update', event => receiveManagerLoras(event.detail || {}));
  },
  nodeCreated: markManagerTarget,
  loadedGraphNode: markManagerTarget,
  afterConfigureGraph() {
    for (const node of getBasementNodes()) markManagerTarget(node);
    window.dispatchEvent(new Event('lm_marker_changed'));
  },
});
