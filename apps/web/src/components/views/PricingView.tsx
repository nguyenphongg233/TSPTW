"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Building2,
  Check,
  Compass,
  Copy,
  Loader2,
  QrCode,
  Rocket,
  ShieldAlert,
  X,
  Zap,
} from "lucide-react";
import type {
  BillingOrderItem,
  ChangePlanRequest,
  CreateCheckoutRequest,
  PlanInfo,
  SubscriptionInfo,
} from "@tsptw/shared";
import { PageHeader, PageShell } from "@/components/ui/primitives";
import {
  changeSubscriptionPlan,
  confirmSandboxBillingWebhook,
  createBillingCheckout,
  getSubscriptionMe,
  listBillingOrders,
  listPlans,
} from "../../lib/api-client";
import { useAuthStore } from "../../store/auth-store";
import { useWorkbenchStore } from "../../store/workbench-store";

type BillingCycle = "monthly" | "annual";

const SELECTABLE_PLAN_IDS = new Set<ChangePlanRequest["planId"]>([
  "free",
  "starter",
  "pro",
  "enterprise",
]);

const CHECKOUT_PLAN_IDS = new Set<CreateCheckoutRequest["planId"]>([
  "starter",
  "pro",
]);

const PLAN_RANK: Record<string, number> = {
  free: 0,
  starter: 1,
  pro: 2,
  enterprise: 3,
};

interface TierMeta {
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  tagline: string;
  topBarClass: string;
  cardBorderClass: string;
  headerClass: string;
  iconBoxClass: string;
  titleClass: string;
  mutedClass: string;
  priceClass: string;
}

const DEFAULT_TIER_META: TierMeta = {
  Icon: Compass,
  tagline: "For learning & quick routing tests",
  topBarClass: "bg-[var(--border-strong)]",
  cardBorderClass: "border-[var(--border-subtle)]",
  headerClass: "bg-[var(--bg-surface)]",
  iconBoxClass: "bg-[var(--bg-subtle)] text-[var(--text-secondary-on-subtle)]",
  titleClass: "text-[var(--text-primary)]",
  mutedClass: "text-[var(--text-secondary)]",
  priceClass: "text-[var(--text-primary)]",
};

const TIER_META: Record<string, TierMeta> = {
  free: DEFAULT_TIER_META,
  starter: {
    Icon: Zap,
    tagline: "For solo dispatchers & small shops",
    topBarClass: "bg-[#D97706]",
    cardBorderClass: "border-[var(--border-subtle)]",
    headerClass: "bg-[var(--bg-surface)]",
    iconBoxClass: "bg-[var(--warning-soft-bg)] text-[var(--warning-soft-text)]",
    titleClass: "text-[var(--text-primary)]",
    mutedClass: "text-[var(--text-secondary)]",
    priceClass: "text-[var(--text-primary)]",
  },
  pro: {
    Icon: Rocket,
    tagline: "For dispatch teams & API automation",
    topBarClass: "bg-[var(--cta-primary)]",
    cardBorderClass: "border-[var(--border-accent)]",
    headerClass: "bg-[var(--accent-soft-bg)]",
    iconBoxClass: "bg-[var(--cta-primary)] text-[var(--cta-primary-text)]",
    titleClass: "text-[var(--text-primary)]",
    mutedClass: "text-[var(--accent-soft-text)]",
    priceClass: "text-[var(--text-primary)]",
  },
  enterprise: {
    Icon: Building2,
    tagline: "For high-volume logistics & custom SLAs",
    topBarClass: "bg-[var(--cta-primary)]",
    cardBorderClass: "border-[#27272A]",
    headerClass: "bg-[#18181B]",
    iconBoxClass: "bg-[#27272A] text-[#FAFAFA]",
    titleClass: "text-[#FAFAFA]",
    mutedClass: "text-[#D4D4D8]",
    priceClass: "text-[#FAFAFA]",
  },
};

function formatVnd(amountVnd: number): string {
  if (amountVnd <= 0) return "0 đ";
  return `${amountVnd.toLocaleString("en-US")} đ`;
}

