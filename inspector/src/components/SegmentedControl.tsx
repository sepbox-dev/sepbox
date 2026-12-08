"use client";

import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cn } from "../lib/cn";

interface SegmentedControlProps<T extends string | number> {
  options: { label: string; value: T }[];
  value: T;
  onChange: (val: T) => void;
  size?: "sm" | "xs";
  fullWidth?: boolean;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

export default function SegmentedControl<T extends string | number>({
  options,
  value,
  onChange,
  size = "xs",
  fullWidth = false,
  disabled = false,
  className,
  ariaLabel = "Segmented control",
}: SegmentedControlProps<T>) {
  return (
    <TabsPrimitive.Root
      value={String(value)}
      onValueChange={(val) => {
        const match = options.find((opt) => String(opt.value) === val);
        if (match) {
          onChange(match.value);
        }
      }}
      className={fullWidth ? "w-full" : undefined}
    >
      <TabsPrimitive.List
        aria-label={ariaLabel}
        className={cn(
          "h-7 items-center gap-0.5 rounded-[4px] border border-border-subtle bg-canvas p-0.5",
          fullWidth ? "grid w-full grid-flow-col auto-cols-fr" : "inline-flex",
          className
        )}
      >
        {options.map((opt) => (
          <TabsPrimitive.Trigger
            key={String(opt.value)}
            value={String(opt.value)}
            disabled={disabled}
            className={cn(
              "inline-flex h-6 min-w-0 items-center justify-center whitespace-nowrap rounded-[3px] border border-transparent font-mono transition-colors cursor-pointer",
              "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-border-strong",
              "disabled:opacity-50 disabled:cursor-not-allowed",
              "text-text-secondary hover:text-text-primary hover:bg-elevated/60",
              "data-[state=active]:bg-elevated data-[state=active]:border-border-strong data-[state=active]:text-text-primary data-[state=active]:font-semibold",
              fullWidth
                ? "px-1 text-[11px]"
                : size === "xs"
                ? "px-2 text-[11px]"
                : "px-2.5 text-xs"
            )}
          >
            {opt.label}
          </TabsPrimitive.Trigger>
        ))}
      </TabsPrimitive.List>
    </TabsPrimitive.Root>
  );
}
