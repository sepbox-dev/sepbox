"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react";
import {
  ComplianceCheck,
  ComplianceReport,
  ComplianceStatus,
} from "../types";
import { formatTimestampMs } from "../lib/format";
import { cn } from "../lib/cn";

interface CompliancePanelProps {
  report: ComplianceReport | null;
  running: boolean;
  error: string | null;
  isOffline: boolean;
  isPreviewMode: boolean;
  onRunAudit: () => void;
  onClose: () => void;
  onEnterPreviewMode?: () => void;
  onRetryConnection?: () => void;
}

const STATUS_BADGE_STYLES: Record<ComplianceStatus, string> = {
  pass: "border-status-2xx/40 bg-status-2xx/10 text-status-2xx",
  warn: "border-status-4xx/40 bg-status-4xx/10 text-status-4xx",
  fail: "border-status-5xx/40 bg-status-5xx/10 text-status-5xx",
};

const STATUS_LABEL: Record<ComplianceStatus, string> = {
  pass: "PASS",
  warn: "WARN",
  fail: "FAIL",
};

function StatusIcon({ status }: { status: ComplianceStatus }) {
  if (status === "pass") {
    return (
      <CheckCircle2
        className="h-3.5 w-3.5 shrink-0 text-status-2xx"
        strokeWidth={1.75}
      />
    );
  }
  if (status === "warn") {
    return (
      <AlertTriangle
        className="h-3.5 w-3.5 shrink-0 text-status-4xx"
        strokeWidth={1.75}
      />
    );
  }
  return (
    <XCircle
      className="h-3.5 w-3.5 shrink-0 text-status-5xx"
      strokeWidth={1.75}
    />
  );
}

function formatScorePct(score: number): string {
  if (!Number.isFinite(score)) return "0.0%";
  return `${score.toFixed(1)}%`;
}

function formatLatencyMs(ms: number): string {
  if (!Number.isFinite(ms)) return "0.0 ms";
  return `${ms >= 100 ? Math.round(ms) : ms.toFixed(1)} ms`;
}

