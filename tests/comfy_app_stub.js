export const extension = { current: null };
export const app = { registerExtension: value => { extension.current = value; } };