function getAnnualMonthlyPrice(priceVndMonth: number): number {
  return Math.round((priceVndMonth * 0.8) / 1000) * 1000;
}

function formatDisplayedPrice(plan: PlanInfo, billingCycle: BillingCycle): string {
  if (plan.id === "enterprise") return "Custom";
  if (plan.priceVndMonth <= 0) return formatVnd(0);
  if (billingCycle === "annual") {
    return formatVnd(getAnnualMonthlyPrice(plan.priceVndMonth));
  }
  return formatVnd(plan.priceVndMonth);
}

function formatBillingNote(plan: PlanInfo, billingCycle: BillingCycle): string {
  if (plan.id === "enterprise") return "Tailored invoicing & SLA";
  if (plan.priceVndMonth <= 0) return "Free forever";
  if (billingCycle === "annual") {
    const annualTotal = getAnnualMonthlyPrice(plan.priceVndMonth) * 12;
    return `Billed ${formatVnd(annualTotal)} / year`;
  }
  return "Billed monthly";
}

function formatCompactSolves(plan: PlanInfo): string {
  if (plan.monthlySolveLimit !== null) {
    return `${plan.monthlySolveLimit.toLocaleString("en-US")}/mo`;
  }
  if (plan.dailySolveLimit !== null) {
    return `${plan.dailySolveLimit.toLocaleString("en-US")}/day`;
  }
  return "∞";
}

function formatPlanLabel(planId: string): string {
  if (planId === "free") return "Free";
  if (planId === "starter") return "Starter";
  if (planId === "pro") return "Pro";
  if (planId === "enterprise") return "Enterprise";
  return planId;
}

function formatSolverDisplay(solverId: string): string {
  if (solverId === "alns") return "ALNS v2";
  if (solverId === "heuristic") return "Heuristic";
  if (solverId === "ortools_gls") return "OR-Tools GLS";
  if (solverId === "ortools_cpsat") return "OR-Tools CP-SAT";
  return solverId;
}

function formatRetentionLabel(days: number): string {
  if (days >= 3650) return "10-year run history";
  if (days >= 365 && days % 365 === 0) {
    const yrs = days / 365;
    return `${yrs}-year run history`;
  }
  return `${days}-day run history`;
}

function getOrderStatusBadge(status: BillingOrderItem["status"]): {
  label: string;
  className: string;
} {
  if (status === "paid") {
    return {
      label: "Paid",
      className: "bg-[var(--status-feasible-bg)] text-[var(--status-feasible)]",
    };
  }
  if (status === "pending") {
    return {
      label: "Pending",
      className: "bg-[var(--status-tight-bg)] text-[var(--status-tight)]",
    };
  }
  if (status === "failed") {
    return {
      label: "Failed",
      className: "bg-[var(--status-violated-bg)] text-[var(--status-violated)]",
    };
  }
  return {
    label: "Expired",
    className: "bg-[var(--bg-subtle)] text-[var(--text-secondary-on-subtle)]",
  };
}

interface ActiveCheckout {
  order: BillingOrderItem;
  sandboxMode: boolean;
  planName: string;
}

