"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  BookmarkPlus,
  Copy,
  FolderOpen,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import {
  Coordinate2DSchema,
  CoordinateSourceSchema,
  CustomerWindowSchema,
  ErrorResponseSchema,
  ListProjectsResponseSchema,
  SavedProjectItemSchema,
  SolverConfigSchema,
  type CreateProjectRequest,
  type SavedProjectItem,
} from "@tsptw/shared";
import { z } from "zod";
import { PageHeader, PageShell } from "@/components/ui/primitives";
import { getApiBaseUrl } from "@/lib/api-client";
import { useAuthStore } from "@/store/auth-store";
import { getUiLabel, usePreferencesStore } from "@/store/preferences-store";
import { useWorkbenchStore, type LoadedInstance } from "@/store/workbench-store";

const StoredInstanceSchema = z.object({
  label: z.string().min(1),
  n: z.number().int().nonnegative(),
  customers: z.array(CustomerWindowSchema),
  coords: z.array(Coordinate2DSchema),
  coordinateSource: CoordinateSourceSchema,
  presetRef: z.object({ suite: z.string(), name: z.string() }).optional(),
  bks: z.number().nullable().optional(),
  isAsymmetric: z.boolean().optional(),
  rawInp: z.string().optional(),
  dirty: z.boolean().optional(),
  geoMeta: z
    .object({
      startTimeSec: z.number(),
      distanceMetric: z.enum(["osrm", "haversine"]),
      speedKmh: z.number(),
      circuity: z.number(),
      routeMode: z.enum(["open", "closed"]),
      city: z.string().optional(),
      center: z.tuple([z.number(), z.number()]).optional(),
      zoom: z.number().optional(),
      stopNames: z.record(z.string(), z.string()).optional(),
    })
    .optional(),
});

async function extractErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = await response.json();
    const parsed = ErrorResponseSchema.safeParse(body);
    if (parsed.success) return parsed.data.error.message;
  } catch {
    return fallback;
  }
  return fallback;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function parseSavedInstance(instanceJson: string): LoadedInstance | null {
  try {
    const raw = JSON.parse(instanceJson);
    const parsed = StoredInstanceSchema.safeParse(raw);
    if (!parsed.success) return null;
    const data = parsed.data;
    const stopNames = data.geoMeta?.stopNames
      ? Object.fromEntries(
          Object.entries(data.geoMeta.stopNames)
            .filter(([key]) => /^\d+$/.test(key))
            .map(([key, value]) => [Number(key), value]),
        )
      : undefined;

    return {
      label: data.label,
      n: data.n,
      customers: data.customers,
      coords: data.coords,
      coordinateSource: data.coordinateSource,
      presetRef: data.presetRef,
      bks: data.bks,
      isAsymmetric: data.isAsymmetric,
      rawInp: data.rawInp,
      dirty: false,
      geoMeta: data.geoMeta
        ? {
            ...data.geoMeta,
            stopNames,
          }
        : undefined,
    };
  } catch {
    return null;
  }
}

