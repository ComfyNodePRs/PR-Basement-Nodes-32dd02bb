import { normalizeEntries } from './basement_lora_state.js';

export function newGroup(name = 'New group') {
  return { id: crypto.randomUUID(), name, collapsed: false };
}

export function dealerGroups(node) {
  node.properties ||= {};
  if (!Array.isArray(node.properties.dealerGroups) || !node.properties.dealerGroups.length) {
    node.properties.dealerGroups = [newGroup('Group 1')];
  }
  return node.properties.dealerGroups;
}

export function orderEntries(entries, groups) {
  const order = new Map(groups.map((group, index) => [group.id, index]));
  return normalizeEntries(entries).sort((a, b) => (order.get(a.group) ?? groups.length) - (order.get(b.group) ?? groups.length));
}

export function readPreset(value) {
  if (value?.type !== 'basement-lora-dealer' || value.version !== 1 || !Array.isArray(value.groups) || !Array.isArray(value.loras)) {
    throw new Error('Choose a Basement Lora Dealer preset.');
  }
  if (!value.groups.length || value.groups.some(group => typeof group.id !== 'string' || typeof group.name !== 'string') || new Set(value.groups.map(group => group.id)).size !== value.groups.length) {
    throw new Error('Preset groups need unique IDs and names.');
  }
  const groups = value.groups.map(group => ({ id: group.id, name: group.name, collapsed: Boolean(group.collapsed) }));
  const loras = normalizeEntries(value.loras);
  const ids = new Set(groups.map(group => group.id));
  for (const lora of loras) if (!ids.has(lora.group)) lora.group = groups[0].id;
  return { groups, loras: orderEntries(loras, groups), view: value.view };
}

export function capturePreset(node, entries) {
  return { type: 'basement-lora-dealer', version: 1,
    groups: dealerGroups(node).map(group => ({ ...group })),
    loras: normalizeEntries(entries),
    view: { activeOnly: node.properties.basementLoraActiveOnly === true, list: node.properties.basementLoraList === true },
  };
}

export function orderedLoaders(nodes) {
  const remaining = [...nodes].sort((a, b) => a.pos[0] - b.pos[0] || a.pos[1] - b.pos[1]);
  const ordered = [];
  while (remaining.length) {
    const index = remaining.findIndex(node => {
      const input = node.inputs?.find(input => input.name === 'model');
      const link = node.graph.links.get?.(input?.link) || node.graph.links[input?.link];
      return !link || !remaining.some(parent => String(parent.id) === String(link.origin_id));
    });
    ordered.push(...remaining.splice(index < 0 ? 0 : index, 1));
  }
  return ordered;
}
