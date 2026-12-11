"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Tabs from "@radix-ui/react-tabs";
import { X } from "lucide-react";
import {
  AdminInfo,
  AdminOverview,
  AdminSummary,
  ChaosSnapshot,
  ComplianceReport,
  ProbeResult,
  TrafficEvent,
  TrafficReplayResponse,
} from "../types";
import {
  clearTraffic,
  EngineMode,
  EngineOfflineError,
  fetchAdminInfo,
  fetchAdminSummary,
  fetchComplianceReport,
  fetchOverview,
  fetchTraffic,
  getEngineMode,
  getEngineUrl,
  probeEndpoint,
  probeEngineReachability,
  retryLiveConnection,
  subscribeEngineMode,
} from "../lib/api";
import {
  computeSummaryFromTraffic,
  getSandboxAdminInfo,
  getSandboxComplianceReport,
  getSandboxOverview,
  getSandboxProbeForEvent,
  getSandboxTraffic,
} from "../lib/sandbox";
import { isTextInputEvent } from "../lib/keyboard";
import Header from "./Header";
import TelemetryStrip from "./TelemetryStrip";
import EngineOfflineBanner from "./EngineOfflineBanner";
import ChaosPanel from "./ChaosPanel";
import WebhooksPanel from "./WebhooksPanel";
import CompliancePanel from "./CompliancePanel";
import TrafficPanel from "./TrafficPanel";
import InspectorPane from "./InspectorPane";
import ProbeModal from "./ProbeModal";
import RequestDrawer from "./RequestDrawer";

function probeCacheKey(method: string, path: string): string {
  return `${method.toUpperCase()}:${path}`;
}

