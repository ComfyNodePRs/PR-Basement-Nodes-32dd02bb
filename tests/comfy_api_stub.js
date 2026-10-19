import { vi } from 'vitest';
const events = new EventTarget();
export const api = {
  fetchApi: vi.fn(), apiURL: path => path,
  addEventListener: vi.fn((...args) => events.addEventListener(...args)),
  removeEventListener: vi.fn((...args) => events.removeEventListener(...args)),
  dispatchEvent: event => events.dispatchEvent(event),
};
