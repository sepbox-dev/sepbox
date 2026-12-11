import {
  AdminInfo,
  AdminOverview,
  AdminSummary,
  ChaosConfigUpdate,
  ChaosSnapshot,
  ComplianceCheck,
  ComplianceReport,
  ComplianceStatus,
  HealthResponse,
  ProbeResult,
  TrafficEvent,
  TrafficLogResponse,
  WebhookDelivery,
  WebhookSubscription,
} from "../types";

const SANDBOX_SIGNING_KEY =
  "GBDEVU63Y6NTHJQQZIKVTC23NWLQVP3WJ2RI2OTSJTNYOIGICST6DUXR";
const SANDBOX_CONTRACT_ID =
  "CDZ6RWOXAOBBUWHH2PPRJ3USN7TD4S2JEY7LUOZIZEV34MMAAOTRZWSK";
const SANDBOX_TX_ID = "8f3a9c12-4b7e-4e1a-9d2c-7a1c8e2b5f01";
const SANDBOX_QUOTE_ID = "q_91c4e8a2-3d7b-4f09-b612-8a4e91c0d234";
const SANDBOX_SUB_ID = "sub_01j9k4m2p8r7t3w5x9z1";

const INITIAL_TRAFFIC_EVENTS: TrafficEvent[] = [
  {
    id: "sbx-evt-11",
    request_id: "req_01jf9a8w2m0k3p7q",
    timestamp: "2026-12-02T16:59:56.412Z",
    method: "POST",
    path: "/sep24/transactions/withdraw/interactive",
    query: "",
    status_code: 503,
    duration_ms: 42.1,
    content_type: "application/json",
    chaos_injected: true,
    request_body: JSON.stringify({ asset_code: "USDC", amount: "50" }),
  },
  {
    id: "sbx-evt-10",
    request_id: "req_01jf9a8t9n4r2v8x",
    timestamp: "2026-12-02T16:59:51.184Z",
    method: "GET",
    path: "/sep24/transaction",
    query: `id=${SANDBOX_TX_ID}`,
    status_code: 200,
    duration_ms: 9.4,
    content_type: "application/json",
    chaos_injected: false,
  },
  {
    id: "sbx-evt-09",
    request_id: "req_01jf9a8q4h6y1b3d",
    timestamp: "2026-12-02T16:59:46.705Z",
    method: "POST",
    path: `/sep24/transactions/${SANDBOX_TX_ID}/advance`,
    query: "",
    status_code: 200,
    duration_ms: 19.2,
    content_type: "application/json",
    chaos_injected: false,
    request_body: JSON.stringify({ status: "completed" }),
  },
  {
    id: "sbx-evt-08",
    request_id: "req_01jf9a8m1c8z5f2k",
    timestamp: "2026-12-02T16:59:41.329Z",
    method: "POST",
    path: "/sep24/transactions/deposit/interactive",
    query: "",
    status_code: 200,
    duration_ms: 29.7,
    content_type: "application/json",
    chaos_injected: false,
    request_body: JSON.stringify({
      asset_code: "USDC",
      amount: "150000.00",
      quote_id: SANDBOX_QUOTE_ID,
    }),
  },
  {
    id: "sbx-evt-07",
    request_id: "req_01jf9a8h7v2w9n4p",
    timestamp: "2026-12-02T16:59:36.890Z",
    method: "POST",
    path: "/sep38/quote",
    query: "",
    status_code: 201,
    duration_ms: 21.4,
    content_type: "application/json",
    chaos_injected: false,
    request_body: JSON.stringify({
      context: "sep24",
      sell_asset: "iso4217:NGN",
      buy_asset:
        "stellar:USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      sell_amount: "150000",
    }),
  },
  {
    id: "sbx-evt-06",
    request_id: "req_01jf9a8d3s5t1j6m",
    timestamp: "2026-12-02T16:59:31.542Z",
    method: "GET",
    path: "/sep38/price",
    query:
      "sell_asset=iso4217:NGN&buy_asset=stellar:USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5&sell_amount=150000",
    status_code: 200,
    duration_ms: 12.6,
    content_type: "application/json",
    chaos_injected: false,
  },
  {
    id: "sbx-evt-05",
    request_id: "req_01jf9a898g7k2m4r",
    timestamp: "2026-12-02T16:59:26.218Z",
    method: "PUT",
    path: "/sep12/customer",
    query: "",
    status_code: 202,
    duration_ms: 24.1,
    content_type: "application/json",
    chaos_injected: false,
    request_body: JSON.stringify({
      first_name: "Ada",
      last_name: "Okafor",
      email_address: "ada@example.org",
    }),
  },
  {
    id: "sbx-evt-04",
    request_id: "req_01jf9a861e9p4q8s",
    timestamp: "2026-12-02T16:59:21.607Z",
    method: "GET",
    path: "/sep12/customer",
    query: "type=sep31-sender",
    status_code: 200,
    duration_ms: 18.3,
    content_type: "application/json",
    chaos_injected: false,
  },
  {
    id: "sbx-evt-03",
    request_id: "req_01jf9a825a3c6d9f",
    timestamp: "2026-12-02T16:59:16.119Z",
    method: "POST",
    path: "/auth",
    query: "",
    status_code: 200,
    duration_ms: 14.5,
    content_type: "application/json",
    chaos_injected: false,
    request_body: JSON.stringify({ transaction: "AAAAAgAAAABn..." }),
  },
  {
    id: "sbx-evt-02",
    request_id: "req_01jf9a7y2x8b1n5v",
    timestamp: "2026-12-02T16:59:11.403Z",
    method: "GET",
    path: "/auth",
    query:
      "account=GAI3GJ2Q3B35AOZJ36C4ANE3HSS4NK7WI6DNO4ZSHRAX6NG7BMX6VJER",
    status_code: 200,
    duration_ms: 11.8,
    content_type: "application/json",
    chaos_injected: false,
  },
  {
    id: "sbx-evt-01",
    request_id: "req_01jf9a7t0z4l7k2w",
    timestamp: "2026-12-02T16:59:05.051Z",
    method: "GET",
    path: "/.well-known/stellar.toml",
    query: "",
    status_code: 200,
    duration_ms: 4.2,
    content_type: "text/plain; charset=utf-8",
    chaos_injected: false,
  },
];

