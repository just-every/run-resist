# Seed usage and cost

Usage comes from versioned hourly buckets on authorized Seed ledger status reads. Each source contributes its latest observation. Production and earlier recordings have independent windows. Production uses the report time, while recorded windows use the latest usable recording time. The 1h, 24h and 7d windows include the current UTC hour and up to 23 or 167 preceding hours. The displayed dates give the exact bounds. Coverage marked complete means every expected source covers the starting boundary and reaches the final hourly bucket. Source timestamps show how far collection had progressed into that bucket. Older deployments, gaps and expired retention can leave all or part of a window unknown.

Guard checks, admitted limited requests, outgoing edge responses, tail observations and periodic analytics each have their own counters. Edge, tail and analytics can describe the same underlying request. The viewer reports each channel independently. Edge deliveries that could not be deduplicated are a separate pressure count. Dropped detector work is also separate. Periodic observations are assigned to the hour they reach the ledger.

Model calls count model attempts. Accepted decisions passed validation and produced an observe, escalate or throttle outcome. Failures include provider errors and rejected decisions. A call in flight can have no recorded outcome. Policy skips are separate from attempts. Average latency uses completed timing samples. Token coverage counts provider input, output and combined-total receipts independently and sums their recorded quantities. Combined totals can quantify use where the input and output split needed for pricing is unavailable. Missing receipts and missing sources can make any total partial. Zero receipts after attempted calls leave the affected token count unknown.

The model estimate applies USD rates to received token quantities. The built-in Cloudflare-hosted Meta Llama 3.3 70B FP8 Fast rates are $0.293 per million input tokens and $2.253 per million output tokens, verified on 13 December 2026. Cloudflare bills in Neurons and applies an account-level daily free allocation. The viewer reports usage at published rates before any allowances, contract adjustments, or taxes. Model traffic with missing receipts or missing rates is unpriced. A partial estimate shows the priced portion. A budget compares against that estimated model amount in its displayed window. [Cloudflare model pricing](https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/), [Cloudflare Workers AI pricing and billing](https://developers.cloudflare.com/workers-ai/platform/pricing/)

Workers and Durable Objects costs are unknown here. Workers pricing uses billable requests and CPU time. Durable Objects also have their own billing quantities, which can include requests, duration and storage. The Seed ledger counters do not track those quantities. Cloudflare Worker invocations for protected scripts can quantify workload. The invocation analytics example returns CPU quantiles, which cannot establish total billable CPU time. Account allowances and contract terms also affect charges. [Cloudflare Workers and Durable Objects pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Cloudflare Worker metrics and CPU quantiles](https://developers.cloudflare.com/analytics/graphql-api/tutorials/querying-workers-metrics/)

The viewer can identify recorded calls to Apple's on-device `SystemLanguageModel`. Those calls have zero remote inference charges. Device energy and resource costs remain unknown, and missing token receipts still leave token counts unknown. [Apple SystemLanguageModel documentation](https://developer.apple.com/documentation/foundationmodels/systemlanguagemodel)

The optional `--rates` file is private JSON. Store it outside Git with mode `0600` or stricter. Model entries override the published price for the exact model ID. A model entry requires both USD amounts per million tokens. Budget values are optional USD amounts for each view window. For example, this sets a model estimate budget without changing the published rate.

```json
{
  "budgets": { "1h": 0.05, "24h": 1, "7d": 5 }
}
```

A model rate override takes this form.

```json
{
  "models": {
    "@cf/meta/llama-3.3-70b-instruct-fp8-fast": {
      "inputPerMillionUsd": 0.293,
      "outputPerMillionUsd": 2.253
    }
  }
}
```
