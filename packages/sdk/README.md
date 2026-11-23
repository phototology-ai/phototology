# @phototology/sdk

**Persistent memory for visual intelligence. Analyze once. Remember forever.**

TypeScript SDK for the [Phototology API](https://api.phototology.com/v1/docs). The first call on a photo bills 1 credit per lens; subsequent calls on the same image return cached lens results for free.

[![npm version](https://img.shields.io/npm/v/@phototology/sdk)](https://www.npmjs.com/package/@phototology/sdk)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

## Migrating from 0.2.0 to 1.0.0

Registry v2 replaced the historical `analyses[]` array with a per-lens map on a single `PhotoRecord`. If you previously used `client.lookup()`:

```typescript
// 0.2.0 (old)
const result = lookupResponse.results[sha];
for (const analysis of result.analyses ?? []) {
  console.log(analysis.modulesUsed, analysis.output);
}

// 1.0.0 (new)
const result = lookupResponse.results[sha];
if (result.photo) {
  for (const [lensName, entry] of Object.entries(result.photo.lenses)) {
    console.log(lensName, entry.output, entry.version, entry.producedAt);
  }
}
```

A photo is now a single record keyed by sha256. Each lens produces one entry and is updated in place on refresh. See the `client.lookup()` reference below.

## Install

```bash
npm install @phototology/sdk
```

## Quick Start

```typescript
import { PhototologyClient } from '@phototology/sdk';

const client = new PhototologyClient({ apiKey: 'pt_live_...' });

const result = await client.analyze({
  imageUrl: 'https://example.com/photo.jpg',
  preset: 'full-analysis',
});

console.log(result.output);           // Structured analysis data
console.log(result.usage.totalTokens); // Token usage
```

## When to reach for this SDK

Reach for it when:

- Your service analyzes the same photo more than once. The registry makes every re-read free.
- You want structured, typed fields (dates, condition, text, location, and more) instead of freeform prose.
- Cost predictability matters. Every call returns `usage.creditsCharged`, and a full cache hit returns `0`.

## Phototology vs a stateless vision wrapper

| Capability | Stateless vision wrapper | Phototology |
|---|---|---|
| Repeat calls on the same photo | Pays the vision model again every time | `usage.creditsCharged: 0` on a cache hit |
| Memory across calls | None | Persistent registry (sha256 + pHash) |
| Output | Freeform text | Structured JSON, one field set per lens |
| Cost visibility | Opaque | `usage.creditsCharged` on every call; `client.usage()` reads the balance |
| Near-duplicate detection | None | `client.lookup()` matches exact (sha256) and perceptual (pHash) |

The persistent registry, the perceptual-hash dedup, and the free re-reads are the difference.

## What this SDK does not do

Stated plainly:

- **No identity recognition.** The `people` lens reports physical observations and a head count, never a name or a face match.
- **No C2PA signing yet.** `client.enrich()` writes EXIF, IPTC, and XMP. `formats: ['c2pa']` is rejected.
- **`enrich()` requires a prior `analyze()`** on the same photo, or it throws `ValidationError` with `PHOTO_NOT_IN_REGISTRY`.
- **No local model.** Every `analyze()` reaches the hosted Phototology API. An API key and a network connection are required.
- **Output fields are lens-dependent.** `PhotoOutput` and `VehicleOutput` are typed as opaque records; the fields present depend on which lenses ran.

## Scaffolding CLI

Get started instantly with zero configuration:

```bash
npx @phototology/sdk
```

This creates a `.env` file and a working `analyze-example.ts` script. Set `PHOTOTOLOGY_API_KEY` beforehand or paste it when prompted.

A `pt_test_` key runs the free sandbox: analyze returns deterministic golden-fixture data with `livemode: false`, `usage.creditsCharged: 0`, and `meta.provider: "test-sandbox"`, the same payload regardless of the image. Use it to wire up an integration, never as facts about a real photo. A `pt_live_` key returns real model output with `livemode: true`. Branch on `livemode`, not on `meta.provider`.

## API Reference

### `client.analyze(request)`

Analyze one or more images with AI vision.

```typescript
const result = await client.analyze({
  // Image input (one of):
  imageUrl: 'https://example.com/photo.jpg',
  imageBase64: '...',           // or base64-encoded image
  images: [{ url: '...' }],    // or multiple images

  // Module selection (one of):
  preset: 'full-analysis',      // full-analysis | quick-scan | automobile | claims | property | ecommerce | memorial | vehicle-condition
  modules: ['dating', 'people', 'location'], // or explicit module list
  modulesAdd: ['entities'],    // add to preset
  modulesRemove: ['moderation'],  // remove from preset

  // Context
  context: {
    knownPeople: [{ name: 'Alice', birthYear: 1950 }],
    vehicle: { vin: '...', mileage: 45000 },
    customInstructions: 'Focus on architectural details',
  },

  // Options
  options: {
    includeEmbedding: true,     // 1408-dim vector for similarity search
    includeFingerprint: true,   // pHash, dHash, sha256
  },

  // Registry v2
  refresh: false,               // true = bypass projection cache, re-run LLM for every requested lens (billed normally)
});

result.id;                      // "ana_7f3a9c2e"
result.livemode;                // true on pt_live_, false on the pt_test_ sandbox
result.outputSchema;            // "photo" | "vehicle"
result.output;                  // Structured analysis data
result.usage.totalTokens;       // Token count
result.usage.creditsCharged;    // Credits billed on this call (0 on a full registry cache hit)
result.embedding;               // number[] (if requested)
result.fingerprint;             // { pHash, dHash, sha256 } (if requested)
result.warnings;                // string[]
result.meta.processingTimeMs;   // Processing time
```

#### Delta billing

Phototology keys each photo to your API key by perceptual hash. The second call on the same image bills zero credits for every lens that was already run. Only lenses that are new to this photo are sent to the LLM and counted. A full cache hit returns instantly with `usage.creditsCharged === 0`.

Pass `refresh: true` to force every requested lens to re-run. The call is billed normally.

### `client.lookup(request)`

Look up previously analyzed photos by fingerprint or image. Free, no credits charged.

```typescript
// Direct fingerprint lookup (GET fast path)
const byHash = await client.lookup({ sha256: 'e3b0c442...' });

// Or fuzzy lookup by pHash (Hamming distance)
const byPhash = await client.lookup({ pHash: 'fc1c149afbf4c899', threshold: 5 });

// Or submit one or more images (POST path)
const byImage = await client.lookup({
  images: ['https://example.com/photo.jpg'],
});

const record = byHash.results['e3b0c442...'];
record.matchType;             // 'exact' | 'fuzzy' | 'none'
record.hammingDistance;       // number (fuzzy matches only)
record.photo;                 // PhotoRecord, omitted on 'none'
record.computedHashes;        // { sha256, pHash, dHash } when you submitted image bytes (POST path); absent on the GET hash fast path

if (record.photo) {
  record.photo.sha256;
  record.photo.firstAnalyzedAt;
  record.photo.lastAnalyzedAt;
  record.photo.totalCreditsSpent;
  record.photo.analyzeCallCount;
  record.photo.lenses;        // Record<string, LensIndexEntry>

  for (const [lens, entry] of Object.entries(record.photo.lenses)) {
    entry.output;             // Full lens output
    entry.version;            // Lens schema version
    entry.producedAt;         // When this lens last ran
    entry.coRunHash;          // Stable hash of the sibling-lens set at that run
    entry.provider;           // 'gemini' | 'openai' | 'anthropic'
  }
}
```

### `client.modules()`

List available lenses (individual analysis dimensions) and curated stacks (pre-bundled lenses for specific domains / use-cases).

```typescript
const { modules, presets } = await client.modules();

// modules:  lenses          [{ name, description, category, outputFields }]
// presets:  curated stacks  [{ name, description, modules }]
```

> **Naming note.** The concept words are **lens** (a single analysis dimension) and **stack** (a curated or custom bundle of lenses). On the wire, the request body and `client.modules()` response use the field names `modules` and `preset`/`presets` for backward compatibility with existing SDK callers. The MCP server exposes the same units to AI agents as `lenses` and `stacks`. Both naming conventions refer to the same units.

### `client.usage()`

Read the credit balance of the account your API key belongs to. Free, no credits charged. Call this before a batch of analyze calls to warn the user, pick a cheaper subset of lenses, or surface a purchase link before hitting the out-of-credits error.

```typescript
const usage = await client.usage();

usage.tier;                          // "starter" | "growth" | ...
usage.total;                         // Spendable credit balance: the number to show
usage.reserved;                      // Credits held against in-flight analyze calls

// Effective spendable after in-flight holds:
const spendable = usage.total - usage.reserved;

// The community / purchased breakdown is retained for back-compat (it powers
// refund-to-origin accounting); it is NOT two balances the holder manages.
usage.community.balance;             // Signup-grant landing pool (part of total)
usage.community.monthlyAllowance;    // Legacy field; 0 for accounts created post-cutoff
usage.community.referralBonus;       // Extra credits earned via referrals
usage.community.resetsInDays;        // Legacy field; 0 once the pricing v1 cutoff has bound the account
usage.purchased.balance;             // Pack-bought credits (part of total)
```

`total` added 2026-05-29 (credit-pools relabel). Strictly additive: the dual-pool fields remain, no method signatures change.

### `client.enrich(request)`

Write a photo's cached lens output into its EXIF/IPTC/XMP metadata blocks and return the enriched bytes. The structured intelligence then travels with the file, readable by any downstream tool without another Phototology call.

```typescript
const result = await client.enrich({
  imageUrl: 'https://example.com/photo.jpg', // or imageBase64
  formats: ['exif', 'iptc', 'xmp'],          // at least one required
});

result.mode;            // 'file', or 'sidecar' when the photo carries a valid content credential
result.imageBase64;     // Enriched photo bytes, base64-encoded ('file' only)
result.sidecar?.xmp;    // XMP packet to save beside the original as <file>.xmp ('sidecar' only)
result.formatsWritten;  // Formats actually written (subset of requested)
result.lensVersions;    // { lensName: version } embedded into the file
result.sha256;          // SHA-256 of the ORIGINAL input bytes
result.meta.creditsCharged; // 5
```

`enrich()` costs **5 credits per call and bills regardless of cache state.** It requires a prior `analyze()` on the same photo: if the image is not in the registry, it throws `ValidationError` with the message `PHOTO_NOT_IN_REGISTRY`. C2PA signing is deferred, so `formats: ['c2pa']` is rejected.

When the photo carries a valid or trusted content credential, `enrich()` leaves the image untouched and returns `mode: 'sidecar'` with the metadata in `sidecar.xmp` and the reason in `reason`, because writing into the file would break the credential. Pass `preserveCredentials: false` to write into the file anyway; the response then warns `CREDENTIAL_INVALIDATED`. Billed the same either way.

`result.credentials` describes the input photo, as read before the write. With `preserveCredentials: false`, the enriched bytes no longer carry a valid content credential, even when `credentials` reports one on the input.

### Receipts: `client.getPhoto`, `client.verifyReceipt`, `verifyReceiptSignature`

Analyze results carry `receipts`: signed records of which lenses ran on which photo, with which model, and when. Lookups and `getPhoto` return the stored receipts for a photo, newest first, at most 10.

**Who gets receipts today.** Only `pt_test_` keys receive receipts right now. Those are signed by the published sandbox key, which never vouches for live data: they check your integration, not a photo. Production has no published live signing key yet, so until it is, a `pt_live_` key receives `receipts: []` with the warning `RECEIPT_UNAVAILABLE` on a fresh analyze, and with `RECEIPT_NONE_STORED` on a result served from the registry (no live receipt has been stored yet). The analysis and its billing are unaffected.

When `receipts` is empty on an analyze result, `warnings` names why (a fresh analyze whose lenses produced no output issues neither a receipt nor a warning):

| Code | Meaning |
|---|---|
| `RECEIPT_UNAVAILABLE` | No receipt could be signed for this call: no live signing key is configured and published, or signing failed or timed out. The analysis itself is complete. |
| `RECEIPT_NONE_STORED` | The result came from the registry, and no stored receipt covers the lenses asked for (the analysis predates receipts or was issued without one). |
| `RECEIPT_NOT_ISSUED_MULTI_IMAGE` | The call sent more than one image; receipts are issued for single-image calls only. |
| `RECEIPT_NOT_ISSUED_BESPOKE` | The call used a custom extraction schema; those calls get no receipt. |
| `RECEIPT_NOT_ISSUED_NO_ACCOUNT` | The key is not linked to an account, so there is no registry record for a receipt to name. |

Analyze responses carry these in `warnings`. Lookups and `getPhoto` carry no receipt warning: an empty list there means no stored receipt covers that photo.

A receipt is `{ payload, signature, timestamp }`. `signature` is a detached compact JWS (ES256) over the canonical JSON (RFC 8785) of `payload`. `timestamp` is an RFC 3161 token over the SHA-256 of the `signature` string, from the authority named in `timestamp.tsa`.

```typescript
import { PhototologyClient, verifyReceiptSignature } from '@phototology/sdk';

const photo = await client.getPhoto(sha256);   // GET /v2/photos/{sha256}; 404 PHOTO_NOT_IN_REGISTRY when this key never analyzed it
const receipt = photo.receipts[0];

// Offline: signature only, no network after you have the keys.
const jwks = await client.getJwks();           // GET /.well-known/phototology-keys.json; cache it
const check = await verifyReceiptSignature(receipt, jwks);
check.signature;  // 'valid' | 'invalid' | 'unknown_key'
check.timestamp;  // always 'unverified' offline (see below)
check.livemode;   // payload.livemode
check.keyId;      // payload.keyId

// Server-side: signature and timestamp. Free.
const result = await client.verifyReceipt(receipt);   // POST /v1/verify
result.valid;      // true when the signature is valid and the timestamp is valid, pending or unavailable
result.signature;  // 'valid' | 'invalid' | 'unknown_key'
result.timestamp;  // 'valid' | 'invalid' | 'pending' | 'unavailable' | 'untrusted_root'
result.timestampedAt; // the time inside the token when the timestamp is valid, else null
```

`verifyReceiptSignature` uses WebCrypto (`crypto.subtle`), so it runs in Node 20+, browsers and edge runtimes with no dependency. Keys are only ever added to the key set, so old receipts keep verifying.

**Sandbox keys (normative).** A key in the key set with `"phototology.sandbox": true` (or the key id `sandbox`) signs `pt_test_` receipts only. Its private key is public by design. Any verifier must treat a receipt as `invalid` when the matched key is a sandbox key and `payload.livemode` is not `false`. Both `verifyReceiptSignature` and `POST /v1/verify` apply this rule.

**Checking the timestamp yourself.** The offline check does not verify the timestamp token, because that needs the authority's certificate chain. To check it with OpenSSL, save the base64 `timestamp.token` as DER (`token.der`; it is a bare TimeStampToken, not a full TSA response, hence `-token_in`), put the authority's root certificate in `tsa-roots.pem` (for the default authority, the last certificate from `https://timestamp.sigstore.dev/api/v1/timestamp/certchain`), and run:

```bash
SIGNATURE='<receipt.signature>'
openssl ts -verify -data <(printf '%s' "$SIGNATURE") -token_in -in token.der -CAfile tsa-roots.pem
```

`credentials` on an analyze result, a lookup result or a photo record is a `CredentialsReport`: the photo's Content Credentials `status` (`none`, `invalid`, `valid`, `trusted` or `unread`), `aiGenerated`, `signer`, `captureDevice`, `signedAt`, `trustList`, `assertions` and a fixed `note`. `unread` means no read happened, and `none` means the photo carries no credentials, which is not evidence of fakery. A receipt's `payload.credentials` (`ReceiptCredentials`) records `status`, `aiGenerated`, `signer` and `trustList`; receipts issued before credentials were read carry `{ status: 'unread' }` only.

## Pricing

- **1 credit = $0.01 = one lens run on one photo.** Stack five lenses on a photo = 5 credits = $0.05.
- **1,000 free credits when you sign up.** Granted when you verify your email. One-time, not recurring.
- **Lookups, lens discovery, balance reads, and purchase links are always free.**
- **Cache hits cost zero.** Re-running the same lens on the same photo returns the cached output for free.
- **Bespoke schema extraction = 5 credits per image** (plus 1 per additional stacked lens).
- **Moderation is free and always-on.** It is safety infrastructure, never billed.

### Credit packs (all at $0.01/credit, no volume discount)

| Pack | Credits | Price |
|------|---------|-------|
| Starter | 1,000 | $10 |
| Pro | 10,000 | $100 |
| Business | 100,000 | $1,000 |

**First purchase doubles.** Your first pack ever credits 2x. A Starter $10 buys 2,000 credits the first time. No subscriptions; pay-as-you-go via packs only.

## Error Handling

All API errors extend `PhototologyError` with typed subclasses for ergonomic catch patterns:

```typescript
import {
  PhototologyError,
  AuthenticationError,
  ValidationError,
  RateLimitedError,
  ParseError,
  InternalError,
  ProviderError,
} from '@phototology/sdk';

try {
  await client.analyze({ imageUrl: '...' });
} catch (err) {
  if (err instanceof RateLimitedError) {
    // 429: retry after backoff
    console.log(`Rate limited. Retry after ${err.retryAfter}s`);
  } else if (err instanceof AuthenticationError) {
    // 401: invalid or expired API key
    console.log('Check your API key');
  } else if (err instanceof ValidationError) {
    // 400: bad input, invalid image, content filtered
    console.log(`Validation error: ${err.message}`);
  } else if (err instanceof ProviderError) {
    // 502: upstream AI provider unavailable (retryable)
    console.log(`Provider issue: ${err.message}`);
  } else if (err instanceof ParseError) {
    // 500: AI returned unparseable output (retryable)
    console.log(`Parse error: ${err.message}`);
  } else if (err instanceof InternalError) {
    // 500: server error (not retryable)
    console.log(`Internal error: ${err.message}`);
  } else if (err instanceof PhototologyError) {
    // Base class catch-all
    console.log(`${err.code}: ${err.message} (retryable: ${err.retryable})`);
  }
}
```

Every error includes: `code` (string), `status` (HTTP status), `retryable` (boolean), `requestId` (string).

## Configuration

```typescript
const client = new PhototologyClient({
  apiKey: 'pt_live_...',       // Required (or set PHOTOTOLOGY_API_KEY env var)
  baseUrl: 'https://...',      // Default: https://api.phototology.com
  maxRetries: 3,               // Default: 3 (retries on retryable errors)
  timeout: 30_000,             // Default: 30s per attempt
  maxElapsedMs: 90_000,        // Default: 90s overall budget (rate-limit wait, attempts and backoff); 0 to disable
  maxRateLimitWaitMs: 10_000,  // Default: 10s; the longest the client waits for a rate-limit reset
});
```

### Self-Hosted

Point the SDK at your own Phototology API instance:

```typescript
const client = new PhototologyClient({
  apiKey: 'pt_live_...',
  baseUrl: 'https://your-instance.example.com',
});
```

## TypeScript

All types are exported:

```typescript
import type {
  AnalyzeRequest,
  AnalyzeResponse,
  PhotoAnalyzeResponse,
  VehicleAnalyzeResponse,
  ModulesResponse,
  LookupRequest,
  LookupResponse,
  LookupResult,
  PhotoRecord,
  LensIndexEntry,
  UsageResponse,
  EnrichRequest,
  EnrichResponse,
  PhototologyClientConfig,
  EstimatedDate,
  YearRange,
  DateSource,
  InsuranceDescribeExtensions,
  RecommendedAction,
} from '@phototology/sdk';
```

The response is a discriminated union on `outputSchema`. Narrow it with a type guard:

```typescript
if (result.outputSchema === 'photo') {
  // result is PhotoAnalyzeResponse
}
```

### Reading the dating result (2.1.0+)

`output.estimatedDate` from the `dating` lens is typed by `EstimatedDate`. `PhotoOutput` stays an open record, so cast to read it:

```typescript
import type { EstimatedDate } from '@phototology/sdk';

const date = result.output.estimatedDate as EstimatedDate | undefined;
if (date?.yearRange) {
  // Quote the range, not a bare year, when confidence is low or medium.
  console.log(date.rangeLabel ?? `${date.yearRange.from}-${date.yearRange.to}`);
}
if (date?.dateSource === 'exif') {
  // The camera's capture date: date.capturedAt, and a one-year yearRange.
}
// date.notAfterYear is a cap from a scan or save date, never the date itself.
// Treat unknown dateSource values as 'visual'. Results analyzed before 2.1.0
// have no yearRange; `year` is kept for older clients.
```

For `moduleOptions.describe.domain: 'insurance'`, `output.describe.domainExtensions` is typed by `InsuranceDescribeExtensions` (`likelyCause`, `affectedComponents`, `recommendedActions: RecommendedAction[]`).

## Built-in Retry

The SDK automatically retries on retryable errors (429, 502, 500 with `PARSE_FAILED`) with exponential backoff. Rate limit headers (`x-ratelimit-remaining`, `x-ratelimit-reset`) are respected for pre-emptive backoff, and a 429's `Retry-After` is waited out, but never longer than `maxRateLimitWaitMs` (default 10 s) and always inside `maxElapsedMs`. A longer wait is not slept: the call throws `RateLimitedError` at once, without sending the request, with `retryAfterSeconds` set to the seconds until the limit resets.

## Lens reference

Each lens owns a set of top-level output fields. Pick lenses explicitly via `modules: [...]` to bill only for what you need. Import the `LensId` type for compile-time safety:

```ts
import type { LensId } from '@phototology/sdk';
const lenses: LensId[] = ['dating', 'people', 'atmosphere'];
```

<!-- LENSES:START -->

| Lens | Owned output fields |
|------|---------------------|
| `dating` | `estimatedDate`, `techAnchors`, `temporalMarkers`, `title`, `genre`, `caption`, `dateAnchors`, `season`, `holiday`, `event`, `visibleDates`, `reproduction` |
| `people` | `physicalObservations`, `collectionDynamics`, `peopleCount` |
| `location` | `location` |
| `atmosphere` | `atmosphere`, `emotions`, `warmCaption`, `semanticDescription` |
| `entities` | `entities` |
| `accessibility` | `accessibility` |
| `photo-quality` | `quality`, `visualFaults`, `rotation`, `documentClassification`, `scan` |
| `text-content` | `textContent` |
| `composition` | `composition` |
| `moderation` | `moderation` |
| `describe` | `describe` |
| `condition` | `condition` |
| `authenticity` | `authenticity` |
| `color-palette` | `colorPalette` |
| `automobile` | `automobile` |
| `vehicle-condition` | `overallCondition`, `componentGrades`, `observations`, `accidentIndicators`, `photoQuality`, `missingViews`, `vehicleContext`, `photos`, `sellerSummary` |

<!-- LENSES:END -->

The registry is the source of truth. Runtime callers can also hit `client.modules()` to enumerate lenses + curated stacks with descriptions.

## Links

- [API Documentation](https://api.phototology.com/v1/docs)
- [OpenAPI Spec](https://api.phototology.com/v1/openapi.json)
- [MCP Server](https://www.npmjs.com/package/@phototology/mcp): use Phototology from AI coding assistants
- [GitHub](https://github.com/phototology-ai/phototology/tree/main/packages/sdk)

## License

MIT