const INITIAL_SUBSCRIPTIONS: WebhookSubscription[] = [
  {
    id: SANDBOX_SUB_ID,
    url: "http://localhost:9000/webhooks/sepbox",
    events: ["sep24.transaction.updated"],
    enabled: true,
    created_at: "2026-12-02T16:57:00.000Z",
    secret_preview: "whsec_9a4f...",
  },
];

const INITIAL_DELIVERIES: WebhookDelivery[] = [
  {
    id: "del_01jf9a8q8m2p4r6t",
    subscription_id: SANDBOX_SUB_ID,
    event_type: "sep24.transaction.updated",
    transaction_id: SANDBOX_TX_ID,
    signature:
      "t=1733142895,v1=3c9e1a7f4b2d8051e6a3c9f2b4d7e1a8c5f0b3d6e9a2c4f7b1d8e3a5c6f9b0d2",
    status: "failed",
    http_status: 502,
    response_body: "Bad Gateway: upstream webhook receiver timeout",
    attempts: 2,
    payload: {
      event: "sep24.transaction.updated",
      transaction: {
        id: SANDBOX_TX_ID,
        kind: "deposit",
        status: "completed",
        amount_in: "150000.00",
        amount_in_asset: "iso4217:NGN",
        amount_out: "92.3076923",
        amount_out_asset:
          "stellar:USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
        quote_id: SANDBOX_QUOTE_ID,
        stellar_transaction_id:
          "a4e8c1f90d234e7b8a1209c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3",
      },
    },
    created_at: "2026-12-02T16:59:48.210Z",
  },
  {
    id: "del_01jf9a8m5k9n1q3w",
    subscription_id: SANDBOX_SUB_ID,
    event_type: "sep24.transaction.updated",
    transaction_id: SANDBOX_TX_ID,
    signature:
      "t=1733142840,v1=7f8c3d2a9e4b1065c8d2f4a19e7b3c5d8a0f2e4b6c8d1a3f5e7b9c0d2e4f6a8b",
    status: "delivered",
    http_status: 200,
    response_body: '{"received":true,"verified_hmac":true}',
    attempts: 1,
    payload: {
      event: "sep24.transaction.updated",
      transaction: {
        id: SANDBOX_TX_ID,
        kind: "deposit",
        status: "pending_user_transfer_start",
        amount_in: "150000.00",
        amount_in_asset: "iso4217:NGN",
        amount_out: "92.3076923",
        amount_out_asset:
          "stellar:USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
        quote_id: SANDBOX_QUOTE_ID,
      },
    },
    created_at: "2026-12-02T16:59:42.094Z",
  },
];

let sandboxEvents: TrafficEvent[] = INITIAL_TRAFFIC_EVENTS.map((e) => ({ ...e }));
let sandboxSubscriptions: WebhookSubscription[] = INITIAL_SUBSCRIPTIONS.map((s) => ({
  ...s,
  events: [...s.events],
}));
let sandboxDeliveries: WebhookDelivery[] = INITIAL_DELIVERIES.map((d) => ({
  ...d,
  payload: { ...d.payload },
}));

let sandboxChaos: ChaosSnapshot = {
  enabled: false,
  target_prefix: "/sep",
  latency_ms: 0,
  error_rate: 0.0,
  error_status: 503,
  error_message: "Injected SEPBox chaos fault",
  corrupt_json: false,
  stats: {
    total_inspected: 11,
    injected_errors: 1,
    injected_delays: 0,
  },
};

