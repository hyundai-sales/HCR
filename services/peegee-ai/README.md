# PeeGee AI Worker

Isolated Cloudflare Workers AI inference service for TEAM RER PeeGee. This service does not replace or modify the live Apps Script answer pipeline.

## Routes

- `GET /health` — public health check.
- `POST /v1/answer` — bearer-key protected grounded answer generation.

## Required Cloudflare/GitHub configuration

The existing repository secrets are used for deployment:

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`

Add one additional GitHub Actions secret:

- `PEEGEE_API_KEY` — generate a long random value; do not commit it or paste it into chat. The same value will later be stored in Apps Script Script Properties for the server-to-server bridge.

The workflow publishes the secret to the Worker with Wrangler. If the secret is absent, deployment cannot configure authenticated requests; the worker rejects inference requests until the secret is set.

## Request contract

```json
{
  "question": "What is the cash discount?",
  "model": "STARGAZER",
  "variant": "1.5 GLS IVT",
  "context": [
    {
      "model": "STARGAZER",
      "variant": "1.5 GLS IVT",
      "title": "Current cash discount",
      "content": "Verified promotion details...",
      "source": "TEAM RER Promos"
    }
  ]
}
```

The Worker applies exact normalized model and variant filters again before inference. It does not search the web, read inventory, or retrieve arbitrary records. Empty scoped context returns a non-AI clarification response.

## Model and quota

Uses Cloudflare Workers AI model `@cf/google/gemma-4-26b-a4b-it`. Cloudflare's free allocation is limited; requests can fail after the daily allowance is exhausted.
