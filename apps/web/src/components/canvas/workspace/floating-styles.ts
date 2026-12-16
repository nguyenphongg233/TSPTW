"use client";

import { useEffect, useState, type RefObject } from "react";

export const MAP_FLOATING_PANEL_CLASS =
  "rounded-[10px] border border-[var(--border-subtle)] bg-[var(--floating-bg)] shadow-[var(--floating-shadow)] backdrop-blur-md";

/**
 * Tracks a map canvas container's rendered inline width so controls adapt
 * cleanly to actual canvas space (accounting for sidebar and inspector width).
 */
export function useContainerWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState<number>(960);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const update = () => {
      const next = el.clientWidth;
      if (next > 0) {
        setWidth((prev) => (Math.abs(prev - next) >= 2 ? next : prev));
      }
    };

    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);

  return width;
}