function randomHex(length: number): string {
  const chars = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < length; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function getSandboxAdminInfo(): AdminInfo {
  return {
    service: "sepbox-engine",
    version: "0.5.0",
    network_passphrase: "Test SDF Network ; September 2015",
    supported_seps: ["SEP-1", "SEP-10", "SEP-12", "SEP-24", "SEP-38"],
    soroban_vault: {
      network: "testnet",
      contract_id: SANDBOX_CONTRACT_ID,
    },
    cors_origins: [
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://localhost:3001",
      "https://demo-wallet.stellar.org",
    ],
  };
}

export function getSandboxHealth(): HealthResponse {
  return {
    status: "ok",
    database: "sandbox",
    home_domain: "localhost:8000",
    stellar_network: "Test SDF Network ; September 2015",
    anchor_signing_public_key: SANDBOX_SIGNING_KEY,
  };
}

export function getSandboxOverview(): AdminOverview {
  return {
    anchor: {
      home_domain: "localhost:8000",
      network_passphrase: "Test SDF Network ; September 2015",
      signing_public_key: SANDBOX_SIGNING_KEY,
    },
    counts: {
      sep12_customers: 2,
      sep38_quotes: 3,
      sep24_transactions: 2,
      webhook_subscriptions: sandboxSubscriptions.length,
      webhook_deliveries: sandboxDeliveries.length,
      buffered_requests: sandboxEvents.length,
    },
    chaos: {
      ...sandboxChaos,
      stats: { ...sandboxChaos.stats },
    },
  };
}

function classifyProtocol(path: string): string {
  const normalized = path.trim().toLowerCase();
  if (
    normalized === "/.well-known/stellar.toml" ||
    normalized.startsWith("/.well-known/")
  ) {
    return "sep1";
  }
  if (normalized === "/auth" || normalized.startsWith("/auth/")) {
    return "sep10";
  }
  if (normalized === "/sep12" || normalized.startsWith("/sep12/")) {
    return "sep12";
  }
  if (normalized === "/sep24" || normalized.startsWith("/sep24/")) {
    return "sep24";
  }
  if (normalized === "/sep38" || normalized.startsWith("/sep38/")) {
    return "sep38";
  }
  if (normalized === "/admin" || normalized.startsWith("/admin/")) {
    return "admin";
  }
  return "other";
}

function computePercentile(sortedValues: number[], percentile: number): number {
  if (sortedValues.length === 0) return 0;
  if (sortedValues.length === 1) {
    return Math.round(sortedValues[0] * 100) / 100;
  }
  const rank = (percentile / 100) * (sortedValues.length - 1);
  const lowerIdx = Math.floor(rank);
  const upperIdx = Math.min(lowerIdx + 1, sortedValues.length - 1);
  const fraction = rank - lowerIdx;
  const interpolated =
    sortedValues[lowerIdx] +
    fraction * (sortedValues[upperIdx] - sortedValues[lowerIdx]);
  return Math.round(interpolated * 100) / 100;
}

export function computeSummaryFromTraffic(
  events: TrafficEvent[],
  chaos?: ChaosSnapshot | null,
  replayedRequests = 0,
  bufferCapacity = 200
): AdminSummary {
  const byProtocol: Record<string, number> = {
    sep1: 0,
    sep10: 0,
    sep12: 0,
    sep24: 0,
    sep38: 0,
    admin: 0,
    other: 0,
  };
  const statusBuckets: Record<string, number> = {
    "2xx": 0,
    "4xx": 0,
    "5xx": 0,
  };
  const latencies: number[] = [];
  const cachedKeySet = new Set<string>();
  let idempotencyReplayed = 0;
  let chaosInjectedInBuffer = 0;

  for (const item of events) {
    const proto = classifyProtocol(item.path);
    byProtocol[proto] = (byProtocol[proto] ?? 0) + 1;

    if (item.status_code >= 200 && item.status_code < 300) {
      statusBuckets["2xx"] += 1;
    } else if (item.status_code >= 400 && item.status_code < 500) {
      statusBuckets["4xx"] += 1;
    } else if (item.status_code >= 500 && item.status_code < 600) {
      statusBuckets["5xx"] += 1;
    }

    if (Number.isFinite(item.duration_ms)) {
      latencies.push(item.duration_ms);
    }

    if (item.idempotency_key && item.status_code < 500) {
      cachedKeySet.add(`${item.method.toUpperCase()}:${item.path}:${item.idempotency_key}`);
    }
    if (item.idempotency_replayed) {
      idempotencyReplayed += 1;
    }
    if (item.chaos_injected) {
      chaosInjectedInBuffer += 1;
    }
  }

  const totalRequests = events.length;
  const errorCount = statusBuckets["4xx"] + statusBuckets["5xx"];
  const errorRatePct =
    totalRequests > 0
      ? Math.round((errorCount / totalRequests) * 10000) / 100
      : 0;

  const sortedLatencies = [...latencies].sort((a, b) => a - b);
  const latencySummary =
    sortedLatencies.length === 0
      ? { avg: 0, p50: 0, p95: 0, max: 0 }
      : {
          avg:
            Math.round(
              (sortedLatencies.reduce((acc, v) => acc + v, 0) /
                sortedLatencies.length) *
                100
            ) / 100,
          p50: computePercentile(sortedLatencies, 50),
          p95: computePercentile(sortedLatencies, 95),
          max: Math.round(sortedLatencies[sortedLatencies.length - 1] * 100) / 100,
        };

  const chaosState = chaos ?? sandboxChaos;

  return {
    total_requests: totalRequests,
    buffer_capacity: bufferCapacity,
    by_protocol: byProtocol,
    status_buckets: statusBuckets,
    error_rate_pct: errorRatePct,
    latency_ms: latencySummary,
    idempotency: {
      cached_keys: cachedKeySet.size,
      replayed_responses: idempotencyReplayed,
    },
    chaos: {
      enabled: Boolean(chaosState.enabled),
      target_prefix: chaosState.target_prefix,
      injected_in_buffer: chaosInjectedInBuffer,
      injected_errors: chaosState.stats.injected_errors,
      injected_delays: chaosState.stats.injected_delays,
    },
    replayed_requests: replayedRequests,
  };
}

export function getSandboxSummary(events?: TrafficEvent[]): AdminSummary {
  return computeSummaryFromTraffic(events ?? sandboxEvents, sandboxChaos);
}

export function getSandboxChaos(): ChaosSnapshot {
  return {
    ...sandboxChaos,
    stats: { ...sandboxChaos.stats },
  };
}

export function updateSandboxChaos(config: ChaosConfigUpdate): ChaosSnapshot {
  sandboxChaos = {
    ...config,
    stats: { ...sandboxChaos.stats },
  };
  return getSandboxChaos();
}

export function resetSandboxChaos(): ChaosSnapshot {
  sandboxChaos = {
    enabled: false,
    target_prefix: "/sep",
    latency_ms: 0,
    error_rate: 0.0,
    error_status: 503,
    error_message: "Injected SEPBox chaos fault",
    corrupt_json: false,
    stats: { ...sandboxChaos.stats },
  };
  return getSandboxChaos();
}

export function getSandboxTraffic(
  prefix?: string,
  limit = 50
): TrafficLogResponse {
  const cleanPrefix = prefix?.trim() || "";
  const filtered = cleanPrefix
    ? sandboxEvents.filter((evt) => evt.path.startsWith(cleanPrefix))
    : sandboxEvents;
  const sliced = filtered.slice(0, limit);
  return {
    events: sliced,
    count: sliced.length,
    total_buffered: filtered.length,
    capacity: 200,
  };
}

export function clearSandboxTraffic(): { status: string; count: number } {
  sandboxEvents = [];
  return { status: "cleared", count: 0 };
}

export function getSandboxWebhooks(): { subscriptions: WebhookSubscription[] } {
  return {
    subscriptions: sandboxSubscriptions.map((s) => ({
      ...s,
      events: [...s.events],
    })),
  };
}

export function createSandboxWebhook(data: {
  url: string;
  secret?: string;
  events?: string[];
  enabled?: boolean;
}): WebhookSubscription {
  const secret = data.secret?.trim() || `whsec_${randomHex(24)}`;
  const sub: WebhookSubscription = {
    id: `sub_${randomHex(16)}`,
    url: data.url,
    events:
      data.events && data.events.length > 0
        ? [...data.events]
        : ["sep24.transaction.updated"],
    enabled: data.enabled ?? true,
    created_at: new Date().toISOString(),
    secret_preview: `${secret.slice(0, 10)}...`,
    secret,
  };
  sandboxSubscriptions = [sub, ...sandboxSubscriptions];
  return sub;
}

export function deleteSandboxWebhook(id: string): { status: string; id: string } {
  sandboxSubscriptions = sandboxSubscriptions.filter((s) => s.id !== id);
  return { status: "deleted", id };
}

export function getSandboxDeliveries(
  limit = 50,
  transactionId?: string
): { deliveries: WebhookDelivery[] } {
  const txFilter = transactionId?.trim();
  const filtered = txFilter
    ? sandboxDeliveries.filter((d) => d.transaction_id === txFilter)
    : sandboxDeliveries;
  return {
    deliveries: filtered.slice(0, limit),
  };
}

export function replaySandboxDelivery(id: string): WebhookDelivery {
  const target = sandboxDeliveries.find((d) => d.id === id);
  if (!target) {
    throw new Error(`Delivery ${id} not found`);
  }
  const updated: WebhookDelivery = {
    ...target,
    status: "delivered",
    http_status: 200,
    attempts: target.attempts + 1,
    signature: `t=${Math.floor(Date.now() / 1000)},v1=${randomHex(64)}`,
    response_body: '{"replayed":true,"verified_hmac":true}',
    created_at: new Date().toISOString(),
  };
  sandboxDeliveries = sandboxDeliveries.map((d) => (d.id === id ? updated : d));
  return updated;
}

function buildSandboxPayload(path: string): {
  status: number;
  statusText: string;
  contentType: string;
  body: string;
  isJson: boolean;
} {
  if (path === "/.well-known/stellar.toml") {
    return {
      status: 200,
      statusText: "OK",
      contentType: "text/plain; charset=utf-8",
      isJson: false,
      body: [
        'NETWORK_PASSPHRASE="Test SDF Network ; September 2015"',
        `SIGNING_KEY="${SANDBOX_SIGNING_KEY}"`,
        'WEB_AUTH_ENDPOINT="http://localhost:8000/auth"',
        'TRANSFER_SERVER_SEP0024="http://localhost:8000/sep24"',
        'KYC_SERVER="http://localhost:8000/sep12"',
        'ANCHOR_QUOTE_SERVER="http://localhost:8000/sep38"',
        "",
        "[[CURRENCIES]]",
        'code="USDC"',
        'issuer="GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"',
        'status="test"',
        "",
        "[[CURRENCIES]]",
        'code="XLM"',
        'status="test"',
      ].join("\n"),
    };
  }

  let jsonPayload: unknown;
  if (path === "/health") {
    jsonPayload = getSandboxHealth();
  } else if (path === "/sep24/info") {
    jsonPayload = {
      deposit: {
        USDC: {
          enabled: true,
          min_amount: 10,
          max_amount: 10000,
          fee_fixed: 1.0,
          fee_percent: 0.5,
        },
        XLM: { enabled: true, min_amount: 20, max_amount: 50000 },
      },
      withdraw: {
        USDC: { enabled: true, min_amount: 10, max_amount: 10000 },
      },
      fee: { enabled: false },
      features: { account_creation: true, claimable_balances: false },
    };
  } else if (path === "/sep38/info") {
    jsonPayload = {
      assets: [
        {
          asset: "stellar:USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
          sell_delivery_methods: [{ name: "ACH", description: "Bank transfer" }],
        },
        {
          asset: "iso4217:NGN",
          country_codes: ["NGA"],
          buy_delivery_methods: [{ name: "NIP", description: "Instant transfer" }],
        },
      ],
    };
  } else if (path === "/sep38/price") {
    jsonPayload = {
      total_price: "1625.0000000",
      price: "1616.9154229",
      sell_amount: "150000.0000000",
      buy_amount: "92.3076923",
      fee: { total: "750.0000000", asset: "iso4217:NGN" },
    };
  } else if (path === "/auth") {
    jsonPayload = {
      transaction: "AAAAAgAAAABn...",
      network_passphrase: "Test SDF Network ; September 2015",
    };
  } else if (path === "/sep12/customer") {
    jsonPayload = {
      id: "cust_01jf9a861e9p4q8s",
      status: "ACCEPTED",
      fields: {
        first_name: { type: "string", description: "Given name" },
        last_name: { type: "string", description: "Family name" },
        email_address: { type: "string", description: "Email address" },
      },
    };
  } else if (path === "/sep24/transaction") {
    jsonPayload = {
      transaction: {
        id: SANDBOX_TX_ID,
        kind: "deposit",
        status: "completed",
        amount_in: "150000.00",
        amount_out: "92.3076923",
        amount_fee: "0.4615385",
        quote_id: SANDBOX_QUOTE_ID,
      },
    };
  } else {
    jsonPayload = {
      ok: true,
      sandbox: true,
      endpoint: path,
      note: "Simulated SEPBox Browser Sandbox response",
    };
  }

  return {
    status: 200,
    statusText: "OK",
    contentType: "application/json",
    isJson: true,
    body: JSON.stringify(jsonPayload, null, 2),
  };
}

export async function simulateSandboxProbe(
  rawPath: string,
  baseUrl: string
): Promise<ProbeResult> {
  const path = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
  const targetUrl = `${baseUrl}${path}`;
  const start = performance.now();
  const requestId = `req_${randomHex(16)}`;

  let chaosDelay = 0;
  let chaosTriggeredError = false;
  let chaosCorruptJson = false;

  const chaosMatches =
    sandboxChaos.enabled &&
    path.startsWith(sandboxChaos.target_prefix) &&
    !path.startsWith("/admin/") &&
    path !== "/health";

  if (chaosMatches) {
    sandboxChaos.stats.total_inspected += 1;
    if (sandboxChaos.latency_ms > 0) {
      chaosDelay = sandboxChaos.latency_ms;
      sandboxChaos.stats.injected_delays += 1;
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(chaosDelay, 1500))
      );
    }
    if (
      sandboxChaos.error_rate > 0 &&
      Math.random() < sandboxChaos.error_rate
    ) {
      chaosTriggeredError = true;
      sandboxChaos.stats.injected_errors += 1;
    } else if (sandboxChaos.corrupt_json) {
      chaosCorruptJson = true;
    }
  }

  const timestamp = new Date().toISOString();
  const baseLatency = 4 + Math.round(Math.random() * 14 * 10) / 10;
  const durationMs =
    chaosDelay > 0
      ? Math.round((chaosDelay + baseLatency) * 10) / 10
      : Math.max(
          baseLatency,
          Math.round((performance.now() - start) * 100) / 100
        );

  let status = 200;
  let statusText = "OK";
  let contentType = "application/json";
  let body = "";
  let isJson = true;
  const chaosInjected = chaosTriggeredError || chaosCorruptJson || chaosDelay > 0;

  if (chaosTriggeredError) {
    status = sandboxChaos.error_status;
    statusText = status === 503 ? "Service Unavailable" : "Injected Chaos Error";
    body = JSON.stringify(
      {
        error: sandboxChaos.error_message || "Injected SEPBox chaos fault",
        chaos_injected: true,
        status_code: status,
      },
      null,
      2
    );
  } else if (chaosCorruptJson) {
    status = 200;
    statusText = "OK";
    body = '{"error":"truncated_by_sepbox_chaos","partial_payload":{"quote_id":"q_';
    isJson = false;
  } else {
    const built = buildSandboxPayload(path);
    status = built.status;
    statusText = built.statusText;
    contentType = built.contentType;
    body = built.body;
    isJson = built.isJson;
  }

  const headers: Record<string, string> = {
    "content-type": contentType,
    "x-request-id": requestId,
    "x-sepbox-mode": "browser-sandbox",
  };
  if (chaosInjected) {
    headers["x-sepbox-chaos-injected"] = "true";
  }

  const newEvent: TrafficEvent = {
    id: `sbx-${Date.now()}-${randomHex(4)}`,
    request_id: requestId,
    timestamp,
    method: "GET",
    path,
    query: "",
    status_code: status,
    duration_ms: durationMs,
    content_type: contentType,
    chaos_injected: chaosInjected,
  };
  sandboxEvents = [newEvent, ...sandboxEvents].slice(0, 200);

  return {
    url: targetUrl,
    method: "GET",
    status,
    statusText,
    durationMs,
    headers,
    body,
    isJson,
    timestamp,
    contentType,
    chaosInjected,
  };
}