export function PricingView() {
  const authenticated = useAuthStore((s) => s.authenticated);
  const currentPlan = useAuthStore((s) => s.plan);
  const hydrateAuth = useAuthStore((s) => s.hydrateAuth);
  const openAuthModal = useAuthStore((s) => s.openAuthModal);
  const setToast = useWorkbenchStore((s) => s.setToast);

  const [plans, setPlans] = useState<PlanInfo[]>([]);
  const [subscription, setSubscription] = useState<SubscriptionInfo | null>(null);
  const [orders, setOrders] = useState<BillingOrderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [switchingPlanId, setSwitchingPlanId] = useState<string | null>(null);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>("monthly");

  const [checkout, setCheckout] = useState<ActiveCheckout | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [confirmingWebhook, setConfirmingWebhook] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [plansRes, subRes, ordersRes] = await Promise.all([
        listPlans(),
        authenticated ? getSubscriptionMe().catch(() => null) : Promise.resolve(null),
        authenticated
          ? listBillingOrders().catch(() => ({ items: [] as BillingOrderItem[] }))
          : Promise.resolve({ items: [] as BillingOrderItem[] }),
      ]);
      const displayPlans = plansRes.plans.filter((p) => p.id !== "guest");
      setPlans(displayPlans);
      setSubscription(subRes?.subscription ?? null);
      setOrders(ordersRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load plans");
    } finally {
      setLoading(false);
    }
  }, [authenticated]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!checkout) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !confirmingWebhook) {
        setCheckout(null);
        setCheckoutError(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [checkout, confirmingWebhook]);

  const handleSelectPlan = async (plan: PlanInfo) => {
    if (!authenticated) {
      openAuthModal("register");
      return;
    }
    if (!SELECTABLE_PLAN_IDS.has(plan.id as ChangePlanRequest["planId"])) return;
    if (plan.id === currentPlan.id) return;

    setSwitchingPlanId(plan.id);
    setError(null);
    setCheckoutError(null);

    try {
      if (CHECKOUT_PLAN_IDS.has(plan.id as CreateCheckoutRequest["planId"])) {
        const res = await createBillingCheckout(
          plan.id as CreateCheckoutRequest["planId"],
        );
        setCheckout({
          order: res.order,
          sandboxMode: res.sandboxMode,
          planName: plan.name,
        });
        setCopiedCode(false);
        const refreshedOrders = await listBillingOrders().catch(() => null);
        if (refreshedOrders) {
          setOrders(refreshedOrders.items);
        }
        return;
      }

      const res = await changeSubscriptionPlan(
        plan.id as ChangePlanRequest["planId"],
      );
      setSubscription(res.subscription);
      await hydrateAuth(true);
      setToast({
        kind: "info",
        text: `Switched to the ${res.plan.name} plan.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to change plan");
    } finally {
      setSwitchingPlanId(null);
    }
  };

  const handleCopyPaymentCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setCheckoutError("Unable to copy payment code to clipboard.");
    }
  };

  const handleSimulatePayment = async () => {
    if (!checkout) return;
    setConfirmingWebhook(true);
    setCheckoutError(null);
    try {
      await confirmSandboxBillingWebhook(checkout.order.paymentCode);
      const confirmedPlanName = checkout.planName;
      setCheckout(null);
      await hydrateAuth(true);
      await loadData();
      setToast({
        kind: "info",
        text: `Payment confirmed. Your ${confirmedPlanName} plan is now active.`,
      });
    } catch (err) {
      setCheckoutError(
        err instanceof Error ? err.message : "Failed to confirm sandbox payment",
      );
    } finally {
      setConfirmingWebhook(false);
    }
  };

  return (
    <PageShell>
      <PageHeader
        title="Plans & Pricing"
        description="Compare quotas, solver engines, API access, and export capabilities."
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Billing cycle"
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1"
        >
          <button
            type="button"
            aria-pressed={billingCycle === "monthly"}
            onClick={() => setBillingCycle("monthly")}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              billingCycle === "monthly"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                : "text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
            }`}
          >
            Monthly
          </button>
          <button
            type="button"
            aria-pressed={billingCycle === "annual"}
            onClick={() => setBillingCycle("annual")}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              billingCycle === "annual"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-xs)]"
                : "text-[var(--text-secondary-on-subtle)] hover:text-[var(--text-primary)]"
            }`}
          >
            <span>Annual</span>
            <span className="rounded-full bg-[var(--accent-soft-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-soft-text)]">
              Save 20%
            </span>
          </button>
        </div>

        {authenticated && subscription && (
          <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs text-[var(--text-secondary)] shadow-[var(--shadow-xs)]">
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full bg-[var(--status-feasible)]"
            />
            <span>
              Active:{" "}
              <strong className="font-semibold text-[var(--text-primary)]">
                {currentPlan.name}
              </strong>
            </span>
            {subscription.currentPeriodEnd && (
              <>
                <span aria-hidden="true" className="text-[var(--border-strong)]">
                  ·
                </span>
                <span className="font-mono-tabular">
                  Renews {new Date(subscription.currentPeriodEnd).toLocaleDateString()}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--text-secondary)]">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
          <span>Loading plans...</span>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {plans.map((plan) => {
              const isCurrent = authenticated && currentPlan.id === plan.id;
              const isSwitching = switchingPlanId === plan.id;
              const isRecommended = plan.id === "pro";
              const isEnterprise = plan.id === "enterprise";
              const isPaidCheckout = CHECKOUT_PLAN_IDS.has(
                plan.id as CreateCheckoutRequest["planId"],
              );
              const currentRank = authenticated ? (PLAN_RANK[currentPlan.id] ?? 0) : -1;
              const targetRank = PLAN_RANK[plan.id] ?? 0;
              const isUpgrade = targetRank > currentRank;
              const isPrimaryCta = isRecommended && (!authenticated || isUpgrade);
              const meta = TIER_META[plan.id] ?? DEFAULT_TIER_META;
              const TierIcon = meta.Icon;

              const currentBadgeClass = isEnterprise
                ? "bg-[#FCE8EC] text-[#9F1239]"
                : isRecommended
                  ? "border border-[var(--border-accent)] bg-[var(--bg-surface)] text-[var(--accent-soft-text)]"
                  : "bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]";

              return (
                <section
                  key={plan.id}
                  className={`flex flex-col overflow-hidden rounded-xl border bg-[var(--bg-surface)] shadow-[var(--shadow-xs)] transition-colors ${
                    isCurrent && !isEnterprise
                      ? "border-[var(--border-accent)]"
                      : meta.cardBorderClass
                  }`}
                >
                  <div className={`h-1 w-full ${meta.topBarClass}`} aria-hidden="true" />

                  <div className={`p-5 pb-4 ${meta.headerClass}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${meta.iconBoxClass}`}
                        >
                          <TierIcon strokeWidth={1.75} className="h-4 w-4" />
                        </span>
                        <h2 className={`truncate text-base font-semibold ${meta.titleClass}`}>
                          {plan.name}
                        </h2>
                      </div>

                      {isCurrent ? (
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${currentBadgeClass}`}
                        >
                          Current Plan
                        </span>
                      ) : isRecommended ? (
                        <span className="shrink-0 rounded-full bg-[var(--cta-primary)] px-2.5 py-0.5 text-xs font-medium text-[var(--cta-primary-text)]">
                          Popular
                        </span>
                      ) : null}
                    </div>

                    <p className={`mt-2 min-h-[34px] text-xs leading-[1.45] ${meta.mutedClass}`}>
                      {meta.tagline}
                    </p>

                    <div className="mt-3 flex items-baseline gap-1.5">
                      <span
                        className={`font-mono-tabular text-2xl font-bold tracking-tight ${meta.priceClass}`}
                      >
                        {formatDisplayedPrice(plan, billingCycle)}
                      </span>
                      {!isEnterprise && (
                        <span className={`text-xs ${meta.mutedClass}`}>/ month</span>
                      )}
                    </div>

                    <p className={`mt-1 min-h-[18px] text-xs ${meta.mutedClass}`}>
                      {formatBillingNote(plan, billingCycle)}
                    </p>
                  </div>

                  <div className="flex flex-1 flex-col border-t border-[var(--border-subtle)] p-5 pt-4">
                    <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-[var(--bg-subtle)] p-2.5 text-center">
                      <div>
                        <div className="text-xs text-[var(--text-secondary-on-subtle)]">
                          Solves
                        </div>
                        <div className="font-mono-tabular mt-0.5 text-xs font-semibold text-[var(--text-primary)]">
                          {formatCompactSolves(plan)}
                        </div>
                      </div>
                      <div className="border-x border-[var(--border-subtle)] px-1">
                        <div className="text-xs text-[var(--text-secondary-on-subtle)]">
                          Max N
                        </div>
                        <div className="font-mono-tabular mt-0.5 text-xs font-semibold text-[var(--text-primary)]">
                          {plan.maxN.toLocaleString("en-US")}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-[var(--text-secondary-on-subtle)]">
                          Limit
                        </div>
                        <div className="font-mono-tabular mt-0.5 text-xs font-semibold text-[var(--text-primary)]">
                          {plan.maxTimeLimitSec}s
                        </div>
                      </div>
                    </div>

                    <div className="mt-4">
                      <div className="text-xs font-medium text-[var(--text-secondary)]">
                        Solver engines
                      </div>
                      <div className="mt-1.5 flex min-h-[56px] flex-wrap content-start gap-1.5">
                        {plan.allowedSolvers.map((solverId) => (
                          <span
                            key={solverId}
                            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-0.5 text-xs font-medium text-[var(--text-primary)]"
                          >
                            {formatSolverDisplay(solverId)}
                          </span>
                        ))}
                      </div>
                    </div>

                    <ul className="mt-4 flex-1 space-y-2 border-t border-[var(--border-subtle)] pt-3.5 text-xs text-[var(--text-secondary)]">
                      <li className="flex items-center gap-2">
                        {plan.maxApiKeys > 0 ? (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[var(--status-feasible)]" />
                        ) : (
                          <X className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                        )}
                        <span className={plan.maxApiKeys > 0 ? "text-[var(--text-primary)]" : ""}>
                          {plan.maxApiKeys > 0
                            ? `${plan.maxApiKeys} API ${plan.maxApiKeys === 1 ? "key" : "keys"}`
                            : "No API keys"}
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--status-feasible)]" />
                        <span className="text-[var(--text-primary)]">
                          {formatRetentionLabel(plan.historyRetentionDays)}
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        {plan.allowPdfExport ? (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[var(--status-feasible)]" />
                        ) : (
                          <X className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                        )}
                        <span className={plan.allowPdfExport ? "text-[var(--text-primary)]" : ""}>
                          PDF solution report export
                        </span>
                      </li>
                    </ul>

                    <button
                      type="button"
                      disabled={isCurrent || isSwitching}
                      onClick={() => void handleSelectPlan(plan)}
                      className={`mt-5 inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                        isCurrent
                          ? "border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                          : isPrimaryCta
                            ? "bg-[var(--cta-primary)] text-[var(--cta-primary-text)] hover:bg-[var(--cta-primary-hover)]"
                            : "border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                      }`}
                    >
                      {isSwitching ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : isCurrent ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : null}
                      <span>
                        {!authenticated
                          ? "Get Started"
                          : isCurrent
                            ? "Current Plan"
                            : isPaidCheckout && isUpgrade
                              ? `Upgrade to ${plan.name}`
                              : `Switch to ${plan.name}`}
                      </span>
                    </button>
                  </div>
                </section>
              );
            })}
          </div>

          {authenticated && (
            <section
              aria-labelledby="billing-orders-heading"
              className="mt-8 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-xs)]"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-5 py-3.5">
                <div>
                  <h2
                    id="billing-orders-heading"
                    className="text-sm font-semibold text-[var(--text-primary)]"
                  >
                    Billing Orders
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Track checkout invoices, payment codes, and settlement status.
                  </p>
                </div>
                <span className="font-mono-tabular rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
                  {orders.length}
                </span>
              </div>

              {orders.length === 0 ? (
                <div className="px-5 py-8 text-center text-xs text-[var(--text-secondary)]">
                  No billing orders yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                        <th className="px-5 py-2.5 font-medium">Date</th>
                        <th className="px-4 py-2.5 font-medium">Plan</th>
                        <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                        <th className="px-4 py-2.5 font-medium">Payment Code</th>
                        <th className="px-4 py-2.5 font-medium">Provider</th>
                        <th className="px-5 py-2.5 text-right font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {orders.map((order) => {
                        const badge = getOrderStatusBadge(order.status);
                        return (
                          <tr
                            key={order.id}
                            className="bg-[var(--bg-surface)] text-[var(--text-primary)]"
                          >
                            <td className="font-mono-tabular whitespace-nowrap px-5 py-3 text-[var(--text-secondary)]">
                              {new Date(order.createdAt).toLocaleString()}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 font-medium">
                              {formatPlanLabel(order.planId)}
                            </td>
                            <td className="font-mono-tabular whitespace-nowrap px-4 py-3 text-right">
                              {formatVnd(order.amountVnd)}
                            </td>
                            <td className="font-mono-tabular whitespace-nowrap px-4 py-3 text-[var(--text-secondary)]">
                              {order.paymentCode}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 uppercase text-[var(--text-secondary)]">
                              {order.provider}
                            </td>
                            <td className="whitespace-nowrap px-5 py-3 text-right">
                              <span
                                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {checkout && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Checkout"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
          onClick={() => {
            if (!confirmingWebhook) {
              setCheckout(null);
              setCheckoutError(null);
            }
          }}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-float)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-accent)] bg-[var(--accent-soft-bg)] text-[var(--accent-soft-text)]">
                  <QrCode strokeWidth={1.75} className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    Upgrade to {checkout.planName}
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Complete payment to activate your subscription
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={confirmingWebhook}
                aria-label="Close checkout"
                onClick={() => {
                  setCheckout(null);
                  setCheckoutError(null);
                }}
                className="cursor-pointer rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <X strokeWidth={1.75} className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 px-5 py-4">
              {checkoutError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-[var(--border-accent)] bg-[var(--danger-soft-bg)] px-3 py-2 text-xs text-[var(--danger-soft-text)]"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{checkoutError}</span>
                </div>
              )}

              {billingCycle === "annual" && (
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--accent-soft-bg)] px-3 py-2 text-xs text-[var(--accent-soft-text)]">
                  Annual toggle is for pricing preview; checkout currently creates a 1-month order.
                </div>
              )}

              <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-secondary)]">Amount due</span>
                  <span className="font-mono-tabular text-sm font-semibold text-[var(--text-primary)]">
                    {formatVnd(checkout.order.amountVnd)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-secondary)]">Payment code</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                      {checkout.order.paymentCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyPaymentCode(checkout.order.paymentCode)}
                      aria-label="Copy payment code"
                      className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      {copiedCode ? (
                        <Check strokeWidth={1.75} className="h-3.5 w-3.5 text-[var(--status-feasible)]" />
                      ) : (
                        <Copy strokeWidth={1.75} className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-secondary)]">Provider</span>
                  <span className="font-medium uppercase text-[var(--text-primary)]">
                    {checkout.order.provider}
                  </span>
                </div>
              </div>

              {checkout.order.qrUrl && (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                  <img
                    src={checkout.order.qrUrl}
                    alt={`VietQR code for ${checkout.order.paymentCode}`}
                    className="h-52 w-52 rounded-lg border border-[var(--border-subtle)] object-contain"
                  />
                  <p className="text-center text-xs text-[var(--text-secondary)]">
                    Scan with your banking app and keep memo{" "}
                    <strong className="font-mono-tabular text-[var(--text-primary)]">
                      {checkout.order.paymentCode}
                    </strong>{" "}
                    unchanged.
                  </p>
                </div>
              )}

              {(checkout.sandboxMode || !checkout.order.qrUrl) && (
                <div className="space-y-3 rounded-xl border border-[var(--border-accent)] bg-[var(--warning-soft-bg)] p-3.5 text-xs text-[var(--warning-soft-text)]">
                  <div className="flex items-start gap-2">
                    <ShieldAlert strokeWidth={1.75} className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-semibold">Sandbox Mode</p>
                      <p className="mt-0.5 leading-[1.45]">
                        Live VietQR bank credentials are not configured in this environment.
                        Use the action below to simulate a confirmed payment webhook.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={confirmingWebhook}
                    onClick={() => void handleSimulatePayment()}
                    className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[var(--accent-solid)] px-3.5 text-xs font-semibold text-[var(--cta-primary-text)] transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {confirmingWebhook && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Simulate Payment Confirmed</span>
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-5 py-3">
              <button
                type="button"
                disabled={confirmingWebhook}
                onClick={() => {
                  setCheckout(null);
                  setCheckoutError(null);
                }}
                className="cursor-pointer rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  );
}
