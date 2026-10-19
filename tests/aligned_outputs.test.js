import { expect, it } from 'vitest';
import { alignOutputRows, syncSlotPositions, useAlignedConnections } from '../web/field_outputs.js';

function node(fields, outputs, input = false) {
    const element = document.createElement('div');
    element.innerHTML = `<div class="body"><div class="slots">${input ? '<div><div class="lg-slot--input"><span class="truncate">meta_info</span></div></div>' : ''}<div>${outputs.map(name => `<div class="lg-slot--output"><div><span class="truncate">${name}</span></div><div data-slot-key="${name}"></div></div>`).join('')}</div></div><div class="lg-node-widgets">${fields.map(name => `<div class="lg-node-widget"><div data-testid="widget-layout-field-label">${name}</div><input></div>`).join('')}</div></div>`;
    return element;
}

it('aligns metadata outputs by field name while retaining output indices and socket elements', () => {
    const element = node(['name', 'tags', 'prompt', 'negative', 'seed'], ['prompt', 'negative', 'seed', 'name', 'tags'], true);
    const sockets = [...element.querySelectorAll('[data-slot-key]')];
    expect(alignOutputRows(element)).toBe(true);
    expect([...element.querySelectorAll('.basement-field-output')].map(row => row.style.gridRow)).toEqual(['4', '5', '6', '2', '3']);
    expect([...element.querySelectorAll('[data-slot-key]')]).toEqual(sockets);
    expect(element.querySelector('.basement-field-input-list').textContent).toBe('meta_info');
});

it('uses the same rows as sampler controls without introducing an empty input row', () => {
    const element = node(['add_noise', 'seed', 'steps', 'cfg'], ['add_noise', 'seed', 'steps', 'cfg']);
    expect(alignOutputRows(element)).toBe(true);
    expect([...element.querySelectorAll('.lg-node-widget')].map(row => row.style.gridRow)).toEqual(['1', '2', '3', '4']);
    expect([...element.querySelectorAll('.basement-field-output')].map(row => row.style.gridRow)).toEqual(['1', '2', '3', '4']);
});

it('waits for metadata widgets and remaps after field order changes', () => {
    const element = node(['prompt'], ['prompt', 'seed']);
    expect(alignOutputRows(element)).toBe(false);
    const widgets = element.querySelector('.lg-node-widgets');
    widgets.insertAdjacentHTML('afterbegin', '<div class="lg-node-widget"><div data-testid="widget-layout-field-label">seed</div></div>');
    expect(alignOutputRows(element)).toBe(true);
    expect([...element.querySelectorAll('.basement-field-output')].map(row => row.style.gridRow)).toEqual(['2', '1']);
});

it('matches multiline metadata labels as well as single-line fields', () => {
    const element = node(['name', 'prompt', 'files'], ['prompt', 'files', 'name']);
    for (const label of element.querySelectorAll('[data-testid="widget-layout-field-label"]')) {
        if (label.textContent === 'name') continue;
        const multilineLabel = document.createElement('label');
        multilineLabel.textContent = label.textContent;
        label.replaceWith(multilineLabel);
    }
    expect(alignOutputRows(element)).toBe(true);
    expect([...element.querySelectorAll('.basement-field-output')].map(row => row.style.gridRow)).toEqual(['2', '3', '1']);
});

it('keeps connected sampler inputs aligned when their widgets are hidden', () => {
    const element = node(['steps', 'cfg'], ['seed', 'steps', 'cfg']);
    element.querySelector('.lg-node-widgets').insertAdjacentHTML('afterbegin', '<div class="group"><div><div class="lg-slot--input" aria-label="seed"><span class="truncate">seed</span></div></div></div>');
    expect(alignOutputRows(element)).toBe(true);
    expect([...element.querySelectorAll('.basement-field-output')].map(row => row.style.gridRow)).toEqual(['1', '2', '3']);
    expect([...element.querySelectorAll('.basement-field-row')].map(row => row.style.gridRow)).toEqual(['1', '2', '3']);
});

it('routes wires through visible dots and preserves native collapsed and canvas rendering', () => {
    class Control {
        pos = [10, 20];
        flags = {};
        setDirtyCanvas() {}
        getConnectionPos(input, index, result = [0, 0]) {
            result[0] = -1;
            result[1] = -1;
            return result;
        }
    }
    useAlignedConnections(Control);
    const control = new Control();
    const element = document.createElement('div');
    element.innerHTML = '<div data-slot-key="1-out-2"></div>';
    element.firstChild.getBoundingClientRect = () => ({ x: 60, y: 100, width: 8, height: 8 });
    document.body.append(element);
    syncSlotPositions(element, control, { convertEventToCanvasOffset: point => [point.clientX / 2, point.clientY / 2] });
    const result = new Float32Array(2);
    expect(control.getConnectionPos(false, 2, result)).toBe(result);
    expect([...result]).toEqual([32, 52]);
    control.pos = [20, 30];
    expect(control.getConnectionPos(false, 2)).toEqual([42, 62]);
    expect(control.getConnectionPos(true, 2)).toEqual([-1, -1]);
    control.flags.collapsed = true;
    expect(control.getConnectionPos(false, 2)).toEqual([-1, -1]);
    control.flags.collapsed = false;
    element.remove();
    expect(control.getConnectionPos(false, 2)).toEqual([-1, -1]);
});