const SANDBOX_SEP10_JWT =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzZXBib3giLCJzdWIiOiJHQUkzR0oyUTNCMzVBT1pKMzZDNEFORTNKU1M0Tks3V0k2RE5PNFpTSFJZWDZORzdCTVg2VkpFUiIsImlhdCI6MTczMzE0MjgwMCwiZXhwIjoxNzMzMjI5MjAwfQ.sepbox-sandbox-sig";

export function getSandboxProbeForEvent(
  event: TrafficEvent,
  baseUrl: string
): ProbeResult {
  const queryStr = event.query ? `?${event.query}` : "";
  const targetUrl = `${baseUrl}${event.path}${queryStr}`;
  const requestId = event.request_id || `req_${randomHex(16)}`;
  const contentType = event.content_type || "application/json";

  let statusText = "OK";
  if (event.status_code === 201) statusText = "Created";
  else if (event.status_code === 202) statusText = "Accepted";
  else if (event.status_code === 503) statusText = "Service Unavailable";
  else if (event.status_code >= 400) statusText = "Error";

  let body = "";
  let isJson = true;

  if (event.chaos_injected || event.status_code === 503) {
    body = JSON.stringify(
      {
        error: "SEP-24 Service Outage: Injected Chaos Fault",
        chaos_injected: true,
        status_code: event.status_code,
        request_id: requestId,
      },
      null,
      2
    );
  } else if (event.path === "/.well-known/stellar.toml") {
    const built = buildSandboxPayload(event.path);
    body = built.body;
    isJson = false;
  } else if (event.path === "/auth" && event.method === "POST") {
    body = JSON.stringify(
      {
        token: SANDBOX_SEP10_JWT,
      },
      null,
      2
    );
  } else if (event.path === "/sep12/customer" && event.method === "PUT") {
    body = JSON.stringify(
      {
        id: "cust_01jf9a861e9p4q8s",
        status: "ACCEPTED",
      },
      null,
      2
    );
  } else if (event.path === "/sep38/quote" && event.method === "POST") {
    body = JSON.stringify(
      {
        id: SANDBOX_QUOTE_ID,
        expires_at: new Date(Date.now() + 300_000).toISOString(),
        total_price: "1625.0000000",
        price: "1616.9154229",
        sell_asset: "iso4217:NGN",
        sell_amount: "150000.0000000",
        buy_asset:
          "stellar:USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
        buy_amount: "92.3076923",
        fee: {
          total: "750.0000000",
          asset: "iso4217:NGN",
        },
      },
      null,
      2
    );
  } else if (event.path === "/sep24/transactions/deposit/interactive") {
    body = JSON.stringify(
      {
        type: "interactive_customer_info_needed",
        url: `http://localhost:8000/sep24/interactive?transaction_id=${SANDBOX_TX_ID}`,
        id: SANDBOX_TX_ID,
      },
      null,
      2
    );
  } else if (event.path.endsWith("/advance")) {
    body = JSON.stringify(
      {
        id: SANDBOX_TX_ID,
        status: "completed",
        previous_status: "pending_user_transfer_start",
        webhook_dispatched: true,
      },
      null,
      2
    );
  } else {
    const built = buildSandboxPayload(event.path);
    body = built.body;
    isJson = built.isJson;
  }

  const headers: Record<string, string> = {
    "content-type": contentType,
    "x-request-id": requestId,
    "x-sepbox-mode": "preview-sample",
    "cache-control": "no-store",
  };
  if (
    event.path.startsWith("/sep12") ||
    event.path.startsWith("/sep24") ||
    event.path.startsWith("/sep38")
  ) {
    headers.authorization = `Bearer ${SANDBOX_SEP10_JWT}`;
  }
  if (event.chaos_injected) {
    headers["x-sepbox-chaos-injected"] = "true";
  }

  return {
    url: targetUrl,
    method: event.method,
    status: event.status_code,
    statusText,
    durationMs: event.duration_ms,
    headers,
    body,
    isJson,
    timestamp: event.timestamp,
    contentType,
    chaosInjected: event.chaos_injected,
  };
}