export default function CompliancePanel({
  report,
  running,
  error,
  isOffline,
  isPreviewMode,
  onRunAudit,
  onClose,
  onEnterPreviewMode,
  onRetryConnection,
}: CompliancePanelProps) {
  const [sepFilter, setSepFilter] = useState<string>("All");
  const [issuesOnly, setIssuesOnly] = useState(false);

  const sepCategories = useMemo(() => {
    if (!report) return [];
    const seen = new Set<string>();
    const list: { sep: string; count: number }[] = [];
    for (const check of report.checks) {
      if (!seen.has(check.sep)) {
        seen.add(check.sep);
        list.push({ sep: check.sep, count: 1 });
      } else {
        const entry = list.find((item) => item.sep === check.sep);
        if (entry) entry.count += 1;
      }
    }
    return list;
  }, [report]);

  const effectiveSepFilter = useMemo(() => {
    if (sepFilter === "All") return "All";
    return sepCategories.some((item) => item.sep === sepFilter)
      ? sepFilter
      : "All";
  }, [sepFilter, sepCategories]);

  const issueCount = report ? report.warned + report.failed : 0;
  const effectiveIssuesOnly = issuesOnly && issueCount > 0;

  const filteredChecks = useMemo<ComplianceCheck[]>(() => {
    if (!report) return [];
    return report.checks.filter((check) => {
      if (effectiveSepFilter !== "All" && check.sep !== effectiveSepFilter) {
        return false;
      }
      if (effectiveIssuesOnly && check.status === "pass") {
        return false;
      }
      return true;
    });
  }, [report, effectiveSepFilter, effectiveIssuesOnly]);

  const runDisabled = running || (isOffline && !isPreviewMode);

  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      {/* Top Toolbar */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-canvas px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <ShieldCheck
            className="h-3.5 w-3.5 shrink-0 text-accent"
            strokeWidth={1.75}
          />
          <h2 className="truncate font-sans text-xs font-semibold text-text-primary">
            SEP Protocol Compliance
          </h2>
          {isPreviewMode && (
            <span className="inline-flex shrink-0 items-center rounded-[3px] border border-status-4xx/40 bg-status-4xx/10 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-status-4xx">
              Preview
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onRunAudit}
            disabled={runDisabled}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-[4px] border px-2.5 font-sans text-xs font-medium transition-colors",
              runDisabled
                ? "cursor-not-allowed border-border-subtle bg-panel text-text-muted opacity-60"
                : "cursor-pointer border-accent/60 bg-accent/15 text-text-primary hover:border-accent hover:bg-accent/25"
            )}
          >
            {running ? (
              <Loader2 className="h-3 w-3 animate-spin text-accent" strokeWidth={2} />
            ) : report ? (
              <RefreshCw className="h-3 w-3 text-accent" strokeWidth={1.75} />
            ) : (
              <Play className="h-3 w-3 text-accent" strokeWidth={1.75} />
            )}
            <span>{running ? "Running..." : "Run Audit"}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close compliance audit"
            title="Back to Traffic & Inspector"
            className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-border-subtle bg-panel text-text-secondary transition-colors hover:border-border-strong hover:bg-elevated hover:text-text-primary cursor-pointer"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Summary Header (when report exists) */}
      {report && (
        <div className="shrink-0 border-b border-border-subtle bg-[#0B0B0E] px-3.5 py-2.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider",
                  STATUS_BADGE_STYLES[report.overall_status]
                )}
              >
                <StatusIcon status={report.overall_status} />
                <span>{STATUS_LABEL[report.overall_status]}</span>
              </span>

              <div className="flex items-baseline gap-1.5">
                <span className="mono-data text-base font-semibold text-text-primary">
                  {formatScorePct(report.score_pct)}
                </span>
                <span className="font-mono text-[10px] text-text-muted">
                  ({report.total_checks} checks)
                </span>
              </div>

              <div className="hidden h-3.5 w-px bg-border-subtle sm:block" />

              {/* Pass / Warn / Fail counts */}
              <div className="flex items-center gap-2.5 font-mono text-[11px] tabular-nums">
                <span className="inline-flex items-center gap-1 text-text-secondary">
                  <span className="h-1.5 w-1.5 rounded-full bg-status-2xx" />
                  <span className="font-semibold text-status-2xx">
                    {report.passed}
                  </span>
                  <span className="text-text-muted">passed</span>
                </span>
                <span className="inline-flex items-center gap-1 text-text-secondary">
                  <span className="h-1.5 w-1.5 rounded-full bg-status-4xx" />
                  <span
                    className={cn(
                      "font-semibold",
                      report.warned > 0 ? "text-status-4xx" : "text-text-muted"
                    )}
                  >
                    {report.warned}
                  </span>
                  <span className="text-text-muted">warned</span>
                </span>
                <span className="inline-flex items-center gap-1 text-text-secondary">
                  <span className="h-1.5 w-1.5 rounded-full bg-status-5xx" />
                  <span
                    className={cn(
                      "font-semibold",
                      report.failed > 0 ? "text-status-5xx" : "text-text-muted"
                    )}
                  >
                    {report.failed}
                  </span>
                  <span className="text-text-muted">failed</span>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {report.chaos_active && (
                <span className="inline-flex items-center gap-1 rounded-[4px] border border-chaos-armed/40 bg-chaos-armed/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-chaos-armed">
                  <AlertTriangle className="h-3 w-3" strokeWidth={1.75} />
                  <span>Chaos Active</span>
                </span>
              )}

              <span className="inline-flex items-center gap-1 rounded-[3px] border border-border-subtle bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-text-secondary tabular-nums">
                <Clock className="h-2.5 w-2.5 text-text-muted" strokeWidth={1.75} />
                <span>{formatLatencyMs(report.duration_ms)}</span>
              </span>

              <span className="mono-data text-[10px] text-text-muted">
                {formatTimestampMs(report.checked_at)}
              </span>
            </div>
          </div>

          {/* Filter Pills + Issues Only Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div
              role="group"
              aria-label="Filter compliance checks by SEP protocol"
              className="flex flex-wrap items-center gap-1"
            >
              <button
                type="button"
                onClick={() => setSepFilter("All")}
                className={cn(
                  "inline-flex items-center gap-1 rounded-[3px] border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors cursor-pointer",
                  effectiveSepFilter === "All"
                    ? "border-accent/60 bg-accent/15 text-text-primary"
                    : "border-border-subtle bg-canvas text-text-secondary hover:border-border-strong hover:text-text-primary"
                )}
              >
                <span>All</span>
                <span className="text-text-muted">{report.checks.length}</span>
              </button>

              {sepCategories.map((cat) => {
                const active = effectiveSepFilter === cat.sep;
                return (
                  <button
                    key={cat.sep}
                    type="button"
                    onClick={() => setSepFilter(cat.sep)}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-[3px] border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors cursor-pointer",
                      active
                        ? "border-accent/60 bg-accent/15 text-text-primary"
                        : "border-border-subtle bg-canvas text-text-secondary hover:border-border-strong hover:text-text-primary"
                    )}
                  >
                    <span>{cat.sep}</span>
                    <span className="text-text-muted">{cat.count}</span>
                  </button>
                );
              })}
            </div>

            {issueCount > 0 && (
              <button
                type="button"
                onClick={() => setIssuesOnly((prev) => !prev)}
                aria-pressed={effectiveIssuesOnly}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-[3px] border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors cursor-pointer",
                  effectiveIssuesOnly
                    ? "border-status-5xx/50 bg-status-5xx/15 text-status-5xx"
                    : "border-border-subtle bg-canvas text-text-secondary hover:border-border-strong hover:text-text-primary"
                )}
              >
                <AlertTriangle className="h-2.5 w-2.5" strokeWidth={1.75} />
                <span>Issues Only ({issueCount})</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div className="shrink-0 flex items-center justify-between gap-2 border-b border-status-5xx/30 bg-status-5xx/10 px-3.5 py-2 text-xs text-status-5xx">
          <div className="flex items-center gap-2 font-sans text-[11px] text-status-5xx">
            <XCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span>{error}</span>
          </div>
          {!isOffline && (
            <button
              type="button"
              onClick={onRunAudit}
              disabled={running}
              className="shrink-0 rounded-[3px] border border-status-5xx/40 bg-canvas px-2 py-0.5 font-mono text-[10px] font-medium text-text-primary hover:bg-elevated cursor-pointer"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {isOffline && !isPreviewMode && !report ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <ShieldCheck
              className="h-7 w-7 text-text-muted"
              strokeWidth={1.5}
            />
            <div className="max-w-sm space-y-1">
              <p className="font-sans text-xs font-semibold text-text-primary">
                Engine Offline — Live Compliance Audit Unavailable
              </p>
              <p className="font-sans text-[11px] leading-relaxed text-text-secondary">
                Connect to a running SEPBox engine to probe live SEP-1, SEP-10,
                SEP-24, and SEP-38 endpoints, or enter Preview Mode to inspect a
                simulated audit report.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {onRetryConnection && (
                <button
                  type="button"
                  onClick={onRetryConnection}
                  className="inline-flex h-7 items-center gap-1.5 rounded-[4px] border border-border-strong bg-canvas px-2.5 font-sans text-xs font-medium text-text-primary hover:bg-elevated cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                  <span>Retry Connection</span>
                </button>
              )}
              {onEnterPreviewMode && (
                <button
                  type="button"
                  onClick={onEnterPreviewMode}
                  className="inline-flex h-7 items-center gap-1.5 rounded-[4px] border border-accent/60 bg-accent/15 px-2.5 font-sans text-xs font-medium text-text-primary hover:bg-accent/25 cursor-pointer"
                >
                  <Play className="h-3 w-3 text-accent" strokeWidth={1.75} />
                  <span>Run Preview Audit</span>
                </button>
              )}
            </div>
          </div>
        ) : running && !report ? (
          <div className="flex h-full flex-col items-center justify-center gap-2.5 p-6 text-center">
            <Loader2
              className="h-5 w-5 animate-spin text-accent"
              strokeWidth={1.75}
            />
            <p className="font-sans text-xs text-text-secondary">
              Running SEP protocol compliance probes...
            </p>
          </div>
        ) : !report ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <ShieldCheck
              className="h-7 w-7 text-text-muted"
              strokeWidth={1.5}
            />
            <div className="max-w-sm space-y-1">
              <p className="font-sans text-xs font-semibold text-text-primary">
                Ready to Audit Anchor Compliance
              </p>
              <p className="font-sans text-[11px] leading-relaxed text-text-secondary">
                Executes live protocol verification across SEP-1 discovery,
                SEP-10 authentication, SEP-24 capabilities, and SEP-38 quotes.
              </p>
            </div>
            <button
              type="button"
              onClick={onRunAudit}
              className="inline-flex h-7 items-center gap-1.5 rounded-[4px] border border-accent/60 bg-accent/15 px-3 font-sans text-xs font-medium text-text-primary hover:bg-accent/25 cursor-pointer"
            >
              <Play className="h-3 w-3 text-accent" strokeWidth={1.75} />
              <span>Run Audit</span>
            </button>
          </div>
        ) : filteredChecks.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center gap-2 p-6 text-center">
            <p className="font-sans text-xs text-text-secondary">
              No compliance checks match the current filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setSepFilter("All");
                setIssuesOnly(false);
              }}
              className="rounded-[4px] border border-border-subtle bg-canvas px-2.5 py-1 font-mono text-[11px] text-text-primary hover:border-border-strong hover:bg-elevated cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="divide-y divide-border-subtle">
            {filteredChecks.map((check) => (
              <div
                key={check.id}
                className={cn(
                  "px-3.5 py-2.5 transition-colors hover:bg-elevated/60",
                  check.status === "fail" && "bg-status-5xx/[0.03]",
                  check.status === "warn" && "bg-status-4xx/[0.03]"
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <StatusIcon status={check.status} />

                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center rounded-[3px] border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider",
                        STATUS_BADGE_STYLES[check.status]
                      )}
                    >
                      {STATUS_LABEL[check.status]}
                    </span>

                    <span className="inline-flex shrink-0 items-center rounded-[3px] border border-border-subtle bg-canvas px-1.5 py-0.5 font-mono text-[10px] font-medium text-text-secondary">
                      {check.sep}
                    </span>

                    <span className="truncate font-sans text-xs font-medium text-text-primary">
                      {check.title}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="mono-data text-[11px] text-text-secondary">
                      {formatLatencyMs(check.latency_ms)}
                    </span>
                    <span className="inline-flex items-center rounded-[3px] border border-border-subtle bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
                      {check.spec_ref}
                    </span>
                  </div>
                </div>

                <p className="mt-1 pl-[22px] font-sans text-[11px] leading-relaxed text-text-secondary select-text">
                  {check.detail}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
