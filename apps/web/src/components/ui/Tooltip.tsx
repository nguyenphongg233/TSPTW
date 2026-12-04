"use client";

import React, {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  autoUpdate,
  computePosition,
  flip,
  offset,
  shift,
  type Placement,
} from "@floating-ui/dom";

export interface AnchoredCoords {
  x: number;
  y: number;
  placement: Placement;
}

export function isValidTooltipAnchor(referenceEl: HTMLElement | null): referenceEl is HTMLElement {
  if (!referenceEl || !referenceEl.isConnected) return false;
  const rect = referenceEl.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

export async function computeAnchoredPosition(
  referenceEl: HTMLElement | null,
  floatingEl: HTMLElement | null,
  placement: Placement = "top",
  gap = 6,
): Promise<AnchoredCoords | null> {
  if (!isValidTooltipAnchor(referenceEl) || !floatingEl) {
    return null;
  }

  const pos = await computePosition(referenceEl, floatingEl, {
    strategy: "fixed",
    placement,
    middleware: [offset(gap), flip({ padding: 8 }), shift({ padding: 8 })],
  });

  if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) {
    return null;
  }

  const refRect = referenceEl.getBoundingClientRect();
  const isSuspiciousOrigin =
    pos.x === 0 &&
    pos.y === 0 &&
    (refRect.left > 24 || refRect.top > 24);
  if (isSuspiciousOrigin) {
    return null;
  }

  return {
    x: Math.round(pos.x),
    y: Math.round(pos.y),
    placement: pos.placement,
  };
}

export interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactElement<Record<string, unknown>>;
  placement?: Placement;
  delayMs?: number;
  disabled?: boolean;
  wrapTrigger?: boolean;
  wrapperClassName?: string;
}

function assignRef<T>(ref: React.Ref<T> | undefined, value: T | null) {
  if (!ref) return;
  if (typeof ref === "function") {
    ref(value);
  } else if (typeof ref === "object") {
    (ref as React.MutableRefObject<T | null>).current = value;
  }
}

export function Tooltip({
  content,
  children,
  placement = "top",
  delayMs = 400,
  disabled = false,
  wrapTrigger = false,
  wrapperClassName = "inline-flex items-center",
}: TooltipProps) {
  const tooltipId = useId();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<AnchoredCoords | null>(null);

  const triggerRef = useRef<HTMLElement | null>(null);
  const floatingRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setMounted(true);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const hide = useCallback(() => {
    clearTimer();
    setOpen(false);
    setCoords(null);
  }, [clearTimer]);

  const scheduleShow = useCallback(() => {
    if (disabled || !content) return;
    clearTimer();
    if (delayMs <= 0) {
      if (isValidTooltipAnchor(triggerRef.current)) {
        setOpen(true);
      }
      return;
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      if (isValidTooltipAnchor(triggerRef.current)) {
        setOpen(true);
      }
    }, delayMs);
  }, [disabled, content, clearTimer, delayMs]);

  useEffect(() => {
    if (disabled || !content) {
      hide();
    }
  }, [disabled, content, hide]);

  useLayoutEffect(() => {
    if (!open || !mounted) return;
    const referenceEl = triggerRef.current;
    const floatingEl = floatingRef.current;
    if (!isValidTooltipAnchor(referenceEl) || !floatingEl) {
      hide();
      return;
    }

    let cancelled = false;
    const update = async () => {
      const next = await computeAnchoredPosition(referenceEl, floatingEl, placement, 6);
      if (cancelled) return;
      if (!next) {
        hide();
        return;
      }
      setCoords(next);
    };

    void update();
    const cleanup = autoUpdate(referenceEl, floatingEl, () => {
      void update();
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        hide();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);

    return () => {
      cancelled = true;
      cleanup();
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, mounted, placement, content, hide]);

  const hasContent = Boolean(content) && !disabled;

  const triggerHandlers = {
    onPointerEnter: () => scheduleShow(),
    onPointerLeave: () => hide(),
    onPointerDown: () => hide(),
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      try {
        if (e.currentTarget.matches(":focus-visible")) {
          scheduleShow();
        }
      } catch {
        // Ignore selector errors in constrained DOM environments
      }
    },
    onBlur: () => hide(),
  };

  let triggerNode: React.ReactNode;
  if (wrapTrigger || !isValidElement(children)) {
    triggerNode = (
      <span
        ref={(el) => {
          triggerRef.current = el;
        }}
        aria-describedby={open && coords ? tooltipId : undefined}
        onPointerEnter={triggerHandlers.onPointerEnter}
        onPointerLeave={triggerHandlers.onPointerLeave}
        onPointerDown={triggerHandlers.onPointerDown}
        onFocus={triggerHandlers.onFocus}
        onBlur={triggerHandlers.onBlur}
        className={wrapperClassName}
      >
        {children}
      </span>
    );
  } else {
    const childProps = children.props as Record<string, unknown> & {
      ref?: React.Ref<HTMLElement>;
      onPointerEnter?: React.PointerEventHandler<HTMLElement>;
      onPointerLeave?: React.PointerEventHandler<HTMLElement>;
      onPointerDown?: React.PointerEventHandler<HTMLElement>;
      onFocus?: React.FocusEventHandler<HTMLElement>;
      onBlur?: React.FocusEventHandler<HTMLElement>;
    };

    triggerNode = cloneElement(children, {
      ref: (el: HTMLElement | null) => {
        triggerRef.current = el;
        assignRef(childProps.ref, el);
      },
      "aria-describedby": open && coords ? tooltipId : childProps["aria-describedby"],
      onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
        childProps.onPointerEnter?.(e);
        triggerHandlers.onPointerEnter();
      },
      onPointerLeave: (e: React.PointerEvent<HTMLElement>) => {
        childProps.onPointerLeave?.(e);
        triggerHandlers.onPointerLeave();
      },
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        childProps.onPointerDown?.(e);
        triggerHandlers.onPointerDown();
      },
      onFocus: (e: React.FocusEvent<HTMLElement>) => {
        childProps.onFocus?.(e);
        triggerHandlers.onFocus(e);
      },
      onBlur: (e: React.FocusEvent<HTMLElement>) => {
        childProps.onBlur?.(e);
        triggerHandlers.onBlur();
      },
    });
  }

  return (
    <>
      {triggerNode}
      {mounted &&
        hasContent &&
        open &&
        createPortal(
          <div
            ref={floatingRef}
            id={tooltipId}
            role="tooltip"
            data-tooltip-portal="true"
            style={{
              left: coords ? `${coords.x}px` : "-9999px",
              top: coords ? `${coords.y}px` : "-9999px",
              visibility: coords ? "visible" : "hidden",
            }}
            className="pointer-events-none fixed z-[90] max-w-[260px] rounded-md border border-[var(--tooltip-border)] bg-[var(--tooltip-bg)] px-2 py-1 text-xs font-medium leading-snug text-[var(--tooltip-text)] shadow-[var(--shadow-float)]"
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
}
