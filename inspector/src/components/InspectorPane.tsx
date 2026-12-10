"use client";

import { Fragment, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import * as Tooltip from "@radix-ui/react-tooltip";
import {
  AlertTriangle,
  Check,
  Copy,
  KeyRound,
  Play,
  RefreshCw,
  RotateCw,
  Terminal,
  X,
} from "lucide-react";
import {
  AnchorInfo,
  ProbeResult,
  TrafficEvent,
  TrafficReplayResponse,
} from "../types";
import {
  getEngineUrl,
  getIdempotencyKey,
  isIdempotencyReplayed,
  isReplayTrafficPath,
  replayTrafficRequest,
} from "../lib/api";
import { buildCurlCommand } from "../lib/curl";
import { computeLineDiff, normalizeBodyForComparison } from "../lib/diff";
import { formatTimestampMs, getStatusColorClass } from "../lib/format";
import { isTextInputEvent } from "../lib/keyboard";
import { extractStellarArtifacts } from "../lib/stellar";
import { cn } from "../lib/cn";
import StellarArtifactsStrip from "./StellarArtifactsStrip";

interface InspectorPaneProps {
  event: TrafficEvent | null;
  probeResult: ProbeResult | null;
  anchor: AnchorInfo | null;
  onClose: () => void;
  onFireProbe: (path: string) => void;
  onReplaySuccess?: (result: TrafficReplayResponse) => void | Promise<void>;
  isOffline?: boolean;
  isPreviewMode?: boolean;
}

type InspectorTab = "overview" | "headers" | "body" | "curl";

const TAB_OPTIONS: { label: string; value: InspectorTab }[] = [
  { label: "Overview", value: "overview" },
  { label: "Headers", value: "headers" },
  { label: "Body", value: "body" },
  { label: "cURL", value: "curl" },
];

function renderJsonValue(value: unknown, depth: number): ReactNode {
  const indent = "  ".repeat(depth);
  const nextIndent = "  ".repeat(depth + 1);

  if (value === null) {
    return <span className="text-accent-hover">null</span>;
  }
  if (typeof value === "boolean") {
    return <span className="text-accent-hover">{String(value)}</span>;
  }
  if (typeof value === "number") {
    return <span className="text-status-4xx">{String(value)}</span>;
  }
  if (typeof value === "string") {
    return <span className="text-status-2xx">{JSON.stringify(value)}</span>;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return <span className="text-text-muted">[]</span>;
    }
    return (
      <>
        <span className="text-text-muted">{"["}</span>
        {"\n"}
        {value.map((item, idx) => (
          <Fragment key={idx}>
            {nextIndent}
            {renderJsonValue(item, depth + 1)}
            {idx < value.length - 1 ? (
              <span className="text-text-muted">,</span>
            ) : null}
            {"\n"}
          </Fragment>
        ))}
        {indent}
        <span className="text-text-muted">{"]"}</span>
      </>
    );
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) {
      return <span className="text-text-muted">{"{}"}</span>;
    }
    return (
      <>
        <span className="text-text-muted">{"{"}</span>
        {"\n"}
        {entries.map(([key, val], idx) => (
          <Fragment key={key}>
            {nextIndent}
            <span className="text-text-secondary">{JSON.stringify(key)}</span>
            <span className="text-text-muted">: </span>
            {renderJsonValue(val, depth + 1)}
            {idx < entries.length - 1 ? (
              <span className="text-text-muted">,</span>
            ) : null}
            {"\n"}
          </Fragment>
        ))}
        {indent}
        <span className="text-text-muted">{"}"}</span>
      </>
    );
  }
  return <span className="text-text-primary">{String(value)}</span>;
}

function CodeBlock({
  content,
  isJson = false,
  onCopy,
  copied,
}: {
  content: string;
  isJson?: boolean;
  onCopy: () => void;
  copied: boolean;
}) {
  const parsedJson = useMemo(() => {
    if (!isJson) return { ok: false as const, value: null };
    try {
      return { ok: true as const, value: JSON.parse(content) as unknown };
    } catch {
      return { ok: false as const, value: null };
    }
  }, [content, isJson]);

  return (
    <div className="relative rounded-[4px] border border-border-subtle bg-[#0B0B0E]">
      <button
        type="button"
        onClick={onCopy}
        aria-label="Copy code block"
        className="absolute right-2 top-2 z-10 inline-flex h-6 items-center gap-1 rounded-[3px] border border-border-subtle bg-panel px-2 font-sans text-[10px] text-text-secondary transition-colors hover:border-border-strong hover:bg-elevated hover:text-text-primary cursor-pointer"
      >
        {copied ? (
          <Check className="h-3 w-3 text-status-2xx" strokeWidth={1.75} />
        ) : (
          <Copy className="h-3 w-3" strokeWidth={1.75} />
        )}
        <span>{copied ? "Copied" : "Copy"}</span>
      </button>
      <pre className="max-h-[calc(100vh-220px)] overflow-auto p-3 pr-16 font-mono text-[11px] leading-relaxed text-text-primary select-text">
        <code>
          {parsedJson.ok ? renderJsonValue(parsedJson.value, 0) : content}
        </code>
      </pre>
    </div>
  );
}

function formatLatencyDelta(deltaMs: number): string {
  if (Math.abs(deltaMs) < 0.05) {
    return "0 ms";
  }
  const sign = deltaMs > 0 ? "+" : "-";
  const abs = Math.abs(deltaMs);
  const formatted = abs >= 10 ? String(Math.round(abs)) : abs.toFixed(1);
  return `${sign}${formatted} ms`;
}

