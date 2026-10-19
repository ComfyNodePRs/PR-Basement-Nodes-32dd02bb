export function dealerFitter(node, getContext) {
  let widthFrame;
  let heightFrame;
  let wasCompact = node.properties.basementLoraActiveOnly === true;
  function cancel() {
    cancelAnimationFrame(widthFrame);
    cancelAnimationFrame(heightFrame);
  }
  return {
    fit() {
      cancel();
      const compact = node.properties.basementLoraActiveOnly === true;
      if (compact && !wasCompact) node.properties.dealerExpandedWidth = node.size[0];
      wasCompact = compact;
      widthFrame = requestAnimationFrame(() => {
        const { root, cards } = getContext();
        if (!root.clientWidth) return;
        const minimum = node.computeSize();
        const expanded = node.properties.dealerExpandedWidth || node.size[0];
        let width = expanded;
        if (compact && !node.properties.basementLoraList) {
          const count = cards.querySelectorAll('.basement-lora-card').length;
          const cardStyle = getComputedStyle(cards);
          const rootStyle = getComputedStyle(root);
          const padding = [cardStyle.paddingLeft, cardStyle.paddingRight, rootStyle.paddingLeft, rootStyle.paddingRight]
            .reduce((total, value) => total + (parseFloat(value) || 0), 0);
          const gap = parseFloat(cardStyle.columnGap) || 0;
          const content = count * 64 + Math.max(0, count - 1) * gap;
          width = Math.min(expanded, content + padding + node.size[0] - root.clientWidth);
        }
        node.setSize([Math.ceil(Math.max(minimum[0], width)), node.size[1]]);
        node.setDirtyCanvas(true, true);
        heightFrame = requestAnimationFrame(() => {
          const { root, cards } = getContext();
          const bounds = cards.getBoundingClientRect();
          if (!root.clientHeight || !cards.offsetWidth || !bounds.width) return;
          const scale = bounds.width / cards.offsetWidth;
          const bottom = Math.max(bounds.top, ...[...cards.children].map(child => child.getBoundingClientRect().bottom));
          const content = (bottom - bounds.top) / scale + cards.scrollTop + (parseFloat(getComputedStyle(cards).paddingBottom) || 0);
          const height = Math.max(node.computeSize()[1], Math.ceil(node.size[1] - cards.clientHeight + content));
          node.setSize([node.size[0], height]);
          node.setDirtyCanvas(true, true);
          node.graph?.change();
        });
      });
    },
    remove: cancel,
  };
}
