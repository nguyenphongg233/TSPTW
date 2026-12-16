"use client";

import React from "react";
import { useWorkbenchStore } from "@/store/workbench-store";
import { ReplayScrubber } from "./ReplayScrubber";

/**
 * Floating glass playback overlay inside MapCard.
 * Hidden automatically when snapshots <= 1 so the map claims 0px extra chrome.
 */
export function PlaybackBar() {
  const snapshotCount = useWorkbenchStore((s) => s.snapshots.length);
  if (snapshotCount <= 1) {
    return null;
  }

  return (
    <div
      data-testid="playback-bar"
      className="pointer-events-auto absolute bottom-[52px] left-1/2 z-20 w-auto max-w-[calc(100%-24px)] -translate-x-1/2 rounded-xl border border-[var(--map-overlay-border)] bg-[var(--map-overlay-bg)] shadow-[var(--map-overlay-shadow)] backdrop-blur-md"
    >
      <ReplayScrubber />
    </div>
  );
}
