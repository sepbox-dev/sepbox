"use client";

import * as Tooltip from "@radix-ui/react-tooltip";
import {
  Activity,
  AlertCircle,
  Gauge,
  KeyRound,
  RotateCw,
} from "lucide-react";
import { AdminSummary } from "../types";
import { cn } from "../lib/cn";

interface TelemetryStripProps {
  summary: AdminSummary | null;
  isPreviewMode?: boolean;
}

const PROTOCOL_ORDER: { key: string; label: string }[] = [
  { key: "sep1", label: "SEP-1" },
  { key: "sep10", label: "SEP-10" },
  { key: "sep12", label: "SEP-12" },
  { key: "sep24", label: "SEP-24" },
  { key: "sep38", label: "SEP-38" },
  { key: "admin", label: "Admin" },
  { key: "other", label: "Other" },
];

function formatMs(value: number): string {
  if (!Number.isFinite(value) || value <= 0) {
    return "0.0";
  }
  return value >= 100 ? String(Math.round(value)) : value.toFixed(1);
}

export default function TelemetryStrip({
  summary,
  isPreviewMode = false,
}: TelemetryStripProps) {
  const totalRequests = summary?.total_requests ?? 0;
  const bufferCapacity = summary?.buffer_capacity ?? 200;
  const byProtocol = summary?.by_protocol ?? {};
  const statusBuckets = summary?.status_buckets ?? {};
  const count2xx = statusBuckets["2xx"] ?? 0;
  const count4xx = statusBuckets["4xx"] ?? 0;
  const count5xx = statusBuckets["5xx"] ?? 0;
  const errorRatePct = summary?.error_rate_pct ?? 0;
  const latency = summary?.latency_ms ?? {
    avg: 0,
    p50: 0,
    p95: 0,
    max: 0,
  };
  const idempotency = summary?.idempotency ?? {
    cached_keys: 0,
    replayed_responses: 0,
  };
  const replayedRequests = summary?.replayed_requests ?? 0;
  const chaosErrors = summary?.chaos?.injected_errors ?? 0;

  const activeProtocols = PROTOCOL_ORDER.filter(
    (proto) => (byProtocol[proto.key] ?? 0) > 0
  );

  const errorRateColor =
    totalRequests === 0
      ? "text-text-muted"
      : count5xx > 0 || errorRatePct >= 10
      ? "text-status-5xx"
      : errorRatePct > 0
      ? "text-status-4xx"
      : "text-status-2xx";

  return (
    <Tooltip.Provider delayDuration={200}>
      <section
        aria-label="Sandbox telemetry summary"
        className="flex shrink-0 items-center justify-between gap-3 overflow-x-auto border-b border-border-subtle bg-[#0B0B0E] px-3 py-1.5 font-sans text-[11px]"
      >
        <div className="flex min-w-max items-center divide-x divide-border-subtle">
          {/* 1. Requests + SEP protocol pills */}
          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <div className="flex items-center gap-2 pr-3 cursor-default">
                <Activity
                  className="h-3 w-3 shrink-0 text-text-muted"
                  strokeWidth={1.75}
                />
                <span className="text-[10px] font-medium uppercase tracking-wider text-text-muted">
                  Requests
                </span>
                <span className="mono-data font-semibold text-text-primary">
                  {totalRequests}
                </span>
                {activeProtocols.length > 0 && (
                  <div className="hidden xl:flex items-center gap-1">
                    {activeProtocols.slice(0, 4).map((proto) => (
                      <span
                        key={proto.key}
                        className="mono-data inline-flex items-center gap-1 rounded-[3px] border border-border-subtle bg-canvas px-1.5 py-0.5 text-[10px] text-text-secondary"
                      >
                        <span className="text-text-muted">{proto.label}</span>
                        <span className="font-medium text-text-primary">
                          {byProtocol[proto.key] ?? 0}
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content
                side="bottom"
                align="start"
                sideOffset={6}
                className="z-[60] w-56 rounded-[4px] border border-border-strong bg-panel p-2.5 text-[11px] text-text-secondary"
              >
                <div className="mb-1.5 flex items-center justify-between border-b border-border-subtle pb-1">
                  <span className="font-sans text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                    Protocol Breakdown
                  </span>
                  <span className="mono-data text-[10px] text-text-muted">
                    {totalRequests}/{bufferCapacity}
                  </span>
                </div>
                <div className="space-y-1 font-mono text-[11px] tabular-nums">
                  {PROTOCOL_ORDER.map((proto) => (
                    <div
                      key={proto.key}
                      className="flex items-center justify-between"
                    >
                      <span className="text-text-secondary">{proto.label}</span>
                      <span className="font-medium text-text-primary">
                        {byProtocol[proto.key] ?? 0}
                      </span>
                    </div>
                  ))}
                </div>
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>

          {/* 2. Error Rate % */}
          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <div className="flex items-center gap-1.5 px-3 cursor-default">
                <AlertCircle
                  className={cn(
                    "h-3 w-3 shrink-0",
                    totalRequests > 0 && errorRatePct > 0
                      ? errorRateColor
                      : "text-text-muted"
                  )}
                  strokeWidth={1.75}
                />
                <span className="text-[10px] font-medium uppercase tracking-wider text-text-muted">
                  Errors
                </span>
                <span className={cn("mono-data font-semibold", errorRateColor)}>
                  {errorRatePct.toFixed(1)}%
                </span>
              </div>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content
                side="bottom"
                sideOffset={6}
                className="z-[60] w-48 rounded-[4px] border border-border-strong bg-panel p-2.5 text-[11px] text-text-secondary"
              >
                <p className="mb-1.5 border-b border-border-subtle pb-1 font-sans text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                  Status Buckets
                </p>
                <div className="space-y-1 font-mono text-[11px] tabular-nums">
                  <div className="flex items-center justify-between">
                    <span className="text-status-2xx">2xx</span>
                    <span className="text-text-primary">{count2xx}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-status-4xx">4xx</span>
                    <span className="text-text-primary">{count4xx}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-status-5xx">5xx</span>
                    <span className="text-text-primary">{count5xx}</span>
                  </div>
                  {chaosErrors > 0 && (
                    <div className="flex items-center justify-between border-t border-border-subtle pt-1">
                      <span className="text-chaos-armed">Chaos 5xx</span>
                      <span className="text-chaos-armed">{chaosErrors}</span>
                    </div>
                  )}
                </div>
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>

          {/* 3. Latency (p50 / p95 ms) */}
          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <div className="flex items-center gap-1.5 px-3 cursor-default">
                <Gauge
                  className="h-3 w-3 shrink-0 text-text-muted"
                  strokeWidth={1.75}
                />
                <span className="text-[10px] font-medium uppercase tracking-wider text-text-muted">
                  Latency
                </span>
                <span className="mono-data font-medium text-text-primary">
                  {formatMs(latency.p50)}
                  <span className="mx-1 text-text-muted">/</span>
                  {formatMs(latency.p95)}
                  <span className="ml-1 text-[10px] text-text-muted">
                    ms
                  </span>
                </span>
                <span className="hidden md:inline font-mono text-[10px] text-text-muted">
                  p50/p95
                </span>
              </div>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content
                side="bottom"
                sideOffset={6}
                className="z-[60] w-48 rounded-[4px] border border-border-strong bg-panel p-2.5 text-[11px] text-text-secondary"
              >
                <p className="mb-1.5 border-b border-border-subtle pb-1 font-sans text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                  Latency Percentiles
                </p>
                <div className="space-y-1 font-mono text-[11px] tabular-nums">
                  <div className="flex items-center justify-between">
                    <span className="text-text-secondary">avg</span>
                    <span className="text-text-primary">
                      {formatMs(latency.avg)} ms
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-text-secondary">p50</span>
                    <span className="text-text-primary">
                      {formatMs(latency.p50)} ms
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-text-secondary">p95</span>
                    <span className="text-text-primary">
                      {formatMs(latency.p95)} ms
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-text-secondary">max</span>
                    <span className="text-text-primary">
                      {formatMs(latency.max)} ms
                    </span>
                  </div>
                </div>
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>

          {/* 4. Idempotency Hits */}
          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <div className="flex items-center gap-1.5 px-3 cursor-default">
                <KeyRound
                  className={cn(
                    "h-3 w-3 shrink-0",
                    idempotency.replayed_responses > 0
                      ? "text-status-2xx"
                      : "text-text-muted"
                  )}
                  strokeWidth={1.75}
                />
                <span className="text-[10px] font-medium uppercase tracking-wider text-text-muted">
                  Idempotency
                </span>
                <span
                  className={cn(
                    "mono-data font-semibold",
                    idempotency.replayed_responses > 0
                      ? "text-status-2xx"
                      : "text-text-primary"
                  )}
                >
                  {idempotency.replayed_responses}
                </span>
                <span className="mono-data text-[10px] text-text-muted">
                  hits
                </span>
                {idempotency.cached_keys > 0 && (
                  <span className="hidden sm:inline mono-data text-[10px] text-text-muted">
                    ({idempotency.cached_keys} keys)
                  </span>
                )}
              </div>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content
                side="bottom"
                sideOffset={6}
                className="z-[60] w-56 rounded-[4px] border border-border-strong bg-panel p-2.5 text-[11px] text-text-secondary"
              >
                <p className="mb-1.5 border-b border-border-subtle pb-1 font-sans text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                  Idempotency Cache
                </p>
                <div className="space-y-1 font-mono text-[11px] tabular-nums">
                  <div className="flex items-center justify-between">
                    <span className="text-text-secondary">Cached keys</span>
                    <span className="text-text-primary">
                      {idempotency.cached_keys}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-text-secondary">Cache hits</span>
                    <span className="text-status-2xx">
                      {idempotency.replayed_responses}
                    </span>
                  </div>
                </div>
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>

          {/* 5. Replays */}
          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <div className="flex items-center gap-1.5 pl-3 cursor-default">
                <RotateCw
                  className={cn(
                    "h-3 w-3 shrink-0",
                    replayedRequests > 0 ? "text-accent" : "text-text-muted"
                  )}
                  strokeWidth={1.75}
                />
                <span className="text-[10px] font-medium uppercase tracking-wider text-text-muted">
                  Replays
                </span>
                <span
                  className={cn(
                    "mono-data font-semibold",
                    replayedRequests > 0 ? "text-accent" : "text-text-primary"
                  )}
                >
                  {replayedRequests}
                </span>
              </div>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content
                side="bottom"
                align="end"
                sideOffset={6}
                className="z-[60] max-w-xs rounded-[4px] border border-border-strong bg-panel px-2.5 py-1.5 font-sans text-[11px] leading-snug text-text-secondary"
              >
                Captured traffic replay executions via{" "}
                <code className="font-mono text-text-primary">
                  POST /admin/traffic/&#123;id&#125;/replay
                </code>
                .
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>
        </div>

        {isPreviewMode && (
          <span className="hidden md:inline-flex shrink-0 items-center rounded-[3px] border border-border-subtle bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
            preview metrics
          </span>
        )}
      </section>
    </Tooltip.Provider>
  );
}
