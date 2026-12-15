import {AXIS, grain, hash} from '../../../defence-studio/pulse/field.mjs';

const accents = [
  {inks: ['#2853a7', '#477fe6', '#66b0ed'], light: '#acdfff', rgb: '112,180,255'},
  {inks: ['#3b458f', '#5c69c7', '#809cf2'], light: '#bdceff', rgb: '127,153,247'},
  {inks: ['#51399b', '#7c58d4', '#a887ed'], light: '#d2b8ff', rgb: '166,125,249'},
  {inks: ['#683b85', '#9c5ead', '#d186c8'], light: '#f0c3fb', rgb: '202,131,235'},
  {inks: ['#6e3e81', '#a85695', '#d780b7'], light: '#ffc8e7', rgb: '224,133,191'},
  {inks: ['#28598e', '#4688c4', '#55aada'], light: '#abecf7', rgb: '108,190,229'},
];

const leads = [{x: 65, y: 111}, {x: 65, y: 350}];

function candidates() {
  const random = grain(hash('eclipse inlets'));
  const points = [];
  for (let row = 0; row < 33; row++) {
    for (let col = 0; col < 32; col++) {
      const x = 39 + col * 8.7 + (random() - .5) * 8;
      const y = 52 + row * 12.2 + (random() - .5) * 10;
      // Leave the captions their own patch of sky on the initial layout.
      if ((y > 57 && y < 106 && x > 50) || (y > 335 && y < 406 && x < 237)) continue;
      points.push({x, y});
    }
  }
  return points;
}

const points = candidates();

function spacing(a, b) {
  return ((a.x - b.x) * .92) ** 2 + (a.y - b.y) ** 2;
}

export function originMouths() {
  const placed = new Map(), taken = new Set();

  return (countries, compact) => {
    const arriving = countries.filter(({code}) => !placed.has(code));
    // Filtered-out origins keep their positions when the full field returns.
    const occupied = arriving.length ? [...taken] : [];
    const open = arriving.length ? points.filter(point => !taken.has(point)).map(point => ({point,
      distance: occupied.length ? Math.min(...occupied.map(other => spacing(point, other))) : Infinity})) : [];
    for (const {code} of arriving) {
      const random = grain(hash('inlet/' + code));
      let point = leads[placed.size];
      if (!point) {
        let best = -Infinity, index = 0;
        for (const [i, {distance}] of open.entries()) {
          const score = distance * (.90 + .20 * random());
          if (score > best) {best = score; index = i;}
        }
        point = open.splice(index, 1)[0].point;
      }
      for (const choice of open) choice.distance = Math.min(choice.distance, spacing(choice.point, point));
      taken.add(point);
      const accent = placed.size === 0 ? 0 : placed.size === 1 ? 2 : Math.floor(random() * accents.length);
      placed.set(code, {point, ink: accents[accent], depth: random(), orbit: Math.floor(3 * random())});
    }
    return new Map(countries.map(({code}) => {
      const {point, ink, depth, orbit} = placed.get(code);
      return [code, {ink, orbit, mouth: {x: compact ? 36 + (point.x - 36) * 1.12 : point.x,
        y: point.y - AXIS, depth, lead: leads.indexOf(point) + 1}}];
    }));
  };
}
