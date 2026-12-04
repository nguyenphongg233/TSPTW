"use client";

import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import type { SolveRequest, SolverConfig, StructuredNode } from "@tsptw/shared";
import { PageHeader, PageShell, ToggleSwitch } from "@/components/ui/primitives";
import { getDisplayApiBaseUrl } from "../../lib/api-client";
import { buildConfigApiPayload } from "../../lib/solver-params";
import {
  useWorkbenchStore,
  type LoadedInstance,
} from "../../store/workbench-store";

type SnippetLanguage = "curl" | "typescript" | "python";
type ApiEnvironment = "production" | "local";

const PRODUCTION_API_BASE = "https://api.tsptw.studio";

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
  rawConfig: SolverConfig,
): { payload: SolveRequest; isFallback: boolean; inputKind: "preset" | "raw_inp" | "structured" } {
  const config = buildConfigApiPayload(rawConfig) as SolverConfig;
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

function generateMockKeySuffix(): string {
  const chars = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

const CODE_TOKEN_RE =
  /("(?:\\.|[^"\\])*"(?=\s*:))|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|((?:^|\s)--?[a-zA-Z0-9-]+)|\b(curl|POST|GET|import|from|const|let|await|async|if|throw|new|while|break|with|as|for|in|and|True|False|None|true|false|null)\b|\b(\d+(?:\.\d+)?)\b|([{}[\](),:;\\])/g;

function renderHighlightedLine(line: string, language: SnippetLanguage): ReactNode {
  const trimmed = line.trimStart();
  if (
    ((language === "curl" || language === "python") && trimmed.startsWith("#")) ||
    (language === "typescript" && trimmed.startsWith("//"))
  ) {
    return <span className="text-[var(--code-punct)]">{line}</span>;
  }

  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let keyIdx = 0;
  CODE_TOKEN_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = CODE_TOKEN_RE.exec(line)) !== null) {
    const start = match.index;
    const full = match[0];

    if (start > lastIndex) {
      nodes.push(
        <span key={keyIdx++} className="text-[var(--code-text)]">
          {line.slice(lastIndex, start)}
        </span>,
      );
    }

    if (match[1] !== undefined) {
      nodes.push(
        <span key={keyIdx++} className="font-medium text-[var(--code-key)]">
          {full}
        </span>,
      );
    } else if (match[2] !== undefined) {
      nodes.push(
        <span key={keyIdx++} className="text-[var(--code-string)]">
          {full}
        </span>,
      );
    } else if (match[3] !== undefined) {
      const leadSpaceMatch = full.match(/^(\s+)(.*)$/);
      if (leadSpaceMatch) {
        nodes.push(
          <span key={keyIdx++} className="text-[var(--code-text)]">
            {leadSpaceMatch[1]}
          </span>,
        );
        nodes.push(
          <span key={keyIdx++} className="font-medium text-[var(--code-key)]">
            {leadSpaceMatch[2]}
          </span>,
        );
      } else {
        nodes.push(
          <span key={keyIdx++} className="font-medium text-[var(--code-key)]">
            {full}
          </span>,
        );
      }
    } else if (match[4] !== undefined) {
      nodes.push(
        <span key={keyIdx++} className="font-medium text-[var(--code-key)]">
          {full}
        </span>,
      );
    } else if (match[5] !== undefined) {
      nodes.push(
        <span key={keyIdx++} className="text-[var(--code-number)]">
          {full}
        </span>,
      );
    } else if (match[6] !== undefined) {
      nodes.push(
        <span key={keyIdx++} className="text-[var(--code-punct)]">
          {full}
        </span>,
      );
    }

    lastIndex = start + full.length;
  }

  if (lastIndex < line.length) {
    nodes.push(
      <span key={keyIdx++} className="text-[var(--code-text)]">
        {line.slice(lastIndex)}
      </span>,
    );
  }

  return nodes;
}

