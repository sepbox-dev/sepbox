export interface AnchorInfo {
  home_domain: string;
  network_passphrase: string;
  signing_public_key: string;
}

export interface SorobanVaultInfo {
  network: string;
  contract_id: string;
}

export interface AdminInfo {
  service: string;
  version: string;
  network_passphrase: string;
  supported_seps: string[];
  soroban_vault: SorobanVaultInfo;
  cors_origins: string[];
}

export interface OverviewCounts {
  sep12_customers: number;
  sep38_quotes: number;
  sep24_transactions: number;
  webhook_subscriptions: number;
  webhook_deliveries: number;
  buffered_requests: number;
}

export interface ChaosStats {
  total_inspected: number;
  injected_errors: number;
  injected_delays: number;
}

export interface ChaosSnapshot {
  enabled: boolean;
  target_prefix: string;
  latency_ms: number;
  error_rate: number;
  error_status: number;
  error_message: string;
  corrupt_json: boolean;
  stats: ChaosStats;
}

export interface ChaosConfigUpdate {
  enabled: boolean;
  target_prefix: string;
  latency_ms: number;
  error_rate: number;
  error_status: number;
  error_message: string;
  corrupt_json: boolean;
}

export interface AdminOverview {
  anchor: AnchorInfo;
  counts: OverviewCounts;
  chaos: ChaosSnapshot;
}

export interface LatencySummary {
  avg: number;
  p50: number;
  p95: number;
  max: number;
}

export interface IdempotencySummary {
  cached_keys: number;
  replayed_responses: number;
}

export interface ChaosSummary {
  enabled: boolean;
  target_prefix: string;
  injected_in_buffer: number;
  injected_errors: number;
  injected_delays: number;
}

export interface AdminSummary {
  total_requests: number;
  buffer_capacity: number;
  by_protocol: Record<string, number>;
  status_buckets: Record<string, number>;
  error_rate_pct: number;
  latency_ms: LatencySummary;
  idempotency: IdempotencySummary;
  chaos: ChaosSummary;
  replayed_requests: number;
}

export interface TrafficEvent {
  id: string;
  request_id?: string;
  timestamp: string;
  method: string;
  path: string;
  query: string;
  status_code: number;
  duration_ms: number;
  content_type?: string;
  chaos_injected: boolean;
  idempotency_key?: string | null;
  idempotency_replayed?: boolean;
  request_headers?: Record<string, string>;
  response_headers?: Record<string, string>;
  headers?: Record<string, string>;
  request_body?: string;
  response_body?: string;
}

export interface TrafficLogResponse {
  events: TrafficEvent[];
  count: number;
  total_buffered: number;
  capacity: number;
}

export interface TrafficReplayResponse {
  original_request_id: string;
  original_entry_id: string;
  replayed_request_id: string;
  replayed_entry_id: string | null;
  method: string;
  path: string;
  query: string;
  status_code: number;
  duration_ms: number;
  chaos_injected: boolean;
  is_json: boolean;
  headers: Record<string, string>;
  body: unknown;
}

export interface WebhookSubscription {
  id: string;
  url: string;
  events: string[];
  enabled: boolean;
  created_at: string;
  secret_preview?: string;
  secret?: string;
}

export interface WebhookDelivery {
  id: string;
  subscription_id: string;
  event_type: string;
  transaction_id: string;
  signature: string;
  status: "delivered" | "failed" | string;
  http_status: number | null;
  response_body: string | null;
  attempts: number;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface ProbeResult {
  url: string;
  method: string;
  status: number;
  statusText: string;
  durationMs: number;
  headers: Record<string, string>;
  body: string;
  isJson: boolean;
  timestamp: string;
  contentType?: string;
  chaosInjected?: boolean;
  error?: string;
}

export interface HealthResponse {
  status: string;
  database: string;
  home_domain: string;
  stellar_network: string;
  anchor_signing_public_key: string;
}

export type ComplianceStatus = "pass" | "warn" | "fail";

export interface ComplianceCheck {
  id: string;
  sep: string;
  title: string;
  status: ComplianceStatus;
  latency_ms: number;
  detail: string;
  spec_ref: string;
}

export interface ComplianceReport {
  overall_status: ComplianceStatus;
  score_pct: number;
  passed: number;
  warned: number;
  failed: number;
  total_checks: number;
  duration_ms: number;
  chaos_active: boolean;
  checked_at: string;
  checks: ComplianceCheck[];
}
