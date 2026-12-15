const margin = 5;

const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const rect = (left, top, width, height) => ({left, top, right: left + width, bottom: top + height});

function nearby(point, width, height, sky, obstacles) {
  const {x, y, pinnedTop} = point;
  const lefts = [x + 10, x - width / 2, x - width - 10, x, x + 28];
  const sides = pinnedTop ? [-1, 1] : [1, -1];
  for (const clearance of [11, 21, 32]) {
    for (const side of sides) {
      const top = side < 0 ? y - height - clearance : y + clearance;
      for (const left of lefts) {
        const box = rect(clamp(left, margin, sky.right - width), top, width, height);
        if (clear(box, sky, obstacles)) return box;
      }
    }
    for (const left of [x + clearance, x - width - clearance]) {
      const box = rect(left, clamp(y - height / 2, margin, sky.bottom - height), width, height);
      if (clear(box, sky, obstacles)) return box;
    }
  }
  return betweenPoints(point, width, height, sky, obstacles);
}

function clear(box, sky, obstacles) {
  return box.left >= margin && box.top >= margin && box.right <= sky.right && box.bottom <= sky.bottom &&
    obstacles.every(other => !overlaps(box, other));
}

function betweenPoints(point, width, height, sky, obstacles) {
  const {x, y, pinnedTop} = point;
  const reach = 32;
  // Use the actual edges of the nearby gaps when the preferred offsets fail.
  const lefts = new Set([margin, sky.right - width, x - width / 2]);
  const tops = new Set([margin, sky.bottom - height, y - height / 2]);
  for (const obstacle of obstacles) {
    lefts.add(obstacle.left - width);
    lefts.add(obstacle.right);
    tops.add(obstacle.top - height);
    tops.add(obstacle.bottom);
  }
  let best = null, bestScore = Infinity;
  for (const left of lefts) {
    if (left < margin || left + width > sky.right || left + width < x - reach || left > x + reach) continue;
    for (const top of tops) {
      if (top < margin || top + height > sky.bottom || top + height < y - reach || top > y + reach) continue;
      const dx = clamp(x, left, left + width) - x;
      const dy = clamp(y, top, top + height) - y;
      const distance = Math.hypot(dx, dy);
      const score = distance + (pinnedTop && top + height > y ? 8 : 0);
      if (distance > reach || score >= bestScore) continue;
      const box = rect(left, top, width, height);
      if (clear(box, sky, obstacles)) {best = box; bestScore = score;}
    }
  }
  return best;
}

function flagPosition(point, width, height, sky, obstacles) {
  const near = nearby(point, width, height, sky, obstacles);
  if (near) return near;
  // The space between the outermost origins and the shield stays available
  // when neighboring points leave no room for a caption beside this one.
  const left = sky.right - width;
  const tops = [clamp(point.y - height / 2, margin, sky.bottom - height), margin,
    ...obstacles.map(other => other.bottom)];
  for (const top of tops.sort((a, b) => Math.abs(a + height / 2 - point.y) - Math.abs(b + height / 2 - point.y))) {
    const box = rect(left, top, width, height);
    if (clear(box, sky, obstacles)) return box;
  }
  return null;
}

function anchor(point, box) {
  const {button, x, y} = point;
  const dx = clamp(x, box.left, box.right) - x;
  const dy = clamp(y, box.top, box.bottom) - y;
  button.style.setProperty('--caption-x', box.left - x + 'px');
  button.style.setProperty('--caption-y', box.top - y + 'px');
  button.style.setProperty('--caption-line', Math.max(0, Math.hypot(dx, dy) - 6) + 'px');
  button.style.setProperty('--caption-angle', Math.atan2(dy, dx) + 'rad');
}

export function layoutInlets(layer, ports, reserved) {
  const field = layer.getBoundingClientRect();
  const sky = {right: field.width * .51, bottom: field.height - margin};
  const points = [...ports.values()].map(port => {
    const {button} = port;
    const x = parseFloat(button.style.getPropertyValue('--inlet-x')) / 100;
    const y = parseFloat(button.style.getPropertyValue('--inlet-y')) / 100;
    button.removeAttribute('data-caption-mode');
    return {...port, x: field.width * x, y: field.height * y};
  });
  const obstacles = reserved.map(node => node.getBoundingClientRect()).filter(box => box.width && box.height)
    .map(box => rect(box.left - field.left - 4, box.top - field.top - 4, box.width + 8, box.height + 8));

  for (const point of points) {
    const {button, x, y} = point;
    let distance = 25;
    for (const other of points) {
      if (other !== point) distance = Math.min(distance, Math.hypot(other.x - x, other.y - y));
    }
    const hit = Math.max(6, Math.floor(distance) - 1);
    button.style.setProperty('--inlet-hit', hit + 'px');
    const halo = Math.min(8, hit / 2);
    obstacles.push(rect(x - halo, y - halo, 2 * halo, 2 * halo));
  }

  for (const point of points) {
    const {button, caption} = point;
    if (button.dataset.featured === '0' || !caption.getClientRects().length) continue;
    let box;
    for (const mode of ['full', 'compact', 'flag']) {
      button.dataset.captionMode = mode;
      const {width, height} = caption.getBoundingClientRect();
      const place = mode === 'flag' ? flagPosition : nearby;
      box = place(point, width, height, sky, obstacles);
      if (box) break;
    }
    if (!box) {button.dataset.captionMode = 'hidden'; continue;}
    anchor(point, box);
    obstacles.push(box);
  }
}
