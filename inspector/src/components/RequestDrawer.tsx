"use client";

import * as Dialog from "@radix-ui/react-dialog";
import {
  AnchorInfo,
  ProbeResult,
  TrafficEvent,
  TrafficReplayResponse,
} from "../types";
import InspectorPane from "./InspectorPane";

interface RequestDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  event: TrafficEvent | null;
  probeResult: ProbeResult | null;
  anchor: AnchorInfo | null;
  onFireProbe: (path: string) => void;
  onReplaySuccess?: (result: TrafficReplayResponse) => void | Promise<void>;
  isOffline?: boolean;
  isPreviewMode?: boolean;
}

export default function RequestDrawer({
  open,
  onOpenChange,
  event,
  probeResult,
  anchor,
  onFireProbe,
  onReplaySuccess,
  isOffline = false,
  isPreviewMode = false,
}: RequestDrawerProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[420px] flex-col border-l border-border-subtle bg-panel text-text-primary focus:outline-none">
          <Dialog.Title className="sr-only">
            Request Inspector Drawer
          </Dialog.Title>
          <Dialog.Description className="sr-only">
            Detailed HTTP telemetry, response payload, and cURL export for the selected request.
          </Dialog.Description>
          <InspectorPane
            event={event}
            probeResult={probeResult}
            anchor={anchor}
            onClose={() => onOpenChange(false)}
            onFireProbe={onFireProbe}
            onReplaySuccess={onReplaySuccess}
            isOffline={isOffline}
            isPreviewMode={isPreviewMode}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