function roundMs(value: number): number {
  return Math.round(value * 100) / 100;
}

function jitterLatency(baseMs: number, chaosDelayMs = 0): number {
  const jitter = (Math.random() - 0.5) * 0.8;
  return roundMs(Math.max(0.2, baseMs + jitter + chaosDelayMs));
}

interface SandboxProbeSpec {
  id: string;
  sep: string;
  title: string;
  specRef: string;
  probePaths: string[];
  baseLatencyMs: number;
  passDetail: string;
  formatHttpFail: (status: number) => string;
  formatCorruptFail: () => string;
  expectsJson: boolean;
}

const SANDBOX_COMPLIANCE_PROBES: SandboxProbeSpec[] = [
  {
    id: "sep1_stellar_toml",
    sep: "SEP-1",
    title: "SEP-1 stellar.toml Discovery",
    specRef: "SEP-0001",
    probePaths: ["/.well-known/stellar.toml"],
    baseLatencyMs: 2.3,
    passDetail:
      "Valid TOML with Ed25519 SIGNING_KEY, all 6 core keys, and 2 currencies",
    formatHttpFail: (status) => `Expected HTTP 200, received ${status}`,
    formatCorruptFail: () =>
      "Invalid TOML syntax: Unexpected character in stellar.toml response",
    expectsJson: false,
  },
  {
    id: "sep10_challenge_issuance",
    sep: "SEP-10",
    title: "SEP-10 Challenge Transaction Issuance",
    specRef: "SEP-0010",
    probePaths: ["/auth"],
    baseLatencyMs: 4.9,
    passDetail:
      "Issued valid sequence-0 SEP-10 challenge XDR with network_passphrase",
    formatHttpFail: (status) =>
      `Expected HTTP 200 from GET /auth, received ${status}`,
    formatCorruptFail: () =>
      "Response is not valid JSON: Expecting value: line 1 column 1 (char 0)",
    expectsJson: true,
  },
  {
    id: "sep10_invalid_account_rejection",
    sep: "SEP-10",
    title: "SEP-10 Malformed Account Rejection",
    specRef: "SEP-0010",
    probePaths: ["/auth"],
    baseLatencyMs: 3.1,
    passDetail:
      "Malformed account ID rejected with HTTP 400 and JSON error payload",
    formatHttpFail: (status) =>
      `Expected HTTP 400 for malformed account, received ${status}`,
    formatCorruptFail: () =>
      "Expected JSON error body on HTTP 400: Expecting value: line 1 column 1",
    expectsJson: true,
  },
  {
    id: "sep10_protected_writes",
    sep: "SEP-10",
    title: "Protected SEP-24/SEP-38 Auth Enforcement",
    specRef: "SEP-0010",
    probePaths: ["/sep24/transactions/deposit/interactive", "/sep38/quote"],
    baseLatencyMs: 6.4,
    passDetail:
      "Unauthenticated writes rejected (SEP-24 HTTP 401, SEP-38 HTTP 401)",
    formatHttpFail: (status) =>
      `Expected 401/403 without JWT; got SEP-24=${status}, SEP-38=${status}`,
    formatCorruptFail: () =>
      "Protected endpoint returned corrupted payload under active chaos",
    expectsJson: true,
  },
  {
    id: "sep24_info_capabilities",
    sep: "SEP-24",
    title: "SEP-24 Transfer Server /info",
    specRef: "SEP-0024",
    probePaths: ["/sep24/info"],
    baseLatencyMs: 2.8,
    passDetail:
      "2 deposit and 1 withdraw assets enabled with valid min/max bounds",
    formatHttpFail: (status) =>
      `Expected HTTP 200 from GET /sep24/info, received ${status}`,
    formatCorruptFail: () =>
      "Response is not valid JSON: Expecting value: line 1 column 1 (char 0)",
    expectsJson: true,
  },
  {
    id: "sep38_info_assets",
    sep: "SEP-38",
    title: "SEP-38 Quote Server /info Assets",
    specRef: "SEP-0038",
    probePaths: ["/sep38/info"],
    baseLatencyMs: 2.6,
    passDetail: "Declared 2 valid stellar:/iso4217: quote assets",
    formatHttpFail: (status) =>
      `Expected HTTP 200 from GET /sep38/info, received ${status}`,
    formatCorruptFail: () =>
      "Response is not valid JSON: Expecting value: line 1 column 1 (char 0)",
    expectsJson: true,
  },
  {
    id: "sep38_prices_quotes",
    sep: "SEP-38",
    title: "SEP-38 Indicative Pricing /prices",
    specRef: "SEP-0038",
    probePaths: ["/sep38/prices", "/sep38/prices"],
    baseLatencyMs: 5.5,
    passDetail:
      "Verified positive prices across 2 buy and 2 sell quote pairs consistent with /sep38/info",
    formatHttpFail: (status) =>
      `Expected HTTP 200 on sell/buy /sep38/prices; received sell=${status}, buy=${status}`,
    formatCorruptFail: () =>
      "Malformed JSON in /sep38/prices response: Expecting value: line 1 column 1",
    expectsJson: true,
  },
];

