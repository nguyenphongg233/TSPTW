"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, Loader2, RefreshCw, Search, Shield } from "lucide-react";
import type {
  AdminAuditLogItem,
  AdminStatsResponse,
  AdminUpdateUserRequest,
  AdminUserItem,
  PlanId,
  UserRole,
  UserStatus,
} from "@tsptw/shared";
import { PageHeader, PageShell } from "@/components/ui/primitives";
import {
  getAdminStats,
  listAdminAuditLogs,
  listAdminUsers,
  updateAdminUser,
} from "../../lib/api-client";
import { useAuthStore } from "../../store/auth-store";
import { useWorkbenchStore } from "../../store/workbench-store";

const PLAN_OPTIONS: PlanId[] = ["free", "starter", "pro", "enterprise"];
const STATUS_OPTIONS: UserStatus[] = ["active", "suspended"];
const ROLE_OPTIONS: UserRole[] = ["user", "admin"];

function formatTimestamp(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AdminDashboardView() {
  const authUser = useAuthStore((s) => s.user);
  const setToast = useWorkbenchStore((s) => s.setToast);

  const [stats, setStats] = useState<AdminStatsResponse | null>(null);
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogItem[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);

  const isAdmin = authUser?.role === "admin";

  const loadDashboard = useCallback(
    async (query?: string) => {
      if (!isAdmin) return;
      setLoading(true);
      setError(null);
      try {
        const [statsRes, usersRes, logsRes] = await Promise.all([
          getAdminStats(),
          listAdminUsers({ limit: 50, search: query?.trim() || undefined }),
          listAdminAuditLogs({ limit: 25 }),
        ]);
        setStats(statsRes);
        setUsers(usersRes.items);
        setUsersTotal(usersRes.total);
        setAuditLogs(logsRes.items);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load admin dashboard");
      } finally {
        setLoading(false);
      }
    },
    [isAdmin],
  );

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  if (!isAdmin) {
    return (
      <PageShell>
        <PageHeader
          title="Admin Dashboard"
          description="Platform usage metrics, user management, and audit logs."
        />
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-12 text-center shadow-[var(--shadow-xs)]">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--danger-soft-bg)] text-[var(--danger-soft-text)]">
            <Shield className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-[var(--text-primary)]">Unauthorized</p>
          <p className="max-w-sm text-xs text-[var(--text-secondary)]">
            You need administrator permissions to access platform metrics, user management, and audit logs.
          </p>
        </div>
      </PageShell>
    );
  }

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void loadDashboard(search);
  };

  const handleUpdateUser = async (userId: string, patch: AdminUpdateUserRequest) => {
    setUpdatingUserId(userId);
    setError(null);
    try {
      const { user } = await updateAdminUser(userId, patch);
      setUsers((prev) =>
        prev.map((row) => (row.id === userId ? { ...row, ...user } : row)),
      );
      setToast({
        kind: "info",
        text: `Updated ${user.email}.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update user");
    } finally {
      setUpdatingUserId(null);
    }
  };

  const kpis = [
    { label: "Total Users", value: stats?.totalUsers.toLocaleString() ?? "—" },
    { label: "Active Users", value: stats?.activeUsers.toLocaleString() ?? "—" },
    { label: "Total Jobs", value: stats?.totalJobs.toLocaleString() ?? "—" },
    { label: "Solves This Month", value: stats?.solvesThisMonth.toLocaleString() ?? "—" },
    {
      label: "CPU Seconds",
      value: stats ? `${stats.cpuSecondsThisMonth.toFixed(1)}s` : "—",
    },
    { label: "Active API Keys", value: stats?.activeApiKeys.toLocaleString() ?? "—" },
  ];

  return (
    <PageShell>
      <PageHeader
        title="Admin Dashboard"
        description="Monitor platform KPIs, manage user plans and roles, and inspect recent audit logs."
        actions={
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadDashboard(search)}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        }
      />

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-[var(--border-accent)] bg-[var(--danger-soft-bg)] px-3.5 py-2.5 text-xs text-[var(--danger-soft-text)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-xs)]"
          >
            <div className="text-xs text-[var(--text-secondary)]">{kpi.label}</div>
            <div className="font-mono-tabular mt-1.5 text-lg font-semibold text-[var(--text-primary)]">
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Users Table */}
      <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Users ({usersTotal.toLocaleString()})
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Update plan tiers, account status, or administrator roles.
            </p>
          </div>
          <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search email or name..."
                aria-label="Search users"
                className="h-8 w-56 rounded-lg border border-[var(--border-control)] bg-[var(--bg-surface)] pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              Search
            </button>
          </form>
        </div>

        <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                <th className="px-3.5 py-2.5 font-medium">User</th>
                <th className="px-3.5 py-2.5 font-medium">Plan</th>
                <th className="px-3.5 py-2.5 font-medium">Status</th>
                <th className="px-3.5 py-2.5 font-medium">Role</th>
                <th className="px-3.5 py-2.5 text-right font-medium">Solves / Mo</th>
                <th className="px-3.5 py-2.5 font-medium">Last Login</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-row)]">
              {loading && users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3.5 py-8 text-center text-[var(--text-secondary)]">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                      Loading users...
                    </span>
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3.5 py-8 text-center text-[var(--text-secondary)]">
                    No matching users found.
                  </td>
                </tr>
              ) : (
                users.map((row) => {
                  const busy = updatingUserId === row.id;
                  return (
                    <tr key={row.id} className="hover:bg-[var(--bg-hover)]">
                      <td className="px-3.5 py-2.5">
                        <div className="font-medium text-[var(--text-primary)]">
                          {row.displayName}
                        </div>
                        <div className="text-xs text-[var(--text-secondary)]">{row.email}</div>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <select
                          aria-label={`Plan for ${row.email}`}
                          disabled={busy}
                          value={row.planId}
                          onChange={(e) =>
                            void handleUpdateUser(row.id, { planId: e.target.value as PlanId })
                          }
                          className="h-7 rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-50"
                        >
                          {PLAN_OPTIONS.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <select
                          aria-label={`Status for ${row.email}`}
                          disabled={busy}
                          value={row.status}
                          onChange={(e) =>
                            void handleUpdateUser(row.id, {
                              status: e.target.value as UserStatus,
                            })
                          }
                          className="h-7 rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-50"
                        >
                          {STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <select
                          aria-label={`Role for ${row.email}`}
                          disabled={busy}
                          value={row.role}
                          onChange={(e) =>
                            void handleUpdateUser(row.id, { role: e.target.value as UserRole })
                          }
                          className="h-7 rounded-md border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-50"
                        >
                          {ROLE_OPTIONS.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="font-mono-tabular px-3.5 py-2.5 text-right text-[var(--text-primary)]">
                        {row.solvesThisMonth.toLocaleString()}
                      </td>
                      <td className="font-mono-tabular px-3.5 py-2.5 text-[var(--text-secondary)]">
                        {formatTimestamp(row.lastLoginAt)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Audit Logs Table */}
      <section className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-xs)]">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Recent Audit Logs</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Latest administrative and security events across the platform.
          </p>
        </div>

        <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)] font-medium text-[var(--text-secondary)]">
                <th className="px-3.5 py-2.5 font-medium">Time</th>
                <th className="px-3.5 py-2.5 font-medium">Actor</th>
                <th className="px-3.5 py-2.5 font-medium">Action</th>
                <th className="px-3.5 py-2.5 font-medium">Target</th>
                <th className="px-3.5 py-2.5 font-medium">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-row)]">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3.5 py-8 text-center text-[var(--text-secondary)]">
                    No audit log entries recorded yet.
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[var(--bg-hover)]">
                    <td className="font-mono-tabular whitespace-nowrap px-3.5 py-2.5 text-[var(--text-secondary)]">
                      {formatTimestamp(log.createdAt)}
                    </td>
                    <td className="px-3.5 py-2.5 text-[var(--text-primary)]">
                      {log.actorEmail ?? log.actorUserId ?? "System"}
                    </td>
                    <td className="font-code px-3.5 py-2.5 text-[var(--text-primary)]">
                      {log.action}
                    </td>
                    <td className="font-mono-tabular px-3.5 py-2.5 text-[var(--text-secondary)]">
                      {log.targetType ? `${log.targetType}:${log.targetId ?? ""}` : "—"}
                    </td>
                    <td className="font-mono-tabular px-3.5 py-2.5 text-[var(--text-secondary)]">
                      {log.ipAddress ?? "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </PageShell>
  );
}
