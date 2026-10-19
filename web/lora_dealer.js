import { app } from '../../scripts/app.js';
import { addBasementLoras } from './basement_lora_loader.js';
import { dealerGroups, newGroup, orderEntries, orderedLoaders } from './lora_dealer_state.js';
import { dealerDialogs } from './lora_dealer_dialogs.js';
import { normalizeEntries } from './basement_lora_state.js';
import { dealerFitter } from './dealer_size.js';

const NODE = 'BasementLoraDealer';
const LOADERS = ['BasementLoraLoader', 'Lora Loader (LoraManager)'];
const style = document.createElement('link');
style.rel = 'stylesheet';
style.href = new URL('./lora_dealer.css', import.meta.url).href;
document.head.append(style);

function button(label, run, description) {
  const control = document.createElement('button');
  control.type = 'button';
  control.textContent = label;
  control.onclick = run;
  if (description) { control.title = description; control.setAttribute('aria-label', description); }
  return control;
}

function menu(label, description) {
  const details = document.createElement('div');
  details.className = 'dealer-menu';
  const summary = button(label, () => {}, description);
  summary.setAttribute('aria-expanded', 'false');
  const panel = document.createElement('div');
  panel.className = 'dealer-menu-panel';
  panel.popover = 'auto';
  summary.onclick = () => {
    if (panel.matches(':popover-open')) { panel.hidePopover(); return; }
    panel.showPopover();
    const rect = summary.getBoundingClientRect();
    panel.style.left = `${Math.max(8, Math.min(rect.right - panel.offsetWidth, window.innerWidth - panel.offsetWidth - 8))}px`;
    panel.style.top = `${Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - panel.offsetHeight - 8))}px`;
    panel.querySelector('button:not(:disabled)')?.focus();
  };
  panel.addEventListener('toggle', event => summary.setAttribute('aria-expanded', String(event.newState === 'open')));
  panel.addEventListener('click', event => { if (event.target.closest('button')) panel.hidePopover(); }, { capture: true });
  details.append(summary, panel);
  return { details, panel };
}

