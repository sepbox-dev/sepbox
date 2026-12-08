"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { WebhookDelivery, WebhookSubscription } from "../types";
import {
  createWebhook,
  deleteWebhook,
  EngineMode,
  fetchDeliveries,
  fetchWebhooks,
  replayDelivery,
} from "../lib/api";
import { getSandboxDeliveries, getSandboxWebhooks } from "../lib/sandbox";
import { formatTimestampMs, getStatusColorClass } from "../lib/format";
import { cn } from "../lib/cn";
import SegmentedControl from "./SegmentedControl";

interface WebhooksPanelProps {
  onRefreshOverview?: () => void;
  engineMode?: EngineMode;
  previewMode?: boolean;
}

const EVENT_OPTIONS = [
  { label: "sep24.tx.updated", value: "sep24.transaction.updated" },
  { label: "* (All)", value: "*" },
];

export default function WebhooksPanel({
  onRefreshOverview,
  engineMode = "live",
  previewMode = false,
}: WebhooksPanelProps) {
  const liveDisabled = engineMode !== "live";
  const disabledTooltip =
    "Local SEPBox engine required for webhook mutations and replay.";
  const [subscriptions, setSubscriptions] = useState<WebhookSubscription[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);
  const [loading, setLoading] = useState(false);

  // Registration form
  const [url, setUrl] = useState("");
  const [selectedEvent, setSelectedEvent] = useState(
    "sep24.transaction.updated"
  );
  const [registering, setRegistering] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // One-time secret banner
  const [newlyCreatedSecret, setNewlyCreatedSecret] = useState<{
    id: string;
    secret: string;
  } | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Replay & expand state
  const [replayingId, setReplayingId] = useState<string | null>(null);
  const [replayedId, setReplayedId] = useState<string | null>(null);
  const [expandedDeliveryId, setExpandedDeliveryId] = useState<string | null>(
    null
  );
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const subUrlById = useMemo(() => {
    const map = new Map<string, string>();
    for (const sub of subscriptions) {
      map.set(sub.id, sub.url);
    }
    return map;
  }, [subscriptions]);

  const loadData = useCallback(async () => {
    if (engineMode === "offline") {
      if (previewMode) {
        setSubscriptions(getSandboxWebhooks().subscriptions);
        setDeliveries(getSandboxDeliveries(50).deliveries);
      } else {
        setSubscriptions([]);
        setDeliveries([]);
      }
      return;
    }
    if (engineMode === "connecting") {
      return;
    }
    try {
      setLoading(true);
      const [subsRes, delsRes] = await Promise.all([
        fetchWebhooks(),
        fetchDeliveries(50),
      ]);
      setSubscriptions(subsRes.subscriptions || []);
      setDeliveries(delsRes.deliveries || []);
    } catch {
      // offline transition handled via subscribeEngineMode
    } finally {
      setLoading(false);
    }
  }, [engineMode, previewMode]);

  useEffect(() => {
    void loadData();
    if (engineMode !== "live") return;
    const interval = setInterval(() => {
      void loadData();
    }, 4000);
    return () => clearInterval(interval);
  }, [loadData, engineMode]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (liveDisabled) return;
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      setFormError("Webhook URL must start with http:// or https://");
      return;
    }

    setRegistering(true);
    setFormError(null);
    try {
      const res = await createWebhook({
        url: url.trim(),
        events: [selectedEvent],
        enabled: true,
      });

      if (res.secret) {
        setNewlyCreatedSecret({ id: res.id, secret: res.secret });
      }

      setUrl("");
      setActionFeedback("Webhook subscription added.");
      await loadData();
      onRefreshOverview?.();
      setTimeout(() => setActionFeedback(null), 2500);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setRegistering(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (liveDisabled) return;
    try {
      await deleteWebhook(id);
      setSubscriptions((prev) => prev.filter((s) => s.id !== id));
      setActionFeedback("Subscription removed.");
      onRefreshOverview?.();
      setTimeout(() => setActionFeedback(null), 2500);
    } catch (err: unknown) {
      setActionFeedback(
        `Delete failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const handleReplay = async (id: string) => {
    if (liveDisabled) return;
    setReplayingId(id);
    try {
      const updated = await replayDelivery(id);
      setDeliveries((prev) => prev.map((d) => (d.id === id ? updated : d)));
      setReplayedId(id);
      setActionFeedback(
        `Replayed ${id.slice(0, 10)} -> HTTP ${updated.http_status ?? 200}`
      );
      onRefreshOverview?.();
      setTimeout(() => {
        setReplayedId((curr) => (curr === id ? null : curr));
      }, 2000);
      setTimeout(() => setActionFeedback(null), 2800);
    } catch (err: unknown) {
      setActionFeedback(
        `Replay failed: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setReplayingId(null);
    }
  };

  const handleCopySecret = () => {
    if (!newlyCreatedSecret) return;
    navigator.clipboard.writeText(newlyCreatedSecret.secret);
    setCopiedSecret(true);
    setTimeout(() => setCopiedSecret(false), 1800);
  };

  return (
    <Tooltip.Provider delayDuration={200}>
      <div className="flex flex-1 flex-col bg-panel text-text-primary font-sans text-xs overflow-y-auto divide-y divide-border-subtle">
        {liveDisabled && (
          <div className="bg-status-4xx/[0.06] px-3.5 py-2 font-sans text-[11px] text-status-4xx">
            {previewMode
              ? "Preview Data (Engine Offline) — webhook mutations & replay disabled."
              : "Engine offline — connect a local engine to manage webhooks."}
          </div>
        )}
      {/* One-Time Signing Secret Alert */}
      {newlyCreatedSecret && (
        <div className="bg-canvas px-3.5 py-3 space-y-2 border-l-2 border-l-status-4xx">
          <div className="flex items-center justify-between">
            <span className="font-sans text-[10px] font-semibold uppercase tracking-wider text-status-4xx">
              HMAC Signing Secret (One-Time View)
            </span>
            <button
              type="button"
              onClick={() => setNewlyCreatedSecret(null)}
              className="font-sans text-[10px] text-text-muted hover:text-text-primary cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <code className="flex-1 truncate rounded-[3px] border border-border-subtle bg-panel px-2 py-1 font-mono text-[11px] text-text-primary select-all">
              {newlyCreatedSecret.secret}
            </code>
            <button
              type="button"
              onClick={handleCopySecret}
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded-[3px] border border-border-subtle bg-elevated px-2 font-sans text-[11px] font-medium text-text-primary hover:border-border-strong cursor-pointer"
            >
              {copiedSecret ? (
                <Check
                  className="h-3 w-3 text-status-2xx"
                  strokeWidth={1.75}
                />
              ) : (
                <Copy className="h-3 w-3" strokeWidth={1.75} />
              )}
              <span>{copiedSecret ? "Copied" : "Copy"}</span>
            </button>
          </div>
        </div>
      )}

      {/* 1. Register Listener Form */}
      <form onSubmit={handleRegister} className="px-3.5 py-3 space-y-2">
        <span className="block font-sans text-[10px] font-medium uppercase tracking-wider text-text-muted">
          Register Webhook Listener
        </span>
        <input
          type="text"
          required
          disabled={liveDisabled}
          placeholder="http://localhost:9000/webhooks/sepbox"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className="h-7 w-full rounded-[4px] border border-border-subtle bg-canvas px-2.5 font-mono text-[11px] text-text-primary placeholder:text-text-muted focus:border-border-strong focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        />
        <div className="flex items-center justify-between gap-2">
          <SegmentedControl
            options={EVENT_OPTIONS}
            value={selectedEvent}
            onChange={(val) => setSelectedEvent(String(val))}
            disabled={liveDisabled}
            ariaLabel="Webhook event filter"
          />
          {liveDisabled ? (
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <span className="inline-flex cursor-not-allowed">
                  <button
                    type="submit"
                    disabled
                    className="pointer-events-none inline-flex h-7 shrink-0 items-center rounded-[4px] border border-[#F2F2EE] bg-[#F2F2EE] px-2.5 font-sans text-[11px] font-semibold text-[#09090B] opacity-40"
                  >
                    Subscribe
                  </button>
                </span>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  side="top"
                  align="end"
                  sideOffset={6}
                  className="z-50 max-w-xs rounded-[4px] border border-border-strong bg-panel px-2.5 py-1.5 font-sans text-[11px] leading-snug text-text-secondary"
                >
                  {disabledTooltip}
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
          ) : (
            <button
              type="submit"
              disabled={registering}
              className="inline-flex h-7 shrink-0 items-center rounded-[4px] border border-[#F2F2EE] bg-[#F2F2EE] px-2.5 font-sans text-[11px] font-semibold text-[#09090B] transition-colors hover:bg-white disabled:opacity-40 cursor-pointer"
            >
              {registering ? "Adding..." : "Subscribe"}
            </button>
          )}
        </div>
        {formError && (
          <p className="font-sans text-[11px] text-status-5xx">{formError}</p>
        )}
        {actionFeedback && (
          <p className="font-mono text-[11px] text-status-2xx">
            {actionFeedback}
          </p>
        )}
      </form>

      {/* 2. Flat Subscriptions List */}
      <div>
        <div className="flex items-center justify-between border-b border-border-subtle bg-canvas/50 px-3.5 py-2">
          <span className="font-sans text-[10px] font-medium uppercase tracking-wider text-text-muted">
            Subscriptions ({subscriptions.length})
          </span>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1 font-sans text-[10px] text-text-secondary hover:text-text-primary cursor-pointer"
          >
            <RefreshCw
              className={cn("h-2.5 w-2.5", loading && "animate-spin")}
              strokeWidth={1.75}
            />
            <span>Refresh</span>
          </button>
        </div>

        <div className="divide-y divide-border-subtle">
          {subscriptions.length === 0 ? (
            <div className="px-3.5 py-3 text-center font-sans text-[11px] text-text-muted">
              No webhook endpoints registered.
            </div>
          ) : (
            subscriptions.map((sub) => (
              <div
                key={sub.id}
                className="flex items-center justify-between gap-2 px-3.5 py-2 hover:bg-elevated transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-status-2xx" />
                    <span className="mono-data truncate text-[11px] text-text-primary">
                      {sub.url}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-text-muted">
                    <span className="truncate">{sub.events.join(", ")}</span>
                    <span>·</span>
                    <span>{sub.secret_preview || "HMAC-SHA256"}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(sub.id)}
                  disabled={liveDisabled}
                  title={liveDisabled ? disabledTooltip : "Delete subscription"}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[3px] text-text-muted hover:bg-canvas hover:text-status-5xx disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* 3. Flat Hairline-Divided Deliveries & Replay List */}
      <div>
        <div className="flex items-center justify-between border-b border-border-subtle bg-canvas/50 px-3.5 py-2">
          <span className="font-sans text-[10px] font-medium uppercase tracking-wider text-text-muted">
            Deliveries ({deliveries.length})
          </span>
          <span className="font-mono text-[10px] text-text-muted">
            HMAC-SHA256
          </span>
        </div>

        <div className="divide-y divide-border-subtle">
          {deliveries.length === 0 ? (
            <div className="px-3.5 py-4 text-center font-sans text-[11px] text-text-muted">
              No webhook deliveries recorded yet.
            </div>
          ) : (
            deliveries.map((del) => {
              const isDelivered = del.status === "delivered";
              const isExpanded = expandedDeliveryId === del.id;
              const isReplaying = replayingId === del.id;
              const justReplayed = replayedId === del.id;
              const targetUrl =
                subUrlById.get(del.subscription_id) || "webhook-target";
              const statusCode = del.http_status ?? (isDelivered ? 200 : 502);

              return (
                <div key={del.id}>
                  <div className="px-3.5 py-2.5 hover:bg-elevated transition-colors space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedDeliveryId(isExpanded ? null : del.id)
                        }
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                      >
                        {isExpanded ? (
                          <ChevronDown
                            className="h-3 w-3 shrink-0 text-text-muted"
                            strokeWidth={1.75}
                          />
                        ) : (
                          <ChevronRight
                            className="h-3 w-3 shrink-0 text-text-muted"
                            strokeWidth={1.75}
                          />
                        )}
                        <span
                          className={cn(
                            "mono-data shrink-0 text-[11px] font-semibold",
                            getStatusColorClass(statusCode)
                          )}
                        >
                          {del.http_status ?? "ERR"}
                        </span>
                        <span className="mono-data truncate text-[11px] font-medium text-text-primary">
                          {del.event_type}
                        </span>
                      </button>

                      {liveDisabled ? (
                        <Tooltip.Root>
                          <Tooltip.Trigger asChild>
                            <span className="inline-flex cursor-not-allowed">
                              <button
                                type="button"
                                disabled
                                className="pointer-events-none inline-flex h-6 shrink-0 items-center gap-1 rounded-[3px] border border-border-subtle bg-canvas px-2 font-sans text-[10px] font-medium text-text-primary opacity-40"
                              >
                                <RotateCw
                                  className="h-2.5 w-2.5"
                                  strokeWidth={1.75}
                                />
                                <span>Replay</span>
                              </button>
                            </span>
                          </Tooltip.Trigger>
                          <Tooltip.Portal>
                            <Tooltip.Content
                              side="left"
                              sideOffset={6}
                              className="z-50 max-w-xs rounded-[4px] border border-border-strong bg-panel px-2.5 py-1.5 font-sans text-[11px] leading-snug text-text-secondary"
                            >
                              {disabledTooltip}
                            </Tooltip.Content>
                          </Tooltip.Portal>
                        </Tooltip.Root>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleReplay(del.id)}
                          disabled={isReplaying}
                          className={cn(
                            "inline-flex h-6 shrink-0 items-center gap-1 rounded-[3px] border px-2 font-sans text-[10px] font-medium transition-colors cursor-pointer disabled:opacity-40",
                            justReplayed
                              ? "border-status-2xx/40 bg-status-2xx/10 text-status-2xx"
                              : "border-border-subtle bg-canvas text-text-primary hover:border-border-strong hover:bg-panel"
                          )}
                        >
                          {justReplayed ? (
                            <Check className="h-2.5 w-2.5" strokeWidth={2} />
                          ) : (
                            <RotateCw
                              className={cn(
                                "h-2.5 w-2.5",
                                isReplaying && "animate-spin"
                              )}
                              strokeWidth={1.75}
                            />
                          )}
                          <span>
                            {isReplaying
                              ? "Sending"
                              : justReplayed
                              ? "Replayed"
                              : "Replay"}
                          </span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pl-4">
                      <span
                        className="mono-data truncate text-[10px] text-text-secondary"
                        title={targetUrl}
                      >
                        {targetUrl}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className="inline-flex items-center gap-0.5 rounded-[3px] border border-border-subtle bg-canvas px-1 py-px font-mono text-[9px] text-text-secondary"
                          title="Signed with X-SEPBox-Signature HMAC-SHA256"
                        >
                          <ShieldCheck
                            className="h-2.5 w-2.5 text-status-2xx"
                            strokeWidth={1.75}
                          />
                          <span>HMAC-SHA256</span>
                        </span>
                        <span className="mono-data text-[10px] text-text-muted">
                          {formatTimestampMs(del.created_at)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="border-t border-border-subtle bg-[#0B0B0E] px-3.5 py-2.5 space-y-2">
                      <div className="flex items-center justify-between font-mono text-[10px] text-text-muted">
                        <span>TX {del.transaction_id.slice(0, 12)}...</span>
                        <span>Attempts: {del.attempts}</span>
                      </div>

                      <div>
                        <span className="block font-sans text-[9px] font-medium uppercase tracking-wider text-text-muted">
                          X-SEPBox-Signature
                        </span>
                        <code className="mt-0.5 block break-all rounded-[3px] border border-border-subtle bg-canvas px-2 py-1 font-mono text-[10px] text-text-secondary select-all">
                          {del.signature}
                        </code>
                      </div>

                      <div>
                        <span className="block font-sans text-[9px] font-medium uppercase tracking-wider text-text-muted">
                          Payload JSON
                        </span>
                        <pre className="mt-0.5 max-h-36 overflow-auto rounded-[3px] border border-border-subtle bg-canvas p-2 font-mono text-[10px] leading-relaxed text-text-primary select-text">
                          <code>{JSON.stringify(del.payload, null, 2)}</code>
                        </pre>
                      </div>

                      {del.response_body && (
                        <div>
                          <span className="block font-sans text-[9px] font-medium uppercase tracking-wider text-text-muted">
                            Receiver Response
                          </span>
                          <pre className="mt-0.5 max-h-16 overflow-auto rounded-[3px] border border-border-subtle bg-canvas p-2 font-mono text-[10px] text-text-secondary">
                            <code>{del.response_body}</code>
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
    </Tooltip.Provider>
  );
}
