"use client";

import { useState } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { Check, Copy, ExternalLink, ShieldAlert, ShieldCheck, Terminal } from "lucide-react";
import { AdminInfo, ComplianceReport } from "../types";
import { EngineMode } from "../lib/api";
import { cn } from "../lib/cn";
import { SepboxCubeMark } from "./Icons";

interface HeaderProps {
  mode: EngineMode;
  previewMode?: boolean;
  engineUrl?: string;
  adminInfo: AdminInfo | null;
  reqCount: number;
  error5xxCount: number;
  chaosArmed: boolean;
  complianceOpen?: boolean;
  complianceReport?: ComplianceReport | null;
  onToggleCompliance?: () => void;
  onOpenProbe: () => void;
  onOpenShortcuts: () => void;
  onRetryConnection?: () => void;
}

export default function Header({
  mode,
  previewMode = false,
  engineUrl = "http://localhost:8000",
  adminInfo,
  reqCount,
  error5xxCount,
  chaosArmed,
  complianceOpen = false,
  complianceReport = null,
  onToggleCompliance,
  onOpenProbe,
  onOpenShortcuts,
  onRetryConnection,
}: HeaderProps) {
  const [copiedContract, setCopiedContract] = useState(false);
  const probeDisabled = mode !== "live";

  const contractId = adminInfo?.soroban_vault?.contract_id || "";
  const network = adminInfo?.soroban_vault?.network || "testnet";
  const truncatedContract =
    contractId.length > 10
      ? `${contractId.slice(0, 4)}...${contractId.slice(-4)}`
      : contractId || "—";
  const stellarExpertUrl = contractId
    ? `https://stellar.expert/explorer/${network}/contract/${contractId}`
    : null;

  const handleCopyContract = () => {
    if (!contractId) return;
    navigator.clipboard.writeText(contractId);
    setCopiedContract(true);
    setTimeout(() => setCopiedContract(false), 1800);
  };

  return (
    <Tooltip.Provider delayDuration={200}>
      <header
        className={cn(
          "sticky top-0 z-30 flex h-11 w-full shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-canvas px-3.5",
          chaosArmed && "border-b-chaos-armed/50"
        )}
      >
        {/* Left: Cube Mark + Wordmark + Mode Badge + Inline Telemetry */}
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex shrink-0 items-center gap-2">
            <SepboxCubeMark className="h-4 w-4 shrink-0" />
            <span className="font-sans text-[13px] font-semibold tracking-tight text-text-primary">
              SEPBox
            </span>
          </div>

          {/* Live / Preview / Offline Mode Badge */}
          {mode === "live" ? (
            <div className="inline-flex h-5 shrink-0 items-center gap-1.5 rounded-[4px] border border-status-2xx/30 bg-status-2xx/10 px-2">
              <span className="h-1.5 w-1.5 rounded-full bg-status-2xx" />
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-status-2xx">
                LIVE ENGINE
              </span>
            </div>
          ) : mode === "offline" ? (
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <button
                  type="button"
                  onClick={onRetryConnection}
                  className={cn(
                    "inline-flex h-5 shrink-0 items-center gap-1.5 rounded-[4px] border px-2 transition-colors hover:border-border-strong cursor-pointer",
                    previewMode
                      ? "border-status-4xx/40 bg-status-4xx/10"
                      : "border-status-5xx/40 bg-status-5xx/10"
                  )}
                >
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      previewMode ? "bg-status-4xx" : "bg-status-5xx"
                    )}
                  />
                  <span
                    className={cn(
                      "font-mono text-[10px] font-semibold uppercase tracking-wider",
                      previewMode ? "text-status-4xx" : "text-status-5xx"
                    )}
                  >
                    {previewMode
                      ? "Preview Data (Engine Offline)"
                      : "ENGINE OFFLINE"}
                  </span>
                </button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  side="bottom"
                  align="start"
                  sideOffset={6}
                  className="z-50 max-w-xs rounded-[4px] border border-border-strong bg-panel px-2.5 py-1.5 font-sans text-[11px] leading-snug text-text-secondary"
                >
                  {previewMode ? (
                    <>
                      Preview Data (Engine Offline):{" "}
                      <code className="font-mono text-text-primary">
                        {engineUrl}
                      </code>{" "}
                      is unreachable. Click to retry live connection.
                    </>
                  ) : (
                    <>
                      Engine unreachable at{" "}
                      <code className="font-mono text-text-primary">
                        {engineUrl}
                      </code>
                      . Run{" "}
                      <code className="font-mono text-text-primary">
                        docker compose up --build
                      </code>{" "}
                      then click to reconnect.
                    </>
                  )}
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
          ) : (
            <div className="inline-flex h-5 shrink-0 items-center gap-1.5 rounded-[4px] border border-border-subtle bg-panel px-2">
              <span className="h-1.5 w-1.5 rounded-full bg-text-muted" />
              <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-text-muted">
                CONNECTING
              </span>
            </div>
          )}

          <div className="hidden h-3.5 w-px bg-border-subtle sm:block" />

          {/* Center-Left: Inline Tabular Telemetry */}
          <div className="hidden items-center gap-3 sm:flex">
            <div className="flex items-baseline gap-1.5">
              <span className="font-sans text-[10px] font-medium uppercase tracking-wider text-text-muted">
                REQ
              </span>
              <span className="mono-data text-xs font-semibold text-text-primary">
                {reqCount}
              </span>
            </div>

            <div className="flex items-baseline gap-1.5">
              <span className="font-sans text-[10px] font-medium uppercase tracking-wider text-text-muted">
                5XX
              </span>
              <span
                className={cn(
                  "mono-data text-xs font-semibold",
                  error5xxCount > 0 ? "text-status-5xx" : "text-text-secondary"
                )}
              >
                {error5xxCount}
              </span>
            </div>

            <div
              className={cn(
                "inline-flex h-5 items-center gap-1.5 rounded-[4px] border px-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider",
                chaosArmed
                  ? "border-chaos-armed/40 bg-chaos-armed/10 text-chaos-armed"
                  : "border-border-subtle bg-panel text-text-muted"
              )}
            >
              <span>CHAOS</span>
              <span>{chaosArmed ? "ARMED" : "IDLE"}</span>
            </div>
          </div>
        </div>

        {/* Right: Soroban Contract Pill + Probe Action + Keyboard Hint */}
        <div className="flex shrink-0 items-center gap-2">
          {contractId && (
            <div className="hidden items-center overflow-hidden rounded-[4px] border border-border-subtle bg-panel md:inline-flex">
              <Tooltip.Root>
                <Tooltip.Trigger asChild>
                  <button
                    type="button"
                    onClick={handleCopyContract}
                    className="inline-flex h-7 items-center gap-1.5 px-2 font-mono text-[11px] text-text-secondary transition-colors hover:bg-elevated hover:text-text-primary cursor-pointer"
                  >
                    <span className="font-sans text-[10px] uppercase tracking-wider text-text-muted">
                      VAULT
                    </span>
                    <span className="mono-data text-text-primary">
                      {truncatedContract}
                    </span>
                    {copiedContract ? (
                      <Check
                        className="h-3 w-3 text-status-2xx"
                        strokeWidth={1.75}
                      />
                    ) : (
                      <Copy
                        className="h-3 w-3 text-text-muted"
                        strokeWidth={1.75}
                      />
                    )}
                  </button>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content
                    side="bottom"
                    sideOffset={6}
                    className="z-50 rounded-[4px] border border-border-strong bg-panel px-2.5 py-1.5 font-mono text-[11px] text-text-primary"
                  >
                    {copiedContract ? "Copied Contract ID" : contractId}
                  </Tooltip.Content>
                </Tooltip.Portal>
              </Tooltip.Root>

              {stellarExpertUrl && (
                <a
                  href={stellarExpertUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Open Soroban contract on Stellar Expert"
                  title="Inspect contract on Stellar Expert"
                  className="inline-flex h-7 items-center border-l border-border-subtle px-1.5 text-text-muted transition-colors hover:bg-elevated hover:text-text-primary"
                >
                  <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
                </a>
              )}
            </div>
          )}

          {onToggleCompliance && (
            <button
              type="button"
              onClick={onToggleCompliance}
              aria-pressed={complianceOpen}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-[4px] border px-2.5 font-sans text-xs font-medium transition-colors cursor-pointer",
                complianceOpen
                  ? "border-accent/60 bg-accent/15 text-text-primary"
                  : "border-border-subtle bg-panel text-text-primary hover:border-border-strong hover:bg-elevated"
              )}
            >
              {complianceReport?.overall_status === "fail" ? (
                <ShieldAlert
                  className="h-3.5 w-3.5 text-status-5xx"
                  strokeWidth={1.75}
                />
              ) : (
                <ShieldCheck
                  className={cn(
                    "h-3.5 w-3.5",
                    complianceReport?.overall_status === "warn"
                      ? "text-status-4xx"
                      : complianceReport?.overall_status === "pass"
                      ? "text-status-2xx"
                      : "text-accent"
                  )}
                  strokeWidth={1.75}
                />
              )}
              <span>Audit</span>
              {complianceReport && (
                <span
                  className={cn(
                    "mono-data rounded-[3px] border px-1 py-px text-[10px] font-semibold uppercase leading-none",
                    complianceReport.overall_status === "pass"
                      ? "border-status-2xx/40 bg-status-2xx/10 text-status-2xx"
                      : complianceReport.overall_status === "warn"
                      ? "border-status-4xx/40 bg-status-4xx/10 text-status-4xx"
                      : "border-status-5xx/40 bg-status-5xx/10 text-status-5xx"
                  )}
                >
                  {complianceReport.overall_status}
                </span>
              )}
            </button>
          )}

          {probeDisabled ? (
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <span className="inline-flex cursor-not-allowed">
                  <button
                    type="button"
                    disabled
                    className="pointer-events-none inline-flex h-7 items-center gap-1.5 rounded-[4px] border border-border-subtle bg-panel px-2.5 font-sans text-xs font-medium text-text-muted opacity-50"
                  >
                    <Terminal
                      className="h-3.5 w-3.5 text-text-muted"
                      strokeWidth={1.75}
                    />
                    <span>Probe</span>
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
                  Local SEPBox engine required to send live probes.
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
          ) : (
            <button
              type="button"
              onClick={onOpenProbe}
              className="inline-flex h-7 items-center gap-1.5 rounded-[4px] border border-border-subtle bg-panel px-2.5 font-sans text-xs font-medium text-text-primary transition-colors hover:border-border-strong hover:bg-elevated cursor-pointer"
            >
              <Terminal className="h-3.5 w-3.5 text-accent" strokeWidth={1.75} />
              <span>Probe</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenShortcuts}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-border-subtle bg-panel font-mono text-xs text-text-secondary transition-colors hover:border-border-strong hover:bg-elevated hover:text-text-primary cursor-pointer"
          >
            ?
          </button>
        </div>
      </header>
    </Tooltip.Provider>
  );
}
