export function preserveNodeSize(node) {
  const configure = node.onConfigure;
  const remove = node.onRemoved;
  let restoreFrame;
  node.onConfigure = function (info) {
    const result = configure?.apply(this, arguments);
    cancelAnimationFrame(restoreFrame);
    const size = info.size && Array.from(info.size);
    if (size?.length === 2 && size.every(value => Number.isFinite(value) && value > 0)) {
      restoreFrame = requestAnimationFrame(() => {
        this.setSize(size);
        this.setDirtyCanvas(true, true);
      });
    }
    return result;
  };
  node.onRemoved = function () {
    cancelAnimationFrame(restoreFrame);
    return remove?.apply(this, arguments);
  };
}
