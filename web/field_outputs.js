import { app } from '../../scripts/app.js';

const TYPES = new Set(['BasementUISamplerControl', 'BasementUIMetaViewer']);
const slotPositions = new WeakMap();
const style = document.createElement('link');
style.rel = 'stylesheet';
style.href = new URL('./aligned_outputs.css', import.meta.url).href;
document.head.append(style);

export function useAlignedConnections(nodeType) {
    const connectionPos = nodeType.prototype.getConnectionPos;
    nodeType.prototype.getConnectionPos = function (isInput, index, result) {
        const layout = slotPositions.get(this);
        const offset = layout?.[isInput ? 'inputs' : 'outputs'].get(index);
        if (!this.flags.collapsed && layout?.element.isConnected && offset) {
            result ||= [0, 0];
            result[0] = this.pos[0] + offset[0];
            result[1] = this.pos[1] + offset[1];
            return result;
        }
        return connectionPos.apply(this, arguments);
    };
}

export function syncSlotPositions(element, node, canvas) {
    const layout = { element, inputs: new Map(), outputs: new Map() };
    for (const dot of element.querySelectorAll('[data-slot-key]')) {
        const key = dot.dataset.slotKey.match(/-(in|out)-(\d+)$/);
        const rect = dot.getBoundingClientRect();
        if (!key || !rect.width || !rect.height) continue;
        const position = canvas.convertEventToCanvasOffset({ clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2 });
        layout[key[1] === 'in' ? 'inputs' : 'outputs'].set(Number(key[2]), [position[0] - node.pos[0], position[1] - node.pos[1]]);
    }
    slotPositions.set(node, layout);
    node.setDirtyCanvas(true, true);
}

export function alignOutputRows(element) {
    const widgets = element.querySelector('.lg-node-widgets');
    if (!widgets) return false;
    const rows = [...widgets.children];
    const fields = new Map(rows.map((row, index) => [
        row.querySelector('[data-testid="widget-layout-field-label"], label')?.textContent.trim()
            || row.querySelector('.lg-slot--input')?.getAttribute('aria-label'), index,
    ]));
    const outputs = [...element.querySelectorAll('.lg-slot--output')];
    if (!outputs.length) return false;
    const slots = outputs[0].parentElement.parentElement;
    const inputList = [...slots.children].find(child => child !== outputs[0].parentElement);
    const inputs = inputList ? [...inputList.querySelectorAll('.lg-slot--input')] : [];
    const firstRow = inputs.length + 1;
    const inputRows = new Map(inputs.map((input, index) => [input.querySelector('.truncate')?.textContent.trim(), index + 1]));
    const matches = outputs.map(output => {
        const name = output.querySelector('.truncate')?.textContent.trim();
        return fields.has(name) ? firstRow + fields.get(name) : inputRows.get(name);
    });
    // Wait for the complete metadata field list before changing the layout.
    if (matches.some(index => index === undefined)) return false;
    const body = widgets.parentElement;
    body.classList.add('basement-field-outputs');
    widgets.classList.add('basement-field-widgets');
    slots.classList.add('basement-field-slots');
    outputs[0].parentElement.classList.add('basement-field-output-list');
    inputList?.classList.add('basement-field-input-list');
    inputs.forEach((input, index) => { input.style.gridRow = String(index + 1); });
    rows.forEach((row, index) => {
        row.classList.add('basement-field-row');
        row.style.gridRow = String(firstRow + index);
    });
    outputs.forEach((output, index) => {
        output.classList.add('basement-field-output');
        output.style.gridRow = String(matches[index]);
    });
    return true;
}

app.registerExtension({
    name: 'Basement.AlignedOutputs',
    beforeRegisterNodeDef(nodeType, nodeData) {
        if (TYPES.has(nodeData.name)) useAlignedConnections(nodeType);
    },
    setup() {
        let frame;
        const observed = new Set();
        const schedule = () => {
            if (frame == null) frame = requestAnimationFrame(update);
        };
        const resize = new ResizeObserver(schedule);
        const update = () => {
            frame = null;
            for (const target of observed) {
                if (target.isConnected) continue;
                resize.unobserve(target);
                observed.delete(target);
            }
            for (const element of document.querySelectorAll('.lg-node[data-node-id]')) {
                if (element.dataset.nodeId.startsWith('preview-')) continue;
                const type = element.querySelector('[node-type]')?.getAttribute('node-type');
                if (!TYPES.has(type) || !alignOutputRows(element)) continue;
                for (const target of [element, ...element.querySelectorAll('.basement-field-row')]) {
                    if (observed.has(target)) continue;
                    observed.add(target);
                    resize.observe(target);
                }
                const graph = app.canvas?.graph;
                const id = element.dataset.nodeId;
                const node = graph?.getNodeById(id) || graph?.getNodeById(id.split(':').pop());
                if (node) syncSlotPositions(element, node, app.canvas);
            }
        };
        const observer = new MutationObserver(schedule);
        observer.observe(document.body, { childList: true, subtree: true });
        update();
    },
});