export default function InspectorPane({
  event,
  probeResult,
  anchor,
  onClose,
  onFireProbe,
  onReplaySuccess,
  isOffline = false,
  isPreviewMode = false,
}: InspectorPaneProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>("overview");
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [copiedReqId, setCopiedReqId] = useState(false);
  const [copiedBody, setCopiedBody] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedIdempotencyKey, setCopiedIdempotencyKey] = useState(false);
  const [copiedReplayBody, setCopiedReplayBody] = useState(false);
  const [replayState, setReplayState] = useState<{
    eventKey: string;
    loading: boolean;
    result: TrafficReplayResponse | null;
    error: string | null;
    viewMode: "body" | "diff";
  }>({
    eventKey: "",
    loading: false,
    result: null,
    error: null,
    viewMode: "body",
  });
  const curlCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const replayCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idempotencyCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  useEffect(() => {
    return () => {
      if (curlCopyTimerRef.current) {
        clearTimeout(curlCopyTimerRef.current);
      }
      if (replayCopyTimerRef.current) {
        clearTimeout(replayCopyTimerRef.current);
      }
      if (idempotencyCopyTimerRef.current) {
        clearTimeout(idempotencyCopyTimerRef.current);
      }
    };
  }, []);

  const engineUrl = getEngineUrl();

  const currentPath = event
    ? event.path
    : probeResult
    ? (() => {
        try {
          return new URL(probeResult.url).pathname;
        } catch {
          return "/";
        }
      })()
    : "/";
  const currentQuery = event ? event.query : "";
  const currentMethod = event
    ? event.method
    : probeResult
    ? probeResult.method
    : "GET";
  const currentStatus = event
    ? event.status_code
    : probeResult
    ? probeResult.status
    : 200;
  const currentDuration = event
    ? event.duration_ms
    : probeResult
    ? probeResult.durationMs
    : 0;
  const isChaos = event
    ? event.chaos_injected
    : Boolean(probeResult?.chaosInjected);
  const requestId =
    event?.request_id || probeResult?.headers?.["x-request-id"] || "";
  const contentType =
    event?.content_type ||
    probeResult?.contentType ||
    probeResult?.headers?.["content-type"] ||
    "—";
  const fullUrl = `${engineUrl}${currentPath}${
    currentQuery ? `?${currentQuery}` : ""
  }`;
  const currentEventKey = event ? `${event.id}:${event.request_id ?? ""}` : "";
  const isReplaying =
    replayState.loading && replayState.eventKey === currentEventKey;
  const replayResult =
    replayState.eventKey === currentEventKey ? replayState.result : null;
  const replayError =
    replayState.eventKey === currentEventKey ? replayState.error : null;
  const replayViewMode: "body" | "diff" =
    replayState.eventKey === currentEventKey ? replayState.viewMode : "body";
  const idempotencyKey = getIdempotencyKey(event, probeResult?.headers);
  const isIdempotentHit = isIdempotencyReplayed(event, probeResult?.headers);
  const isReplayIdempotentHit = replayResult
    ? isIdempotencyReplayed(null, replayResult.headers)
    : false;
  const liveActionsDisabled = isOffline || isPreviewMode;
  const isRecursiveReplay = isReplayTrafficPath(currentPath);
  const replayTargetId = event
    ? event.request_id || (!event.id.startsWith("probe-") ? event.id : "")
    : "";
  const hasReplayTarget = Boolean(replayTargetId);
  const replayDisabled =
    liveActionsDisabled || isReplaying || isRecursiveReplay || !hasReplayTarget;
  const replayTooltip = liveActionsDisabled
    ? "Local SEPBox engine required to replay requests"
    : isRecursiveReplay
    ? "Cannot replay a /admin/traffic/.../replay call"
    : !hasReplayTarget
    ? "No captured traffic ID available to replay"
    : "Replay captured request via engine";

  const formattedReplayBody = useMemo(() => {
    if (!replayResult) {
      return { text: "", isValidJson: false, parsedValue: null as unknown };
    }
    if (replayResult.is_json) {
      const serialized = JSON.stringify(replayResult.body, null, 2) ?? "null";
      return {
        text: serialized,
        isValidJson: true,
        parsedValue: replayResult.body,
      };
    }
    if (typeof replayResult.body === "string") {
      try {
        const parsed: unknown = JSON.parse(replayResult.body);
        return {
          text: JSON.stringify(parsed, null, 2),
          isValidJson: true,
          parsedValue: parsed,
        };
      } catch {
        return {
          text: replayResult.body,
          isValidJson: false,
          parsedValue: null as unknown,
        };
      }
    }
    if (replayResult.body === null || replayResult.body === undefined) {
      return { text: "", isValidJson: false, parsedValue: null as unknown };
    }
    return {
      text: JSON.stringify(replayResult.body, null, 2),
      isValidJson: true,
      parsedValue: replayResult.body,
    };
  }, [replayResult]);

  const originalBodyText = probeResult?.body ?? event?.response_body ?? null;

  const replayComparison = useMemo(() => {
    if (!replayResult) return null;
    const statusChanged = replayResult.status_code !== currentStatus;
    const latencyDeltaMs = replayResult.duration_ms - currentDuration;

    if (originalBodyText === null) {
      return {
        statusChanged,
        latencyDeltaMs,
        hasOriginalBody: false as const,
        bodiesIdentical: false,
        diffLines: [] as ReturnType<typeof computeLineDiff>,
        addedCount: 0,
        removedCount: 0,
      };
    }

    const origNorm = normalizeBodyForComparison(originalBodyText);
    const repNorm = normalizeBodyForComparison(formattedReplayBody.text);
    const bodiesIdentical = origNorm.canonical === repNorm.canonical;
    const diffLines = bodiesIdentical
      ? []
      : computeLineDiff(origNorm.pretty, repNorm.pretty);
    let addedCount = 0;
    let removedCount = 0;
    for (const line of diffLines) {
      if (line.type === "added") addedCount++;
      else if (line.type === "removed") removedCount++;
    }

    return {
      statusChanged,
      latencyDeltaMs,
      hasOriginalBody: true as const,
      bodiesIdentical,
      diffLines,
      addedCount,
      removedCount,
    };
  }, [
    replayResult,
    currentStatus,
    currentDuration,
    originalBodyText,
    formattedReplayBody.text,
  ]);

  const handleReplay = async () => {
    if (liveActionsDisabled || !replayTargetId || isRecursiveReplay || isReplaying) {
      return;
    }
    const targetKey = currentEventKey;
    setReplayState({
      eventKey: targetKey,
      loading: true,
      result: null,
      error: null,
      viewMode: "body",
    });
    try {
      const result = await replayTrafficRequest(replayTargetId);
      setReplayState((prev) =>
        prev.eventKey === targetKey
          ? {
              eventKey: targetKey,
              loading: false,
              result,
              error: null,
              viewMode: "body",
            }
          : prev
      );
      if (result.replayed_entry_id) {
        await onReplaySuccess?.(result);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      setReplayState((prev) =>
        prev.eventKey === targetKey
          ? {
              eventKey: targetKey,
              loading: false,
              result: null,
              error: message,
              viewMode: "body",
            }
          : prev
      );
    }
  };

  const handleDismissReplay = () => {
    setReplayState({
      eventKey: "",
      loading: false,
      result: null,
      error: null,
      viewMode: "body",
    });
  };

  const handleSetReplayViewMode = (mode: "body" | "diff") => {
    setReplayState((prev) =>
      prev.eventKey === currentEventKey ? { ...prev, viewMode: mode } : prev
    );
  };

  const handleCopyIdempotencyKey = () => {
    if (!idempotencyKey) return;
    navigator.clipboard.writeText(idempotencyKey);
    setCopiedIdempotencyKey(true);
    if (idempotencyCopyTimerRef.current) {
      clearTimeout(idempotencyCopyTimerRef.current);
    }
    idempotencyCopyTimerRef.current = setTimeout(() => {
      setCopiedIdempotencyKey(false);
    }, 1800);
  };

  const handleCopyReplayBody = () => {
    if (!formattedReplayBody.text) return;
    navigator.clipboard.writeText(formattedReplayBody.text);
    setCopiedReplayBody(true);
    if (replayCopyTimerRef.current) {
      clearTimeout(replayCopyTimerRef.current);
    }
    replayCopyTimerRef.current = setTimeout(() => {
      setCopiedReplayBody(false);
    }, 1800);
  };

  const curlCommand = useMemo(() => {
    if (!event && !probeResult) return "";
    const requestHeaders: Record<string, string> = {};
    if (event?.request_headers) {
      Object.assign(requestHeaders, event.request_headers);
    }
    if (event?.headers) {
      for (const [key, value] of Object.entries(event.headers)) {
        if (
          !Object.keys(requestHeaders).some(
            (existing) => existing.toLowerCase() === key.toLowerCase()
          )
        ) {
          requestHeaders[key] = value;
        }
      }
    }
    if (probeResult?.headers) {
      for (const [key, value] of Object.entries(probeResult.headers)) {
        const lower = key.toLowerCase();
        if (
          (lower === "authorization" || lower === "idempotency-key") &&
          !Object.keys(requestHeaders).some(
            (existing) => existing.toLowerCase() === lower
          )
        ) {
          requestHeaders[key] = value;
        }
      }
    }
    return buildCurlCommand(
      {
        method: currentMethod,
        path: currentPath,
        query: currentQuery,
        request_headers: requestHeaders,
        content_type:
          currentMethod !== "GET" &&
          currentMethod !== "HEAD" &&
          contentType !== "—"
            ? contentType
            : undefined,
        idempotency_key: idempotencyKey,
        request_body: event?.request_body,
      },
      engineUrl
    );
  }, [
    event,
    probeResult,
    currentMethod,
    currentPath,
    currentQuery,
    contentType,
    idempotencyKey,
    engineUrl,
  ]);

  const headerEntries = useMemo(() => {
    if (probeResult?.headers && Object.keys(probeResult.headers).length > 0) {
      return Object.entries(probeResult.headers);
    }
    const derived: [string, string][] = [];
    if (contentType && contentType !== "—") {
      derived.push(["content-type", contentType]);
    }
    if (requestId) {
      derived.push(["x-request-id", requestId]);
    }
    if (idempotencyKey) {
      derived.push(["idempotency-key", idempotencyKey]);
    }
    if (isIdempotentHit) {
      derived.push(["x-idempotency-replayed", "true"]);
    }
    if (isChaos) {
      derived.push(["x-sepbox-chaos-injected", "true"]);
    }
    return derived;
  }, [
    probeResult,
    contentType,
    requestId,
    idempotencyKey,
    isIdempotentHit,
    isChaos,
  ]);

  const stellarArtifacts = useMemo(() => {
    if (!event && !probeResult) {
      return { jwt: null, entities: [] };
    }
    return extractStellarArtifacts({
      path: currentPath,
      query: currentQuery,
      url: probeResult?.url,
      headers: probeResult?.headers,
      body: probeResult?.body,
    });
  }, [event, probeResult, currentPath, currentQuery]);

  const triggerCopyCurl = useCallback(() => {
    if (!curlCommand) return;
    navigator.clipboard.writeText(curlCommand);
    setCopiedCurl(true);
    if (curlCopyTimerRef.current) {
      clearTimeout(curlCopyTimerRef.current);
    }
    curlCopyTimerRef.current = setTimeout(() => {
      setCopiedCurl(false);
    }, 1500);
  }, [curlCommand]);

  useEffect(() => {
    if (!event && !probeResult) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      if (isTextInputEvent(e)) return;
      if ((e.key === "c" || e.key === "C") && !e.repeat) {
        e.preventDefault();
        triggerCopyCurl();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [event, probeResult, triggerCopyCurl]);

  // Empty State (flush h-10 header aligned with all 3 panes)
  if (!event && !probeResult) {
    const signingKey = anchor?.signing_public_key || "";
    const shortKey = signingKey
      ? `${signingKey.slice(0, 8)}...${signingKey.slice(-8)}`
      : "—";

    return (
      <div className="flex h-full flex-col justify-between bg-panel text-text-primary font-sans text-xs">
        <div className="flex h-10 shrink-0 items-center justify-between border-b border-border-subtle bg-canvas px-3">
          <span className="font-sans text-[11px] font-semibold text-text-secondary">
            Inspector
          </span>
          <span className="font-mono text-[10px] text-text-muted">
            {isPreviewMode
              ? "preview://sample-data"
              : isOffline
              ? "engine://offline"
              : anchor?.home_domain || "localhost:8000"}
          </span>
        </div>

        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          <div className="w-full max-w-[280px] space-y-4">
            <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-[4px] border border-border-subtle bg-canvas text-text-muted">
              <Terminal className="h-4 w-4" strokeWidth={1.75} />
            </div>

            <div className="space-y-1">
              <p className="font-sans text-xs font-medium text-text-primary">
                No request selected
              </p>
              <p className="font-sans text-[11px] leading-relaxed text-text-muted">
                Select a row from the traffic stream or navigate with{" "}
                <span className="whitespace-nowrap">
                  <kbd className="rounded-[3px] border border-border-subtle bg-canvas px-1 font-mono text-[10px] text-text-secondary">
                    j
                  </kbd>{" "}
                  /{" "}
                  <kbd className="rounded-[3px] border border-border-subtle bg-canvas px-1 font-mono text-[10px] text-text-secondary">
                    k
                  </kbd>
                </span>{" "}
                to inspect headers, payload, and cURL.
              </p>
            </div>

            {signingKey && (
              <div className="flex items-center justify-between rounded-[4px] border border-border-subtle bg-canvas px-2.5 py-1.5 text-left">
                <div className="min-w-0">
                  <span className="block font-sans text-[9px] uppercase tracking-wider text-text-muted">
                    Anchor Signer
                  </span>
                  <span className="mono-data text-[11px] text-text-secondary">
                    {shortKey}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(signingKey);
                    setCopiedKey(true);
                    setTimeout(() => setCopiedKey(false), 1800);
                  }}
                  title="Copy Ed25519 public key"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-[3px] text-text-muted hover:bg-elevated hover:text-text-primary cursor-pointer"
                >
                  {copiedKey ? (
                    <Check
                      className="h-3.5 w-3.5 text-status-2xx"
                      strokeWidth={1.75}
                    />
                  ) : (
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="shrink-0 border-t border-border-subtle bg-canvas px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-text-muted">
            <span className="whitespace-nowrap">
              <kbd className="rounded-[3px] border border-border-subtle bg-panel px-1 text-text-secondary">
                j / k
              </kbd>{" "}
              Move
            </span>
            <span className="whitespace-nowrap">
              <kbd className="rounded-[3px] border border-border-subtle bg-panel px-1 text-text-secondary">
                /
              </kbd>{" "}
              Filter
            </span>
            <span className="whitespace-nowrap">
              <kbd className="rounded-[3px] border border-border-subtle bg-panel px-1 text-text-secondary">
                c
              </kbd>{" "}
              cURL
            </span>
            <span className="whitespace-nowrap">
              <kbd className="rounded-[3px] border border-border-subtle bg-panel px-1 text-text-secondary">
                P
              </kbd>{" "}
              Pause
            </span>
            <span className="whitespace-nowrap">
              <kbd className="rounded-[3px] border border-border-subtle bg-panel px-1 text-text-secondary">
                Esc
              </kbd>{" "}
              Clear
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <Tooltip.Provider delayDuration={200}>
      <div className="flex h-full min-h-0 flex-col bg-panel text-text-primary font-sans text-xs overflow-hidden">
        {/* 1. Flush h-10 (40px) Inspector Header */}
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-canvas px-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="mono-data shrink-0 rounded-[3px] border border-border-subtle bg-elevated px-1.5 py-0.5 text-[10px] font-semibold text-text-primary">
              {currentMethod}
            </span>
            <span
              className="mono-data truncate text-xs font-medium text-text-primary"
              title={fullUrl}
            >
              {currentPath}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <span
                  className={cn(
                    "inline-flex",
                    replayDisabled && !isReplaying && "cursor-not-allowed"
                  )}
                >
                  <button
                    type="button"
                    onClick={handleReplay}
                    disabled={replayDisabled}
                    aria-label="Replay captured request"
                    className={cn(
                      "inline-flex h-6 items-center gap-1 rounded-[4px] border px-2 font-sans text-[11px] font-medium transition-colors",
                      replayDisabled
                        ? "pointer-events-none border-border-subtle bg-panel text-text-muted opacity-50"
                        : "border-border-subtle bg-elevated text-text-primary hover:border-border-strong hover:bg-panel cursor-pointer"
                    )}
                  >
                    <RotateCw
                      className={cn(
                        "h-3 w-3 text-accent",
                        isReplaying && "animate-spin"
                      )}
                      strokeWidth={1.75}
                    />
                    <span>{isReplaying ? "Replaying..." : "Replay"}</span>
                  </button>
                </span>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  side="bottom"
                  align="end"
                  sideOffset={6}
                  className="z-[60] max-w-xs rounded-[4px] border border-border-strong bg-panel px-2.5 py-1.5 font-sans text-[11px] leading-snug text-text-secondary"
                >
                  {replayTooltip}
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>

            <button
              type="button"
              onClick={triggerCopyCurl}
              title="Copy request as cURL (Shortcut: C)"
              className="inline-flex h-6 items-center gap-1 rounded-[4px] border border-border-subtle bg-panel px-2 font-sans text-[11px] font-medium text-text-secondary transition-colors hover:border-border-strong hover:bg-elevated hover:text-text-primary cursor-pointer"
            >
              {copiedCurl ? (
                <Check className="h-3 w-3 text-status-2xx" strokeWidth={1.75} />
              ) : (
                <Copy className="h-3 w-3" strokeWidth={1.75} />
              )}
              <span>{copiedCurl ? "Copied" : "Copy cURL"}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Deselect request"
              title="Deselect request (Esc)"
              className="inline-flex h-6 w-6 items-center justify-center rounded-[4px] border border-transparent text-text-secondary transition-colors hover:border-border-subtle hover:bg-elevated hover:text-text-primary cursor-pointer"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>

      {/* 2. Request Summary Telemetry Strip (Status, Latency, X-Request-ID, Chaos) */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-panel px-3 py-2.5 font-mono text-[11px]">
        <div className="flex items-center gap-2.5 tabular-nums">
          <span
            className={cn(
              "rounded-[3px] border border-border-subtle bg-canvas px-1.5 py-0.5 font-semibold",
              getStatusColorClass(currentStatus)
            )}
          >
            {currentStatus}
          </span>
          <span className="text-text-secondary">
            {currentDuration.toFixed(1)} ms
          </span>
          {isChaos && (
            <span className="rounded-[3px] border border-chaos-armed/40 bg-chaos-armed/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-chaos-armed">
              CHAOS
            </span>
          )}
        </div>

        {requestId && (
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(requestId);
              setCopiedReqId(true);
              setTimeout(() => setCopiedReqId(false), 1800);
            }}
            title={`Copy X-Request-ID: ${requestId}`}
            className="inline-flex items-center gap-1 rounded-[3px] border border-border-subtle bg-canvas px-1.5 py-0.5 text-[10px] text-text-muted transition-colors hover:border-border-strong hover:text-text-primary cursor-pointer"
          >
            <span className="truncate max-w-[110px]">{requestId}</span>
            {copiedReqId ? (
              <Check
                className="h-2.5 w-2.5 text-status-2xx"
                strokeWidth={1.75}
              />
            ) : (
              <Copy className="h-2.5 w-2.5" strokeWidth={1.75} />
            )}
          </button>
        )}
      </div>

      {/* 2.25. Idempotency Metadata Strip */}
      {(idempotencyKey || isIdempotentHit) && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-panel px-3 py-1.5 font-mono text-[11px]">
          {idempotencyKey ? (
            <button
              type="button"
              onClick={handleCopyIdempotencyKey}
              title={`Idempotency-Key: ${idempotencyKey} (click to copy)`}
              className="inline-flex min-w-0 items-center gap-1.5 rounded-[3px] border border-border-subtle bg-canvas px-1.5 py-0.5 text-[10px] text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary cursor-pointer"
            >
              <KeyRound
                className="h-2.5 w-2.5 shrink-0 text-accent"
                strokeWidth={1.75}
              />
              <span className="shrink-0 font-sans text-text-muted">
                Idempotency-Key
              </span>
              <span className="max-w-[150px] truncate text-text-primary">
                {idempotencyKey}
              </span>
              {copiedIdempotencyKey ? (
                <Check
                  className="h-2.5 w-2.5 shrink-0 text-status-2xx"
                  strokeWidth={1.75}
                />
              ) : (
                <Copy
                  className="h-2.5 w-2.5 shrink-0 text-text-muted"
                  strokeWidth={1.75}
                />
              )}
            </button>
          ) : (
            <span />
          )}

          {isIdempotentHit && (
            <span
              className="inline-flex shrink-0 items-center rounded-[3px] border border-status-2xx/35 bg-status-2xx/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide text-status-2xx"
              title="Served from Idempotency-Key cache (X-Idempotency-Replayed: true)"
            >
              Idempotent Cache Hit
            </span>
          )}
        </div>
      )}

      {/* 2.5. Stellar Artifacts (SEP-10 JWT Quick-Decode & Entity Deep-Links) */}
      <StellarArtifactsStrip artifacts={stellarArtifacts} />

      {/* 2.75. Inline Replay Error Alert / Result Preview */}
      {replayError && (
        <div
          role="alert"
          className="shrink-0 border-b border-border-subtle bg-[#0B0B0E] px-3 py-2"
        >
          <div className="flex items-start justify-between gap-2 rounded-[4px] border border-status-5xx/40 bg-status-5xx/[0.06] px-2.5 py-2">
            <div className="flex min-w-0 items-start gap-2">
              <AlertTriangle
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-5xx"
                strokeWidth={1.75}
              />
              <div className="min-w-0 space-y-0.5">
                <p className="font-sans text-[11px] font-semibold text-status-5xx">
                  Replay Failed
                </p>
                <p className="break-words font-mono text-[11px] leading-snug text-text-primary">
                  {replayError}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleDismissReplay}
              aria-label="Dismiss replay error"
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[3px] text-text-muted transition-colors hover:bg-elevated hover:text-text-primary cursor-pointer"
            >
              <X className="h-3 w-3" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      )}

      {replayResult && replayComparison && (
        <div className="shrink-0 border-b border-border-subtle bg-[#0B0B0E] px-3 py-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
              <span className="font-sans text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                Replay Result
              </span>

              {replayComparison.statusChanged ? (
                <span
                  className="inline-flex items-center gap-1 rounded-[3px] border border-accent/40 bg-accent/10 px-1.5 py-0.5 font-semibold"
                  title={`Status changed from ${currentStatus} to ${replayResult.status_code}`}
                >
                  <span className={getStatusColorClass(currentStatus)}>
                    {currentStatus}
                  </span>
                  <span className="text-text-muted">→</span>
                  <span
                    className={getStatusColorClass(replayResult.status_code)}
                  >
                    {replayResult.status_code}
                  </span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <span
                    className={cn(
                      "rounded-[3px] border border-border-subtle bg-canvas px-1.5 py-0.5 font-semibold",
                      getStatusColorClass(replayResult.status_code)
                    )}
                  >
                    {replayResult.status_code}
                  </span>
                  <span className="font-sans text-[10px] text-text-muted">
                    (unchanged)
                  </span>
                </span>
              )}

              <span className="text-text-secondary">
                {replayResult.duration_ms.toFixed(1)} ms
              </span>

              <span
                className={cn(
                  "rounded-[3px] border px-1.5 py-0.5 text-[10px] font-medium",
                  replayComparison.latencyDeltaMs < -0.05
                    ? "border-status-2xx/30 bg-status-2xx/10 text-status-2xx"
                    : replayComparison.latencyDeltaMs > 0.05
                    ? "border-status-4xx/30 bg-status-4xx/10 text-status-4xx"
                    : "border-border-subtle bg-canvas text-text-muted"
                )}
                title={`Latency delta vs. original (${currentDuration.toFixed(
                  1
                )} ms)`}
              >
                {formatLatencyDelta(replayComparison.latencyDeltaMs)}
              </span>

              {replayResult.chaos_injected && (
                <span className="rounded-[3px] border border-chaos-armed/40 bg-chaos-armed/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-chaos-armed">
                  CHAOS
                </span>
              )}

              {isReplayIdempotentHit && (
                <span
                  className="rounded-[3px] border border-status-2xx/35 bg-status-2xx/10 px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-status-2xx"
                  title="Replay response served from Idempotency-Key cache (X-Idempotency-Replayed: true)"
                >
                  Idempotent Cache Hit
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {formattedReplayBody.text && (
                <button
                  type="button"
                  onClick={handleCopyReplayBody}
                  aria-label="Copy replay response body"
                  className="inline-flex h-5 items-center gap-1 rounded-[3px] border border-border-subtle bg-panel px-1.5 font-sans text-[10px] text-text-secondary transition-colors hover:border-border-strong hover:bg-elevated hover:text-text-primary cursor-pointer"
                >
                  {copiedReplayBody ? (
                    <Check
                      className="h-2.5 w-2.5 text-status-2xx"
                      strokeWidth={1.75}
                    />
                  ) : (
                    <Copy className="h-2.5 w-2.5" strokeWidth={1.75} />
                  )}
                  <span>{copiedReplayBody ? "Copied" : "Copy"}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleDismissReplay}
                aria-label="Dismiss replay result"
                className="inline-flex h-5 w-5 items-center justify-center rounded-[3px] text-text-muted transition-colors hover:bg-elevated hover:text-text-primary cursor-pointer"
              >
                <X className="h-3 w-3" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {/* Body Comparison Indicator & Replayed Body / Diff Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {!replayComparison.hasOriginalBody ? (
              <span className="font-sans text-[10px] text-text-muted">
                Original response body not captured for comparison
              </span>
            ) : replayComparison.bodiesIdentical ? (
              <span className="inline-flex items-center gap-1 font-sans text-[10px] font-medium text-status-2xx">
                <Check className="h-3 w-3" strokeWidth={2} />
                <span>Identical response body</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-sans text-[10px] font-medium text-status-4xx">
                <span className="h-1.5 w-1.5 rounded-full bg-status-4xx" />
                <span>Response body changed</span>
                <span className="mono-data text-[10px] text-text-muted">
                  (+{replayComparison.addedCount} / -
                  {replayComparison.removedCount})
                </span>
              </span>
            )}

            {replayComparison.hasOriginalBody &&
              !replayComparison.bodiesIdentical && (
                <div
                  role="group"
                  aria-label="Replay response view mode"
                  className="inline-flex items-center overflow-hidden rounded-[3px] border border-border-subtle bg-canvas font-sans text-[10px]"
                >
                  <button
                    type="button"
                    onClick={() => handleSetReplayViewMode("body")}
                    className={cn(
                      "px-2 py-0.5 transition-colors cursor-pointer",
                      replayViewMode === "body"
                        ? "bg-elevated font-medium text-text-primary"
                        : "text-text-muted hover:text-text-secondary"
                    )}
                  >
                    Replayed Body
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetReplayViewMode("diff")}
                    className={cn(
                      "border-l border-border-subtle px-2 py-0.5 transition-colors cursor-pointer",
                      replayViewMode === "diff"
                        ? "bg-elevated font-medium text-text-primary"
                        : "text-text-muted hover:text-text-secondary"
                    )}
                  >
                    Diff Lines
                  </button>
                </div>
              )}
          </div>

          {replayViewMode === "diff" &&
          replayComparison.hasOriginalBody &&
          !replayComparison.bodiesIdentical ? (
            <div className="max-h-44 overflow-auto rounded-[4px] border border-border-subtle bg-canvas py-1 font-mono text-[11px] leading-relaxed select-text">
              {replayComparison.diffLines.map((line, idx) => (
                <div
                  key={idx}
                  className={cn(
                    "whitespace-pre px-2.5",
                    line.type === "removed" &&
                      "bg-status-5xx/10 text-status-5xx",
                    line.type === "added" &&
                      "bg-status-2xx/10 text-status-2xx",
                    line.type === "equal" && "text-text-muted"
                  )}
                >
                  <span className="mr-2 inline-block w-2.5 select-none opacity-75">
                    {line.type === "removed"
                      ? "-"
                      : line.type === "added"
                      ? "+"
                      : " "}
                  </span>
                  {line.text}
                </div>
              ))}
            </div>
          ) : (
            <pre className="max-h-40 overflow-auto rounded-[4px] border border-border-subtle bg-canvas p-2.5 font-mono text-[11px] leading-relaxed text-text-primary select-text">
              {formattedReplayBody.isValidJson ? (
                <code>
                  {renderJsonValue(formattedReplayBody.parsedValue, 0)}
                </code>
              ) : formattedReplayBody.text ? (
                <code>{formattedReplayBody.text}</code>
              ) : (
                <code className="text-text-muted">(empty response body)</code>
              )}
            </pre>
          )}
        </div>
      )}

      {/* 3. Unified Underline Tab Bar (matching left Chaos | Webhooks bar) */}
      <Tabs.Root
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as InspectorTab)}
        className="shrink-0"
      >
        <Tabs.List
          aria-label="Request inspector sections"
          className="flex w-full shrink-0 divide-x divide-border-subtle border-b border-border-subtle bg-canvas"
        >
          {TAB_OPTIONS.map((tab) => (
            <Tabs.Trigger
              key={tab.value}
              value={tab.value}
              className="relative flex flex-1 items-center justify-center px-3 py-2 font-sans text-xs font-medium text-text-secondary transition-colors hover:text-text-primary data-[state=active]:text-text-primary data-[state=active]:after:absolute data-[state=active]:after:inset-x-0 data-[state=active]:after:bottom-0 data-[state=active]:after:h-[2px] data-[state=active]:after:bg-accent focus:outline-none cursor-pointer"
            >
              <span>{tab.label}</span>
            </Tabs.Trigger>
          ))}
        </Tabs.List>
      </Tabs.Root>

      {/* 4. Tab Content Area */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2.5">
        {activeTab === "overview" && (
          <div className="space-y-3">
            <div className="overflow-hidden rounded-[4px] border border-border-subtle bg-[#0B0B0E] divide-y divide-border-subtle">
              <div className="flex items-start justify-between gap-3 px-3 py-2.5">
                <span className="shrink-0 font-sans text-[11px] text-text-muted">
                  Target URL
                </span>
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className="mono-data truncate text-[11px] text-text-primary"
                    title={fullUrl}
                  >
                    {fullUrl}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(fullUrl);
                      setCopiedUrl(true);
                      setTimeout(() => setCopiedUrl(false), 1800);
                    }}
                    className="shrink-0 text-text-muted hover:text-text-primary cursor-pointer"
                    title="Copy full URL"
                  >
                    {copiedUrl ? (
                      <Check
                        className="h-3 w-3 text-status-2xx"
                        strokeWidth={1.75}
                      />
                    ) : (
                      <Copy className="h-3 w-3" strokeWidth={1.75} />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="font-sans text-[11px] text-text-muted">
                  Status
                </span>
                <span
                  className={cn(
                    "mono-data text-[11px] font-semibold",
                    getStatusColorClass(currentStatus)
                  )}
                >
                  {currentStatus}{" "}
                  {probeResult?.statusText
                    ? probeResult.statusText
                    : currentStatus >= 200 && currentStatus < 300
                    ? "OK"
                    : ""}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="font-sans text-[11px] text-text-muted">
                  Latency
                </span>
                <span className="mono-data text-[11px] text-text-primary">
                  {currentDuration.toFixed(1)} ms
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="font-sans text-[11px] text-text-muted">
                  Timestamp
                </span>
                <span className="mono-data text-[11px] text-text-secondary">
                  {formatTimestampMs(
                    event?.timestamp || probeResult?.timestamp || ""
                  )}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="font-sans text-[11px] text-text-muted">
                  X-Request-ID
                </span>
                <span className="mono-data truncate text-[11px] text-text-secondary">
                  {requestId || "—"}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="font-sans text-[11px] text-text-muted">
                  Content-Type
                </span>
                <span className="mono-data truncate text-[11px] text-text-secondary">
                  {contentType}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="font-sans text-[11px] text-text-muted">
                  Fault Injection
                </span>
                <span
                  className={cn(
                    "mono-data text-[11px] font-semibold",
                    isChaos ? "text-chaos-armed" : "text-text-muted"
                  )}
                >
                  {isChaos ? "CHAOS INJECTED" : "CLEAN"}
                </span>
              </div>
            </div>

            {currentMethod === "GET" &&
              (liveActionsDisabled ? (
                <Tooltip.Root>
                  <Tooltip.Trigger asChild>
                    <span className="flex w-full cursor-not-allowed">
                      <button
                        type="button"
                        disabled
                        className="pointer-events-none inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-[4px] border border-border-subtle bg-elevated px-3 font-sans text-xs font-medium text-text-primary opacity-40"
                      >
                        <Play
                          className="h-3 w-3 text-accent"
                          strokeWidth={1.75}
                        />
                        <span>Replay GET Probe</span>
                      </button>
                    </span>
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content
                      side="top"
                      sideOffset={6}
                      className="z-[60] max-w-xs rounded-[4px] border border-border-strong bg-panel px-2.5 py-1.5 font-sans text-[11px] leading-snug text-text-secondary"
                    >
                      Local SEPBox engine required to probe endpoints.
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>
              ) : (
                <button
                  type="button"
                  onClick={() => onFireProbe(currentPath)}
                  className="inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-[4px] border border-border-subtle bg-elevated px-3 font-sans text-xs font-medium text-text-primary transition-colors hover:border-border-strong cursor-pointer"
                >
                  <Play className="h-3 w-3 text-accent" strokeWidth={1.75} />
                  <span>Replay GET Probe</span>
                </button>
              ))}
          </div>
        )}

        {activeTab === "headers" && (
          <div className="overflow-hidden rounded-[4px] border border-border-subtle bg-[#0B0B0E] divide-y divide-border-subtle">
            {headerEntries.length === 0 ? (
              <div className="px-3 py-4 text-center font-sans text-[11px] text-text-muted">
                No captured response headers for this event.
              </div>
            ) : (
              headerEntries.map(([key, value]) => (
                <div
                  key={key}
                  className="grid grid-cols-[minmax(110px,38%)_1fr] gap-2 px-2.5 py-1.5 font-mono text-[11px]"
                >
                  <span className="truncate text-text-muted" title={key}>
                    {key}
                  </span>
                  <span
                    className="break-all text-text-primary select-text"
                    title={value}
                  >
                    {value}
                  </span>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === "body" && (
          <>
            {probeResult?.body ? (
              <CodeBlock
                content={probeResult.body}
                isJson={probeResult.isJson}
                copied={copiedBody}
                onCopy={() => {
                  navigator.clipboard.writeText(probeResult.body);
                  setCopiedBody(true);
                  setTimeout(() => setCopiedBody(false), 1800);
                }}
              />
            ) : (
              <div className="rounded-[4px] border border-border-subtle bg-[#0B0B0E] p-4 text-center space-y-2.5">
                <p className="font-sans text-[11px] text-text-muted">
                  External traffic event captured without a cached response body.
                </p>
                {currentMethod === "GET" &&
                  (liveActionsDisabled ? (
                    <Tooltip.Root>
                      <Tooltip.Trigger asChild>
                        <span className="inline-flex cursor-not-allowed">
                          <button
                            type="button"
                            disabled
                            className="pointer-events-none inline-flex h-7 items-center gap-1.5 rounded-[4px] border border-border-subtle bg-panel px-2.5 font-sans text-[11px] font-medium text-text-primary opacity-40"
                          >
                            <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                            <span>Probe GET Response</span>
                          </button>
                        </span>
                      </Tooltip.Trigger>
                      <Tooltip.Portal>
                        <Tooltip.Content
                          side="top"
                          sideOffset={6}
                          className="z-[60] max-w-xs rounded-[4px] border border-border-strong bg-panel px-2.5 py-1.5 font-sans text-[11px] leading-snug text-text-secondary"
                        >
                          Local SEPBox engine required to probe endpoints.
                        </Tooltip.Content>
                      </Tooltip.Portal>
                    </Tooltip.Root>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onFireProbe(currentPath)}
                      className="inline-flex h-7 items-center gap-1.5 rounded-[4px] border border-border-subtle bg-panel px-2.5 font-sans text-[11px] font-medium text-text-primary transition-colors hover:border-border-strong hover:bg-elevated cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                      <span>Probe GET Response</span>
                    </button>
                  ))}
              </div>
            )}
          </>
        )}

        {activeTab === "curl" && (
          <CodeBlock
            content={curlCommand}
            isJson={false}
            copied={copiedCurl}
            onCopy={triggerCopyCurl}
          />
        )}
      </div>
    </div>
    </Tooltip.Provider>
  );
}
