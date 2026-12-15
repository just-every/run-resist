import './usage.css';
import { node } from './dom.mjs';
import { renderCompact } from './compact.mjs';
import { renderFull } from './full.mjs';
import { recordingList, scopeOptions, selectedScope, windowData } from './data.mjs';

export function mountUsage(container, { frame, compact = false, onOpen = () => {}, isolated = false } = {}) {
  if (!container || typeof container.replaceChildren !== 'function') throw new TypeError('Usage requires a DOM container.');

  const mount = node('div', `usage-mount${compact ? ' usage-mount--compact' : ''}`);
  let currentFrame = frame ?? null;
  let period = '24h';
  let scopeId = 'current';
  let isolatedMode = Boolean(isolated);
  let detailsOpen = false;

  function render() {
    const existingDetails = mount.querySelector('details.usage-details');
    if (existingDetails) detailsOpen = existingDetails.open;
    const options = scopeOptions(currentFrame, { isolatedMode });
    const availableIds = new Set(options.map((option) => option.id));
    if (!availableIds.has(scopeId)) scopeId = 'current';
    if (isolatedMode && scopeId === 'current') {
      const firstRecording = options.find((option) => option.isolated);
      if (firstRecording) scopeId = firstRecording.id;
    }
    const scope = selectedScope(currentFrame, scopeId, { isolatedMode });

    if (!currentFrame) {
      const empty = node('section', compact ? 'usage-rail usage-empty-state' : 'usage-page usage-empty-state');
      empty.append(node('p', 'usage-eyebrow', 'Usage & cost'));
      empty.append(node('h1', '', 'Usage is unavailable'));
      empty.append(node('p', '', 'The frame contains no usage snapshot. Unknown readings stay unknown until the data source reports them.'));
      mount.replaceChildren(empty);
      return;
    }

    if (compact) {
      mount.replaceChildren(renderCompact(currentFrame, scope, period, onOpen));
      return;
    }

    const optionsForView = {
      window: windowData(scope.frame, scope.lane, period),
      scopeOptions: options,
      scopeId,
      detailsOpen,
    };
    mount.replaceChildren(renderFull(currentFrame, scope, period, optionsForView));
    const details = mount.querySelector('details.usage-details');
    if (details) details.addEventListener('toggle', () => { detailsOpen = details.open; });
  }

  function onControl(event) {
    const control = event.target instanceof Element ? event.target.closest('button[data-window], button[data-scope]') : null;
    if (!control || !mount.contains(control)) return;
    if (control.hasAttribute('data-window')) {
      const value = control.getAttribute('data-window');
      if (['1h', '24h', '7d'].includes(value)) period = value;
    } else if (control.hasAttribute('data-scope')) {
      const value = control.getAttribute('data-scope');
      if (scopeOptions(currentFrame, { isolatedMode }).some((option) => option.id === value)) scopeId = value;
    }
    render();
  }

  mount.addEventListener('click', onControl);
  container.replaceChildren(mount);
  render();

  return {
    update(nextFrame, options = {}) {
      currentFrame = nextFrame ?? null;
      if (Object.hasOwn(options, 'isolated')) {
        isolatedMode = Boolean(options.isolated);
        if (isolatedMode && !scopeId.startsWith('run:')) {
          if (recordingList(currentFrame).length) scopeId = 'run:0';
          else scopeId = 'current';
        }
      }
      render();
    },
    dispose() {
      mount.removeEventListener('click', onControl);
      if (mount.parentNode === container) container.removeChild(mount);
    },
  };
}