function renderHighlightedCode(code: string, language: SnippetLanguage): ReactNode {
  const lines = code.split("\n");
  return lines.map((line, idx) => (
    <Fragment key={idx}>
      {renderHighlightedLine(line, language)}
      {idx < lines.length - 1 ? "\n" : null}
    </Fragment>
  ));
}

export function DeveloperApiView() {
  const instance = useWorkbenchStore((s) => s.instance);
  const config = useWorkbenchStore((s) => s.config);
  const activeJobId = useWorkbenchStore((s) => s.activeJobId);
  const setToast = useWorkbenchStore((s) => s.setToast);

  const [env, setEnv] = useState<ApiEnvironment>("production");
  const [language, setLanguage] = useState<SnippetLanguage>("curl");
  const [expandInlineJson, setExpandInlineJson] = useState(false);
  const [expandedMainCode, setExpandedMainCode] = useState(false);
  const [expandedStreamCode, setExpandedStreamCode] = useState(false);
  const [copiedMain, setCopiedMain] = useState(false);
  const [copiedStream, setCopiedStream] = useState(false);

  // TODO: wire API key CRUD & rotation to backend auth service
  const [keySuffix, setKeySuffix] = useState("a3f9");
  const [keyRevealed, setKeyRevealed] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);

  const [browserOrigin, setBrowserOrigin] = useState("");
  useEffect(() => {
    setBrowserOrigin(window.location.origin);
  }, []);

  const localBaseUrl = getDisplayApiBaseUrl(browserOrigin);
  const isProd = env === "production";
  const solveEndpointUrl = isProd
    ? `${PRODUCTION_API_BASE}/v1/solve`
    : `${localBaseUrl}/api/v1/solve`;
  const streamJobId = isProd ? "<JOB_ID>" : (activeJobId ?? "<JOB_ID>");
  const streamEndpointUrl = isProd
    ? `${PRODUCTION_API_BASE}/v1/jobs/${streamJobId}/stream`
    : `${localBaseUrl}/api/v1/jobs/${streamJobId}/stream`;
  const displayBaseUrl = isProd ? PRODUCTION_API_BASE : localBaseUrl;

  const maskedKey = `sk_live_••••••••••••${keySuffix}`;
  const revealedKey = `sk_live_9f4b8c1d2e5a7b3c${keySuffix}`;

  const isLargeNonPreset = Boolean(
    instance && instance.n > 100 && !(instance.presetRef && !instance.dirty),
  );
  const shouldUseFileFlag = isLargeNonPreset && !expandInlineJson;

  useEffect(() => {
    setExpandInlineJson(false);
    setExpandedMainCode(false);
    setExpandedStreamCode(false);
    setCopiedMain(false);
    setCopiedStream(false);
  }, [instance?.label, instance?.n, instance?.dirty]);

  const { payload, isFallback, inputKind } = useMemo(
    () => buildSolvePayload(instance, config),
    [instance, config],
  );

  const solveSnippet = useMemo(() => {
    if (language === "curl") {
      const authLine = isProd ? `  -H "Authorization: Bearer <API_KEY>" \\` : null;
      if (shouldUseFileFlag) {
        return [
          `# Save payload to instance.json (N = ${instance?.n ?? 0}), then submit:`,
          `curl -sS -X POST "${solveEndpointUrl}" \\`,
          ...(authLine ? [authLine] : []),
          `  -H "Content-Type: application/json" \\`,
          `  --data-binary @instance.json`,
        ].join("\n");
      }
      const jsonBody = JSON.stringify(payload, null, 2);
      return [
        `curl -sS -X POST "${solveEndpointUrl}" \\`,
        ...(authLine ? [authLine] : []),
        `  -H "Content-Type: application/json" \\`,
        `  -d '${escapeSingleQuotedShell(jsonBody)}'`,
      ].join("\n");
    }

    if (language === "typescript") {
      const headersBlock = isProd
        ? [
            `  headers: {`,
            `    "Authorization": "Bearer <API_KEY>",`,
            `    "Content-Type": "application/json",`,
            `  },`,
          ]
        : [`  headers: { "Content-Type": "application/json" },`];

      if (shouldUseFileFlag) {
        return [
          `import { readFileSync } from "node:fs";`,
          ``,
          `const payload = JSON.parse(readFileSync("./instance.json", "utf8"));`,
          ``,
          `const response = await fetch("${solveEndpointUrl}", {`,
          `  method: "POST",`,
          ...headersBlock,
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
        `const response = await fetch("${solveEndpointUrl}", {`,
        `  method: "POST",`,
        ...headersBlock,
        `  body: JSON.stringify(payload),`,
        `});`,
        ``,
        `if (!response.ok) throw new Error(\`HTTP \${response.status}\`);`,
        `const { jobId, streamUrl } = await response.json();`,
        `console.log("Queued job:", jobId, streamUrl);`,
      ].join("\n");
    }

    const pyHeadersLine = isProd
      ? `headers = {"Authorization": "Bearer <API_KEY>"}`
      : null;
    const pyPostCall = isProd
      ? `resp = requests.post("${solveEndpointUrl}", headers=headers, json=payload, timeout=30)`
      : `resp = requests.post("${solveEndpointUrl}", json=payload, timeout=30)`;

    if (shouldUseFileFlag) {
      return [
        `import json`,
        `import requests`,
        ``,
        `with open("instance.json", "r", encoding="utf-8") as fh:`,
        `    payload = json.load(fh)`,
        ``,
        ...(pyHeadersLine ? [pyHeadersLine] : []),
        pyPostCall,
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
      ...(pyHeadersLine ? [pyHeadersLine] : []),
      pyPostCall,
      `resp.raise_for_status()`,
      `job = resp.json()`,
      `print("Queued job:", job["jobId"], job["streamUrl"])`,
    ].join("\n");
  }, [language, isProd, shouldUseFileFlag, solveEndpointUrl, payload, instance?.n]);

  const streamSnippet = useMemo(() => {
    if (language === "typescript") {
      if (isProd) {
        return [
          `const response = await fetch("${streamEndpointUrl}", {`,
          `  headers: {`,
          `    "Authorization": "Bearer <API_KEY>",`,
          `    "Accept": "text/event-stream",`,
          `  },`,
          `});`,
          `const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();`,
          `while (true) {`,
          `  const { value, done } = await reader.read();`,
          `  if (done) break;`,
          `  console.log(value);`,
          `}`,
        ].join("\n");
      }
      return [
        `const es = new EventSource("${streamEndpointUrl}");`,
        `es.addEventListener("best_solution", (e) => console.log("Best:", JSON.parse(e.data)));`,
        `es.addEventListener("summary", (e) => {`,
        `  console.log("Summary:", JSON.parse(e.data));`,
        `  es.close();`,
        `});`,
      ].join("\n");
    }
    if (language === "python") {
      const headersArg = isProd
        ? `, headers={"Authorization": "Bearer <API_KEY>"}`
        : "";
      return [
        `with requests.get("${streamEndpointUrl}"${headersArg}, stream=True, timeout=120) as stream:`,
        `    for line in stream.iter_lines(decode_unicode=True):`,
        `        if line and line.startswith("data:"):`,
        `            print(line)`,
      ].join("\n");
    }
    if (isProd) {
      return [
        `curl -N \\`,
        `  -H "Authorization: Bearer <API_KEY>" \\`,
        `  -H "Accept: text/event-stream" \\`,
        `  "${streamEndpointUrl}"`,
      ].join("\n");
    }
    return `curl -N -H "Accept: text/event-stream" "${streamEndpointUrl}"`;
  }, [language, isProd, streamEndpointUrl]);

  const copyText = async (text: string, target: "main" | "stream" | "key") => {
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
    } else if (target === "stream") {
      setCopiedStream(true);
      window.setTimeout(() => setCopiedStream(false), 2000);
    } else {
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 2000);
    }
  };

  const handleRotateKey = () => {
    // TODO: wire API key CRUD & rotation to backend auth service
    const nextSuffix = generateMockKeySuffix();
    setKeySuffix(nextSuffix);
    setToast({
      kind: "info",
      text: `Production API key rotated (…${nextSuffix}). Update your client environment.`,
    });
  };

  const solveLineCount = useMemo(() => solveSnippet.split("\n").length, [solveSnippet]);
  const streamLineCount = useMemo(() => streamSnippet.split("\n").length, [streamSnippet]);
  const isMainCollapsible = solveLineCount > 18;
  const isStreamCollapsible = streamLineCount > 18;

  return (
    <PageShell>
      <PageHeader
        title="Developer API"
        description="REST and Server-Sent Events snippets synchronized with your active instance and solver configuration."
        actions={
          <>
            <a
              href={`${localBaseUrl}/api/docs`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)]"
            >
              <span>Swagger UI</span>
              <span className="font-code text-xs text-[var(--text-tertiary)]">/api/docs</span>
              <ExternalLink className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
            </a>

            <a
              href={`${localBaseUrl}/api/v1/openapi.json`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)]"
            >
              <span className="font-code">/api/v1/openapi.json</span>
              <ExternalLink className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
            </a>
          </>
        }
      />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* Left Column: Solver API */}
        <section className="flex min-w-0 flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-xs)]">
          {/* Active Payload Summary Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3.5 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-[var(--text-secondary)]">
              <span className="font-mono-tabular font-medium text-[var(--text-primary)]">
                {instance ? instance.label : "generated/n20_01 (sample)"}
              </span>
              <span className="text-[var(--text-tertiary)]">&middot;</span>
              <span className="font-code">{inputKind}</span>
              {instance && (
                <>
                  <span className="text-[var(--text-tertiary)]">&middot;</span>
                  <span className="font-mono-tabular">N={instance.n}</span>
                </>
              )}
              {isFallback && (
                <span className="text-[var(--text-tertiary)]">
                  &mdash; load any instance to populate its exact payload
                </span>
              )}
            </div>

            <span className="font-code text-xs text-[var(--text-tertiary)]">{displayBaseUrl}</span>
          </div>

          {/* Environment Toggle & Inline JSON Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 pb-3.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">Environment</span>
              <div
                role="tablist"
                aria-label="API environment"
                className="inline-flex h-8 items-center rounded-lg bg-[var(--bg-subtle)] p-0.5 text-xs"
              >
                {(
                  [
                    { id: "production", label: "Production" },
                    { id: "local", label: "Local" },
                  ] as const
                ).map((item) => {
                  const selected = env === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setEnv(item.id)}
                      className={`h-7 rounded-md px-3 font-medium transition-colors ${
                        selected
                          ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                          : "text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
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
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="font-code">instance.json</span>
                </button>

                <div className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] select-none">
                  <ToggleSwitch
                    id="dev-api-expand-inline-json"
                    checked={expandInlineJson}
                    onChange={setExpandInlineJson}
                    ariaLabel="Expand inline JSON"
                  />
                  <label
                    htmlFor="dev-api-expand-inline-json"
                    className="cursor-pointer hover:text-[var(--text-primary)]"
                  >
                    Expand inline JSON
                  </label>
                </div>
              </div>
            )}
          </div>

          {shouldUseFileFlag && (
            <p className="mb-3.5 rounded-lg bg-[var(--warning-soft-bg)] px-3 py-2 text-xs text-[var(--warning-soft-text)]">
              Custom instance has{" "}
              <span className="font-mono-tabular font-medium">N={instance?.n}</span>. Using{" "}
              <code className="font-code">--data-binary @instance.json</code> by default; toggle
              Expand inline JSON to inspect the full body.
            </p>
          )}

          {/* Code Block 1: Submit Solve Job */}
          <div className="pb-5">
            <div className="overflow-hidden rounded-lg border border-[var(--code-border)] bg-[var(--code-bg)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--code-border)] bg-[var(--code-header)] px-3.5 py-2">
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  <span className="font-code rounded-full bg-[var(--success-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--success-soft-text)]">
                    POST
                  </span>
                  <span className="font-medium text-[var(--text-primary)]">
                    1. Submit Solve Job
                  </span>
                  <span className="font-code truncate text-xs text-[var(--code-muted)]">
                    {isProd ? "/v1/solve" : "/api/v1/solve"}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {/* cURL | TypeScript | Python Segmented Control */}
                  <div
                    role="tablist"
                    aria-label="API code language"
                    className="inline-flex rounded-md bg-[var(--bg-subtle)] p-0.5 text-xs"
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
                          className={`rounded px-2.5 py-0.5 font-medium transition-colors ${
                            selected
                              ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                              : "text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => void copyText(solveSnippet, "main")}
                    className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-accent)] hover:text-[var(--text-primary)]"
                  >
                    {copiedMain ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                        <span className="text-[var(--success-soft-text)]">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-[var(--code-muted)]" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <pre
                className={`font-code overflow-auto p-4 text-xs leading-relaxed text-[var(--code-text)] ${
                  isMainCollapsible && !expandedMainCode ? "max-h-[420px]" : ""
                }`}
              >
                <code>{renderHighlightedCode(solveSnippet, language)}</code>
              </pre>

              {isMainCollapsible && (
                <div className="flex items-center justify-between border-t border-[var(--code-border)] bg-[var(--code-header)] px-3.5 py-2 text-xs">
                  <span className="font-mono-tabular text-[var(--code-muted)]">
                    {solveLineCount} lines
                  </span>
                  <button
                    type="button"
                    onClick={() => setExpandedMainCode((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    {expandedMainCode ? (
                      <>
                        <ChevronUp className="h-3.5 w-3.5" />
                        <span>Collapse</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="h-3.5 w-3.5" />
                        <span>Expand full snippet</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Code Block 2: Stream Live Updates */}
          <div className="pb-6">
            <div className="overflow-hidden rounded-lg border border-[var(--code-border)] bg-[var(--code-bg)]">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--code-border)] bg-[var(--code-header)] px-3.5 py-2">
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  <span className="font-code rounded-full bg-[var(--info-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--info-soft-text)]">
                    GET
                  </span>
                  <span className="font-medium text-[var(--text-primary)]">
                    2. Stream Live Updates (SSE)
                  </span>
                  <span className="font-code truncate text-xs text-[var(--code-muted)]">
                    {isProd ? "/v1/jobs/<JOB_ID>/stream" : `/api/v1/jobs/${streamJobId}/stream`}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => void copyText(streamSnippet, "stream")}
                  className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-accent)] hover:text-[var(--text-primary)]"
                >
                  {copiedStream ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                      <span className="text-[var(--success-soft-text)]">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-[var(--code-muted)]" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>

              <pre
                className={`font-code overflow-auto p-4 text-xs leading-relaxed text-[var(--code-text)] ${
                  isStreamCollapsible && !expandedStreamCode ? "max-h-[420px]" : ""
                }`}
              >
                <code>{renderHighlightedCode(streamSnippet, language)}</code>
              </pre>

              {isStreamCollapsible && (
                <div className="flex items-center justify-between border-t border-[var(--code-border)] bg-[var(--code-header)] px-3.5 py-2 text-xs">
                  <span className="font-mono-tabular text-[var(--code-muted)]">
                    {streamLineCount} lines
                  </span>
                  <button
                    type="button"
                    onClick={() => setExpandedStreamCode((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    {expandedStreamCode ? (
                      <>
                        <ChevronUp className="h-3.5 w-3.5" />
                        <span>Collapse</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="h-3.5 w-3.5" />
                        <span>Expand full snippet</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Endpoint Reference */}
          <div className="border-t border-[var(--border-subtle)] pt-5">
            <h2 className="pb-3 text-sm font-semibold text-[var(--text-primary)]">
              Endpoint Reference
            </h2>

            <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-transparent text-xs font-medium text-[var(--text-secondary)]">
                    <th className="w-20 py-2.5 pr-3 pl-3.5 font-medium">Method</th>
                    <th className="px-3 py-2.5 font-medium">Endpoint</th>
                    <th className="py-2.5 pr-3.5 pl-3 font-medium">Purpose</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-row)] text-[13px]">
                  {ENDPOINT_REFERENCE.map((ep) => (
                    <tr
                      key={`${ep.method}:${ep.path}`}
                      className="h-11 transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <td className="py-2 pr-3 pl-3.5 align-middle">
                        <span
                          className={`font-code inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                            ep.method === "POST"
                              ? "bg-[var(--success-soft-bg)] text-[var(--success-soft-text)]"
                              : "bg-[var(--info-soft-bg)] text-[var(--info-soft-text)]"
                          }`}
                        >
                          {ep.method}
                        </span>
                      </td>
                      <td className="font-code whitespace-nowrap px-3 py-2 align-middle text-xs font-medium text-[var(--text-primary)]">
                        {ep.path}
                      </td>
                      <td className="py-2 pr-3.5 pl-3 align-middle leading-snug text-[var(--text-secondary)]">
                        {ep.description}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Right Column: Sticky API Key Management Rail */}
        <section className="flex min-w-0 flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-xs)] lg:sticky lg:top-6">
          <div className="flex items-start justify-between gap-3 pb-5">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
                API Keys
              </h2>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Authenticate server-to-server requests to the TSPTW Optimization API.
              </p>
            </div>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]">
              <KeyRound className="h-4 w-4" />
            </div>
          </div>

          {/* Production Key Row */}
          <div className="group rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-4 transition-colors hover:border-[var(--border-strong)]">
            <div className="flex items-center justify-between gap-2 pb-2.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Production Key
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--success-soft-text)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" />
                  Active
                </span>
              </div>
              <span className="text-xs text-[var(--text-secondary)]">Bearer token</span>
            </div>

            <div className="flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
              <code className="font-code min-w-0 flex-1 truncate text-xs text-[var(--text-primary)]">
                {keyRevealed ? revealedKey : maskedKey}
              </code>

              <button
                type="button"
                onClick={() => setKeyRevealed((v) => !v)}
                aria-label={keyRevealed ? "Hide API key" : "Reveal API key"}
                title={keyRevealed ? "Hide API key" : "Reveal API key"}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                {keyRevealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>

              <button
                type="button"
                onClick={() => void copyText(revealedKey, "key")}
                aria-label="Copy API key"
                title="Copy API key"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)]"
              >
                {copiedKey ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                    <span className="text-[var(--success-soft-text)]">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-[var(--text-secondary)]">
                Scope: <code className="font-code text-[var(--text-primary)]">solve:write, jobs:read</code>
                <span className="mx-1.5 text-[var(--text-tertiary)]">&middot;</span>
                Rate limit:{" "}
                <span className="font-mono-tabular text-[var(--text-primary)]">120 req/min</span>
              </div>

              <button
                type="button"
                onClick={handleRotateKey}
                className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-accent)] hover:bg-[var(--accent-soft-bg)] hover:text-[var(--accent-soft-text)]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Rotate Key</span>
              </button>
            </div>
          </div>

          {/* Security / Preview Notice */}
          <div className="mt-4 flex items-start gap-2.5 rounded-lg bg-[var(--info-soft-bg)] p-3 text-xs text-[var(--info-soft-text)]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--info-soft-text)]" />
            <div className="space-y-1">
              <p className="font-medium">Workspace Preview Credential</p>
              <p className="leading-relaxed opacity-90">
                Keys shown here are local workspace placeholders for prototyping request headers.
                Local development requests (<code className="font-code">{localBaseUrl}</code>) do
                not require an Authorization header.
              </p>
            </div>
          </div>
        </section>
      </div>
    </PageShell>
  );
}