export function ProjectsView() {
  const authenticated = useAuthStore((s) => s.authenticated);
  const authLoaded = useAuthStore((s) => s.loaded);
  const language = usePreferencesStore((s) => s.prefs.language);

  const instance = useWorkbenchStore((s) => s.instance);
  const config = useWorkbenchStore((s) => s.config);
  const setInstance = useWorkbenchStore((s) => s.setInstance);
  const updateConfig = useWorkbenchStore((s) => s.updateConfig);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const setToast = useWorkbenchStore((s) => s.setToast);

  const [projects, setProjects] = useState<SavedProjectItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saveDescription, setSaveDescription] = useState("");
  const [saveTags, setSaveTags] = useState("");
  const [saving, setSaving] = useState(false);

  const fetchProjects = useCallback(async () => {
    if (!authenticated) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`${getApiBaseUrl()}/api/v1/projects`, {
        credentials: "include",
      });
      if (!response.ok) {
        const message = await extractErrorMessage(response, "Failed to load saved projects.");
        throw new Error(message);
      }
      const data = ListProjectsResponseSchema.parse(await response.json());
      setProjects(data.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load saved projects.");
    } finally {
      setLoading(false);
    }
  }, [authenticated]);

  useEffect(() => {
    void fetchProjects();
  }, [fetchProjects]);

  useEffect(() => {
    if (saveOpen && instance && !saveName.trim()) {
      setSaveName(instance.label.slice(0, 100));
    }
  }, [saveOpen, instance, saveName]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((project) => {
      if (project.name.toLowerCase().includes(q)) return true;
      if (project.description?.toLowerCase().includes(q)) return true;
      if (project.coordinateSource.toLowerCase().includes(q)) return true;
      return project.tags.some((tag) => tag.toLowerCase().includes(q));
    });
  }, [projects, search]);

  const handleOpenInStudio = (project: SavedProjectItem) => {
    const parsedInstance = parseSavedInstance(project.instanceJson);
    if (!parsedInstance) {
      setToast({
        kind: "error",
        text: `Unable to parse saved instance data for "${project.name}".`,
      });
      return;
    }

    setInstance(parsedInstance);

    if (project.configJson) {
      try {
        const parsedCfg = SolverConfigSchema.safeParse(JSON.parse(project.configJson));
        if (parsedCfg.success) {
          updateConfig(parsedCfg.data, { commitImmediately: true });
        }
      } catch {
        setToast({
          kind: "amber",
          text: `Opened "${project.name}", but saved solver config could not be restored.`,
        });
      }
    }

    setActiveNav("studio");
    setToast({
      kind: "info",
      text: `Opened project "${project.name}" in Studio.`,
    });
  };

  const handleDuplicate = async (project: SavedProjectItem) => {
    setBusyId(project.id);
    setError(null);
    try {
      const response = await fetch(
        `${getApiBaseUrl()}/api/v1/projects/${encodeURIComponent(project.id)}/duplicate`,
        {
          method: "POST",
          credentials: "include",
        },
      );
      if (!response.ok) {
        throw new Error(await extractErrorMessage(response, "Failed to duplicate project."));
      }
      const created = SavedProjectItemSchema.parse(await response.json());
      setProjects((prev) => [created, ...prev]);
      setToast({
        kind: "info",
        text: `Duplicated "${project.name}".`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to duplicate project.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (project: SavedProjectItem) => {
    if (confirmDeleteId !== project.id) {
      setConfirmDeleteId(project.id);
      return;
    }

    setBusyId(project.id);
    setError(null);
    try {
      const response = await fetch(
        `${getApiBaseUrl()}/api/v1/projects/${encodeURIComponent(project.id)}`,
        {
          method: "DELETE",
          credentials: "include",
        },
      );
      if (!response.ok) {
        throw new Error(await extractErrorMessage(response, "Failed to delete project."));
      }
      setProjects((prev) => prev.filter((item) => item.id !== project.id));
      setConfirmDeleteId(null);
      setToast({
        kind: "info",
        text: `Deleted project "${project.name}".`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete project.");
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveCurrentWorkspace = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!instance || saving) return;

    const trimmedName = saveName.trim();
    if (!trimmedName) {
      setError("Please enter a project name.");
      return;
    }

    const tags = saveTags
      .split(",")
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0 && tag.length <= 30)
      .slice(0, 8);

    const payload: CreateProjectRequest = {
      name: trimmedName.slice(0, 100),
      description: saveDescription.trim() ? saveDescription.trim().slice(0, 400) : null,
      coordinateSource: instance.coordinateSource,
      n: instance.n,
      tags,
      instanceJson: JSON.stringify(instance),
      configJson: JSON.stringify(config),
    };

    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`${getApiBaseUrl()}/api/v1/projects`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        throw new Error(await extractErrorMessage(response, "Failed to save project."));
      }
      const saved = SavedProjectItemSchema.parse(await response.json());
      setProjects((prev) => [saved, ...prev]);
      setSaveName("");
      setSaveDescription("");
      setSaveTags("");
      setSaveOpen(false);
      setToast({
        kind: "info",
        text: `Saved workspace as "${saved.name}".`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save current workspace.");
    } finally {
      setSaving(false);
    }
  };

  if (authLoaded && !authenticated) {
    return (
      <PageShell>
        <PageHeader
          title={getUiLabel(language, "savedProjectsTitle")}
          description={getUiLabel(language, "savedProjectsDesc")}
        />
        <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-14 text-center shadow-[var(--shadow-xs)]">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]">
            <FolderOpen className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Sign in to access your saved projects
            </h2>
            <p className="max-w-md text-xs text-[var(--text-secondary)]">
              Keep your custom maps, imported CSV orders, and tuned solver configurations synced to your account.
            </p>
          </div>
          <Link
            href="/login"
            className="inline-flex h-9 items-center justify-center rounded-lg bg-[var(--accent-solid)] px-4 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-solid-hover)]"
          >
            Sign in
          </Link>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <PageHeader
        title={getUiLabel(language, "savedProjectsTitle")}
        description={getUiLabel(language, "savedProjectsDesc")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchProjects()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              disabled={!instance}
              onClick={() => setSaveOpen((prev) => !prev)}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--accent-solid)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-solid-hover)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              <span>{getUiLabel(language, "saveCurrentWorkspace")}</span>
            </button>
          </div>
        }
      />

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--danger-soft-bg)] px-3.5 py-2.5 text-xs text-[var(--danger-soft-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {saveOpen && instance && (
        <form
          onSubmit={(event) => void handleSaveCurrentWorkspace(event)}
          className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-[var(--text-primary)]">
              Save current workspace ({instance.label} · {instance.n} stops)
            </h2>
            <button
              type="button"
              onClick={() => setSaveOpen(false)}
              className="cursor-pointer text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Cancel
            </button>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-[var(--text-primary)]">Project name</span>
              <input
                type="text"
                required
                maxLength={100}
                value={saveName}
                onChange={(event) => setSaveName(event.target.value)}
                placeholder="e.g. Hanoi Morning Shift"
                className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-solid)]"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-[var(--text-primary)]">Description (optional)</span>
              <input
                type="text"
                maxLength={400}
                value={saveDescription}
                onChange={(event) => setSaveDescription(event.target.value)}
                placeholder="Notes about this route"
                className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-solid)]"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-[var(--text-primary)]">Tags (comma-separated)</span>
              <input
                type="text"
                value={saveTags}
                onChange={(event) => setSaveTags(event.target.value)}
                placeholder="hanoi, morning, geo"
                className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-solid)]"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSaveOpen(false)}
              className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--accent-solid)] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-solid-hover)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Save project</span>
            </button>
          </div>
        </form>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Filter by name, description, tag, or type…"
            className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-9 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-solid)]"
          />
        </div>
        <p className="text-xs text-[var(--text-secondary)]">
          Showing {filteredProjects.length} of {projects.length} project
          {projects.length === 1 ? "" : "s"}
        </p>
      </div>

      {loading && projects.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-12 text-xs text-[var(--text-secondary)]">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading saved projects…</span>
        </div>
      ) : filteredProjects.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-12 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            <FolderOpen className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {projects.length === 0 ? "No saved projects yet" : "No projects match your filter"}
          </p>
          <p className="max-w-sm text-xs text-[var(--text-secondary)]">
            {projects.length === 0
              ? "Load an instance or import CSV orders in Studio, then save the workspace here."
              : "Try clearing or broadening your search query."}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          {filteredProjects.map((project) => {
            const isBusy = busyId === project.id;
            const isConfirmingDelete = confirmDeleteId === project.id;
            return (
              <div
                key={project.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {project.name}
                    </h3>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft-bg)] px-2 py-0.5 text-xs font-medium uppercase text-[var(--accent-soft-text)]">
                      {project.coordinateSource === "geo" && <MapPin className="h-3 w-3" />}
                      <span>{project.coordinateSource}</span>
                    </span>
                    <span className="font-mono-tabular inline-flex items-center rounded-full bg-[var(--neutral-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--neutral-soft-text)]">
                      N = {project.n}
                    </span>
                  </div>
                  {project.description && (
                    <p className="text-xs text-[var(--text-secondary)]">{project.description}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                    <span>Updated {formatDate(project.updatedAt)}</span>
                    {project.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs text-[var(--text-secondary-on-subtle)]"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleOpenInStudio(project)}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--accent-solid)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-solid-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>Open in Studio</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleDuplicate(project)}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Duplicate</span>
                  </button>
                  {isConfirmingDelete ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(project)}
                        className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg bg-[var(--danger-soft-bg)] px-2.5 text-xs font-medium text-[var(--danger-soft-text)] transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        <span>Confirm</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(null)}
                        className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDelete(project)}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-accent)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--accent-soft-text)] transition-colors hover:bg-[var(--accent-soft-bg)] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </PageShell>
  );
}
