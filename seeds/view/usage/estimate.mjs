import { count } from './observations.mjs';
import { onDevice } from './rates.mjs';

function amount(tokens, receipts, rate) {
  return count(tokens) && receipts > 0 && rate !== null ? tokens / 1_000_000 * rate : null;
}

function priceModel(model, counters, rate) {
  const { modelCalls, inputTokens, outputTokens, inputReceipts, outputReceipts } = counters;
  const inputPerMillionUsd = rate?.inputPerMillionUsd ?? null;
  const outputPerMillionUsd = rate?.outputPerMillionUsd ?? null;
  const inputUsd = amount(inputTokens, inputReceipts, inputPerMillionUsd);
  const outputUsd = amount(outputTokens, outputReceipts, outputPerMillionUsd);
  return {
    model,
    source: rate?.source ?? 'unpriced',
    url: rate?.url ?? null,
    verifiedAt: rate?.verifiedAt ?? null,
    modelCalls,
    inputPerMillionUsd,
    outputPerMillionUsd,
    inputTokens: modelCalls === 0 || inputReceipts > 0 ? inputTokens : null,
    outputTokens: modelCalls === 0 || outputReceipts > 0 ? outputTokens : null,
    inputReceipts,
    outputReceipts,
    usd: inputUsd === null && outputUsd === null ? (modelCalls === 0 ? 0 : null) : (inputUsd ?? 0) + (outputUsd ?? 0),
    pricedInputReceipts: inputUsd === null ? 0 : inputReceipts,
    pricedOutputReceipts: outputUsd === null ? 0 : outputReceipts,
  };
}

function budgetState(budget, usd, status) {
  if (budget === null) return 'unconfigured';
  if (usd === null) return 'unknown';
  if (usd > budget) return 'exceeded';
  if (status === 'partial') return 'partial';
  return usd === budget ? 'at-limit' : 'below-limit';
}

export function estimate(counts, byModel, coverage, rates, window, recorded) {
  const models = [...byModel].sort(([a], [b]) => a.localeCompare(b))
    .map(([model, totals]) => priceModel(model, totals, rates.models.get(model)));
  const pricedInput = models.reduce((sum, model) => sum + model.pricedInputReceipts, 0);
  const pricedOutput = models.reduce((sum, model) => sum + model.pricedOutputReceipts, 0);
  const unpriced = models.filter(model => model.source === 'unpriced');
  const unpricedCalls = unpriced.some(model => model.modelCalls === null) ? null :
    unpriced.reduce((sum, model) => sum + model.modelCalls, 0);
  const calls = counts?.modelCalls;
  const complete = coverage.status === 'complete' && count(calls) && pricedInput === calls && pricedOutput === calls;
  const usd = complete || pricedInput || pricedOutput ? models.reduce((sum, model) => sum + (model.usd ?? 0), 0) : null;
  const status = complete ? 'complete' : usd === null ? 'unknown' : 'partial';
  const budgetUsd = rates.budgets[window] ?? null;
  const localCalls = recorded ? byModel.get(onDevice.model)?.modelCalls : 0;
  return {
    status,
    usd,
    aiUsd: usd,
    workersUsd: null,
    budgetUsd,
    budgetStatus: budgetState(budgetUsd, usd, status),
    models,
    unpricedModelCalls: counts && count(unpricedCalls) ? unpricedCalls : null,
    pricedInputReceipts: counts && count(pricedInput) ? pricedInput : null,
    pricedOutputReceipts: counts && count(pricedOutput) ? pricedOutput : null,
    onDevice: localCalls > 0 ? { ...onDevice, calls: localCalls, remoteInferenceUsd: 0 } : null,
  };
}
