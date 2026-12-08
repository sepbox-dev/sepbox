"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Eye, RefreshCw, WifiOff, X } from "lucide-react";
import { cn } from "../lib/cn";

const QUICKSTART_CMD = "docker compose up --build";

interface EngineOfflineBannerProps {
  engineUrl: string;
  previewMode: boolean;
  retrying: boolean;
  onRetry: () => void;
  onEnterPreview: () => void;
  onExitPreview: () => void;
  onDismiss: () => void;
}

export default function EngineOfflineBanner({
  engineUrl,
  previewMode,
  retrying,
  onRetry,
  onEnterPreview,
  onExitPreview,
  onDismiss,
}: EngineOfflineBannerProps) {
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyCommand = () => {
    navigator.clipboard.writeText(QUICKSTART_CMD);
    setCopied(true);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = setTimeout(() => {
      setCopied(false);
    }, 1800);
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="shrink-0 border-b border-status-4xx/30 bg-[#111114] px-3.5 py-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
          <WifiOff
            className="h-3.5 w-3.5 shrink-0 text-status-4xx"
            strokeWidth={1.75}
          />
          {previewMode ? (
            <span className="inline-flex h-5 shrink-0 items-center rounded-[3px] border border-status-4xx/40 bg-status-4xx/10 px-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-status-4xx">
              Preview Data (Engine Offline)
            </span>
          ) : (
            <span className="font-sans text-xs font-semibold text-status-4xx">
              Engine Offline
            </span>
          )}
          <span className="font-sans text-[11px] text-text-secondary">
            Target:
          </span>
          <code
            className="mono-data max-w-[260px] truncate rounded-[3px] border border-border-subtle bg-canvas px-1.5 py-0.5 text-[11px] text-text-primary"
            title={engineUrl}
          >
            {engineUrl}
          </code>
          <span className="hidden xl:inline font-sans text-[11px] text-text-muted">
            {previewMode
              ? "Exploring sample SEP-10, SEP-24 & SEP-38 traffic. Live actions disabled."
              : "Start a local engine or preview sample SEP traffic."}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex h-7 items-center overflow-hidden rounded-[4px] border border-border-subtle bg-canvas">
            <code className="px-2 font-mono text-[11px] text-text-secondary select-all">
              {QUICKSTART_CMD}
            </code>
            <button
              type="button"
              onClick={handleCopyCommand}
              title="Copy quickstart command from README.md"
              aria-label="Copy quickstart command"
              className="inline-flex h-full items-center gap-1 border-l border-border-subtle px-2 font-sans text-[11px] text-text-secondary transition-colors hover:bg-elevated hover:text-text-primary cursor-pointer"
            >
              {copied ? (
                <>
                  <Check
                    className="h-3 w-3 text-status-2xx"
                    strokeWidth={1.75}
                  />
                  <span className="text-status-2xx">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" strokeWidth={1.75} />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>

          {previewMode ? (
            <button
              type="button"
              onClick={onExitPreview}
              className="inline-flex h-7 items-center rounded-[4px] border border-border-subtle bg-panel px-2.5 font-sans text-[11px] font-medium text-text-secondary transition-colors hover:border-border-strong hover:bg-elevated hover:text-text-primary cursor-pointer"
            >
              Exit Preview
            </button>
          ) : (
            <button
              type="button"
              onClick={onEnterPreview}
              className="inline-flex h-7 items-center gap-1.5 rounded-[4px] border border-accent bg-accent px-2.5 font-sans text-[11px] font-medium text-text-primary transition-colors hover:border-accent-hover hover:bg-accent-hover cursor-pointer"
            >
              <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Load Sample SEP Traffic (Preview Mode)</span>
            </button>
          )}

          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            className="inline-flex h-7 items-center gap-1.5 rounded-[4px] border border-border-subtle bg-elevated px-2.5 font-sans text-[11px] font-medium text-text-primary transition-colors hover:border-border-strong hover:bg-panel disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw
              className={cn("h-3 w-3", retrying && "animate-spin")}
              strokeWidth={1.75}
            />
            <span>{retrying ? "Retrying..." : "Retry"}</span>
          </button>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss engine offline banner"
            title="Dismiss banner"
            className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-transparent text-text-muted transition-colors hover:border-border-subtle hover:bg-elevated hover:text-text-primary cursor-pointer"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </div>
  );
}
