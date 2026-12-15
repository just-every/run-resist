import {H, W} from './field.mjs';

// The ranks follow the concave limb. Near marks carry the most information;
// the wider spacing and larger type leave the inner rank optically in front.
export function projection(width, height, total) {
  const compact = width < 620;
  const rows = compact ? (height >= 430 ? [4,5] : [3,4])
    : width < 1060 || height < 345 ? [3,4,5] : [4,5,6];
  const size = rows.reduce((sum, row) => sum + row, 0);
  return {width, height, compact, rows, size, pages: Math.ceil(total / size)};
}

export function positions(plan, count) {
  const {width, height, rows, compact} = plan;
  const slots = [];
  for (const [depth, capacity] of rows.entries()) {
    const n = Math.min(capacity, count - slots.length);
    if (n <= 0) break;
    const low = compact ? [.225,.18][depth] : [.242,.199,.159][depth];
    const high = compact ? [.735,.79][depth] : [.751,.807,.842][depth];
    const mark = compact ? [width < 355 ? 31 : 35,24][depth] :
      [Math.max(32,Math.min(43,width*.030)),Math.max(24,Math.min(33,width*.023)),Math.max(19,Math.min(24,width*.017))][depth];
    for (let row = 0; row < n; row++) {
      const fraction = n === 1 ? .48 : low + (high-low) * row / (n-1);
      const curve = ((fraction-.49)*2.6)**2;
      const cx = compact ? [830 + 76*curve, 1089 + 46*curve][depth]
        : [808 + 86*curve, 984 + 50*curve, 1119 + 45*curve][depth];
      slots.push({depth,row,cx,cy:fraction*H,mark,width,height});
    }
  }
  return slots;
}

export function projectBounds(element, origin) {
  const rect = element.getBoundingClientRect();
  return {left:(rect.left-origin.left)*W/origin.width, right:(rect.right-origin.left)*W/origin.width,
    top:(rect.top-origin.top)*H/origin.height, bottom:(rect.bottom-origin.top)*H/origin.height};
}
