"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  Image as ImageIcon,
  XCircle,
} from "lucide-react";
import type { SolveRequest, SolverConfig, StructuredNode } from "@tsptw/shared";
import { getApiBaseUrl } from "../../lib/api-client";
import { deriveGanttStops } from "../../lib/gantt-schedule";
import {
  selectActiveSnapshot,
  useWorkbenchStore,
  type LoadedInstance,
} from "../../store/workbench-store";

type SnippetLanguage = "curl" | "typescript" | "python";

const ENDPOINT_REFERENCE: ReadonlyArray<{
  method: "POST" | "GET";
  path: string;
  description: string;
}> = [
  {
    method: "POST",
    path: "/api/v1/solve",
    description: "Queue a solver job from a preset, raw .inp text, or structured JSON.",
  },
  {
    method: "GET",
    path: "/api/v1/jobs/:id/stream",
    description: "Subscribe to live SSE events (init, best_solution, telemetry, summary).",
  },
  {
    method: "GET",
    path: "/api/v1/jobs/:id/schedule",
    description: "Fetch the verified per-stop arrival, wait, service, and slack schedule.",
  },
  {
    method: "POST",
    path: "/api/v1/jobs/:id/cancel",
    description: "Request cooperative cancellation of a queued or running solver job.",
  },
  {
    method: "GET",
    path: "/api/v1/presets",
    description: "List all available literature and generated benchmark suites.",
  },
];

