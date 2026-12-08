"use client";

import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, Copy, Play, X } from "lucide-react";
import { ProbeResult } from "../types";
import { cn } from "../lib/cn";

interface ProbeModalProps {
  result?: ProbeResult | null;
  onClose?: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onRunProbe?: (path: string) => Promise<ProbeResult>;
}

const PRESET_PATHS = [
  "/.well-known/stellar.toml",
  "/health",
  "/sep24/info",
  "/sep38/info",
  "/auth",
  "/sep12/customer",
];

export default function ProbeModal({
  result: externalResult = null,
  onClose,
  open,
  onOpenChange,
  onRunProbe,
}: ProbeModalProps) {
  const [path, setPath] = useState("/.well-known/stellar.toml");
  const [running, setRunning] = useState(false);
  const [localResult, setLocalResult] = useState<ProbeResult | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const isControlled = typeof open === "boolean";
  const isOpen = isControlled ? open : Boolean(externalResult);
  const activeResult = externalResult ?? localResult;

  useEffect(() => {
    if (!isOpen) {
      setCopied(false);
    }
  }, [isOpen]);

  const handleOpenChange = (nextOpen: boolean) => {
    onOpenChange?.(nextOpen);
    if (!nextOpen) {
      onClose?.();
    }
  };

  const handleExecute = async (targetPath: string) => {
    if (!onRunProbe) return;
    const normalized = targetPath.trim().startsWith("/")
      ? targetPath.trim()
      : `/${targetPath.trim()}`;
    setPath(normalized);
    setRunning(true);
    setProbeError(null);
    try {
      const res = await onRunProbe(normalized);
      setLocalResult(res);
    } catch (err: unknown) {
      setProbeError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const handleCopyBody = () => {
    if (!activeResult?.body) return;
    navigator.clipboard.writeText(activeResult.body);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const statusColor = !activeResult
    ? "text-text-secondary"
    : activeResult.status >= 200 && activeResult.status < 300
    ? "text-status-2xx"
    : activeResult.status >= 400 && activeResult.status < 500
    ? "text-status-4xx"
    : "text-status-5xx";

  return (
    <Dialog.Root open={isOpen} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/75" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-md border border-border-strong bg-panel text-text-primary focus:outline-none">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-border-subtle bg-canvas px-3.5">
            <div className="flex items-center gap-2">
              <Dialog.Title className="font-sans text-xs font-semibold tracking-tight text-text-primary">
                Endpoint Probe
              </Dialog.Title>
              <Dialog.Description className="sr-only">
                Execute an HTTP GET probe against the SEPBox anchor engine and inspect headers and payload.
              </Dialog.Description>
              {activeResult?.chaosInjected && (
                <span className="rounded-[3px] border border-chaos-armed/40 bg-chaos-armed/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-chaos-armed">
                  Chaos Injected
                </span>
              )}
            </div>

            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close probe modal"
                className="inline-flex h-6 w-6 items-center justify-center rounded-[4px] border border-transparent text-text-secondary transition-colors hover:border-border-subtle hover:bg-elevated hover:text-text-primary"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </Dialog.Close>
          </div>

          {onRunProbe && (
            <div className="shrink-0 space-y-2 border-b border-border-subtle bg-panel p-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleExecute(path);
                }}
                className="flex items-center gap-2"
              >
                <span className="inline-flex h-7 items-center rounded-[4px] border border-border-subtle bg-canvas px-2 font-mono text-[11px] font-semibold text-text-secondary">
                  GET
                </span>
                <input
                  type="text"
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
                  placeholder="/.well-known/stellar.toml"
                  aria-label="Endpoint path to probe"
                  className="h-7 flex-1 rounded-[4px] border border-border-subtle bg-canvas px-2.5 font-mono text-xs text-text-primary placeholder:text-text-muted focus:border-border-strong focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={running}
                  className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[4px] border border-accent bg-accent px-2.5 font-sans text-xs font-medium text-text-primary transition-colors hover:border-accent-hover hover:bg-accent-hover disabled:opacity-50 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{running ? "Probing..." : "Send"}</span>
                </button>
              </form>

              <div className="flex flex-wrap items-center gap-1">
                {PRESET_PATHS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleExecute(preset)}
                    disabled={running}
                    className={cn(
                      "rounded-[3px] border px-2 py-0.5 font-mono text-[10px] transition-colors cursor-pointer",
                      path === preset
                        ? "border-border-strong bg-elevated text-text-primary"
                        : "border-border-subtle bg-canvas text-text-secondary hover:border-border-strong hover:text-text-primary"
                    )}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              {probeError && (
                <p
                  role="alert"
                  className="rounded-[4px] border border-status-5xx/40 bg-status-5xx/[0.06] px-2.5 py-1.5 font-mono text-[11px] text-status-5xx"
                >
                  {probeError}
                </p>
              )}
            </div>
          )}

          {activeResult ? (
            <>
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-elevated px-3.5 py-2 font-mono text-[11px]">
                <span className="truncate text-text-primary">
                  {activeResult.url}
                </span>
                <div className="flex shrink-0 items-center gap-3 tabular-nums">
                  <span className="text-text-secondary">
                    {activeResult.durationMs} ms
                  </span>
                  <span className={cn("font-semibold", statusColor)}>
                    {activeResult.status} {activeResult.statusText}
                  </span>
                </div>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto bg-canvas p-3.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-sans text-[10px] font-medium uppercase tracking-wider text-text-muted">
                    Response Body {activeResult.isJson ? "(JSON)" : ""}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyBody}
                    className="inline-flex items-center gap-1 rounded-[3px] border border-border-subtle bg-panel px-2 py-0.5 font-sans text-[11px] text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary cursor-pointer"
                  >
                    {copied ? (
                      <Check
                        className="h-3 w-3 text-status-2xx"
                        strokeWidth={1.75}
                      />
                    ) : (
                      <Copy className="h-3 w-3" strokeWidth={1.75} />
                    )}
                    <span>{copied ? "Copied" : "Copy"}</span>
                  </button>
                </div>

                <pre className="max-h-72 overflow-x-auto rounded-[4px] border border-border-subtle bg-panel p-3 font-mono text-[11px] leading-relaxed text-text-primary">
                  <code>{activeResult.body}</code>
                </pre>
              </div>
            </>
          ) : (
            <div className="bg-canvas px-4 py-8 text-center font-sans text-xs text-text-muted">
              Select a preset SEP endpoint or enter a path above and press Send.
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