export function addDealer(node) {
  dealerGroups(node);
  let context;
  let dialogs;
  let target;
  let actions;
  const fitter = dealerFitter(node, () => context);
  const refresh = () => context.setEntries(orderEntries(context.entries, dealerGroups(node)));
  const addGroup = () => {
    const group = newGroup(`Group ${dealerGroups(node).length + 1}`);
    node.properties.dealerGroups.push(group);
    node.properties.dealerTargetGroup = group.id;
    node.properties.basementLoraActiveOnly = false;
    refresh();
    [...context.cards.querySelectorAll('input')].find(input => input.dataset.group === group.id)?.focus();
  };

  function decorate(next) {
    context = next;
    const { root, cards, entries, commit } = context;
    const groups = dealerGroups(node);
    if (!groups.some(group => group.id === node.properties.dealerTargetGroup)) node.properties.dealerTargetGroup = groups[0].id;
    for (const entry of entries) if (!groups.some(group => group.id === entry.group)) entry.group = node.properties.dealerTargetGroup;
    root.classList.add('basement-lora-dealer');
    if (!actions) {
      dialogs = dealerDialogs(root, node, () => context, refresh);
      const tools = root.querySelector('.basement-lora-tools');
      tools.querySelector('button[aria-pressed]').addEventListener('click', () => {
        if (node.properties.basementLoraActiveOnly) {
          for (const group of dealerGroups(node)) group.collapsed = false;
        }
      }, { capture: true });
      tools.querySelector('button[aria-pressed]').addEventListener('click', () => fitter.fit());
      actions = menu('⋯', 'Dealer actions');
      const bulk = [...tools.children].find(control => /^All (on|off)$/.test(control.textContent));
      const paste = [...tools.children].find(control => control.textContent === 'Paste stack');
      actions.panel.append(button('+ Group', addGroup), button('Presets…', () => dialogs.presets()), bulk, paste,
        button('Collapse groups', () => { for (const group of dealerGroups(node)) group.collapsed = true; refresh(); }),
        button('Expand groups', () => { for (const group of dealerGroups(node)) group.collapsed = false; refresh(); }));
      tools.append(actions.details);
      target = document.createElement('select');
      target.setAttribute('aria-label', 'Add LoRAs to group');
      target.title = 'Add search results and Manager sends to this group';
      target.onchange = () => {
        node.properties.dealerTargetGroup = target.value;
        commit();
        root.querySelector('.basement-lora-picker input').dispatchEvent(new Event('input'));
      };
      root.querySelector('.basement-lora-picker-head').append(target);
    }
    target.replaceChildren(...groups.map(group => {
      const option = document.createElement('option');
      option.value = group.id;
      option.textContent = `Add to: ${group.name}`;
      return option;
    }));
    target.value = node.properties.dealerTargetGroup;
    const activeOnly = node.properties.basementLoraActiveOnly === true;
    const visibility = root.querySelector('.basement-lora-tools button[aria-pressed]');
    visibility.textContent = activeOnly ? 'Show all' : 'Active only';
    visibility.title = activeOnly ? 'Show every LoRA, including disabled ones' : 'Hide disabled LoRAs';
    visibility.setAttribute('aria-label', activeOnly ? 'Show all LoRAs' : 'Show active LoRAs only');
    root.classList.toggle('dealer-grouped', !activeOnly);
    const visible = entries.filter(entry => !activeOnly || entry.active);
    const thumbnails = [...cards.querySelectorAll(':scope > .basement-lora-card')];
    for (const [index, card] of thumbnails.entries()) {
      const entry = visible[index];
      card.dataset.dealerGroup = entry.group;
      const controls = card.querySelector('.basement-lora-controls');
      const clip = controls.querySelector('[aria-expanded]');
      const remove = controls.querySelector('[aria-label^="Remove "]');
      clip.remove();
      remove.remove();
      const more = button('⋯', () => dialogs.card(entry, clip, remove), `Options for ${entry.name}`);
      more.className = 'dealer-card-more';
      controls.append(more);
      controls.querySelector('[draggable=true]').addEventListener('keydown', event => {
        if (!event.altKey || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const members = entries.filter(item => item.group === entry.group);
        const direction = ['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : 1;
        const adjacent = members[members.indexOf(entry) + direction];
        if (!adjacent) return;
        const ordered = entries.slice();
        const from = ordered.indexOf(entry);
        const to = ordered.indexOf(adjacent);
        [ordered[from], ordered[to]] = [ordered[to], ordered[from]];
        context.setEntries(ordered);
        [...context.cards.querySelectorAll('.basement-lora-card')].find(item => item.dataset.name === entry.name && item.dataset.dealerGroup === entry.group)?.querySelector('[draggable=true]').focus();
      }, { capture: true });
      card.addEventListener('contextmenu', event => { event.preventDefault(); event.stopPropagation(); dialogs.card(entry, clip, remove); });
      card.addEventListener('keydown', event => {
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
          event.preventDefault(); dialogs.card(entry, clip, remove);
        }
      });
      card.addEventListener('dragstart', event => event.dataTransfer.setData('application/x-basement-entry', String(entries.indexOf(entry))), { capture: true });
      card.addEventListener('drop', event => {
        const key = event.dataTransfer.getData('application/x-basement-entry');
        if (!key) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const moving = entries[Number(key)];
        if (!moving || moving === entry) return;
        moving.group = entry.group;
        const ordered = entries.filter(item => item !== moving);
        ordered.splice(ordered.indexOf(entry), 0, moving);
        context.setEntries(orderEntries(ordered, groups));
      }, { capture: true });
    }
    if (activeOnly) {
      if (!visible.length) {
        const empty = document.createElement('div');
        empty.className = 'dealer-empty';
        const message = document.createElement('p');
        message.textContent = 'No active LoRAs.';
        empty.append(message, button('Show all LoRAs', () => visibility.click()));
        cards.replaceChildren(empty);
      }
      return;
    }
    cards.replaceChildren();
    for (const group of groups) {
      const members = entries.filter(entry => entry.group === group.id);
      const section = document.createElement('section');
      section.className = 'dealer-group';
      const heading = document.createElement('div');
      heading.className = 'dealer-group-head';
      const collapse = button(group.collapsed ? '▸' : '▾', () => { group.collapsed = !group.collapsed; refresh(); }, `Collapse or expand ${group.name}`);
      collapse.setAttribute('aria-expanded', String(!group.collapsed));
      const name = document.createElement('input');
      name.value = group.name;
      name.dataset.group = group.id;
      name.setAttribute('aria-label', 'Group name');
      name.onchange = () => { group.name = name.value.trim() || 'Untitled group'; refresh(); };
      const count = document.createElement('span');
      count.textContent = `${members.filter(entry => entry.active).length}/${members.length}`;
      const options = menu('⋯', `Options for group ${group.name}`);
      const move = direction => {
        const index = groups.indexOf(group);
        const destination = index + direction;
        if (destination < 0 || destination >= groups.length) return;
        groups.splice(index, 1);
        groups.splice(destination, 0, group);
        refresh();
      };
      const removeGroup = button('Remove group · keep LoRAs', () => {
        const destination = groups.find(item => item !== group);
        for (const entry of members) entry.group = destination.id;
        node.properties.dealerGroups = groups.filter(item => item !== group);
        refresh();
      });
      removeGroup.disabled = groups.length === 1;
      options.panel.append(button('Move up', () => move(-1)), button('Move down', () => move(1)),
        button('Enable group', () => { for (const entry of members) entry.active = true; refresh(); }),
        button('Disable group', () => { for (const entry of members) entry.active = false; refresh(); }), removeGroup);
      heading.append(collapse, name, count, options.details);
      heading.addEventListener('dragover', event => event.preventDefault());
      heading.addEventListener('drop', event => {
        const key = event.dataTransfer.getData('application/x-basement-entry');
        if (!key || !entries[Number(key)]) return;
        event.preventDefault();
        event.stopPropagation();
        entries[Number(key)].group = group.id;
        group.collapsed = false;
        refresh();
      });
      const body = document.createElement('div');
      body.className = 'dealer-group-cards';
      body.hidden = group.collapsed;
      for (const [index, card] of thumbnails.entries()) if (visible[index].group === group.id) body.append(card);
      if (!members.length) body.textContent = 'Empty';
      section.append(heading, body);
      cards.append(section);
    }
  }
  const result = addBasementLoras(node, { onRender: decorate,
    isDuplicate: (entry, name) => entry.name === name && entry.group === node.properties.dealerTargetGroup,
    prepareEntries: entries => {
    const groups = dealerGroups(node);
    const target = groups.find(group => group.id === node.properties.dealerTargetGroup) || groups[0];
    for (const entry of entries) if (!groups.some(group => group.id === entry.group)) entry.group = target.id;
    return orderEntries(entries, groups);
  } });
  const layout = result.widget.computeLayoutSize.bind(result.widget);
  result.widget.computeLayoutSize = (...args) => ({ ...layout(...args), minHeight: 140 });
  const remove = result.widget.onRemove;
  result.widget.onRemove = () => { fitter.remove(); dialogs.remove(); remove(); };
  return result;
}

export function copyLoadersToDealer(source, selected) {
  const sources = orderedLoaders(selected.filter(node => LOADERS.includes(node.comfyClass)));
  if (!sources.length) return;
  const dealer = globalThis.LiteGraph.createNode(NODE);
  dealer.pos = [source.pos[0] + source.size[0] + 40, source.pos[1]];
  source.graph.add(dealer);
  const groups = sources.map(node => newGroup(node.title || 'LoRAs'));
  dealer.properties.dealerGroups = groups;
  dealer.properties.dealerTargetGroup = groups[0].id;
  dealer.properties.basementLoraActiveOnly = sources.every(node => node.properties?.basementLoraActiveOnly === true);
  const entries = sources.flatMap((node, index) => normalizeEntries(node.widgets.find(widget => widget.name === 'loras')?.value).map(entry => ({ ...entry, group: groups[index].id })));
  dealer.widgets.find(widget => widget.name === 'loras').value = entries;
  const first = sources[0];
  for (const input of first.inputs || []) {
    if (input.link == null) continue;
    const link = first.graph.links.get?.(input.link) || first.graph.links[input.link];
    const target = dealer.inputs.findIndex(slot => slot.name === input.name);
    if (link && target >= 0) first.graph.getNodeById(link.origin_id)?.connect(link.origin_slot, dealer, target);
  }
  source.graph.change();
  dealer.setDirtyCanvas(true, true);
  return dealer;
}

app.registerExtension({
  name: 'Basement.LoraDealer',
  getCustomWidgets: () => ({ BASEMENT_DEALER: node => addDealer(node) }),
  beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name === NODE) {
      const created = nodeType.prototype.onNodeCreated;
      nodeType.prototype.onNodeCreated = function () {
        const result = created?.apply(this, arguments);
        this.serialize_widgets = true;
        this.setSize([Math.max(this.size[0], 740), Math.max(this.size[1], 540)]);
        return result;
      };
    }
    if (!LOADERS.includes(nodeData.name)) return;
    const menuOptions = nodeType.prototype.getExtraMenuOptions;
    nodeType.prototype.getExtraMenuOptions = function (_, options) {
      menuOptions?.apply(this, arguments);
      options.push({ content: 'Copy selected LoRA loaders to Basement Lora Dealer', callback: () => {
        const selected = Object.values(app.canvas.selected_nodes || {});
        if (!selected.includes(this)) selected.push(this);
        copyLoadersToDealer(this, selected);
      } });
    };
  },
});
