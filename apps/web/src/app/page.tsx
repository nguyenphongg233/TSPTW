"use client";

import React, { useCallback, useEffect, useRef } from "react";
import type { PresetCatalogResponse, SolveRequest, StructuredNode } from "@tsptw/shared";
import { AppShell } from "@/components/layout/AppShell";
import {
  ApiError,
  cancelJob,
  getPreset,
  listPresets,
  submitSolve,
} from "@/lib/api-client";
import { JobSseStream } from "@/lib/sse-stream";
import { useWorkbenchStore, type LoadedInstance } from "@/store/workbench-store";

function pickDefaultPreset(
  catalog: PresetCatalogResponse,
): { suite: string; name: string } | null {
  for (const suiteGroup of catalog.suites) {
    if (suiteGroup.suite === "generated") {
      const exact = suiteGroup.instances.find(
        (inst) => inst.name === "n200_med_01" || inst.name.startsWith("n200_med_01"),
      );
      if (exact) return { suite: exact.suite, name: exact.name };
      const firstGenerated = suiteGroup.instances[0];
      if (firstGenerated) return { suite: firstGenerated.suite, name: firstGenerated.name };
    }
  }

  const first = catalog.suites[0]?.instances[0];
  return first ? { suite: first.suite, name: first.name } : null;
}

function buildSolveRequest(
  instance: LoadedInstance,
  config: ReturnType<typeof useWorkbenchStore.getState>["config"],
): SolveRequest {
  if (instance.presetRef && !instance.dirty) {
    return {
      input: {
        kind: "preset",
        suite: instance.presetRef.suite,
        name: instance.presetRef.name,
      },
      config,
    };
  }

  if (instance.rawInp && !instance.dirty) {
    return {
      input: {
        kind: "raw_inp",
        label: instance.label,
        content: instance.rawInp,
      },
      config,
    };
  }

  const coordMap = new Map(instance.coords.map((pt) => [pt.id, pt]));
  const depotCoord = coordMap.get(0) ?? { id: 0, x: 500, y: 500 };

  const nodes: StructuredNode[] = [
    {
      id: 0,
      e: 0,
      l: 0,
      s: 0,
      x: depotCoord.x,
      y: depotCoord.y,
    },
    ...instance.customers.map((c) => {
      const pt = coordMap.get(c.id) ?? { id: c.id, x: 500, y: 500 };
      return {
        id: c.id,
        e: c.e,
        l: c.l,
        s: c.s,
        x: pt.x,
        y: pt.y,
      };
    }),
  ];

  return {
    input: {
      kind: "structured",
      label: instance.label,
      nodes,
      distanceMetric: "euclidean",
    },
    config,
  };
}

export default function WorkbenchPage() {
  const streamRef = useRef<JobSseStream | null>(null);

  const closeActiveStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.close();
      streamRef.current = null;
    }
  }, []);

  const loadPresetById = useCallback(
    async (suite: string, name: string, onboardingText?: string | null): Promise<boolean> => {
      closeActiveStream();
      const store = useWorkbenchStore.getState();
      try {
        const detail = await getPreset(suite, name);
        store.setInstance(
          {
            label: detail.name,
            n: detail.n,
            customers: detail.customers,
            coords: detail.coords,
            coordinateSource: detail.coordinateSource,
            presetRef: { suite: detail.suite, name: detail.name },
            bks: detail.bks,
            dirty: false,
          },
          onboardingText ?? null,
        );
        return true;
      } catch (err) {
        if (err instanceof ApiError) {
          store.setLastError(err);
        } else {
          store.setLastError({
            code: "PRESET_LOAD_ERROR",
            message: err instanceof Error ? err.message : "Failed to load preset",
          });
        }
        return false;
      }
    },
    [closeActiveStream],
  );

  const handleSelectPreset = useCallback(
    async (suite: string, name: string) => {
      await loadPresetById(suite, name, null);
    },
    [loadPresetById],
  );

  const handleSolve = useCallback(async () => {
    const store = useWorkbenchStore.getState();
    const { instance, config, hasValidationErrors } = store;

    if (!instance || instance.n < 1 || hasValidationErrors) {
      return;
    }

    closeActiveStream();
    store.setLastError(null);
    store.dismissOnboardingBanner();

    try {
      const payload = buildSolveRequest(instance, config);
      const res = await submitSolve(payload);

      useWorkbenchStore.getState().startJobSession({
        jobId: res.jobId,
        status: res.status,
        coords: res.coords,
        coordinateSource: res.coordinateSource,
      });

      const stream = new JobSseStream(res.jobId, res.n, {
        onBatch: (batch) => {
          useWorkbenchStore.getState().applyStreamBatch(batch);
        },
        onConnectionState: (connState) => {
          useWorkbenchStore.getState().setConnectionState(connState);
        },
        onFatalError: (message) => {
          useWorkbenchStore.getState().setToast({ kind: "error", text: message });
        },
      });
      streamRef.current = stream;
      stream.start();
    } catch (err) {
      if (err instanceof ApiError) {
        useWorkbenchStore.getState().setLastError(err);
      } else {
        useWorkbenchStore.getState().setLastError({
          code: "SOLVE_SUBMIT_ERROR",
          message: err instanceof Error ? err.message : "Failed to submit solve job",
        });
      }
    }
  }, [closeActiveStream]);

  const handleCancel = useCallback(async () => {
    const store = useWorkbenchStore.getState();
    const { activeJobId } = store;
    if (!activeJobId) return;

    try {
      const res = await cancelJob(activeJobId);
      useWorkbenchStore.getState().setStatus(res.status);
      useWorkbenchStore.getState().setToast({
        kind: "amber",
        text: "Solve cancelled — best solution found so far has been preserved.",
      });
    } catch (err) {
      if (err instanceof ApiError) {
        useWorkbenchStore.getState().setLastError(err);
      } else {
        useWorkbenchStore.getState().setLastError({
          code: "CANCEL_ERROR",
          message: err instanceof Error ? err.message : "Failed to cancel active job",
        });
      }
    }
  }, []);

  const handleLoadAndSolve = useCallback(
    async (suite: string, name: string) => {
      const loaded = await loadPresetById(suite, name, null);
      if (!loaded) return;
      useWorkbenchStore.getState().setActiveNav("studio");
      await handleSolve();
    },
    [loadPresetById, handleSolve],
  );

  // Load preset catalog and curated default preset on mount
  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      try {
        const catalog = await listPresets();
        if (cancelled) return;
        useWorkbenchStore.getState().setPresetCatalog(catalog);

        const defaultPreset = pickDefaultPreset(catalog);
        if (defaultPreset && !cancelled) {
          await loadPresetById(defaultPreset.suite, defaultPreset.name, null);
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError) {
          useWorkbenchStore.getState().setLastError(err);
        } else {
          useWorkbenchStore.getState().setLastError({
            code: "CATALOG_LOAD_ERROR",
            message: err instanceof Error ? err.message : "Failed to load preset catalog",
          });
        }
      }
    };

    void init();

    return () => {
      cancelled = true;
      closeActiveStream();
    };
  }, [loadPresetById, closeActiveStream]);

  return (
    <AppShell
      onSelectPreset={handleSelectPreset}
      onLoadAndSolve={handleLoadAndSolve}
      onSolve={handleSolve}
      onCancel={handleCancel}
    />
  );
}
