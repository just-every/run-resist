// Individual receipts remain on their own orbits. The small contours mark
// where recorded evidence touched a worker, without simulating incoming events.
const tones = {
  alert: { ink: '#c79130', wash: 'rgba(227,172,61,.12)', caption: 'Alert observed' },
  limited: { ink: '#e46d36', wash: 'rgba(237,120,58,.15)', caption: 'Request limited' },
  hold: { ink: '#c56936', wash: 'rgba(224,137,74,.13)', caption: 'Hold applied' },
  cleared: { ink: '#657aa2', wash: 'rgba(111,133,166,.12)', caption: 'Hold ended' },
  model: { ink: '#525cc0', wash: 'rgba(95,95,183,.10)', caption: 'Model assessment' },
  repair: { ink: '#128c7d', wash: 'rgba(20,152,131,.09)', caption: 'Response repaired' },
};
const stations = { alert: [2, 0.39], model: [1, 0.62], hold: [0, 0.09], limited: [0, 0.6], repair: [1, 0.28] };
const TAU = Math.PI * 2;
export function drawReceipts(ctx, view, m, history, isolated, orbitalPoint, picks) {
  if (!history) return;
  const anchor = m.screen;
  if (history.release) {
    const event = history.release,
      matched = event.kind === 'release-matched';
    const p = view.project(...orbitalPoint(m.lane, m.orbitAngle));
    ctx.beginPath();
    ctx.arc(p.x, p.y, 6.3, 0, TAU);
    ctx.fillStyle = matched ? '#71a5a522' : '#f2b87841';
    ctx.fill();
    if (matched && history.change && history.change.at <= event.at) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5.5, -0.7, 2.4);
      ctx.strokeStyle = '#c79557b8';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - 3.6);
    ctx.lineTo(p.x + 3.6, p.y);
    ctx.lineTo(p.x, p.y + 3.6);
    ctx.lineTo(p.x - 3.6, p.y);
    ctx.closePath();
    ctx.fillStyle = matched ? '#458d91' : '#cb8846';
    ctx.fill();
    ctx.strokeStyle = '#fcfbf5';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    picks.push({
      ...p,
      script: m.script,
      r: 9,
      title: (matched ? 'Release matched again' : 'Release change detected') + ' · ' + m.script,
    });
  }
  for (const [key, [lane, phase]] of Object.entries(stations)) {
    const event = history[key];
    if (!event) continue;
    const clear = key === 'hold' && event.receipt !== 'active';
    const { ink, wash, caption } = tones[clear ? 'cleared' : key];
    const angle = (phase + (isolated ? 0 : m.orbitAngle / TAU)) * TAU;
    const p = view.project(...orbitalPoint(lane, angle));
    // Keep the studio-scale paths for the focused view. On a full estate,
    // markers are sufficient and don't obscure neighbouring workers.
    if (isolated) {
      const mid = view.project(...orbitalPoint(lane, angle + 0.14));
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.quadraticCurveTo(mid.x * 0.57 + anchor.x * 0.43, mid.y * 0.57 + anchor.y * 0.43, anchor.x, anchor.y);
      ctx.strokeStyle = ink + '7a';
      ctx.lineWidth = 0.7;
      ctx.setLineDash([1.3, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      for (let i = 0; i <= 13; i++) {
        const q = view.project(...orbitalPoint(lane, angle + (i / 13 - 0.5) * 0.33));
        if (i) ctx.lineTo(q.x, q.y);
        else ctx.moveTo(q.x, q.y);
      }
      ctx.strokeStyle = ink + '99';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(p.x, p.y, isolated ? 10.5 : 7.5, 0, TAU);
    ctx.fillStyle = wash;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5.7, 0, TAU);
    ctx.lineWidth = 0.7;
    ctx.strokeStyle = ink + 'b0';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.1, 0, TAU);
    ctx.fillStyle = ink;
    ctx.fill();
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = '#fff8ee';
    ctx.stroke();
    const label = clear ? 'Hold ' + event.receipt : caption;
    if (isolated && key !== 'model' && view.width > 455) {
      ctx.font = "9px -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif";
      const direction = p.x < view.cx ? 1 : -1;
      ctx.textAlign = direction === 1 ? 'left' : 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#faf8f3df';
      const w = ctx.measureText(label).width;
      const x = p.x + direction * 11,
        y = p.y - 10;
      ctx.fillRect(direction === 1 ? x - 2 : x - w - 2, y - 5.5, w + 4, 11);
      ctx.fillStyle = '#505967';
      ctx.fillText(label, x, y);
    }
    picks.push({ ...p, script: m.script, r: 9, title: label + ' · ' + m.script });
  }
  if (isolated && history.hold?.receipt === 'active') {
    const r = view.radius * 0.125;
    for (let width = 0; width < 3; width++) {
      ctx.beginPath();
      ctx.ellipse(anchor.x, anchor.y, r * (1 + width * 0.27), r * (0.63 + width * 0.16), -0.46, 0.17, TAU - 0.35);
      ctx.lineWidth = width === 0 ? 1.3 : 0.75;
      ctx.strokeStyle = width === 0 ? '#ffd098' : '#ffb6769e';
      ctx.stroke();
    }
  }
}
