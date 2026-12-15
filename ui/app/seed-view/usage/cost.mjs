import { append, field, node, sectionHeading } from './dom.mjs';
import { amount, budgetLabel, count, rateSourceLabel } from './format.mjs';
import { onDeviceCharge, pureOnDeviceUsage } from './data.mjs';

function labelForModel(model) {
  return model === '@apple/foundation-models/system-language-model'
    ? 'Apple Foundation Models (on-device)'
    : typeof model === 'string' && model.trim() ? model : 'Model not reported';
}

export function renderCostBasis(frame, window) {
  const section = node('section', 'usage-panel usage-cost-panel');
  section.append(sectionHeading('Cost basis', 'Estimate & budget', 'Remote charges are separated from local resource use and Worker service charges.'));
  const estimate = window?.estimate ?? null;
  const currency = frame?.usage?.currency;
  const facts = node('div', 'usage-cost-facts');
  const remote = onDeviceCharge(window);
  const pureDevice = pureOnDeviceUsage(window);
  if (pureDevice) {
    append(
      facts,
      field('Remote inference charge', amount(pureDevice.remoteInferenceUsd, currency), `${count(pureDevice.calls)} on-device calls · no provider inference charge`, 'usage-field--primary'),
      field('Local inference cost', 'Not measured', 'Token volume and device resource use have no cost receipt.'),
      field('Worker service charge', 'Not measured', 'Worker billing is not collected in this frame.'),
    );
  } else {
    append(
      facts,
      field('Gross model-rate estimate', amount(estimate?.usd, currency), estimate?.status ? `${estimate.status} coverage` : 'No estimate status reported', 'usage-field--primary'),
      field('Worker service charge', Number.isFinite(estimate?.workersUsd) ? amount(estimate.workersUsd, currency) : 'Not measured', Number.isFinite(estimate?.workersUsd) ? 'Worker charge source as reported' : 'Worker billing is not collected in this frame.'),
    );
    if (remote) {
      facts.append(field('Remote inference charge', amount(remote.remoteInferenceUsd, currency), `${count(remote.calls)} on-device calls · local token and device costs are unmeasured.`));
    }
  }
  const budgetConfigured = estimate?.budgetStatus !== undefined && estimate.budgetStatus !== 'unconfigured';
  if (budgetConfigured) {
    facts.append(field('Configured budget cap', amount(estimate?.budgetUsd, currency), budgetLabel(estimate?.budgetStatus)));
  }
  section.append(facts);

  const sources = frame?.usage?.rateSources ?? {};
  const rateList = node('ul', 'usage-rate-sources');
  const modelHasCloudRate = Array.isArray(estimate?.models) && estimate.models.some((model) => model?.source === 'cloudflare-published');
  const entries = remote
    ? [
      [remote.source, 'On-device model'],
      ...(!pureDevice && modelHasCloudRate && sources.workersAi ? [[sources.workersAi, 'Applied model rate']] : []),
      ...(Number.isFinite(estimate?.workersUsd) && sources.workers ? [[sources.workers, 'Worker charge']] : []),
    ]
    : [
      ...(modelHasCloudRate && sources.workersAi ? [[sources.workersAi, 'Applied model rate']] : []),
      ...(Number.isFinite(estimate?.workersUsd) && sources.workers ? [[sources.workers, 'Worker charge']] : []),
    ];
  for (const [source, kind] of entries) {
    if (!source) continue;
    const item = node('li');
    const value = node('strong', '', source.title || 'Source title not reported');
    if (source.verifiedAt) value.append(node('small', '', `Verified ${source.verifiedAt}`));
    append(item, node('span', '', kind), value);
    rateList.append(item);
  }
  if (rateList.childElementCount) section.append(rateList);
  return section;
}

export function renderModelBreakdown(window, frame) {
  const section = node('section', 'usage-panel usage-model-breakdown');
  section.append(sectionHeading('Model detail', 'Per-model breakdown', 'Calls, token receipts and estimates stay attached to the model that produced them.'));
  const models = Array.isArray(window?.estimate?.models) ? window.estimate.models : [];
  const onDevice = onDeviceCharge(window);
  const pureDevice = pureOnDeviceUsage(window);
  if (!models.length) {
    section.append(node('p', 'usage-empty-inline', 'No per-model receipt breakdown is reported for this window.'));
    return section;
  }

  const table = node('table', 'usage-table');
  table.append(node('caption', '', 'Measured model receipts and gross rate estimates'));
  const thead = node('thead');
  const headerRow = node('tr');
  const headers = pureDevice
    ? ['Model', 'Calls', 'Remote inference', 'Cost basis']
    : onDevice
      ? ['Model', 'Calls', 'Gross estimate', 'Rate basis']
    : ['Model', 'Calls', 'Input tokens', 'Output tokens', 'Gross estimate', 'Rate basis'];
  for (const title of headers) headerRow.append(node('th', '', title, { scope: 'col' }));
  thead.append(headerRow);
  table.append(thead);
  const tbody = node('tbody');
  for (const model of models) {
    const row = node('tr');
    const modelCell = node('th', '', null, { scope: 'row' });
    modelCell.append(node('strong', '', labelForModel(model.model)));
    if (model.model && labelForModel(model.model) !== model.model) modelCell.append(node('code', '', model.model));
    row.append(modelCell);
    row.append(node('td', '', count(model.modelCalls)));
    const rateCell = node('td');
    if (pureDevice) {
      row.append(node('td', '', amount(pureDevice.remoteInferenceUsd, frame?.usage?.currency)));
      append(rateCell, node('span', '', 'On-device · local costs unmeasured'));
      row.append(rateCell);
      tbody.append(row);
      continue;
    }
    const modelIsOnDevice = onDevice && model.model === onDevice.model;
    if (onDevice) {
      row.append(node('td', '', modelIsOnDevice ? 'Not measured' : amount(model.usd, frame?.usage?.currency)));
      if (modelIsOnDevice) append(rateCell, node('span', '', 'On-device · local costs unmeasured'));
      else append(rateCell, node('span', '', rateSourceLabel(model.source)));
      row.append(rateCell);
      tbody.append(row);
      continue;
    }
    row.append(node('td', '', count(model.inputTokens)));
    row.append(node('td', '', count(model.outputTokens)));
    row.append(node('td', '', amount(model.usd, frame?.usage?.currency)));
    append(rateCell, node('span', '', rateSourceLabel(model.source)));
    if (model.source === 'unpriced') rateCell.append(node('small', '', 'No available per-token rate'));
    else if (Number.isFinite(model.inputPerMillionUsd) || Number.isFinite(model.outputPerMillionUsd)) {
      rateCell.append(node('small', '', `${amount(model.inputPerMillionUsd, frame?.usage?.currency)} / million input · ${amount(model.outputPerMillionUsd, frame?.usage?.currency)} / million output`));
    }
    if (model.verifiedAt) rateCell.append(node('small', '', `Verified ${model.verifiedAt}`));
    row.append(rateCell);
    tbody.append(row);
  }
  table.append(tbody);
  section.append(table);
  const unpriced = window?.estimate?.unpricedModelCalls;
  if (Number.isSafeInteger(unpriced) && unpriced > 0 && !pureDevice) section.append(node('p', 'usage-note', `${count(unpriced)} calls have no available rate and are excluded from the gross model estimate.`));
  return section;
}