function buildSolvePayload(
  instance: LoadedInstance | null,
  config: SolverConfig,
): { payload: SolveRequest; isFallback: boolean; inputKind: "preset" | "raw_inp" | "structured" } {
  if (!instance) {
    return {
      isFallback: true,
      inputKind: "preset",
      payload: {
        input: {
          kind: "preset",
          suite: "generated",
          name: "n20_01",
        },
        config,
      },
    };
  }

  if (instance.presetRef && !instance.dirty) {
    return {
      isFallback: false,
      inputKind: "preset",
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
      inputKind: "raw_inp",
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
    inputKind: "structured",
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

function sanitizeFilenameSegment(label: string): string {
  const cleaned = label
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned.length > 0 ? cleaned : "tsptw_solution";
}

function triggerBlobDownload(filename: string, content: BlobPart, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function triggerDataUrlDownload(filename: string, dataUrl: string): void {
  const anchor = document.createElement("a");
  anchor.href = dataUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export function DeveloperApiView() {
  const instance = useWorkbenchStore((s) => s.instance);
  const config = useWorkbenchStore((s) => s.config);
  const activeJobId = useWorkbenchStore((s) => s.activeJobId);
  const snapshots = useWorkbenchStore((s) => s.snapshots);
  const replayIndex = useWorkbenchStore((s) => s.replayIndex);
  const activeSnapshot = useWorkbenchStore(selectActiveSnapshot);

  const [language, setLanguage] = useState<SnippetLanguage>("curl");
  const [expandInlineJson, setExpandInlineJson] = useState(false);
  const [copiedMain, setCopiedMain] = useState(false);
  const [copiedStream, setCopiedStream] = useState(false);
  const [confirmInfeasibleOut, setConfirmInfeasibleOut] = useState(false);
  const [pngNotice, setPngNotice] = useState<string | null>(null);
  const [lastExported, setLastExported] = useState<string | null>(null);

  const baseUrl = getApiBaseUrl();
  const streamJobId = activeJobId ?? "<id>";

  const isLargeNonPreset = Boolean(
    instance && instance.n > 100 && !(instance.presetRef && !instance.dirty),
  );
  const shouldUseFileFlag = isLargeNonPreset && !expandInlineJson;

  useEffect(() => {
    setExpandInlineJson(false);
    setCopiedMain(false);
    setCopiedStream(false);
  }, [instance?.label, instance?.n, instance?.dirty]);

  useEffect(() => {
    setConfirmInfeasibleOut(false);
    setPngNotice(null);
  }, [activeSnapshot?.seq]);

  const { payload, isFallback, inputKind } = useMemo(
    () => buildSolvePayload(instance, config),
    [instance, config],
  );

  const solveSnippet = useMemo(() => {
    if (language === "curl") {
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

    if (language === "typescript") {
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
  }, [language, shouldUseFileFlag, baseUrl, payload, instance?.n]);

  const streamSnippet = useMemo(() => {
    const streamUrl = `${baseUrl}/api/v1/jobs/${streamJobId}/stream`;
    if (language === "typescript") {
      return [
        `const es = new EventSource("${streamUrl}");`,
        `es.addEventListener("best_solution", (e) => console.log("Best:", JSON.parse(e.data)));`,
        `es.addEventListener("summary", (e) => {`,
        `  console.log("Summary:", JSON.parse(e.data));`,
        `  es.close();`,
        `});`,
      ].join("\n");
    }
    if (language === "python") {
      return [
        `with requests.get("${streamUrl}", stream=True, timeout=120) as stream:`,
        `    for line in stream.iter_lines(decode_unicode=True):`,
        `        if line and line.startswith("data:"):`,
        `            print(line)`,
      ].join("\n");
    }
    return `curl -N -H "Accept: text/event-stream" "${streamUrl}"`;
  }, [language, baseUrl, streamJobId]);

  const ganttStops = useMemo(() => {
    if (!activeSnapshot || !instance) return [];
    return deriveGanttStops(activeSnapshot, instance.customers);
  }, [activeSnapshot, instance]);

  const hasSnapshot = Boolean(activeSnapshot && instance);
  const baseName = `${sanitizeFilenameSegment(instance?.label ?? "tsptw")}-seq${activeSnapshot?.seq ?? 0}`;
  const activeStepDisplay =
    snapshots.length > 0
      ? `${replayIndex >= 0 && replayIndex < snapshots.length ? replayIndex + 1 : snapshots.length}/${snapshots.length}`
      : null;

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

  const handleDownloadJson = () => {
    if (!activeSnapshot || !instance) return;
    const filename = `${baseName}.json`;
    const artifact = {
      exportedAt: new Date().toISOString(),
      instance: {
        label: instance.label,
        n: instance.n,
        coordinateSource: instance.coordinateSource,
        presetRef: instance.presetRef ?? null,
        bks: instance.bks ?? null,
        isAsymmetric: instance.isAsymmetric ?? false,
      },
      config,
      snapshot: {
        seq: activeSnapshot.seq,
        iter: activeSnapshot.iter,
        elapsedMs: activeSnapshot.elapsedMs,
        travelCost: activeSnapshot.travelCost,
        completionTime: activeSnapshot.completionTime,
        waitingTime: activeSnapshot.waitingTime,
        feasible: activeSnapshot.feasible,
        source: activeSnapshot.source,
        destroyOp: activeSnapshot.destroyOp,
        repairOp: activeSnapshot.repairOp,
      },
      route: activeSnapshot.route,
      finishTime: activeSnapshot.finishTime,
      schedule: ganttStops,
    };
    triggerBlobDownload(
      filename,
      JSON.stringify(artifact, null, 2),
      "application/json;charset=utf-8",
    );
    setLastExported(filename);
  };

  const handleDownloadCsv = () => {
    if (!activeSnapshot || !instance) return;
    const filename = `${baseName}.csv`;
    const header = "visit_order,customer_id,e,l,s,arrival,wait,start,finish,slack";
    const rows = ganttStops.map((stop) =>
      [
        stop.order,
        stop.customerId,
        stop.earliest,
        stop.latest,
        stop.service,
        stop.arrivalTime,
        stop.waitingTime,
        stop.serviceStart,
        stop.finishTime,
        stop.slackToLatest,
      ].join(","),
    );
    triggerBlobDownload(filename, `${[header, ...rows].join("\n")}\n`, "text/csv;charset=utf-8");
    setLastExported(filename);
  };

  const handleDownloadOut = () => {
    if (!activeSnapshot || !instance) return;
    if (!activeSnapshot.feasible && !confirmInfeasibleOut) {
      setConfirmInfeasibleOut(true);
      return;
    }
    const filename = `${baseName}.out`;
    const content = `${activeSnapshot.route.length}\n${activeSnapshot.route.join(" ")}\n`;
    triggerBlobDownload(filename, content, "text/plain;charset=utf-8");
    setLastExported(filename);
  };

  const handleDownloadPng = () => {
    setPngNotice(null);
    if (!hasSnapshot) return;
    const canvas = document.querySelector("canvas");
    if (!canvas) {
      setPngNotice(
        "The Route Canvas is not mounted in this view. Switch to Studio to render the canvas before capturing PNG.",
      );
      return;
    }
    try {
      const dataUrl = canvas.toDataURL("image/png");
      const filename = `${baseName}.png`;
      triggerDataUrlDownload(filename, dataUrl);
      setLastExported(filename);
    } catch {
      setPngNotice("Unable to export canvas image due to browser canvas restrictions.");
    }
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-[var(--bg-canvas)] p-6 text-[var(--text-primary)]">
      <div className="mx-auto grid w-full max-w-[1440px] grid-cols-1 items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <section className="flex flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-workbench)] p-6 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-5">
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                Solver API
              </h1>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Live REST and SSE request snippets synchronized with your active instance and
                solver settings.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={`${baseUrl}/api/docs`}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: "var(--cta-primary-text)" }}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--cta-primary)] px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-[var(--cta-primary-hover)]"
              >
                <span>Open Swagger UI</span>
                <span className="font-mono-tabular text-xs opacity-85">(/api/docs)</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>

              <a
                href={`${baseUrl}/api/v1/openapi.json`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-workbench)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
              >
                <span className="font-mono-tabular">/api/v1/openapi.json</span>
                <ExternalLink className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              </a>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-y border-[var(--border-subtle)] py-3 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-[var(--text-secondary)]">
              <span className="font-medium text-[var(--text-primary)]">
                {instance ? instance.label : "generated/n20_01 (sample)"}
              </span>
              <span className="text-[var(--text-muted)]">&middot;</span>
              <span className="font-mono-tabular">{inputKind}</span>
              {instance && (
                <>
                  <span className="text-[var(--text-muted)]">&middot;</span>
                  <span className="font-mono-tabular">N={instance.n}</span>
                </>
              )}
              {isFallback && (
                <span className="text-[var(--text-muted)]">
                  &mdash; load any instance to populate its exact payload
                </span>
              )}
            </div>

            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
              {baseUrl}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-5 pb-3">
            <div
              role="tablist"
              aria-label="API code language"
              className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 text-xs"
            >
              {(
                [
                  { id: "curl", label: "cURL" },
                  { id: "typescript", label: "TypeScript" },
                  { id: "python", label: "Python" },
                ] as const
              ).map((tab) => {
                const selected = language === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setLanguage(tab.id)}
                    className={`rounded px-3 py-1 font-medium transition-colors ${
                      selected
                        ? "bg-[var(--bg-workbench)] text-[var(--text-primary)] shadow-xs"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {isLargeNonPreset && (
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    triggerBlobDownload(
                      "instance.json",
                      JSON.stringify(payload, null, 2),
                      "application/json;charset=utf-8",
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-workbench)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
                >
                  <Download className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
                  <span className="font-mono-tabular">instance.json</span>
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

          {shouldUseFileFlag && (
            <p className="mb-3 border-l-2 border-[var(--status-tight)] pl-3 text-xs text-[var(--text-secondary)]">
              Custom instance has{" "}
              <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
                N={instance?.n}
              </span>
              . Using{" "}
              <code className="font-mono-tabular text-[var(--text-primary)]">
                --data-binary @instance.json
              </code>{" "}
              by default; toggle Expand inline JSON to inspect the full body.
            </p>
          )}

          <div className="pb-5">
            <div className="overflow-hidden rounded-lg border border-[#27272A] bg-[#18181B]">
              <div className="flex items-center justify-between gap-2 border-b border-[#27272A] bg-[#202024] px-3.5 py-2">
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  <span className="font-mono-tabular rounded bg-[#052E24] px-1.5 py-0.5 text-xs font-semibold text-[#34D399]">
                    POST
                  </span>
                  <span className="font-medium text-[#FAFAF9]">1. Submit Solve Job</span>
                  <span className="font-mono-tabular truncate text-xs text-[#A1A1AA]">
                    /api/v1/solve
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => void copyText(solveSnippet, "main")}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded border border-[#3F3F46] bg-[#27272A] px-2.5 py-1 text-xs font-medium text-[#FAFAF9] transition-colors hover:bg-[#3F3F46]"
                >
                  {copiedMain ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#34D399]" />
                      <span className="text-[#34D399]">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-[#A1A1AA]" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>

              <pre className="font-mono-tabular max-h-[340px] overflow-auto p-4 text-xs leading-relaxed text-[#F4F4F5]">
                <code>{solveSnippet}</code>
              </pre>
            </div>
          </div>

          <div className="pb-6">
            <div className="overflow-hidden rounded-lg border border-[#27272A] bg-[#18181B]">
              <div className="flex items-center justify-between gap-2 border-b border-[#27272A] bg-[#202024] px-3.5 py-2">
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  <span className="font-mono-tabular rounded bg-[#082F49] px-1.5 py-0.5 text-xs font-semibold text-[#38BDF8]">
                    GET
                  </span>
                  <span className="font-medium text-[#FAFAF9]">2. Stream Live Updates (SSE)</span>
                  <span className="font-mono-tabular truncate text-xs text-[#A1A1AA]">
                    /api/v1/jobs/{streamJobId}/stream
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => void copyText(streamSnippet, "stream")}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded border border-[#3F3F46] bg-[#27272A] px-2.5 py-1 text-xs font-medium text-[#FAFAF9] transition-colors hover:bg-[#3F3F46]"
                >
                  {copiedStream ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#34D399]" />
                      <span className="text-[#34D399]">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-[#A1A1AA]" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>

              <pre className="font-mono-tabular overflow-x-auto p-4 text-xs leading-relaxed text-[#F4F4F5]">
                <code>{streamSnippet}</code>
              </pre>
            </div>
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-5">
            <h2 className="pb-3 text-sm font-semibold text-[var(--text-primary)]">
              Endpoint Reference
            </h2>

            <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 text-xs font-medium text-[var(--text-secondary)]">
                    <th className="py-2 pr-3 pl-3 font-medium">Method</th>
                    <th className="px-3 py-2 font-medium">Endpoint</th>
                    <th className="py-2 pr-3 pl-3 font-medium">Purpose</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {ENDPOINT_REFERENCE.map((ep) => (
                    <tr key={`${ep.method}:${ep.path}`}>
                      <td className="py-2.5 pr-3 pl-3 align-top">
                        <span
                          className={`font-mono-tabular inline-block rounded px-1.5 py-0.5 text-xs font-semibold ${
                            ep.method === "POST"
                              ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                              : "bg-[var(--diff-added-bg)] text-[var(--diff-added)]"
                          }`}
                        >
                          {ep.method}
                        </span>
                      </td>
                      <td className="font-mono-tabular whitespace-nowrap px-3 py-2.5 align-top font-medium text-[var(--text-primary)]">
                        {ep.path}
                      </td>
                      <td className="py-2.5 pr-3 pl-3 align-top text-[var(--text-secondary)]">
                        {ep.description}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section className="flex flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-workbench)] p-6 shadow-xs">
          <div className="pb-5">
            <h2 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
              Export Center
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Download structured artifacts for the active solution snapshot.
            </p>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-4 py-3">
            {activeSnapshot && instance ? (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-5">
                  <div>
                    <div className="text-xs text-[var(--text-muted)]">Snapshot</div>
                    <div className="font-mono-tabular mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
                      Seq #{activeSnapshot.seq}
                      {activeStepDisplay && (
                        <span className="ml-1.5 text-xs font-normal text-[var(--text-muted)]">
                          ({activeStepDisplay})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="h-7 w-px bg-[var(--border-subtle)]" />

                  <div>
                    <div className="text-xs text-[var(--text-muted)]">Travel Cost</div>
                    <div className="font-mono-tabular mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
                      {activeSnapshot.travelCost.toLocaleString()}
                    </div>
                  </div>
                </div>

                {activeSnapshot.feasible ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-feasible)]/30 bg-[var(--status-feasible-bg)] px-2.5 py-0.5 text-xs font-semibold text-[var(--status-feasible)]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Feasible</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-violated)]/30 bg-[var(--status-violated-bg)] px-2.5 py-0.5 text-xs font-semibold text-[var(--status-violated)]">
                    <XCircle className="h-3.5 w-3.5" />
                    <span>Infeasible</span>
                  </span>
                )}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">
                No solution snapshot available yet. Run the solver from Studio or Benchmarks to
                unlock downloads.
              </p>
            )}
          </div>

          {activeSnapshot && !activeSnapshot.feasible && (
            <div className="mt-4 flex items-start gap-2 border-l-2 border-[var(--status-violated)] pl-3 text-xs text-[var(--text-secondary)]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-violated)]" />
              <span>
                Active snapshot violates time-window constraints; exporting{" "}
                <code className="font-mono-tabular text-[var(--text-primary)]">.out</code> requires
                confirmation.
              </span>
            </div>
          )}

          <div className="mt-2 divide-y divide-[var(--border-subtle)] border-b border-[var(--border-subtle)]">
            <div className="flex items-start justify-between gap-4 py-4">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <FileJson className="h-4 w-4 shrink-0 text-[var(--accent-brand)]" />
                  <h3 className="text-sm font-medium text-[var(--text-primary)]">
                    JSON Solution Package
                  </h3>
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Instance metadata, solver config, KPIs, route, finish times, and full stop
                  schedule.
                </p>
                <p className="font-mono-tabular truncate text-[11px] text-[var(--text-muted)]">
                  {baseName}.json
                </p>
              </div>

              <button
                type="button"
                disabled={!hasSnapshot}
                onClick={handleDownloadJson}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[var(--cta-primary)] px-3 py-1.5 text-xs font-medium text-[var(--cta-primary-text)] transition-colors hover:bg-[var(--cta-primary-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>JSON</span>
              </button>
            </div>

            <div className="flex items-start justify-between gap-4 py-4">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 shrink-0 text-[var(--status-feasible)]" />
                  <h3 className="text-sm font-medium text-[var(--text-primary)]">
                    CSV Stop Schedule
                  </h3>
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Columns:{" "}
                  <code className="font-mono-tabular text-[11px] text-[var(--text-primary)]">
                    visit_order,customer_id,e,l,s,arrival,wait,start,finish,slack
                  </code>
                </p>
                <p className="font-mono-tabular truncate text-[11px] text-[var(--text-muted)]">
                  {baseName}.csv
                </p>
              </div>

              <button
                type="button"
                disabled={!hasSnapshot}
                onClick={handleDownloadCsv}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-workbench)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>CSV</span>
              </button>
            </div>

            <div className="flex items-start justify-between gap-4 py-4">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <FileCode2 className="h-4 w-4 shrink-0 text-[var(--status-tight)]" />
                  <h3 className="text-sm font-medium text-[var(--text-primary)]">
                    Standard <span className="font-mono-tabular">.out</span> Route File
                  </h3>
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Line 1 = <code className="font-mono-tabular">N</code>, line 2 = space-separated
                  1-based customer IDs for verifier scripts.
                </p>
                <p className="font-mono-tabular truncate text-[11px] text-[var(--text-muted)]">
                  {baseName}.out
                </p>
                {activeSnapshot && !activeSnapshot.feasible && confirmInfeasibleOut && (
                  <p className="text-[11px] text-[var(--status-tight)]">
                    Click again to confirm downloading an infeasible route.
                  </p>
                )}
              </div>

              <button
                type="button"
                disabled={!hasSnapshot}
                onClick={handleDownloadOut}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-workbench)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>
                  {activeSnapshot && !activeSnapshot.feasible && confirmInfeasibleOut
                    ? "Confirm .out"
                    : ".out"}
                </span>
              </button>
            </div>

            <div className="flex items-start justify-between gap-4 py-4">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <ImageIcon className="h-4 w-4 shrink-0 text-[var(--diff-added)]" />
                  <h3 className="text-sm font-medium text-[var(--text-primary)]">Canvas PNG</h3>
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Export the rendered route visualization canvas as a PNG image.
                </p>
                {!hasSnapshot ? (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Disabled until a solution snapshot is available.
                  </p>
                ) : pngNotice ? (
                  <p className="text-[11px] text-[var(--status-tight)]">{pngNotice}</p>
                ) : (
                  <p className="font-mono-tabular truncate text-[11px] text-[var(--text-muted)]">
                    {baseName}.png
                  </p>
                )}
              </div>

              <button
                type="button"
                disabled={!hasSnapshot}
                onClick={handleDownloadPng}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-workbench)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>PNG</span>
              </button>
            </div>
          </div>

          <div className="mt-auto pt-4 text-xs text-[var(--text-muted)]">
            <span className="font-mono-tabular">
              {lastExported ? `Downloaded ${lastExported}` : "Ready to export"}
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