export default function Workbench() {
  const [engineMode, setEngineMode] = useState<EngineMode>(() => getEngineMode());
  const [previewMode, setPreviewMode] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [retryingConnection, setRetryingConnection] = useState(false);
  const [adminInfo, setAdminInfo] = useState<AdminInfo | null>(null);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [summary, setSummary] = useState<AdminSummary | null>(null);
  const [activeTab, setActiveTab] = useState<"chaos" | "webhooks">("chaos");

  // Traffic & Inspector state
  const [events, setEvents] = useState<TrafficEvent[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<TrafficEvent | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [probeCache, setProbeCache] = useState<Record<string, ProbeResult>>({});
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [probingPath, setProbingPath] = useState<string | null>(null);
  const [probingSuite, setProbingSuite] = useState(false);

  // Header dialogs
  const [probeModalOpen, setProbeModalOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  // SEP Compliance Audit state
  const [complianceOpen, setComplianceOpen] = useState(false);
  const [complianceReport, setComplianceReport] =
    useState<ComplianceReport | null>(null);
  const [complianceRunning, setComplianceRunning] = useState(false);
  const [complianceError, setComplianceError] = useState<string | null>(null);
  const complianceAutoRanRef = useRef(false);
  const previewAuditTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  useEffect(() => {
    return () => {
      if (previewAuditTimerRef.current) {
        clearTimeout(previewAuditTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    return subscribeEngineMode((mode) => {
      setEngineMode(mode);
      if (mode === "live") {
        setPreviewMode(false);
        setBannerDismissed(false);
        setSelectedEvent((prev) =>
          prev && prev.id.startsWith("sbx-") ? null : prev
        );
        setProbeCache({});
        setComplianceReport(null);
        setComplianceError(null);
        complianceAutoRanRef.current = false;
      }
    });
  }, []);

  const loadInfo = useCallback(async () => {
    try {
      const info = await fetchAdminInfo();
      setAdminInfo(info);
    } catch {
      // offline transition handled via subscribeEngineMode
    }
  }, []);

  const loadOverview = useCallback(async () => {
    try {
      const data = await fetchOverview();
      setOverview(data);
    } catch {
      // offline transition handled via subscribeEngineMode
    }
  }, []);

  const loadTraffic = useCallback(async () => {
    try {
      const data = await fetchTraffic("", 50);
      setEvents(data.events || []);
    } catch {
      // offline transition handled via subscribeEngineMode
    }
  }, []);

  const loadSummary = useCallback(async () => {
    try {
      const data = await fetchAdminSummary();
      setSummary(data);
    } catch {
      // offline transition handled via subscribeEngineMode
    }
  }, []);

  useEffect(() => {
    if (engineMode === "connecting") {
      void Promise.all([
        loadInfo(),
        loadOverview(),
        loadTraffic(),
        loadSummary(),
      ]);
      return;
    }

    if (engineMode === "live") {
      void Promise.all([
        loadInfo(),
        loadOverview(),
        loadTraffic(),
        loadSummary(),
      ]);
      if (!autoRefresh) return;
      const interval = setInterval(() => {
        void loadOverview();
        void loadTraffic();
        void loadSummary();
      }, 2500);
      return () => clearInterval(interval);
    }

    // engineMode === "offline": periodically probe so Preview Mode auto-exits when engine starts
    if (!autoRefresh) return;
    const interval = setInterval(() => {
      void probeEngineReachability();
    }, 3000);
    return () => clearInterval(interval);
  }, [engineMode, autoRefresh, loadInfo, loadOverview, loadTraffic, loadSummary]);

  const handleRetryConnection = useCallback(async () => {
    setBannerDismissed(false);
    setRetryingConnection(true);
    try {
      const nextMode = await retryLiveConnection();
      if (nextMode === "live") {
        await Promise.all([
          loadInfo(),
          loadOverview(),
          loadTraffic(),
          loadSummary(),
        ]);
      }
    } finally {
      setRetryingConnection(false);
    }
  }, [loadInfo, loadOverview, loadTraffic, loadSummary]);

  const handleEnterPreviewMode = useCallback(() => {
    setPreviewMode(true);
    setAdminInfo(getSandboxAdminInfo());
    setOverview(getSandboxOverview());
    setEvents(getSandboxTraffic("", 50).events);
  }, []);

  const handleExitPreviewMode = useCallback(() => {
    setPreviewMode(false);
    setAdminInfo(null);
    setOverview(null);
    setSummary(null);
    setEvents([]);
    setSelectedEvent(null);
    setDrawerOpen(false);
    setProbeCache({});
    setComplianceReport(null);
    setComplianceError(null);
    complianceAutoRanRef.current = false;
  }, []);

  // Global keyboard shortcuts (P pause/resume, R refresh, Esc deselect, ? shortcuts)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) {
        return;
      }
      if (e.key === "Escape") {
        if (probeModalOpen || shortcutsOpen || drawerOpen) {
          return;
        }
        setSelectedEvent(null);
        return;
      }
      if (isTextInputEvent(e)) {
        return;
      }
      if (e.key === "?" && !e.repeat) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }
      if ((e.key === "p" || e.key === "P") && !e.repeat) {
        e.preventDefault();
        setAutoRefresh((prev) => !prev);
        return;
      }
      if ((e.key === "r" || e.key === "R") && !e.repeat) {
        e.preventDefault();
        if (engineMode === "offline") {
          void handleRetryConnection();
        } else {
          void loadOverview();
          void loadTraffic();
          void loadSummary();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    probeModalOpen,
    shortcutsOpen,
    drawerOpen,
    engineMode,
    handleRetryConnection,
    loadOverview,
    loadTraffic,
    loadSummary,
  ]);

  const engineUrl = getEngineUrl();
  const chaosArmed = Boolean(overview?.chaos?.enabled);
  const isOffline = engineMode === "offline";
  const isPreviewMode = isOffline && previewMode;

  const handleRunComplianceAudit = useCallback(async () => {
    if (isPreviewMode) {
      if (previewAuditTimerRef.current) {
        clearTimeout(previewAuditTimerRef.current);
      }
      setComplianceRunning(true);
      setComplianceError(null);
      previewAuditTimerRef.current = setTimeout(() => {
        previewAuditTimerRef.current = null;
        setComplianceReport(
          getSandboxComplianceReport(overview?.chaos ?? null)
        );
        setComplianceRunning(false);
      }, 140);
      return;
    }

    if (isOffline) {
      return;
    }

    setComplianceRunning(true);
    setComplianceError(null);
    try {
      const report = await fetchComplianceReport();
      setComplianceReport(report);
      void Promise.all([loadOverview(), loadTraffic(), loadSummary()]);
    } catch (err: unknown) {
      if (err instanceof EngineOfflineError) {
        setComplianceError(null);
      } else {
        setComplianceError(
          err instanceof Error
            ? err.message
            : "Failed to run compliance audit."
        );
      }
    } finally {
      setComplianceRunning(false);
    }
  }, [
    isPreviewMode,
    isOffline,
    overview?.chaos,
    loadOverview,
    loadTraffic,
    loadSummary,
  ]);

  useEffect(() => {
    if (!complianceOpen) {
      complianceAutoRanRef.current = false;
      return;
    }
    if (complianceAutoRanRef.current) {
      return;
    }
    if (engineMode === "live" || isPreviewMode) {
      complianceAutoRanRef.current = true;
      void handleRunComplianceAudit();
    }
  }, [complianceOpen, engineMode, isPreviewMode, handleRunComplianceAudit]);

  const handleChaosUpdated = (newChaos: ChaosSnapshot) => {
    setOverview((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        chaos: newChaos,
      };
    });
    if (engineMode === "live") {
      void loadSummary();
    }
  };

  const handleSelectEvent = useCallback((evt: TrafficEvent) => {
    setSelectedEvent(evt);
    if (
      typeof window !== "undefined" &&
      !window.matchMedia("(min-width: 1024px)").matches
    ) {
      setDrawerOpen(true);
    }
  }, []);

  const handleFireProbe = async (path: string): Promise<ProbeResult> => {
    setProbingPath(path);
    try {
      const res = await probeEndpoint(path);
      setProbeCache((prev) => ({
        ...prev,
        [probeCacheKey(res.method, path)]: res,
      }));
      const synthEvent: TrafficEvent = {
        id: `probe-${Date.now()}`,
        request_id: res.headers["x-request-id"],
        timestamp: res.timestamp,
        method: res.method,
        path,
        query: "",
        status_code: res.status,
        duration_ms: res.durationMs,
        content_type: res.contentType,
        chaos_injected: Boolean(res.chaosInjected),
      };
      setSelectedEvent(synthEvent);
      setTimeout(() => {
        void loadTraffic();
        void loadOverview();
        void loadSummary();
      }, 150);
      return res;
    } finally {
      setProbingPath(null);
    }
  };

  const handleRunProbeSuite = async () => {
    setProbingSuite(true);
    const suite = [
      "/.well-known/stellar.toml",
      "/health",
      "/sep24/info",
      "/sep38/info",
    ];
    try {
      let lastRes: ProbeResult | null = null;
      for (const path of suite) {
        const res = await probeEndpoint(path);
        setProbeCache((prev) => ({
          ...prev,
          [probeCacheKey(res.method, path)]: res,
        }));
        lastRes = res;
      }
      await Promise.all([loadTraffic(), loadOverview(), loadSummary()]);
      if (lastRes) {
        setSelectedEvent({
          id: `probe-${Date.now()}`,
          request_id: lastRes.headers["x-request-id"],
          timestamp: lastRes.timestamp,
          method: "GET",
          path: "/sep38/info",
          query: "",
          status_code: lastRes.status,
          duration_ms: lastRes.durationMs,
          content_type: lastRes.contentType,
          chaos_injected: Boolean(lastRes.chaosInjected),
        });
      }
    } finally {
      setProbingSuite(false);
    }
  };

  const handleClearTraffic = async () => {
    try {
      await clearTraffic();
      setEvents([]);
      setSelectedEvent(null);
      setDrawerOpen(false);
      await Promise.all([loadOverview(), loadSummary()]);
    } catch {
      // ignore
    }
  };

  const handleReplaySuccess = useCallback(
    async (result: TrafficReplayResponse) => {
      if (result.replayed_entry_id) {
        await Promise.all([loadTraffic(), loadOverview(), loadSummary()]);
      }
    },
    [loadTraffic, loadOverview, loadSummary]
  );

  const effectiveSummary = useMemo<AdminSummary | null>(() => {
    if (isPreviewMode) {
      return computeSummaryFromTraffic(events, overview?.chaos ?? null);
    }
    return summary;
  }, [isPreviewMode, events, overview?.chaos, summary]);

  const reqCount = overview?.counts?.buffered_requests ?? events.length;
  const error5xxCount = events.filter((evt) => evt.status_code >= 500).length;

  const currentProbeResult = selectedEvent
    ? probeCache[probeCacheKey(selectedEvent.method, selectedEvent.path)] ||
      (isPreviewMode
        ? getSandboxProbeForEvent(selectedEvent, engineUrl)
        : null)
    : null;

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-canvas text-text-primary font-sans antialiased select-none">
      {/* 1. Top Telemetry Bar (44px / h-11) */}
      <Header
        mode={engineMode}
        previewMode={isPreviewMode}
        engineUrl={engineUrl}
        adminInfo={adminInfo}
        reqCount={reqCount}
        error5xxCount={error5xxCount}
        chaosArmed={chaosArmed}
        complianceOpen={complianceOpen}
        complianceReport={complianceReport}
        onToggleCompliance={() => setComplianceOpen((prev) => !prev)}
        onOpenProbe={() => setProbeModalOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onRetryConnection={handleRetryConnection}
      />

      {/* 1.5. Dismissible Engine Offline / Preview Mode Banner */}
      {isOffline && !bannerDismissed && (
        <EngineOfflineBanner
          engineUrl={engineUrl}
          previewMode={isPreviewMode}
          retrying={retryingConnection}
          onRetry={handleRetryConnection}
          onEnterPreview={handleEnterPreviewMode}
          onExitPreview={handleExitPreviewMode}
          onDismiss={() => setBannerDismissed(true)}
        />
      )}

      {/* 1.75. Compact Sandbox Telemetry Strip */}
      <TelemetryStrip summary={effectiveSummary} isPreviewMode={isPreviewMode} />

      {/* 2. Locked Full-Viewport 3-Pane Workbench */}
      <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)_380px] xl:grid-cols-[340px_minmax(0,1fr)_420px] divide-y lg:divide-y-0 lg:divide-x divide-border-subtle lg:overflow-hidden">
        {/* Pane 1 — Left Control Bay (Flush h-10 Radix Tabs) */}
        <Tabs.Root
          value={activeTab}
          onValueChange={(val) => setActiveTab(val as "chaos" | "webhooks")}
          className="flex min-h-0 flex-col bg-panel overflow-hidden"
        >
          <Tabs.List
            aria-label="Control bay mode"
            className="flex h-10 w-full shrink-0 border-b border-border-subtle bg-canvas"
          >
            <Tabs.Trigger
              value="chaos"
              className="relative flex h-10 flex-1 items-center justify-center gap-1.5 font-sans text-xs font-medium text-text-secondary transition-colors hover:text-text-primary data-[state=active]:text-text-primary data-[state=active]:after:absolute data-[state=active]:after:inset-x-0 data-[state=active]:after:bottom-0 data-[state=active]:after:h-[2px] data-[state=active]:after:bg-accent focus:outline-none cursor-pointer"
            >
              <span>Chaos</span>
              {chaosArmed && (
                <span className="h-1.5 w-1.5 rounded-full bg-chaos-armed" />
              )}
            </Tabs.Trigger>
            <Tabs.Trigger
              value="webhooks"
              className="relative flex h-10 flex-1 items-center justify-center border-l border-border-subtle font-sans text-xs font-medium text-text-secondary transition-colors hover:text-text-primary data-[state=active]:text-text-primary data-[state=active]:after:absolute data-[state=active]:after:inset-x-0 data-[state=active]:after:bottom-0 data-[state=active]:after:h-[2px] data-[state=active]:after:bg-accent focus:outline-none cursor-pointer"
            >
              <span>Webhooks</span>
            </Tabs.Trigger>
          </Tabs.List>

          <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">
            {activeTab === "chaos" ? (
              <ChaosPanel
                initialChaos={overview?.chaos ?? null}
                onChaosUpdated={handleChaosUpdated}
                isOffline={isOffline}
                isPreviewMode={isPreviewMode}
              />
            ) : (
              <WebhooksPanel
                onRefreshOverview={loadOverview}
                engineMode={engineMode}
                previewMode={isPreviewMode}
              />
            )}
          </div>
        </Tabs.Root>

        {complianceOpen ? (
          <section className="lg:col-span-2 flex min-h-[420px] lg:min-h-0 min-w-0 flex-col bg-panel overflow-hidden">
            <CompliancePanel
              report={complianceReport}
              running={complianceRunning}
              error={complianceError}
              isOffline={isOffline}
              isPreviewMode={isPreviewMode}
              onRunAudit={() => void handleRunComplianceAudit()}
              onClose={() => setComplianceOpen(false)}
              onEnterPreviewMode={handleEnterPreviewMode}
              onRetryConnection={() => void handleRetryConnection()}
            />
          </section>
        ) : (
          <>
            {/* Pane 2 — Center Live Traffic Stream */}
            <section className="flex min-h-[360px] lg:min-h-0 min-w-0 flex-col bg-panel overflow-hidden">
              <TrafficPanel
                events={events}
                selectedEventId={selectedEvent?.id ?? null}
                onSelectEvent={handleSelectEvent}
                onFireProbe={handleFireProbe}
                onRunProbeSuite={handleRunProbeSuite}
                onClearTraffic={handleClearTraffic}
                autoRefresh={autoRefresh}
                onToggleAutoRefresh={() => setAutoRefresh((prev) => !prev)}
                probingSuite={probingSuite}
                probingPath={probingPath}
                isOffline={isOffline}
                isPreviewMode={isPreviewMode}
                engineUrl={engineUrl}
                onLoadSampleTraffic={handleEnterPreviewMode}
                onRetryConnection={handleRetryConnection}
              />
            </section>

            {/* Pane 3 — Right Docked Inspector Pane (Desktop) */}
            <section className="hidden lg:flex min-h-0 flex-col bg-panel overflow-hidden">
              <InspectorPane
                event={selectedEvent}
                probeResult={currentProbeResult}
                anchor={overview?.anchor ?? null}
                onClose={() => setSelectedEvent(null)}
                onFireProbe={handleFireProbe}
                onReplaySuccess={handleReplaySuccess}
                isOffline={isOffline}
                isPreviewMode={isPreviewMode}
              />
            </section>
          </>
        )}
      </main>

      {/* Mobile / Narrow Viewport Request Drawer (Radix Dialog) */}
      <RequestDrawer
        open={drawerOpen && Boolean(selectedEvent)}
        onOpenChange={(open) => {
          setDrawerOpen(open);
          if (!open) {
            setSelectedEvent(null);
          }
        }}
        event={selectedEvent}
        probeResult={currentProbeResult}
        anchor={overview?.anchor ?? null}
        onFireProbe={handleFireProbe}
        onReplaySuccess={handleReplaySuccess}
        isOffline={isOffline}
        isPreviewMode={isPreviewMode}
      />

      {/* Endpoint Probe Modal (Radix Dialog) */}
      <ProbeModal
        open={probeModalOpen}
        onOpenChange={setProbeModalOpen}
        onRunProbe={handleFireProbe}
      />

      {/* Keyboard Shortcuts Modal (Radix Dialog) */}
      <Dialog.Root open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/75" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-md border border-border-strong bg-panel text-text-primary focus:outline-none">
            <div className="flex h-10 items-center justify-between border-b border-border-subtle bg-canvas px-3.5">
              <Dialog.Title className="font-sans text-xs font-semibold text-text-primary">
                Keyboard Shortcuts
              </Dialog.Title>
              <Dialog.Description className="sr-only">
                Global workbench keyboard shortcuts for navigation and filtering.
              </Dialog.Description>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close shortcuts dialog"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-[4px] text-text-secondary hover:bg-elevated hover:text-text-primary cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </Dialog.Close>
            </div>
            <div className="divide-y divide-border-subtle bg-panel text-xs">
              {[
                { key: "j / k", desc: "Select next / previous request row" },
                { key: "/", desc: "Focus traffic search filter" },
                { key: "c", desc: "Copy selected request as cURL" },
                { key: "r", desc: "Refresh traffic & overview" },
                { key: "P", desc: "Pause or resume live polling" },
                { key: "Esc", desc: "Deselect event or close dialog" },
                { key: "?", desc: "Toggle keyboard shortcuts" },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between px-3.5 py-2"
                >
                  <span className="font-sans text-text-secondary">
                    {item.desc}
                  </span>
                  <kbd className="rounded-[3px] border border-border-strong bg-canvas px-1.5 py-0.5 font-mono text-[11px] text-text-primary">
                    {item.key}
                  </kbd>
                </div>
              ))}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
