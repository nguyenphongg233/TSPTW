"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Code2, Copy, Download, ExternalLink, Terminal, X } from "lucide-react";
import type { SolveRequest, SolverConfig, StructuredNode } from "@tsptw/shared";
import { getDisplayApiBaseUrl } from "../../lib/api-client";
import { buildConfigApiPayload } from "../../lib/solver-params";
import { useWorkbenchStore, type LoadedInstance } from "../../store/workbench-store";

type SnippetTab = "curl" | "typescript" | "python";

function buildSolvePayload(
  instance: LoadedInstance | null,
  rawConfig: SolverConfig,
): { payload: SolveRequest; isFallback: boolean; isPreset: boolean } {
  const config = buildConfigApiPayload(rawConfig) as SolverConfig;
  if (!instance) {
    return {
      isFallback: true,
      isPreset: true,
      payload: {
        input: {
          kind: "preset",
          suite: "dumas",
          name: "n20w20.001",
        },
        config,
      },
    };
  }

  if (instance.presetRef && !instance.dirty) {
    return {
      isFallback: false,
      isPreset: true,
      payload: {
        input: {
          kind: "preset",
          suite: instance.presetRef.suite,
          name: instance.presetRef.name,
        },
        config,
      },
    };
  }

  if (instance.rawInp) {
    return {
      isFallback: false,
      isPreset: false,
      payload: {
        input: {
          kind: "raw_inp",
          label: instance.label,
          content: instance.rawInp,
        },
        config,
      },
    };
  }

  const coordById = new Map(instance.coords.map((pt) => [pt.id, pt]));
  const depotCoord = coordById.get(0) ?? { id: 0, x: 0, y: 0 };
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
      const pt = coordById.get(c.id);
      return {
        id: c.id,
        e: c.e,
        l: c.l,
        s: c.s,
        x: pt?.x ?? 0,
        y: pt?.y ?? 0,
      };
    }),
  ];

  return {
    isFallback: false,
    isPreset: false,
    payload: {
      input: {
        kind: "structured",
        label: instance.label,
        distanceMetric: "euclidean",
        nodes,
      },
      config,
    },
  };
}

