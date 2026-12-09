"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import {
  AlertTriangle,
  Check,
  Download,
  Eye,
  Pause,
  Play,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { TrafficEvent } from "../types";
import { getIdempotencyKey, isIdempotencyReplayed } from "../lib/api";
import { isTextInputEvent } from "../lib/keyboard";
import {
  formatTimestampMs,
  getSepProtocolLabel,
  getStatusColorClass,
} from "../lib/format";
import { cn } from "../lib/cn";
import SegmentedControl from "./SegmentedControl";

interface TrafficPanelProps {
  events: TrafficEvent[];
  selectedEventId: string | null;
  onSelectEvent: (event: TrafficEvent) => void;
  onFireProbe: (path: string) => void;
  onRunProbeSuite: () => void;
  onClearTraffic: () => void;
  autoRefresh: boolean;
  onToggleAutoRefresh: () => void;
  probingSuite: boolean;
  probingPath: string | null;
  isOffline?: boolean;
  isPreviewMode?: boolean;
  engineUrl?: string;
  onLoadSampleTraffic?: () => void;
  onRetryConnection?: () => void;
}

const ROUTE_FILTER_OPTIONS = [
  { label: "ALL", value: "" },
  { label: "SEP-24", value: "/sep24" },
  { label: "SEP-38", value: "/sep38" },
  { label: "SEP-12", value: "/sep12" },
  { label: "SEP-10", value: "/auth" },
];

const STATUS_FILTER_OPTIONS = [
  { label: "ALL", value: "all" },
  { label: "2xx", value: "2xx" },
  { label: "4xx", value: "4xx" },
  { label: "5xx", value: "5xx" },
];

const SEP_QUERY_TO_FILTER: Record<string, string> = {
  sep24: "/sep24",
  sep38: "/sep38",
  sep12: "/sep12",
  sep10: "/auth",
};

const FILTER_TO_SEP_QUERY: Record<string, string> = {
  "/sep24": "sep24",
  "/sep38": "sep38",
  "/sep12": "sep12",
  "/auth": "sep10",
};

const QUICK_PROBES = [
  { label: "stellar.toml", path: "/.well-known/stellar.toml" },
  { label: "/sep24/info", path: "/sep24/info" },
  { label: "/sep38/info", path: "/sep38/info" },
  { label: "/health", path: "/health" },
];

function getMethodColorClass(method: string): string {
  switch (method.toUpperCase()) {
    case "GET":
      return "text-text-secondary";
    case "POST":
      return "text-text-primary";
    case "PUT":
    case "PATCH":
      return "text-status-4xx";
    case "DELETE":
      return "text-status-5xx";
    default:
      return "text-text-secondary";
  }
}

