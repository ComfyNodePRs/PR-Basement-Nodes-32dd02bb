import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { preserveNodeSize } from '../web/node_size.js';

describe('saved Basement node size', () => {
  let frames;
  beforeEach(() => {
    frames = new Map();
    let id = 0;
    vi.stubGlobal('requestAnimationFrame', callback => { frames.set(++id, callback); return id; });
    vi.stubGlobal('cancelAnimationFrame', frame => frames.delete(frame));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('restores the workflow size after widget setup, including pinned nodes', () => {
    const node = {
      size: [420, 260], flags: { pinned: true },
      onConfigure: vi.fn(() => 'configured'),
      setSize: vi.fn(size => { node.size = size; }), setDirtyCanvas: vi.fn(),
    };
    preserveNodeSize(node);
    const info = { size: [980, 730] };
    expect(node.onConfigure(info)).toBe('configured');
    node.size = [480, 420];
    for (const frame of frames.values()) frame();
    expect(node.size).toEqual([980, 730]);
    expect(info.size).toEqual([980, 730]);
    expect(node.flags.pinned).toBe(true);
  });

  it('cancels an older restore and cancels pending work when removed', () => {
    const node = { setSize: vi.fn(), setDirtyCanvas: vi.fn(), onRemoved: vi.fn() };
    const original = node.onRemoved;
    preserveNodeSize(node);
    node.onConfigure({ size: [600, 400] });
    node.onConfigure({ size: [900, 600] });
    expect(frames.size).toBe(1);
    for (const frame of frames.values()) frame();
    expect(node.setSize).toHaveBeenCalledOnce();
    expect(node.setSize).toHaveBeenCalledWith([900, 600]);
    node.onRemoved();
    expect(frames.size).toBe(0);
    expect(original).toHaveBeenCalledOnce();
  });
});
