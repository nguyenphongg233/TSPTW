"use client";

import React, { useCallback, useEffect, useRef } from "react";
import type { PresetCatalogResponse, SolveRequest, StructuredNode } from "@tsptw/shared";
import { AppShell } from "@/components/layout/AppShell";
import {
  ApiError,
  cancelJob,
  getGeoPreset,
  getHealth,
  getPreset,
  listGeoPresets,
  listPresets,
  submitSolve,
} from "@/lib/api-client";
import { buildHanoi20FallbackData } from "@/lib/hanoi-fallback";
import { JobSseStream } from "@/lib/sse-stream";
import { validateSolverConfig } from "@/lib/solver-params";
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
  if (instance.coordinateSource === "geo") {
    const geoMeta = instance.geoMeta ?? {
      startTimeSec: 28800,
      distanceMetric: "osrm" as const,
      speedKmh: 30,
      circuity: 1.3,
      routeMode: "closed" as const,
    };
    const isClosed = geoMeta.routeMode === "closed";
    const lastCust = instance.customers[instance.customers.length - 1];
    const hasTrailingSink =
      isClosed &&
      Boolean(lastCust) &&
      lastCust!.s === 0 &&
      !geoMeta.stopNames?.[lastCust!.id] &&
      instance.n === lastCust!.id;
    const realCustomers = hasTrailingSink
      ? instance.customers.slice(0, -1)
      : instance.customers;
    const coordMap = new Map(instance.coords.map((pt) => [pt.id, pt]));
    const depotCoord = coordMap.get(0) ?? { id: 0, x: 105.8542, y: 21.0285 };

    const nodes: StructuredNode[] = [
      {
        id: 0,
        name: geoMeta.stopNames?.[0] ?? "Depot #0",
        e: 0,
        l: 0,
        s: 0,
        x: depotCoord.x,
        y: depotCoord.y,
      },
      ...realCustomers.map((c) => {
        const pt = coordMap.get(c.id) ?? depotCoord;
        return {
          id: c.id,
          name: geoMeta.stopNames?.[c.id],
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
        distanceMetric: geoMeta.distanceMetric,
        geoOptions: {
          startTimeSec: geoMeta.startTimeSec,
          speedKmh: geoMeta.speedKmh,
          circuity: geoMeta.circuity,
          routeMode: geoMeta.routeMode,
        },
      },
      config,
    };
  }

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

  const loadGeoPresetByName = useCallback(
    async (name: string): Promise<boolean> => {
      closeActiveStream();
      const store = useWorkbenchStore.getState();
      try {
        const detail = await getGeoPreset(name);
        const stopNames: Record<number, string> = {};
        const customers = [];
        const coords = [];
        for (const node of detail.nodes) {
          stopNames[node.id] = node.name;
          coords.push({ id: node.id, x: node.x, y: node.y });
          if (node.id > 0) {
            customers.push({ id: node.id, e: node.e, l: node.l, s: node.s });
          }
        }
        store.setInstance({
          label: detail.title,
          n: detail.n,
          customers,
          coords,
          coordinateSource: "geo",
          presetRef: { suite: "geo", name: detail.name },
          bks: null,
          dirty: false,
          geoMeta: {
            startTimeSec: detail.startTimeSec,
            distanceMetric: "osrm",
            speedKmh: detail.defaultSpeedKmh ?? 30,
            circuity: detail.defaultCircuity ?? 1.0,
            routeMode: detail.routeMode,
            city: detail.city,
            center: detail.center,
            zoom: detail.zoom,
            stopNames,
          },
        });
        return true;
      } catch (err) {
        if (err instanceof ApiError) {
          store.setLastError(err);
        } else {
          store.setLastError({
            code: "GEO_PRESET_LOAD_ERROR",
            message: err instanceof Error ? err.message : "Failed to load geo preset",
          });
        }
        return false;
      }
    },
    [closeActiveStream],
  );

  const handleSelectGeoPreset = useCallback(
    async (name: string) => {
      await loadGeoPresetByName(name);
    },
    [loadGeoPresetByName],
  );

  const handleSolve = useCallback(async () => {
    const store = useWorkbenchStore.getState();
    const { instance, config, lastAppliedConfig, hasValidationErrors, configFieldErrors } = store;

    const allAppliedErrors = validateSolverConfig(lastAppliedConfig);
    if (!instance || instance.n < 1 || hasValidationErrors || Object.keys(allAppliedErrors).length > 0) {
      const firstErr = Object.values(allAppliedErrors)[0] ?? Object.values(configFieldErrors)[0];
      if (firstErr) {
        store.setToast({ kind: "error", text: firstErr });
      }
      return;
    }

    const pendingDraftKeys = Object.keys(lastAppliedConfig).filter(
      (k) =>
        (config as Record<string, unknown>)[k] !==
        (lastAppliedConfig as Record<string, unknown>)[k],
    );

    closeActiveStream();
    store.setLastError(null);
    store.dismissOnboardingBanner();

    try {
      const payload = buildSolveRequest(instance, lastAppliedConfig);
      const res = await submitSolve(payload);

      useWorkbenchStore.getState().startJobSession({
        jobId: res.jobId,
        status: res.status,
        coords: res.coords,
        coordinateSource: res.coordinateSource,
        routingMeta: res.routingMeta ?? null,
      });

      if (res.routingMeta?.provider === "haversine_fallback" && res.routingMeta.fallbackReason) {
        useWorkbenchStore.getState().setToast({
          kind: "amber",
          text: res.routingMeta.fallbackReason,
        });
      } else if (pendingDraftKeys.length > 0) {
        useWorkbenchStore.getState().setToast({
          kind: "info",
          text: `Running applied config · ${pendingDraftKeys.length} unapplied draft ${
            pendingDraftKeys.length === 1 ? "edit remains" : "edits remain"
          } in Config`,
        });
      }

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
        const [catalog, geoList, health] = await Promise.all([
          listPresets(),
          listGeoPresets().catch(() => ({ presets: [] })),
          getHealth().catch(() => null),
        ]);
        if (cancelled) return;
        if (health?.limits) {
          useWorkbenchStore.getState().setServerLimits(health.limits);
        }
        useWorkbenchStore.getState().setPresetCatalog(catalog);
        useWorkbenchStore.getState().setGeoPresets(geoList.presets);

        const hanoiPreset = geoList.presets.find(
          (p) =>
            p.name.toLowerCase().includes("hanoi") ||
            p.title.toLowerCase().includes("hà nội") ||
            p.city.toLowerCase().includes("hanoi") ||
            p.city.toLowerCase().includes("hà nội"),
        );

        let loaded = false;
        if (hanoiPreset && !cancelled) {
          loaded = await loadGeoPresetByName(hanoiPreset.name);
        }
        if (!loaded && !cancelled) {
          const defaultPreset = pickDefaultPreset(catalog);
          if (defaultPreset) {
            loaded = await loadPresetById(defaultPreset.suite, defaultPreset.name, null);
          }
        }
        if (!loaded && !cancelled) {
          const fallback = buildHanoi20FallbackData();
          const store = useWorkbenchStore.getState();
          store.setInstance(fallback.instance);
          store.applyStreamBatch({
            snapshots: [fallback.initialSnapshot],
            terminalStatus: "completed",
          });
        }
      } catch {
        if (cancelled) return;
        const fallback = buildHanoi20FallbackData();
        const store = useWorkbenchStore.getState();
        store.setInstance(fallback.instance);
        store.applyStreamBatch({
          snapshots: [fallback.initialSnapshot],
          terminalStatus: "completed",
        });
      }
    };

    void init();

    return () => {
      cancelled = true;
      closeActiveStream();
    };
  }, [loadPresetById, loadGeoPresetByName, closeActiveStream]);

  return (
    <AppShell
      onSelectPreset={handleSelectPreset}
      onSelectGeoPreset={handleSelectGeoPreset}
      onLoadAndSolve={handleLoadAndSolve}
      onSolve={handleSolve}
      onCancel={handleCancel}
    />
  );
}
