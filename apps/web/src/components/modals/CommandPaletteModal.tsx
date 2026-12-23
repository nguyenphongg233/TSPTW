"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Code2,
  Compass,
  CreditCard,
  Database,
  Download,
  FileSpreadsheet,
  FolderKanban,
  HelpCircle,
  History,
  Moon,
  Pin,
  Play,
  Printer,
  Save,
  Search,
  Settings,
  Shield,
  Sparkles,
  Sun,
  Trophy,
  User,
} from "lucide-react";
import { hasRolePermission } from "@tsptw/shared";
import { useAuthStore } from "@/store/auth-store";
import { usePreferencesStore } from "@/store/preferences-store";
import { useWorkbenchStore, type AppNavView } from "@/store/workbench-store";

export interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  onRunSolver: () => void;
  onOpenExport: () => void;
  onOpenRace: () => void;
  onOpenCsvImport: () => void;
  onOpenGenerator: () => void;
  onOpenPrintSheet: () => void;
  onQuickSaveProject: () => void;
  onTogglePinBaseline: () => void;
  onOpenTour: () => void;
  onToggleTheme: () => void;
}

interface PaletteCommand {
  id: string;
  group: string;
  label: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
  action: () => void;
}

export function CommandPaletteModal({
  open,
  onClose,
  onRunSolver,
  onOpenExport,
  onOpenRace,
  onOpenCsvImport,
  onOpenGenerator,
  onOpenPrintSheet,
  onQuickSaveProject,
  onTogglePinBaseline,
  onOpenTour,
  onToggleTheme,
}: CommandPaletteModalProps) {
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const theme = useWorkbenchStore((s) => s.theme);
  const authenticated = useAuthStore((s) => s.authenticated);
  const canOpenAdmin = useAuthStore((s) => hasRolePermission(s.user?.role, "stats:read"));
  const language = usePreferencesStore((s) => s.prefs.language);
  const updatePrefs = usePreferencesStore((s) => s.updatePrefs);

  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const commands = useMemo<PaletteCommand[]>(() => {
    const go = (nav: AppNavView) => () => {
      setActiveNav(nav);
      onClose();
    };
    const list: PaletteCommand[] = [
      { id: "act-solve", group: "Actions", label: "Run Solver", keywords: "solve optimize start alns", icon: Play, action: () => { onClose(); onRunSolver(); } },
      { id: "act-gen", group: "Actions", label: "Quick Generate Instance", keywords: "random sample demo 10 25 50", icon: Sparkles, action: () => { onClose(); onOpenGenerator(); } },
      { id: "act-save", group: "Actions", label: "Save Project", keywords: "save workspace project", icon: Save, action: () => { onClose(); onQuickSaveProject(); } },
      { id: "act-pin", group: "Actions", label: "Pin / Unpin Baseline", keywords: "compare before after diff baseline", icon: Pin, action: () => { onClose(); onTogglePinBaseline(); } },
      { id: "act-print", group: "Actions", label: "Print Dispatch Sheet (A4 / PDF)", keywords: "manifest driver print pdf", icon: Printer, action: () => { onClose(); onOpenPrintSheet(); } },
      { id: "act-race", group: "Actions", label: "Race Solvers", keywords: "compare benchmark ortools", icon: Trophy, action: () => { onClose(); onOpenRace(); } },
      { id: "act-csv", group: "Actions", label: "Import CSV Orders", keywords: "upload batch geocode excel", icon: FileSpreadsheet, action: () => { onClose(); onOpenCsvImport(); } },
      { id: "act-export", group: "Actions", label: "Export Route & Report", keywords: "json csv gpx geojson pdf share", icon: Download, action: () => { onClose(); onOpenExport(); } },
      { id: "act-theme", group: "Actions", label: theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode", keywords: "theme color appearance", icon: theme === "dark" ? Sun : Moon, action: () => { onClose(); onToggleTheme(); } },
      { id: "act-lang", group: "Actions", label: language === "vi" ? "Switch Language to English" : "Chuyển ngôn ngữ sang Tiếng Việt", keywords: "language i18n vietnamese english", icon: Settings, action: () => { void updatePrefs({ language: language === "vi" ? "en" : "vi" }, authenticated); onClose(); } },
      { id: "act-tour", group: "Actions", label: "Quick Guide Tour", keywords: "help onboarding tutorial", icon: HelpCircle, action: () => { onClose(); onOpenTour(); } },
      { id: "nav-studio", group: "Navigate", label: "Workspace", keywords: "map studio optimizer", icon: Compass, action: go("studio") },
      { id: "nav-projects", group: "Navigate", label: "Saved Projects", keywords: "workspaces save duplicate", icon: FolderKanban, action: go("projects") },
      { id: "nav-benchmarks", group: "Navigate", label: "Benchmarks", keywords: "presets literature data", icon: Database, action: go("benchmarks") },
      { id: "nav-history", group: "Navigate", label: "Run History", keywords: "jobs runs past", icon: History, action: go("history") },
      { id: "nav-api", group: "Navigate", label: "Developer API & Keys", keywords: "keys scopes rest sse", icon: Code2, action: go("api") },
      { id: "nav-pricing", group: "Navigate", label: "Plans & Billing", keywords: "upgrade subscription vietqr", icon: CreditCard, action: go("pricing") },
      { id: "nav-account", group: "Navigate", label: "Account & Security", keywords: "profile password 2fa mfa sessions", icon: User, action: go("account") },
      { id: "nav-settings", group: "Navigate", label: "Settings & Preferences", keywords: "theme density defaults", icon: Settings, action: go("settings") },
    ];
    if (canOpenAdmin) {
      list.push({ id: "nav-admin", group: "Navigate", label: "Admin Dashboard", keywords: "users audit stats runtime queue health billing operator", icon: Shield, action: go("admin") });
    }
    return list;
  }, [
    authenticated,
    canOpenAdmin,
    language,
    onClose,
    onOpenCsvImport,
    onOpenExport,
    onOpenGenerator,
    onOpenPrintSheet,
    onOpenRace,
    onOpenTour,
    onQuickSaveProject,
    onRunSolver,
    onTogglePinBaseline,
    onToggleTheme,
    setActiveNav,
    theme,
    updatePrefs,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(q) ||
        cmd.group.toLowerCase().includes(q) ||
        cmd.keywords.toLowerCase().includes(q),
    );
  }, [commands, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSelectedIndex(0);
    const t = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(t);
  }, [open]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) =>
        filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0,
      );
      return;
    }
    if (e.key === "Enter" && filtered[selectedIndex]) {
      e.preventDefault();
      filtered[selectedIndex]!.action();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[12vh] backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-float)]"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command or page..."
            className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none"
          />
          <kbd className="font-mono-tabular shrink-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-xs text-[var(--text-secondary)]">
            Esc
          </kbd>
        </div>

        <ul className="max-h-80 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <li className="px-3 py-6 text-center text-xs text-[var(--text-secondary)]">
              No matching commands found.
            </li>
          ) : (
            filtered.map((cmd, idx) => {
              const Icon = cmd.icon;
              const active = idx === selectedIndex;
              return (
                <li key={cmd.id}>
                  <button
                    type="button"
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={cmd.action}
                    className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                      active
                        ? "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]"
                        : "text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    <span className="flex items-center gap-2.5 font-medium">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{cmd.label}</span>
                    </span>
                    <span className="text-xs text-[var(--text-secondary)]">{cmd.group}</span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </div>
  );
}
