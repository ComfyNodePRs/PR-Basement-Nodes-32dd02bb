import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dealerFitter } from '../web/dealer_size.js';

describe('Dealer view sizing', () => {
  let frames;
  const flush = () => { const batch = [...frames.values()]; frames.clear(); for (const callback of batch) callback(); };
  beforeEach(() => {
    frames = new Map();
    let id = 0;
    vi.stubGlobal('requestAnimationFrame', callback => { frames.set(++id, callback); return id; });
    vi.stubGlobal('cancelAnimationFrame', id => frames.delete(id));
  });
  afterEach(() => vi.unstubAllGlobals());
  function setup() {
    const root = document.createElement('div');
    const cards = document.createElement('div');
    root.append(cards);
    root.style.padding = '8px';
    cards.style.padding = '2px';
    cards.style.columnGap = '6px';
    Object.defineProperties(root, { clientWidth: { value: 720 }, clientHeight: { value: 440 } });
    Object.defineProperties(cards, { clientHeight: { value: 380 }, offsetWidth: { value: 700 } });
    cards.getBoundingClientRect = () => ({ top: 100, width: 1400 });
    cards.scrollTop = 30;
    const child = document.createElement('div');
    child.className = 'basement-lora-card';
    child.getBoundingClientRect = () => ({ bottom: 500 });
    cards.append(child);
    const node = { properties: {}, size: [740, 540], computeSize: () => [440, 240],
      setSize: vi.fn(size => { node.size = size; }), setDirtyCanvas: vi.fn(), graph: { change: vi.fn() } };
    return { node, root, cards, fitter: dealerFitter(node, () => ({ root, cards })) };
  }

  it('compacts active view, accounts for canvas zoom and scroll, then restores grouped width', () => {
    const { node, fitter } = setup();
    node.properties.basementLoraActiveOnly = true;
    fitter.fit();
    flush();
    expect(node.size).toEqual([440, 540]);
    flush();
    expect(node.size).toEqual([440, 392]);
    expect(node.properties.dealerExpandedWidth).toBe(740);
    node.properties.basementLoraActiveOnly = false;
    fitter.fit();
    flush();
    expect(node.size[0]).toBe(740);
    fitter.remove();
  });

  it('cancels superseded fits and respects the list-view width minimum', () => {
    const { node, fitter } = setup();
    node.properties.basementLoraActiveOnly = true;
    node.properties.basementLoraList = true;
    node.computeSize = () => [860, 240];
    fitter.fit();
    fitter.fit();
    expect(frames.size).toBe(1);
    flush();
    expect(node.size[0]).toBe(860);
    fitter.remove();
    expect(frames.size).toBe(0);
  });
});