export function getSandboxComplianceReport(
  chaosOverride?: ChaosSnapshot | null
): ComplianceReport {
  const chaosState = chaosOverride ?? sandboxChaos;
  const chaosEnabled = Boolean(chaosState.enabled);
  const checks: ComplianceCheck[] = [];
  let affectedProbes = 0;

  for (const spec of SANDBOX_COMPLIANCE_PROBES) {
    const matchedPaths = chaosEnabled
      ? spec.probePaths.filter(
          (p) =>
            p.startsWith(chaosState.target_prefix) &&
            !p.startsWith("/admin/") &&
            p !== "/health"
        )
      : [];
    const probeAffected = matchedPaths.length > 0;
    if (probeAffected) {
      affectedProbes += 1;
    }

    const addedDelayMs = probeAffected
      ? chaosState.latency_ms * matchedPaths.length
      : 0;
    const latencyMs = jitterLatency(spec.baseLatencyMs, addedDelayMs);

    let status: ComplianceStatus = "pass";
    let detail = spec.passDetail;

    if (probeAffected) {
      const triggeredError =
        chaosState.error_rate > 0 &&
        (chaosState.error_rate >= 1 || Math.random() < chaosState.error_rate);
      if (triggeredError) {
        status = "fail";
        detail = spec.formatHttpFail(chaosState.error_status);
      } else if (chaosState.corrupt_json && spec.expectsJson) {
        status = "fail";
        detail = spec.formatCorruptFail();
      }
    }

    checks.push({
      id: spec.id,
      sep: spec.sep,
      title: spec.title,
      status,
      latency_ms: latencyMs,
      detail,
      spec_ref: spec.specRef,
    });
  }

  checks.push({
    id: "ops_idempotency_readiness",
    sep: "OPS",
    title: "Idempotency-Key Protection Readiness",
    status: "pass",
    latency_ms: jitterLatency(0.35),
    detail:
      "Idempotency-Key deduplication active on SEP-24/SEP-38 writes (1/1000 cached keys, TTL 86400s)",
    spec_ref: "SEPBox-Ops",
  });

  checks.push({
    id: "ops_chaos_state",
    sep: "OPS",
    title: "Chaos Fault Injection State",
    status: chaosEnabled ? "warn" : "pass",
    latency_ms: jitterLatency(0.25),
    detail: chaosEnabled
      ? `Chaos active on '${chaosState.target_prefix}' (error_rate=${chaosState.error_rate}, status=${chaosState.error_status}, latency_ms=${chaosState.latency_ms}, corrupt_json=${chaosState.corrupt_json}; ${affectedProbes} compliance probe(s) affected)`
      : "Chaos fault injector disabled; all probes ran against clean anchor behavior",
    spec_ref: "SEPBox-Ops",
  });

  const passed = checks.filter((c) => c.status === "pass").length;
  const warned = checks.filter((c) => c.status === "warn").length;
  const failed = checks.filter((c) => c.status === "fail").length;
  const totalChecks = checks.length;

  let overallStatus: ComplianceStatus = "pass";
  if (failed > 0) {
    overallStatus = "fail";
  } else if (warned > 0) {
    overallStatus = "warn";
  }

  const scorePct =
    totalChecks > 0
      ? Math.round(((passed + 0.5 * warned) / totalChecks) * 10000) / 100
      : 0;

  const durationMs = roundMs(
    checks.reduce((sum, item) => sum + item.latency_ms, 0) + 1.8
  );

  return {
    overall_status: overallStatus,
    score_pct: scorePct,
    passed,
    warned,
    failed,
    total_checks: totalChecks,
    duration_ms: durationMs,
    chaos_active: chaosEnabled,
    checked_at: new Date().toISOString(),
    checks,
  };
}
