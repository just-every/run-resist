import { MODEL } from '../../model.mjs';

export const windows = { '1h': 1, '24h': 24, '7d': 168 };
const pricingVerifiedAt = '2026-12-13';

export const onDevice = {
  model: '@apple/foundation-models/system-language-model',
  source: {
    title: 'Apple Foundation Models SystemLanguageModel',
    url: 'https://developer.apple.com/documentation/foundationmodels/systemlanguagemodel',
    verifiedAt: pricingVerifiedAt,
  },
};

export const rateSources = {
  workersAi: {
    title: 'Cloudflare Workers AI pricing',
    url: 'https://developers.cloudflare.com/workers-ai/platform/pricing/',
    verifiedAt: pricingVerifiedAt,
  },
  workers: {
    title: 'Cloudflare Workers and Durable Objects pricing',
    url: 'https://developers.cloudflare.com/workers/platform/pricing/',
    verifiedAt: pricingVerifiedAt,
  },
};

const published = {
  model: MODEL,
  source: 'cloudflare-published',
  url: 'https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/',
  verifiedAt: pricingVerifiedAt,
  inputPerMillionUsd: 0.293,
  outputPerMillionUsd: 2.253,
};

export function validModel(value) {
  return typeof value === 'string' && value.length <= 128 && /^@[\w.-]+\/[\w.-]+\/[\w.-]+$/.test(value);
}

const validAmount = value => Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;

function record(value, description, keys) {
  if (!value || Object.getPrototypeOf(value) !== Object.prototype ||
      (keys && Object.keys(value).some(key => !keys.includes(key)))) {
    throw new Error(`Invalid usage rates file ${description}.`);
  }
  return value;
}

export function parseUsageRates(value = {}) {
  record(value, 'settings', ['models', 'budgets']);
  const models = new Map([[MODEL, published]]);
  const budgets = {};
  for (const [model, rate] of Object.entries(record(Object.hasOwn(value, 'models') ? value.models : {}, 'models'))) {
    record(rate, 'model rate', ['inputPerMillionUsd', 'outputPerMillionUsd']);
    if (!validModel(model) || !validAmount(rate.inputPerMillionUsd) || !validAmount(rate.outputPerMillionUsd)) {
      throw new Error('Each configured model needs a model ID and both nonnegative USD rates per million tokens.');
    }
    models.set(model, {
      model,
      source: 'owner-configured',
      url: null,
      verifiedAt: null,
      inputPerMillionUsd: rate.inputPerMillionUsd,
      outputPerMillionUsd: rate.outputPerMillionUsd,
    });
  }
  for (const [window, amount] of Object.entries(record(Object.hasOwn(value, 'budgets') ? value.budgets : {}, 'budgets', Object.keys(windows)))) {
    if (!validAmount(amount)) throw new Error('Each usage budget must be a nonnegative USD amount.');
    budgets[window] = amount;
  }
  return { models, budgets };
}
