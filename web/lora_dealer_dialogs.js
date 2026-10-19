import { capturePreset, readPreset } from './lora_dealer_state.js';

function action(label, run) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.onclick = run;
  return button;
}

export function dealerDialogs(root, node, getContext, refresh) {
  const presets = document.createElement('dialog');
  presets.className = 'dealer-dialog';
  presets.setAttribute('aria-label', 'Dealer presets');
  const title = document.createElement('h3');
  title.textContent = 'Presets';
  const name = document.createElement('input');
  name.placeholder = 'Preset name';
  name.setAttribute('aria-label', 'Preset name');
  const list = document.createElement('div');
  list.className = 'dealer-preset-list';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const apply = preset => {
    const data = readPreset(preset);
    node.properties.dealerGroups = data.groups;
    node.properties.dealerTargetGroup = data.groups[0].id;
    if (data.view) {
      node.properties.basementLoraActiveOnly = data.view.activeOnly === true;
      node.properties.basementLoraList = data.view.list === true;
    }
    getContext().setEntries(data.loras);
    presets.close();
  };
  function renderPresets() {
    list.replaceChildren();
    for (const [index, preset] of (node.properties.dealerPresets || []).entries()) {
      const row = document.createElement('div');
      row.append(action(preset.name, () => apply(preset)), action('Remove', () => {
        node.properties.dealerPresets.splice(index, 1);
        getContext().commit();
        renderPresets();
      }));
      list.append(row);
    }
    if (!list.children.length) list.textContent = 'Save a setup here or import a preset file.';
  }
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = '.json,application/json';
  file.hidden = true;
  file.onchange = async () => {
    try {
      if (!file.files[0]) return;
      const value = JSON.parse(await file.files[0].text());
      readPreset(value);
      apply(value);
    } catch (error) { status.textContent = error.message; }
    finally { file.value = ''; }
  };
  const buttons = document.createElement('div');
  buttons.className = 'dealer-dialog-actions';
  buttons.append(action('Save preset', () => {
    const label = name.value.trim();
    if (!label) { name.focus(); return; }
    node.properties.dealerPresets ||= [];
    const preset = { ...capturePreset(node, getContext().widget.value), name: label };
    const index = node.properties.dealerPresets.findIndex(item => item.name === label);
    if (index < 0) node.properties.dealerPresets.push(preset);
    else node.properties.dealerPresets[index] = preset;
    getContext().commit();
    renderPresets();
    status.textContent = `Saved ${label}`;
  }), action('Export JSON', () => {
    const blob = new Blob([JSON.stringify(capturePreset(node, getContext().widget.value), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'basement-lora-dealer.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }), action('Import JSON', () => file.click()), action('Close', () => presets.close()));
  presets.append(title, name, buttons, list, status, file);

  const options = document.createElement('dialog');
  options.className = 'dealer-dialog';
  options.setAttribute('aria-label', 'LoRA options');
  root.append(presets, options);
  return {
    presets() { renderPresets(); status.textContent = ''; presets.showModal(); name.focus(); },
    card(entry, clip, remove) {
      options.replaceChildren();
      const heading = document.createElement('h3');
      heading.textContent = entry.name;
      const label = document.createElement('label');
      label.textContent = 'Group';
      const select = document.createElement('select');
      select.setAttribute('aria-label', 'Move LoRA to group');
      for (const group of node.properties.dealerGroups) {
        const option = document.createElement('option');
        option.value = group.id;
        option.textContent = group.name;
        select.append(option);
      }
      select.value = entry.group;
      select.onchange = () => { entry.group = select.value; options.close(); refresh(); };
      label.append(select);
      options.append(heading, label, action('Toggle separate CLIP strength', () => { options.close(); clip.click(); }),
        action('Remove LoRA', () => { options.close(); remove.click(); }), action('Close', () => options.close()));
      options.showModal();
      select.focus();
    },
    remove() { for (const dialog of [presets, options]) { if (dialog.open) dialog.close(); dialog.remove(); } },
  };
}
