import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { api } from './comfy_api_stub.js';
import { attachImageMetadata } from '../web/image_metadata.js';

let node, viewer, image;
const response = name => ({ ok: true, json: async () => ({ items: [{ name, fields: { prompt: name } }], preview: { images: [{ filename: name }] } }) });
beforeEach(() => {
    vi.useFakeTimers();
    api.fetchApi.mockReset();
    api.fetchApi.mockImplementation(async () => response(image.value));
    image = { name: 'image', value: 'first.png', callback: vi.fn() };
    viewer = { type: 'BasementUIMetaViewer', onExecuted: vi.fn() };
    node = { widgets: [image], outputs: [{ links: [1] }], onExecuted: vi.fn(),
        graph: { links: { 1: { target_id: 2 } }, getNodeById: () => viewer } };
});
afterEach(() => { node.onRemoved?.(); vi.useRealTimers(); });

it('reads the restored selection automatically and updates the connected viewer', async () => {
    attachImageMetadata(node);
    await vi.advanceTimersByTimeAsync(100);
    expect(api.fetchApi.mock.calls[0][0]).toContain('image=first.png');
    expect(JSON.parse(viewer.onExecuted.mock.lastCall[0].basementui_meta[0]).name).toBe('first.png');
    expect(node.onExecuted).toHaveBeenCalledWith({ images: [{ filename: 'first.png' }] });
});

it('reads a new drop/selection and retains the native image callback', async () => {
    const original = image.callback;
    attachImageMetadata(node);
    image.value = 'uploaded folder/second.png';
    image.callback(image.value);
    node.onWidgetChanged('image', image.value);
    await vi.advanceTimersByTimeAsync(100);
    expect(original).toHaveBeenCalled();
    expect(api.fetchApi).toHaveBeenCalledTimes(1);
    expect(api.fetchApi.mock.calls[0][0]).toContain('uploaded%20folder%2Fsecond.png');
});

it('rejects an old response as soon as another image is selected', async () => {
    let finish;
    api.fetchApi.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    attachImageMetadata(node);
    await vi.advanceTimersByTimeAsync(100);
    image.value = 'second.png';
    image.callback();
    finish(response('first.png'));
    await vi.advanceTimersByTimeAsync(100);
    expect(node.onExecuted).toHaveBeenCalledTimes(1);
    expect(node.onExecuted.mock.lastCall[0].images[0].filename).toBe('second.png');
});

it('reads when a viewer is connected later, without executing other downstream nodes', async () => {
    viewer.type = 'BasementUISave';
    attachImageMetadata(node);
    await vi.advanceTimersByTimeAsync(100);
    expect(viewer.onExecuted).not.toHaveBeenCalled();
    viewer.type = 'BasementUIMetaViewer';
    node.onConnectionsChange();
    await vi.advanceTimersByTimeAsync(100);
    expect(viewer.onExecuted).toHaveBeenCalled();
});

it('clears stale metadata and displays read errors', async () => {
    api.fetchApi.mockResolvedValue({ ok: false, json: async () => ({ error: 'Image is missing' }) });
    attachImageMetadata(node);
    await vi.advanceTimersByTimeAsync(100);
    expect(viewer.onExecuted.mock.calls[0][0].basementui_meta).toEqual([]);
    expect(JSON.parse(viewer.onExecuted.mock.lastCall[0].basementui_meta[0]).fields.prompt).toContain('Image is missing');
});

it('cancels scheduled work when removed', async () => {
    attachImageMetadata(node);
    node.onRemoved();
    await vi.advanceTimersByTimeAsync(100);
    expect(api.fetchApi).not.toHaveBeenCalled();
});