export default function TrafficPanel({
  events,
  selectedEventId,
  onSelectEvent,
  onFireProbe,
  onRunProbeSuite,
  onClearTraffic,
  autoRefresh,
  onToggleAutoRefresh,
  probingSuite,
  probingPath,
  isOffline = false,
  isPreviewMode = false,
  engineUrl = "http://localhost:8000",
  onLoadSampleTraffic,
  onRetryConnection,
}: TrafficPanelProps) {
  const liveActionsDisabled = isOffline || isPreviewMode;
  const liveRequiredTooltip = "Local SEPBox engine required for live probes and traffic clearing.";
  const [prefix, setPrefix] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [exported, setExported] = useState(false);
  const [filtersReady, setFiltersReady] = useState(false);

useEffect(() => {
  const syncFromUrl = () => {
    const params = new URLSearchParams(window.location.search);

    const sep = params.get("sep");
    const status = params.get("status");

    setPrefix(SEP_QUERY_TO_FILTER[sep ?? ""] ?? "");

    setStatusFilter(
      ["2xx", "4xx", "5xx"].includes(status ?? "")
        ? status!
        : "all"
    );
  };

  syncFromUrl();

  window.addEventListener("popstate", syncFromUrl);
  setFiltersReady(true);

  return () => {
    window.removeEventListener("popstate", syncFromUrl);
  };
}, []);

useEffect(() => {
  if (!filtersReady) return;

  const url = new URL(window.location.href);

  const sep = FILTER_TO_SEP_QUERY[prefix];

  if (sep) {
      url.searchParams.set("sep", sep);
  } else {
      url.searchParams.delete("sep");
  }

  if (statusFilter !== "all") {
      url.searchParams.set("status", statusFilter);
  } else {
    url.searchParams.delete("status");
  }

  window.history.replaceState(
    window.history.state,
    "",
    `${url.pathname}${url.search}${url.hash}`
  );
}, [prefix, statusFilter, filtersReady]);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const exportTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (exportTimerRef.current) {
        clearTimeout(exportTimerRef.current);
      }
    };
  }, []);

  const filteredEvents = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    return events.filter((e) => {
      if (prefix && !e.path.startsWith(prefix)) return false;
      if (
        statusFilter === "2xx" &&
        (e.status_code < 200 || e.status_code >= 300)
      ) {
        return false;
      }
      if (
        statusFilter === "4xx" &&
        (e.status_code < 400 || e.status_code >= 500)
      ) {
        return false;
      }
      if (statusFilter === "5xx" && e.status_code < 500) {
        return false;
      }
      if (!term) return true;
      return (
        e.path.toLowerCase().includes(term) ||
        e.query.toLowerCase().includes(term) ||
        e.method.toLowerCase().includes(term) ||
        String(e.status_code).includes(term) ||
        (e.request_id?.toLowerCase().includes(term) ?? false) ||
        (getIdempotencyKey(e)?.toLowerCase().includes(term) ?? false)
      );
    });
  }, [events, prefix, statusFilter, searchQuery]);

  // Keyboard shortcuts: "/" focuses search, "Esc" blurs search, "j"/"k" steps through rows
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) {
        return;
      }
      if (
        e.key === "Escape" &&
        document.activeElement === searchInputRef.current
      ) {
        searchInputRef.current?.blur();
        return;
      }
      if (isTextInputEvent(e)) {
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (
        (e.key === "j" ||
          e.key === "k" ||
          e.key === "ArrowDown" ||
          e.key === "ArrowUp") &&
        filteredEvents.length > 0
      ) {
        e.preventDefault();
        const currentIndex = selectedEventId
          ? filteredEvents.findIndex((evt) => evt.id === selectedEventId)
          : -1;
        const delta = e.key === "j" || e.key === "ArrowDown" ? 1 : -1;
        let nextIndex: number;
        if (currentIndex === -1) {
          nextIndex = delta > 0 ? 0 : filteredEvents.length - 1;
        } else {
          nextIndex = Math.max(
            0,
            Math.min(filteredEvents.length - 1, currentIndex + delta)
          );
        }
        const target = filteredEvents[nextIndex];
        if (target) {
          onSelectEvent(target);
          rowRefs.current[target.id]?.scrollIntoView({ block: "nearest" });
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [filteredEvents, selectedEventId, onSelectEvent]);

  const handleExportJson = () => {
    if (filteredEvents.length === 0) return;
    const payload = JSON.stringify(filteredEvents, null, 2);
    const blob = new Blob([payload], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "sepbox-traffic.json";
    link.rel = "noopener";
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    setExported(true);
    if (exportTimerRef.current) {
      clearTimeout(exportTimerRef.current);
    }
    exportTimerRef.current = setTimeout(() => setExported(false), 1500);
  };

  return (
    <Tooltip.Provider delayDuration={200}>
      <div className="flex h-full min-h-0 flex-col bg-panel text-text-primary font-sans text-xs overflow-hidden">
      {/* 1. Toolbar (graceful wrap on 1280px-1366px laptop viewports) */}
      <div className="sticky top-0 z-20 flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-canvas px-3 py-1.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {/* Search Input */}
          <div className="relative min-w-[140px] flex-1 max-w-[240px]">
            <Search
              className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-text-muted"
              strokeWidth={1.75}
            />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Filter path, status... (/)"
              aria-label="Filter traffic by path, query, status, or request ID"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-7 w-full rounded-[4px] border border-border-subtle bg-panel pl-6 pr-5 font-mono text-[11px] text-text-primary placeholder:text-text-muted focus:border-border-strong focus:outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search filter"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary cursor-pointer"
              >
                <X className="h-3 w-3" strokeWidth={1.75} />
              </button>
            )}
          </div>

          {/* SEP Protocol Filter */}
          <div className="shrink-0">
            <SegmentedControl
              options={ROUTE_FILTER_OPTIONS}
              value={prefix}
              onChange={(val) => setPrefix(String(val))}
              ariaLabel="Filter by SEP protocol"
            />
          </div>

          <div
            aria-hidden="true"
            className="hidden sm:block h-4 w-px shrink-0 bg-border-subtle"
          />

          {/* HTTP Status Filter */}
          <div className="shrink-0">
            <SegmentedControl
              options={STATUS_FILTER_OPTIONS}
              value={statusFilter}
              onChange={(val) => setStatusFilter(String(val))}
              ariaLabel="Filter by HTTP status class"
            />
          </div>
        </div>

        {/* Right Toolbar Actions */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleAutoRefresh}
            title="Pause / Resume live polling (Shortcut: P)"
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-[4px] border px-2 font-mono text-[11px] transition-colors cursor-pointer",
              !autoRefresh
                ? "border-status-4xx/40 bg-status-4xx/10 text-status-4xx"
                : "border-border-subtle bg-panel text-text-secondary hover:border-border-strong hover:text-text-primary"
            )}
          >
            {!autoRefresh ? (
              <Pause className="h-3 w-3" strokeWidth={1.75} />
            ) : isPreviewMode ? (
              <span className="h-1.5 w-1.5 rounded-full bg-status-4xx/80" />
            ) : isOffline ? (
              <span className="h-1.5 w-1.5 rounded-full bg-status-5xx" />
            ) : (
              <span className="h-1.5 w-1.5 rounded-full bg-status-2xx" />
            )}
            <span>
              {!autoRefresh
                ? "Paused"
                : isPreviewMode
                ? "Preview"
                : isOffline
                ? "Offline"
                : "Live"}
            </span>
          </button>

          {liveActionsDisabled ? (
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <span className="inline-flex cursor-not-allowed">
                  <button
                    type="button"
                    disabled
                    className="pointer-events-none inline-flex h-7 items-center gap-1.5 rounded-[4px] border border-border-subtle bg-panel px-2 font-sans text-[11px] font-medium text-text-primary opacity-40"
                  >
                    <Play className="h-3 w-3 text-accent" strokeWidth={1.75} />
                    <span>Suite</span>
                  </button>
                </span>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  side="bottom"
                  align="end"
                  sideOffset={6}
                  className="z-50 max-w-xs rounded-[4px] border border-border-strong bg-panel px-2.5 py-1.5 font-sans text-[11px] leading-snug text-text-secondary"
                >
                  {liveRequiredTooltip}
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
          ) : (
            <button
              type="button"
              onClick={onRunProbeSuite}
              disabled={probingSuite}
              title="Run 4-endpoint SEP protocol probe suite"
              className="inline-flex h-7 items-center gap-1.5 rounded-[4px] border border-border-subtle bg-panel px-2 font-sans text-[11px] font-medium text-text-primary transition-colors hover:border-border-strong hover:bg-elevated disabled:opacity-40 cursor-pointer"
            >
              <Play className="h-3 w-3 text-accent" strokeWidth={1.75} />
              <span>{probingSuite ? "Running" : "Suite"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportJson}
            disabled={filteredEvents.length === 0}
            title={
              filteredEvents.length === 0
                ? "No traffic events to export"
                : `Export ${filteredEvents.length} filtered events as JSON`
            }
            className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-border-subtle bg-panel text-text-secondary transition-colors hover:border-border-strong hover:bg-elevated hover:text-text-primary disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            {exported ? (
              <Check
                className="h-3.5 w-3.5 text-status-2xx"
                strokeWidth={1.75}
              />
            ) : (
              <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
          </button>

          <button
            type="button"
            onClick={onClearTraffic}
            disabled={events.length === 0 || liveActionsDisabled}
            title={
              liveActionsDisabled
                ? liveRequiredTooltip
                : "Clear traffic stream"
            }
            className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-border-subtle bg-panel text-text-secondary transition-colors hover:border-border-strong hover:bg-elevated hover:text-status-5xx disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* 2. Aligned Column Header Bar */}
      {filteredEvents.length > 0 && (
        <div className="flex h-7 shrink-0 items-center gap-3 border-b border-border-subtle border-l-2 border-l-transparent bg-canvas px-3 font-sans text-[10px] font-medium uppercase tracking-wider text-text-muted">
          <span className="w-[88px] shrink-0">TIME</span>
          <span className="w-[54px] shrink-0">METHOD</span>
          <span className="min-w-0 flex-1">ENDPOINT</span>
          <span className="w-[48px] shrink-0 text-right">STATUS</span>
          <span className="w-[62px] shrink-0 text-right">LATENCY</span>
        </div>
      )}

      {/* 3. Dense Vercel-Logs Stream / Minimal Empty State */}
      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-border-subtle">
        {filteredEvents.length === 0 ? (
          <div className="flex h-full items-center justify-center p-6">
            <div className="w-full max-w-sm rounded-md border border-border-subtle bg-canvas p-4 space-y-3">
              <div className="space-y-1">
                <p className="font-sans text-xs font-medium text-text-primary">
                  {events.length === 0
                    ? isOffline && !isPreviewMode
                      ? "Engine offline"
                      : "No traffic buffered"
                    : "No matching requests"}
                </p>
                <p className="font-sans text-[11px] text-text-muted">
                  {events.length === 0
                    ? isOffline && !isPreviewMode
                      ? `Could not reach ${engineUrl}. Load sample SEP-10, SEP-24, and SEP-38 traffic to preview the UI or retry connecting.`
                      : "Fire a protocol probe or run the SEP suite to populate the stream."
                    : "Clear active search or status filters to view buffered events."}
                </p>
              </div>

              {events.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setPrefix("");
                    setStatusFilter("all");
                    setSearchQuery("");
                  }}
                  className="inline-flex h-7 items-center rounded-[4px] border border-border-subtle bg-panel px-2.5 font-sans text-[11px] font-medium text-text-primary hover:border-border-strong hover:bg-elevated cursor-pointer"
                >
                  Reset Filters
                </button>
              ) : isOffline && !isPreviewMode ? (
                <div className="space-y-2 pt-1 border-t border-border-subtle">
                  {onLoadSampleTraffic && (
                    <button
                      type="button"
                      onClick={onLoadSampleTraffic}
                      className="inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-[4px] border border-accent bg-accent px-3 font-sans text-xs font-medium text-text-primary transition-colors hover:border-accent-hover hover:bg-accent-hover cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Load Sample SEP Traffic (Preview Mode)</span>
                    </button>
                  )}
                  {onRetryConnection && (
                    <button
                      type="button"
                      onClick={onRetryConnection}
                      className="inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-[4px] border border-border-subtle bg-panel px-3 font-sans text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:bg-elevated hover:text-text-primary cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                      <span>Retry Connection</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2 pt-1 border-t border-border-subtle">
                  <button
                    type="button"
                    onClick={onRunProbeSuite}
                    disabled={probingSuite}
                    className="inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-[4px] border border-accent bg-accent px-3 font-sans text-xs font-medium text-text-primary transition-colors hover:border-accent-hover hover:bg-accent-hover disabled:opacity-50 cursor-pointer"
                  >
                    <Play className="h-3 w-3" strokeWidth={1.75} />
                    <span>
                      {probingSuite ? "Running Suite..." : "Run Probe Suite"}
                    </span>
                  </button>
                  <div className="grid grid-cols-2 gap-1.5">
                    {QUICK_PROBES.map((probe) => (
                      <button
                        key={probe.path}
                        type="button"
                        onClick={() => onFireProbe(probe.path)}
                        disabled={probingPath === probe.path}
                        className="flex h-7 items-center justify-between rounded-[4px] border border-border-subtle bg-panel px-2 font-mono text-[10px] text-text-secondary transition-colors hover:border-border-strong hover:bg-elevated hover:text-text-primary cursor-pointer"
                      >
                        <span className="truncate">{probe.label}</span>
                        <Play
                          className="h-2.5 w-2.5 shrink-0 text-text-muted"
                          strokeWidth={1.75}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          filteredEvents.map((evt) => {
            const isSelected = selectedEventId === evt.id;
            const sepLabel = getSepProtocolLabel(evt.path);
            const highLatency = evt.duration_ms >= 500;
            const idempotentHit = isIdempotencyReplayed(evt);

            return (
              <button
                key={evt.id}
                ref={(el) => {
                  rowRefs.current[evt.id] = el;
                }}
                type="button"
                onClick={() => onSelectEvent(evt)}
                className={cn(
                  "relative flex h-8 w-full items-center gap-3 px-3 text-left transition-colors cursor-pointer focus:outline-none",
                  "border-l-2",
                  isSelected
                    ? "border-l-accent bg-elevated text-text-primary"
                    : evt.chaos_injected
                    ? "border-l-chaos-armed/60 bg-chaos-armed/[0.03] hover:bg-elevated"
                    : "border-l-transparent hover:bg-elevated"
                )}
              >
                {/* TIME (88px) */}
                <span className="mono-data w-[88px] shrink-0 text-[11px] text-text-muted">
                  {formatTimestampMs(evt.timestamp)}
                </span>

                {/* METHOD (54px) */}
                <span
                  className={cn(
                    "mono-data w-[54px] shrink-0 text-[11px] font-semibold",
                    getMethodColorClass(evt.method)
                  )}
                >
                  {evt.method}
                </span>

                {/* ENDPOINT (flex-1) */}
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <span className="mono-data truncate text-xs text-text-primary">
                    {evt.path}
                    {evt.query ? (
                      <span className="text-text-muted">?{evt.query}</span>
                    ) : null}
                  </span>

                  {sepLabel && (
                    <span className="shrink-0 rounded-[3px] border border-border-subtle bg-canvas px-1 py-px font-mono text-[9px] leading-none text-text-muted">
                      {sepLabel}
                    </span>
                  )}

                  {idempotentHit && (
                    <span
                      className="inline-flex shrink-0 items-center rounded-[3px] border border-status-2xx/35 bg-status-2xx/10 px-1 py-px font-mono text-[9px] font-semibold leading-none tracking-wider text-status-2xx"
                      title="Served from Idempotency-Key cache (X-Idempotency-Replayed: true)"
                    >
                      IDEMPOTENT
                    </span>
                  )}

                  {evt.chaos_injected && (
                    <span
                      className="inline-flex shrink-0 items-center gap-0.5 rounded-[3px] border border-chaos-armed/40 bg-chaos-armed/10 px-1 py-px font-mono text-[9px] font-semibold leading-none text-chaos-armed"
                      title="Chaos fault injected"
                    >
                      <AlertTriangle className="h-2.5 w-2.5" strokeWidth={2} />
                      <span>FAULT</span>
                    </span>
                  )}
                </div>

                {/* STATUS (48px) */}
                <span
                  className={cn(
                    "mono-data w-[48px] shrink-0 text-right text-[11px] font-semibold",
                    getStatusColorClass(evt.status_code)
                  )}
                >
                  {evt.status_code}
                </span>

                {/* LATENCY (62px) */}
                <span
                  className={cn(
                    "mono-data w-[62px] shrink-0 text-right text-[11px]",
                    highLatency ? "text-status-4xx" : "text-text-secondary"
                  )}
                >
                  {evt.duration_ms.toFixed(1)}ms
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
    </Tooltip.Provider>
  );
}