function escapeSingleQuotedShell(value: string): string {
  return value.replace(/'/g, "'\\''");
}

function toPythonLiteral(value: unknown, indent = 0): string {
  const pad = " ".repeat(indent);
  const nextPad = " ".repeat(indent + 4);
  if (value === null || value === undefined) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const items = value.map((item) => `${nextPad}${toPythonLiteral(item, indent + 4)}`);
    return `[\n${items.join(",\n")}\n${pad}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).filter(
    ([, v]) => v !== undefined,
  );
  if (entries.length === 0) return "{}";
  const lines = entries.map(
    ([k, v]) => `${nextPad}${JSON.stringify(k)}: ${toPythonLiteral(v, indent + 4)}`,
  );
  return `{\n${lines.join(",\n")}\n${pad}}`;
}

function triggerJsonDownload(filename: string, payload: SolveRequest): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function ApiCurlDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const instance = useWorkbenchStore((s) => s.instance);
  const config = useWorkbenchStore((s) => s.config);
  const activeJobId = useWorkbenchStore((s) => s.activeJobId);

  const [activeTab, setActiveTab] = useState<SnippetTab>("curl");
  const [expandInlineJson, setExpandInlineJson] = useState(false);
  const [copiedMain, setCopiedMain] = useState(false);
  const [copiedStream, setCopiedStream] = useState(false);

  const isLargeNonPreset = Boolean(
    instance && instance.n > 100 && !(instance.presetRef && !instance.dirty),
  );

  useEffect(() => {
    if (!open) return;
    setExpandInlineJson(false);
    setCopiedMain(false);
    setCopiedStream(false);
  }, [open, instance?.label, instance?.n, instance?.dirty]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const [browserOrigin, setBrowserOrigin] = useState("");
  useEffect(() => {
    setBrowserOrigin(window.location.origin);
  }, []);

  const baseUrl = getDisplayApiBaseUrl(browserOrigin);
  const streamJobId = activeJobId ?? "<jobId>";

  const { payload, isFallback, isPreset } = useMemo(
    () => buildSolvePayload(instance, config),
    [instance, config],
  );

  const shouldUseFileFlag = isLargeNonPreset && !expandInlineJson;

  const mainSnippet = useMemo(() => {
    if (!open) return "";

    if (activeTab === "curl") {
      if (shouldUseFileFlag) {
        return [
          `# Save payload to instance.json (N = ${instance?.n ?? 0}), then submit:`,
          `curl -sS -X POST "${baseUrl}/api/v1/solve" \\`,
          `  -H "Content-Type: application/json" \\`,
          `  --data-binary @instance.json`,
        ].join("\n");
      }

      const jsonBody = JSON.stringify(payload, null, 2);
      return [
        `curl -sS -X POST "${baseUrl}/api/v1/solve" \\`,
        `  -H "Content-Type: application/json" \\`,
        `  -d '${escapeSingleQuotedShell(jsonBody)}'`,
      ].join("\n");
    }

    if (activeTab === "typescript") {
      if (shouldUseFileFlag) {
        return [
          `import { readFileSync } from "node:fs";`,
          ``,
          `const payload = JSON.parse(readFileSync("./instance.json", "utf8"));`,
          ``,
          `const response = await fetch("${baseUrl}/api/v1/solve", {`,
          `  method: "POST",`,
          `  headers: { "Content-Type": "application/json" },`,
          `  body: JSON.stringify(payload),`,
          `});`,
          ``,
          `if (!response.ok) throw new Error(\`HTTP \${response.status}\`);`,
          `const { jobId, streamUrl } = await response.json();`,
          `console.log("Queued job:", jobId, streamUrl);`,
        ].join("\n");
      }

      const jsonBody = JSON.stringify(payload, null, 2);
      return [
        `const payload = ${jsonBody};`,
        ``,
        `const response = await fetch("${baseUrl}/api/v1/solve", {`,
        `  method: "POST",`,
        `  headers: { "Content-Type": "application/json" },`,
        `  body: JSON.stringify(payload),`,
        `});`,
        ``,
        `if (!response.ok) throw new Error(\`HTTP \${response.status}\`);`,
        `const { jobId, streamUrl } = await response.json();`,
        `console.log("Queued job:", jobId, streamUrl);`,
      ].join("\n");
    }

    if (shouldUseFileFlag) {
      return [
        `import json`,
        `import requests`,
        ``,
        `with open("instance.json", "r", encoding="utf-8") as fh:`,
        `    payload = json.load(fh)`,
        ``,
        `resp = requests.post("${baseUrl}/api/v1/solve", json=payload, timeout=30)`,
        `resp.raise_for_status()`,
        `job = resp.json()`,
        `print("Queued job:", job["jobId"], job["streamUrl"])`,
      ].join("\n");
    }

    const pyPayload = toPythonLiteral(payload);
    return [
      `import requests`,
      ``,
      `payload = ${pyPayload}`,
      ``,
      `resp = requests.post("${baseUrl}/api/v1/solve", json=payload, timeout=30)`,
      `resp.raise_for_status()`,
      `job = resp.json()`,
      `print("Queued job:", job["jobId"], job["streamUrl"])`,
    ].join("\n");
  }, [open, activeTab, shouldUseFileFlag, baseUrl, payload, instance?.n]);

  const streamSnippet = useMemo(() => {
    const streamUrl = `${baseUrl}/api/v1/jobs/${streamJobId}/stream`;
    if (activeTab === "typescript") {
      return [
        `const es = new EventSource("${streamUrl}");`,
        `es.addEventListener("best_solution", (e) => console.log("Best:", JSON.parse(e.data)));`,
        `es.addEventListener("summary", (e) => {`,
        `  console.log("Done:", JSON.parse(e.data));`,
        `  es.close();`,
        `});`,
      ].join("\n");
    }
    if (activeTab === "python") {
      return [
        `with requests.get("${streamUrl}", stream=True, timeout=120) as stream:`,
        `    for line in stream.iter_lines(decode_unicode=True):`,
        `        if line and line.startswith("data:"):`,
        `            print(line)`,
      ].join("\n");
    }
    return `curl -N -H "Accept: text/event-stream" "${streamUrl}"`;
  }, [activeTab, baseUrl, streamJobId]);

  if (!open) return null;

  const copyText = async (text: string, target: "main" | "stream") => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      textarea.remove();
    }
    if (target === "main") {
      setCopiedMain(true);
      window.setTimeout(() => setCopiedMain(false), 2000);
    } else {
      setCopiedStream(true);
      window.setTimeout(() => setCopiedStream(false), 2000);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-curl-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="relative flex h-full w-full max-w-xl flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-workbench)] text-[var(--text-primary)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--accent-brand)]">
              <Terminal className="h-4 w-4" />
            </div>
            <div>
              <h2 id="api-curl-drawer-title" className="text-sm font-semibold tracking-tight">
                API &amp; cURL Inspector
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Reproduce the active solve request and SSE stream from your terminal
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close API drawer"
            className="rounded-md p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-5 py-3">
          <div className="min-w-0 text-xs text-[var(--text-secondary)]">
            <span className="font-medium text-[var(--text-primary)]">
              {instance ? instance.label : "dumas/n20w20.001"}
            </span>
            <span className="mx-1.5 text-[var(--text-muted)]">&middot;</span>
            <span className="font-mono-tabular">
              {isPreset ? "preset" : instance?.rawInp ? "raw_inp" : "structured"}
            </span>
            {instance && (
              <>
                <span className="mx-1.5 text-[var(--text-muted)]">&middot;</span>
                <span className="font-mono-tabular">N={instance.n}</span>
              </>
            )}
          </div>

          <a
            href={`${baseUrl}/api/docs`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-workbench)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-brand)] hover:text-[var(--accent-brand)]"
          >
            <span>Open Swagger UI</span>
            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
              (/api/docs)
            </span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {isFallback && (
            <div className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-secondary)]">
              No instance is currently loaded; showing a sample{" "}
              <span className="font-mono-tabular text-[var(--text-primary)]">
                dumas/n20w20.001
              </span>{" "}
              preset with your active solver configuration.
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="Code snippet language"
              className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 font-mono-tabular text-xs"
            >
              {(
                [
                  { id: "curl", label: "cURL" },
                  { id: "typescript", label: "TypeScript" },
                  { id: "python", label: "Python" },
                ] as const
              ).map((tab) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveTab(tab.id)}
                    className={`rounded px-3 py-1 transition-colors ${
                      selected
                        ? "bg-[var(--accent-brand)] text-white font-medium"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {isLargeNonPreset && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => triggerJsonDownload("instance.json", payload)}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>instance.json</span>
                </button>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-secondary)] select-none">
                  <input
                    type="checkbox"
                    checked={expandInlineJson}
                    onChange={(e) => setExpandInlineJson(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-[var(--border-strong)] accent-[var(--accent-brand)]"
                  />
                  <span>Expand inline JSON</span>
                </label>
              </div>
            )}
          </div>

          {isLargeNonPreset && !expandInlineJson && (
            <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--warning-soft-bg)] px-3 py-2 text-xs text-[var(--warning-soft-text)]">
              Large custom instance (
              <span className="font-mono-tabular">N={instance?.n}</span>). Defaulting to{" "}
              <code className="font-mono-tabular">--data-binary @instance.json</code> to keep the
              drawer responsive. Toggle <strong>Expand inline JSON</strong> to view the full body.
            </div>
          )}

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                <Code2 className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
                <span>1. Submit Solve Job</span>
                <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                  POST /api/v1/solve
                </span>
              </div>

              <button
                type="button"
                onClick={() => void copyText(mainSnippet, "main")}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
              >
                {copiedMain ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[var(--status-feasible)]" />
                    <span className="text-[var(--status-feasible)]">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>

            <pre className="font-mono-tabular max-h-[380px] overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 text-[12px] leading-relaxed text-[var(--text-primary)]">
              <code>{mainSnippet}</code>
            </pre>
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                <Terminal className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
                <span>2. Follow Live SSE Stream</span>
                <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                  GET /api/v1/jobs/{streamJobId}/stream
                </span>
              </div>

              <button
                type="button"
                onClick={() => void copyText(streamSnippet, "stream")}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
              >
                {copiedStream ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[var(--status-feasible)]" />
                    <span className="text-[var(--status-feasible)]">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>

            <pre className="font-mono-tabular overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 text-[12px] leading-relaxed text-[var(--text-primary)]">
              <code>{streamSnippet}</code>
            </pre>

            {activeTab !== "curl" && (
              <p className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                Shell equivalent:{" "}
                <span className="text-[var(--text-secondary)]">
                  curl -N &quot;{baseUrl}/api/v1/jobs/{streamJobId}/stream&quot;
                </span>
              </p>
            )}
          </section>
        </div>

        <footer className="flex items-center justify-between border-t border-[var(--border-subtle)] px-5 py-3 text-xs text-[var(--text-muted)]">
          <span className="font-mono-tabular">Base URL: {baseUrl}</span>
          <span>Press Esc to close</span>
        </footer>
      </aside>
    </div>
  );
}
