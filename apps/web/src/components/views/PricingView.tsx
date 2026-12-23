"use client";

import React, { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Building2,
  Check,
  Compass,
  Copy,
  FileText,
  Loader2,
  Printer,
  QrCode,
  Rocket,
  ShieldAlert,
  X,
  Zap,
} from "lucide-react";
import type {
  BillingCycle,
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
import { usePreferencesStore } from "../../store/preferences-store";
import { useWorkbenchStore } from "../../store/workbench-store";

type Language = "en" | "vi";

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
  tagline: Record<Language, string>;
  cardClass: string;
  iconBoxClass: string;
  priceClass: string;
  quotaStripClass: string;
  solverChipClass: string;
}

const DEFAULT_TIER_META: TierMeta = {
  Icon: Compass,
  tagline: {
    en: "For learning & quick routing tests",
    vi: "Dành cho học tập & thử nghiệm nhanh",
  },
  cardClass: "border-[var(--pricing-border)] bg-[var(--pricing-card)]",
  iconBoxClass:
    "border border-[var(--pricing-border)] bg-[var(--pricing-muted)] text-[var(--pricing-text-secondary)]",
  priceClass: "text-[var(--pricing-text)]",
  quotaStripClass: "bg-[var(--pricing-muted)]",
  solverChipClass: "border border-[var(--pricing-border)] bg-[var(--pricing-card)]",
};

const TIER_META: Record<string, TierMeta> = {
  free: DEFAULT_TIER_META,
  starter: {
    Icon: Zap,
    tagline: {
      en: "For solo dispatchers & small shops",
      vi: "Dành cho cá nhân & cửa hàng nhỏ",
    },
    cardClass: "border-[var(--pricing-border)] bg-[var(--pricing-card)]",
    iconBoxClass:
      "border border-[var(--pricing-starter-icon-border)] bg-[var(--pricing-starter-icon-bg)] text-[var(--pricing-starter-icon-text)]",
    priceClass: "text-[var(--pricing-text)]",
    quotaStripClass: "bg-[var(--pricing-muted)]",
    solverChipClass: "border border-[var(--pricing-border)] bg-[var(--pricing-card)]",
  },
  pro: {
    Icon: Rocket,
    tagline: {
      en: "For dispatch teams & API automation",
      vi: "Dành cho đội điều phối & tích hợp API",
    },
    cardClass: "border-[var(--pricing-accent)] bg-[var(--pricing-pro-bg)]",
    iconBoxClass:
      "border border-[var(--pricing-pro-border)] bg-[var(--pricing-accent-soft)] text-[var(--pricing-accent)]",
    priceClass: "text-[var(--pricing-accent)]",
    quotaStripClass: "border border-[var(--pricing-border)] bg-[var(--pricing-card)]",
    solverChipClass: "border border-[var(--pricing-border)] bg-[var(--pricing-card)]",
  },
  enterprise: {
    Icon: Building2,
    tagline: {
      en: "For high-volume logistics & custom SLAs",
      vi: "Cho doanh nghiệp lớn & SLA tùy chỉnh",
    },
    cardClass: "border-[var(--pricing-border-strong)] bg-[var(--pricing-card)]",
    iconBoxClass:
      "border border-[var(--pricing-border-strong)] bg-[var(--pricing-muted)] text-[var(--pricing-text)]",
    priceClass: "text-[var(--pricing-text)]",
    quotaStripClass: "bg-[var(--pricing-muted)]",
    solverChipClass: "border border-[var(--pricing-border)] bg-[var(--pricing-card)]",
  },
};

const PRICING_COPY = {
  en: {
    pageTitle: "Plans & Pricing",
    pageDesc: "Compare quotas, solver engines, API access, and export capabilities.",
    monthly: "Monthly",
    annual: "Annual",
    save20: "Save 20%",
    activeLabel: "Active",
    renews: "Renews",
    loading: "Loading plans...",
    currentPlan: "Current Plan",
    popular: "Popular",
    custom: "Custom",
    perMonth: "/ month",
    freeForever: "Free forever",
    tailoredSla: "Tailored invoicing & SLA",
    billedMonthly: "Billed monthly",
    billedYear: (amt: string) => `Billed ${amt} / year`,
    solves: "Solves",
    maxN: "Max N",
    limit: "Limit",
    solverEngines: "Solver engines",
    noApiKeys: "No API keys",
    apiKeys: (n: number) => `${n} API ${n === 1 ? "key" : "keys"}`,
    retentionYears: (y: number) => `${y}-year run history`,
    retentionDays: (d: number) => `${d}-day run history`,
    pdfExport: "PDF solution report export",
    getStarted: "Get Started",
    upgradeTo: (name: string) => `Upgrade to ${name}`,
    switchTo: (name: string) => `Switch to ${name}`,
    ordersTitle: "Billing Orders",
    ordersDesc: "Track checkout invoices, payment codes, and settlement status.",
    noOrders: "No billing orders yet.",
    colDate: "Date",
    colPlan: "Plan",
    colCycle: "Cycle",
    colAmount: "Amount",
    colCode: "Payment Code",
    colProvider: "Provider",
    colStatus: "Status",
    colInvoice: "Invoice",
    invoiceBtn: "PDF",
    statusPaid: "Paid",
    statusPending: "Pending",
    statusFailed: "Failed",
    statusExpired: "Expired",
    checkoutTitle: (name: string) => `Upgrade to ${name}`,
    checkoutDesc: "Complete payment to activate your subscription",
    amountDue: "Amount due",
    billingCycleLabel: "Billing cycle",
    annualDetail: "Annual (12 months · 20% off)",
    monthlyDetail: "Monthly (1 month)",
    paymentCode: "Payment code",
    provider: "Provider",
    qrNoteBefore: "Scan with your banking app and keep memo ",
    qrNoteAfter: " unchanged.",
    sandboxTitle: "Sandbox Mode",
    sandboxDesc:
      "Live VietQR bank credentials are not configured in this environment. Use the action below to simulate a confirmed payment webhook.",
    simulateBtn: "Simulate Payment Confirmed",
    close: "Close",
    invoiceTitle: "Payment Receipt / Invoice",
    invoiceNumber: "Invoice No.",
    invoiceIssued: "Issued",
    invoicePaidAt: "Paid on",
    invoiceBilledTo: "Billed to",
    invoicePlan: "Subscription Plan",
    invoiceCycle: "Billing Cycle",
    invoiceTotal: "Total Paid",
    invoiceNote: "Generated by TSPTW Studio Billing · Retain this receipt for accounting records.",
    printSavePdf: "Print / Save PDF",
    switchedToast: (name: string) => `Switched to the ${name} plan.`,
    confirmedToast: (name: string) => `Payment confirmed. Your ${name} plan is now active.`,
    copyFailed: "Unable to copy payment code to clipboard.",
  },
  vi: {
    pageTitle: "Gói dịch vụ & Bảng giá",
    pageDesc: "So sánh hạn mức lượt giải, bộ giải hỗ trợ, khóa API và xuất báo cáo.",
    monthly: "Hàng tháng",
    annual: "Hàng năm",
    save20: "Giảm 20%",
    activeLabel: "Đang dùng",
    renews: "Gia hạn",
    loading: "Đang tải bảng giá...",
    currentPlan: "Gói hiện tại",
    popular: "Phổ biến",
    custom: "Liên hệ",
    perMonth: "/ tháng",
    freeForever: "Miễn phí trọn đời",
    tailoredSla: "Hóa đơn & SLA tùy chỉnh",
    billedMonthly: "Thanh toán theo tháng",
    billedYear: (amt: string) => `Thanh toán ${amt} / năm`,
    solves: "Lượt giải",
    maxN: "Tối đa N",
    limit: "Giới hạn",
    solverEngines: "Bộ giải hỗ trợ",
    noApiKeys: "Không hỗ trợ API key",
    apiKeys: (n: number) => `${n} khóa API`,
    retentionYears: (y: number) => `Lưu lịch sử ${y} năm`,
    retentionDays: (d: number) => `Lưu lịch sử ${d} ngày`,
    pdfExport: "Xuất báo cáo PDF",
    getStarted: "Bắt đầu ngay",
    upgradeTo: (name: string) => `Nâng cấp ${name}`,
    switchTo: (name: string) => `Chuyển sang ${name}`,
    ordersTitle: "Lịch sử thanh toán",
    ordersDesc: "Theo dõi hóa đơn, mã thanh toán, chu kỳ và trạng thái đối soát.",
    noOrders: "Chưa có đơn thanh toán nào.",
    colDate: "Ngày tạo",
    colPlan: "Gói",
    colCycle: "Chu kỳ",
    colAmount: "Số tiền",
    colCode: "Mã thanh toán",
    colProvider: "Cổng",
    colStatus: "Trạng thái",
    colInvoice: "Hóa đơn",
    invoiceBtn: "PDF",
    statusPaid: "Đã thanh toán",
    statusPending: "Chờ thanh toán",
    statusFailed: "Thất bại",
    statusExpired: "Hết hạn",
    checkoutTitle: (name: string) => `Nâng cấp lên ${name}`,
    checkoutDesc: "Hoàn tất thanh toán để kích hoạt gói dịch vụ",
    amountDue: "Số tiền cần trả",
    billingCycleLabel: "Chu kỳ thanh toán",
    annualDetail: "Theo năm (12 tháng · giảm 20%)",
    monthlyDetail: "Theo tháng (1 tháng)",
    paymentCode: "Mã thanh toán",
    provider: "Cổng thanh toán",
    qrNoteBefore: "Quét bằng ứng dụng ngân hàng và giữ nguyên nội dung ",
    qrNoteAfter: ".",
    sandboxTitle: "Chế độ Sandbox",
    sandboxDesc:
      "Môi trường hiện tại chưa cấu hình VietQR thật. Bấm nút dưới đây để mô phỏng webhook xác nhận thanh toán.",
    simulateBtn: "Mô phỏng đã thanh toán",
    close: "Đóng",
    invoiceTitle: "Biên lai / Hóa đơn thanh toán",
    invoiceNumber: "Số hóa đơn",
    invoiceIssued: "Ngày tạo",
    invoicePaidAt: "Ngày thanh toán",
    invoiceBilledTo: "Khách hàng",
    invoicePlan: "Gói dịch vụ",
    invoiceCycle: "Chu kỳ",
    invoiceTotal: "Tổng đã thanh toán",
    invoiceNote: "Xuất tự động từ TSPTW Studio Billing · Lưu biên lai phục vụ đối soát.",
    printSavePdf: "In / Lưu PDF",
    switchedToast: (name: string) => `Đã chuyển sang gói ${name}.`,
    confirmedToast: (name: string) => `Thanh toán thành công. Gói ${name} đã được kích hoạt.`,
    copyFailed: "Không thể sao chép mã thanh toán.",
  },
} as const;

function formatVnd(amountVnd: number): string {
  if (amountVnd <= 0) return "0 đ";
  return `${amountVnd.toLocaleString("en-US")} đ`;
}

function getAnnualMonthlyPrice(priceVndMonth: number): number {
  return Math.round((priceVndMonth * 0.8) / 1000) * 1000;
}

function formatDisplayedPrice(
  plan: PlanInfo,
  billingCycle: BillingCycle,
  copy: (typeof PRICING_COPY)[Language],
): string {
  if (plan.id === "enterprise") return copy.custom;
  if (plan.priceVndMonth <= 0) return formatVnd(0);
  if (billingCycle === "annual") {
    return formatVnd(getAnnualMonthlyPrice(plan.priceVndMonth));
  }
  return formatVnd(plan.priceVndMonth);
}

function formatBillingNote(
  plan: PlanInfo,
  billingCycle: BillingCycle,
  copy: (typeof PRICING_COPY)[Language],
): string {
  if (plan.id === "enterprise") return copy.tailoredSla;
  if (plan.priceVndMonth <= 0) return copy.freeForever;
  if (billingCycle === "annual") {
    const annualTotal = getAnnualMonthlyPrice(plan.priceVndMonth) * 12;
    return copy.billedYear(formatVnd(annualTotal));
  }
  return copy.billedMonthly;
}

function formatCompactSolves(plan: PlanInfo, language: Language): string {
  if (plan.monthlySolveLimit !== null) {
    return `${plan.monthlySolveLimit.toLocaleString("en-US")}${language === "vi" ? "/th" : "/mo"}`;
  }
  if (plan.dailySolveLimit !== null) {
    return `${plan.dailySolveLimit.toLocaleString("en-US")}${language === "vi" ? "/ng" : "/day"}`;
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

function formatRetentionLabel(days: number, copy: (typeof PRICING_COPY)[Language]): string {
  if (days >= 3650) return copy.retentionYears(10);
  if (days >= 365 && days % 365 === 0) {
    return copy.retentionYears(days / 365);
  }
  return copy.retentionDays(days);
}

function getOrderStatusBadge(
  status: BillingOrderItem["status"],
  copy: (typeof PRICING_COPY)[Language],
): {
  label: string;
  className: string;
} {
  if (status === "paid") {
    return {
      label: copy.statusPaid,
      className: "bg-[var(--pricing-success-bg)] text-[var(--pricing-success)]",
    };
  }
  if (status === "pending") {
    return {
      label: copy.statusPending,
      className: "bg-[var(--pricing-warning-bg)] text-[var(--pricing-warning)]",
    };
  }
  if (status === "failed") {
    return {
      label: copy.statusFailed,
      className: "bg-[var(--pricing-accent-soft)] text-[var(--pricing-accent)]",
    };
  }
  return {
    label: copy.statusExpired,
    className: "bg-[var(--pricing-muted)] text-[var(--pricing-text-secondary)]",
  };
}

interface ActiveCheckout {
  order: BillingOrderItem;
  sandboxMode: boolean;
  planName: string;
}

function InvoiceContent({
  order,
  userLabel,
  userEmail,
  copy,
}: {
  order: BillingOrderItem;
  userLabel: string;
  userEmail: string;
  copy: (typeof PRICING_COPY)[Language];
}) {
  const cycleText = order.billingCycle === "annual" ? copy.annualDetail : copy.monthlyDetail;
  return (
    <div className="space-y-5 bg-white p-6 text-[#20242C]">
      <div className="flex items-start justify-between gap-4 border-b border-[#E5E7EB] pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#B4233A]">
            TSPTW Studio · HUST Route Optimizer
          </p>
          <h3 className="mt-1 text-lg font-semibold text-[#20242C]">{copy.invoiceTitle}</h3>
        </div>
        <div className="text-right text-xs">
          <div className="text-[#737B87]">{copy.invoiceNumber}</div>
          <div className="font-mono-tabular mt-0.5 font-semibold text-[#20242C]">
            {order.paymentCode}
          </div>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-4 text-xs">
        <div>
          <dt className="text-[#737B87]">{copy.invoiceBilledTo}</dt>
          <dd className="mt-1 font-semibold text-[#20242C]">{userLabel}</dd>
          {userEmail && <dd className="text-[#737B87]">{userEmail}</dd>}
        </div>
        <div className="text-right">
          <dt className="text-[#737B87]">{copy.invoiceIssued}</dt>
          <dd className="font-mono-tabular mt-1 text-[#20242C]">
            {new Date(order.createdAt).toLocaleString()}
          </dd>
          {order.paidAt && (
            <>
              <dt className="mt-2 text-[#737B87]">{copy.invoicePaidAt}</dt>
              <dd className="font-mono-tabular mt-0.5 font-medium text-[#16805D]">
                {new Date(order.paidAt).toLocaleString()}
              </dd>
            </>
          )}
        </div>
      </dl>

      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-y border-[#E5E7EB] bg-[#F3F4F6] text-left text-[#737B87]">
            <th className="px-3 py-2 font-medium">{copy.invoicePlan}</th>
            <th className="px-3 py-2 font-medium">{copy.invoiceCycle}</th>
            <th className="px-3 py-2 font-medium">{copy.provider}</th>
            <th className="px-3 py-2 text-right font-medium">{copy.colAmount}</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-[#E5E7EB]">
            <td className="px-3 py-3 font-semibold text-[#20242C]">
              {formatPlanLabel(order.planId)}
            </td>
            <td className="px-3 py-3 text-[#20242C]">{cycleText}</td>
            <td className="px-3 py-3 uppercase text-[#737B87]">{order.provider}</td>
            <td className="font-mono-tabular px-3 py-3 text-right font-semibold text-[#20242C]">
              {formatVnd(order.amountVnd)}
            </td>
          </tr>
        </tbody>
      </table>

      <div className="flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#F8F9FB] px-4 py-3 text-xs">
        <span className="font-medium text-[#737B87]">{copy.invoiceTotal}</span>
        <span className="font-mono-tabular text-base font-bold text-[#16805D]">
          {formatVnd(order.amountVnd)}
        </span>
      </div>

      <p className="text-center text-xs text-[#737B87]">{copy.invoiceNote}</p>
    </div>
  );
}

export function PricingView() {
  const authenticated = useAuthStore((s) => s.authenticated);
  const authUser = useAuthStore((s) => s.user);
  const currentPlan = useAuthStore((s) => s.plan);
  const hydrateAuth = useAuthStore((s) => s.hydrateAuth);
  const openAuthModal = useAuthStore((s) => s.openAuthModal);
  const language = usePreferencesStore((s) => s.prefs.language);
  const setToast = useWorkbenchStore((s) => s.setToast);
  const copy = PRICING_COPY[language];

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
  const [activeInvoice, setActiveInvoice] = useState<BillingOrderItem | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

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
    if (!checkout && !activeInvoice) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (activeInvoice) {
          setActiveInvoice(null);
          return;
        }
        if (checkout && !confirmingWebhook) {
          setCheckout(null);
          setCheckoutError(null);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [checkout, activeInvoice, confirmingWebhook]);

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
          billingCycle,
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
        text: copy.switchedToast(res.plan.name),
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
      setCheckoutError(copy.copyFailed);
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
        text: copy.confirmedToast(confirmedPlanName),
      });
    } catch (err) {
      setCheckoutError(
        err instanceof Error ? err.message : "Failed to confirm sandbox payment",
      );
    } finally {
      setConfirmingWebhook(false);
    }
  };

  const userDisplayLabel = authUser?.displayName || authUser?.email || "Account";
  const userEmail = authUser?.email ?? "";

  return (
    <PageShell className="pricing-surface !bg-[var(--pricing-bg)]">
      <PageHeader title={copy.pageTitle} description={copy.pageDesc} />

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-[var(--pricing-pro-border)] bg-[var(--pricing-accent-soft)] px-3.5 py-2.5 text-xs text-[var(--pricing-accent)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label={copy.billingCycleLabel}
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--pricing-border)] bg-[var(--pricing-muted)] p-1"
        >
          <button
            type="button"
            aria-pressed={billingCycle === "monthly"}
            onClick={() => setBillingCycle("monthly")}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              billingCycle === "monthly"
                ? "bg-[var(--pricing-card)] text-[var(--pricing-text)] shadow-[var(--shadow-xs)]"
                : "text-[var(--pricing-text-secondary)] hover:text-[var(--pricing-text)]"
            }`}
          >
            {copy.monthly}
          </button>
          <button
            type="button"
            aria-pressed={billingCycle === "annual"}
            onClick={() => setBillingCycle("annual")}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              billingCycle === "annual"
                ? "bg-[var(--pricing-card)] text-[var(--pricing-text)] shadow-[var(--shadow-xs)]"
                : "text-[var(--pricing-text-secondary)] hover:text-[var(--pricing-text)]"
            }`}
          >
            <span>{copy.annual}</span>
            <span className="rounded-full bg-[var(--pricing-accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--pricing-accent)]">
              {copy.save20}
            </span>
          </button>
        </div>

        {authenticated && subscription && (
          <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-[var(--pricing-border)] bg-[var(--pricing-card)] px-3.5 py-1.5 text-xs text-[var(--pricing-text-secondary)] shadow-[var(--shadow-xs)]">
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full bg-[var(--pricing-success)]"
            />
            <span>
              {copy.activeLabel}:{" "}
              <strong className="font-semibold text-[var(--pricing-text)]">
                {currentPlan.name}
              </strong>
            </span>
            {subscription.currentPeriodEnd && (
              <>
                <span aria-hidden="true" className="text-[var(--pricing-border-strong)]">
                  ·
                </span>
                <span className="font-mono-tabular">
                  {copy.renews} {new Date(subscription.currentPeriodEnd).toLocaleDateString()}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--pricing-text-secondary)]">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--pricing-accent)]" />
          <span>{copy.loading}</span>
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
              const resolvedCardClass =
                isCurrent && !isRecommended
                  ? "border-[var(--pricing-pro-border)] bg-[var(--pricing-card)]"
                  : meta.cardClass;

              return (
                <section
                  key={plan.id}
                  className={`flex flex-1 flex-col rounded-xl border p-5 shadow-[var(--shadow-xs)] transition-colors ${resolvedCardClass}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${meta.iconBoxClass}`}
                      >
                        <TierIcon strokeWidth={1.75} className="h-4 w-4" />
                      </span>
                      <h2 className="truncate text-base font-semibold text-[var(--pricing-text)]">
                        {plan.name}
                      </h2>
                    </div>

                    {isCurrent ? (
                      <span className="shrink-0 rounded-full border border-[var(--pricing-pro-border)] bg-[var(--pricing-accent-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--pricing-accent)]">
                        {copy.currentPlan}
                      </span>
                    ) : isRecommended ? (
                      <span className="shrink-0 rounded-full border border-[var(--pricing-pro-border)] bg-[var(--pricing-accent-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--pricing-accent)]">
                        {copy.popular}
                      </span>
                    ) : null}
                  </div>

                  <p className="mt-2.5 min-h-[34px] text-xs leading-[1.45] text-[var(--pricing-text-secondary)]">
                    {meta.tagline[language]}
                  </p>

                  <div className="mt-3 flex items-baseline gap-1.5">
                    <span
                      className={`font-mono-tabular text-2xl font-bold tracking-tight ${meta.priceClass}`}
                    >
                      {formatDisplayedPrice(plan, billingCycle, copy)}
                    </span>
                    {!isEnterprise && (
                      <span className="text-xs text-[var(--pricing-text-secondary)]">
                        {copy.perMonth}
                      </span>
                    )}
                  </div>

                  <p className="mt-1 min-h-[18px] text-xs text-[var(--pricing-text-secondary)]">
                    {formatBillingNote(plan, billingCycle, copy)}
                  </p>

                  <div
                    className={`mt-4 grid grid-cols-3 gap-1.5 rounded-lg p-2.5 text-center ${meta.quotaStripClass}`}
                  >
                    <div>
                      <div className="text-xs text-[var(--pricing-text-secondary)]">
                        {copy.solves}
                      </div>
                      <div className="font-mono-tabular mt-0.5 text-xs font-semibold text-[var(--pricing-text)]">
                        {formatCompactSolves(plan, language)}
                      </div>
                    </div>
                    <div className="border-x border-[var(--pricing-border)] px-1">
                      <div className="text-xs text-[var(--pricing-text-secondary)]">
                        {copy.maxN}
                      </div>
                      <div className="font-mono-tabular mt-0.5 text-xs font-semibold text-[var(--pricing-text)]">
                        {plan.maxN.toLocaleString("en-US")}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-[var(--pricing-text-secondary)]">
                        {copy.limit}
                      </div>
                      <div className="font-mono-tabular mt-0.5 text-xs font-semibold text-[var(--pricing-text)]">
                        {plan.maxTimeLimitSec}s
                      </div>
                    </div>
                  </div>

                  <div className="mt-4">
                    <div className="text-xs font-medium text-[var(--pricing-text-secondary)]">
                      {copy.solverEngines}
                    </div>
                    <div className="mt-1.5 flex min-h-[56px] flex-wrap content-start gap-1.5">
                      {plan.allowedSolvers.map((solverId) => (
                        <span
                          key={solverId}
                          className={`rounded-md px-2 py-0.5 text-xs font-medium text-[var(--pricing-text)] ${meta.solverChipClass}`}
                        >
                          {formatSolverDisplay(solverId)}
                        </span>
                      ))}
                    </div>
                  </div>

                  <ul className="mt-4 flex-1 space-y-2 border-t border-[var(--pricing-border)] pt-3.5 text-xs text-[var(--pricing-text-secondary)]">
                    <li className="flex items-center gap-2">
                      {plan.maxApiKeys > 0 ? (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--pricing-success)]" />
                      ) : (
                        <X className="h-3.5 w-3.5 shrink-0 text-[var(--pricing-text-secondary)]" />
                      )}
                      <span className={plan.maxApiKeys > 0 ? "text-[var(--pricing-text)]" : ""}>
                        {plan.maxApiKeys > 0
                          ? copy.apiKeys(plan.maxApiKeys)
                          : copy.noApiKeys}
                      </span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 shrink-0 text-[var(--pricing-success)]" />
                      <span className="text-[var(--pricing-text)]">
                        {formatRetentionLabel(plan.historyRetentionDays, copy)}
                      </span>
                    </li>
                    <li className="flex items-center gap-2">
                      {plan.allowPdfExport ? (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--pricing-success)]" />
                      ) : (
                        <X className="h-3.5 w-3.5 shrink-0 text-[var(--pricing-text-secondary)]" />
                      )}
                      <span className={plan.allowPdfExport ? "text-[var(--pricing-text)]" : ""}>
                        {copy.pdfExport}
                      </span>
                    </li>
                  </ul>

                  <button
                    type="button"
                    disabled={isCurrent || isSwitching}
                    onClick={() => void handleSelectPlan(plan)}
                    className={`mt-5 inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                      isCurrent
                        ? "border border-[var(--pricing-border)] bg-[var(--pricing-muted)] text-[var(--pricing-text-secondary)]"
                        : isPrimaryCta
                          ? "bg-[var(--pricing-accent)] text-white hover:bg-[var(--pricing-accent-hover)]"
                          : "border border-[var(--pricing-border-strong)] bg-[var(--pricing-card)] text-[var(--pricing-text)] hover:bg-[var(--pricing-muted)]"
                    }`}
                  >
                    {isSwitching ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : isCurrent ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : null}
                    <span>
                      {!authenticated
                        ? copy.getStarted
                        : isCurrent
                          ? copy.currentPlan
                          : isPaidCheckout && isUpgrade
                            ? copy.upgradeTo(plan.name)
                            : copy.switchTo(plan.name)}
                    </span>
                  </button>
                </section>
              );
            })}
          </div>

          {authenticated && (
            <section
              aria-labelledby="billing-orders-heading"
              className="mt-8 overflow-hidden rounded-xl border border-[var(--pricing-border)] bg-[var(--pricing-card)] shadow-[var(--shadow-xs)]"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--pricing-border)] px-5 py-3.5">
                <div>
                  <h2
                    id="billing-orders-heading"
                    className="text-sm font-semibold text-[var(--pricing-text)]"
                  >
                    {copy.ordersTitle}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--pricing-text-secondary)]">
                    {copy.ordersDesc}
                  </p>
                </div>
                <span className="font-mono-tabular rounded-full bg-[var(--pricing-muted)] px-2.5 py-0.5 text-xs font-medium text-[var(--pricing-text-secondary)]">
                  {orders.length}
                </span>
              </div>

              {orders.length === 0 ? (
                <div className="px-5 py-8 text-center text-xs text-[var(--pricing-text-secondary)]">
                  {copy.noOrders}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[740px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--pricing-border)] bg-[var(--pricing-muted)] text-[var(--pricing-text-secondary)]">
                        <th className="px-5 py-2.5 font-medium">{copy.colDate}</th>
                        <th className="px-4 py-2.5 font-medium">{copy.colPlan}</th>
                        <th className="px-4 py-2.5 font-medium">{copy.colCycle}</th>
                        <th className="px-4 py-2.5 text-right font-medium">{copy.colAmount}</th>
                        <th className="px-4 py-2.5 font-medium">{copy.colCode}</th>
                        <th className="px-4 py-2.5 font-medium">{copy.colProvider}</th>
                        <th className="px-4 py-2.5 text-right font-medium">{copy.colStatus}</th>
                        <th className="px-5 py-2.5 text-right font-medium">{copy.colInvoice}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--pricing-border)]">
                      {orders.map((order) => {
                        const badge = getOrderStatusBadge(order.status, copy);
                        const cycleLabel =
                          order.billingCycle === "annual" ? copy.annual : copy.monthly;
                        return (
                          <tr
                            key={order.id}
                            className="bg-[var(--pricing-card)] text-[var(--pricing-text)] transition-colors hover:bg-[var(--pricing-bg)]"
                          >
                            <td className="font-mono-tabular whitespace-nowrap px-5 py-3 text-[var(--pricing-text-secondary)]">
                              {new Date(order.createdAt).toLocaleString()}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 font-medium">
                              {formatPlanLabel(order.planId)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-[var(--pricing-text-secondary)]">
                              <span
                                className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ${
                                  order.billingCycle === "annual"
                                    ? "bg-[var(--pricing-accent-soft)] text-[var(--pricing-accent)]"
                                    : "bg-[var(--pricing-muted)] text-[var(--pricing-text-secondary)]"
                                }`}
                              >
                                {cycleLabel}
                              </span>
                            </td>
                            <td className="font-mono-tabular whitespace-nowrap px-4 py-3 text-right">
                              {formatVnd(order.amountVnd)}
                            </td>
                            <td className="font-mono-tabular whitespace-nowrap px-4 py-3 text-[var(--pricing-text-secondary)]">
                              {order.paymentCode}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 uppercase text-[var(--pricing-text-secondary)]">
                              {order.provider}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right">
                              <span
                                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-5 py-3 text-right">
                              {order.status === "paid" ? (
                                <button
                                  type="button"
                                  onClick={() => setActiveInvoice(order)}
                                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--pricing-border)] bg-[var(--pricing-card)] px-2.5 text-xs font-medium text-[var(--pricing-text)] transition-colors hover:border-[var(--pricing-border-strong)] hover:bg-[var(--pricing-muted)]"
                                >
                                  <FileText className="h-3.5 w-3.5 text-[var(--pricing-text-secondary)]" />
                                  <span>{copy.invoiceBtn}</span>
                                </button>
                              ) : (
                                <span className="text-[var(--pricing-text-secondary)]">—</span>
                              )}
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
            className="w-full max-w-md overflow-hidden rounded-2xl border border-[var(--pricing-border)] bg-[var(--pricing-card)] shadow-[var(--shadow-float)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--pricing-border)] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--pricing-pro-border)] bg-[var(--pricing-accent-soft)] text-[var(--pricing-accent)]">
                  <QrCode strokeWidth={1.75} className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-[var(--pricing-text)]">
                    {copy.checkoutTitle(checkout.planName)}
                  </h3>
                  <p className="text-xs text-[var(--pricing-text-secondary)]">
                    {copy.checkoutDesc}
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
                className="cursor-pointer rounded-md p-1 text-[var(--pricing-text-secondary)] hover:bg-[var(--pricing-muted)] hover:text-[var(--pricing-text)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <X strokeWidth={1.75} className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 px-5 py-4">
              {checkoutError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-[var(--pricing-pro-border)] bg-[var(--pricing-accent-soft)] px-3 py-2 text-xs text-[var(--pricing-accent)]"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{checkoutError}</span>
                </div>
              )}

              <div className="space-y-2 rounded-xl border border-[var(--pricing-border)] bg-[var(--pricing-muted)] p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--pricing-text-secondary)]">
                    {copy.billingCycleLabel}
                  </span>
                  <span className="font-medium text-[var(--pricing-text)]">
                    {checkout.order.billingCycle === "annual"
                      ? copy.annualDetail
                      : copy.monthlyDetail}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--pricing-text-secondary)]">{copy.amountDue}</span>
                  <span className="font-mono-tabular text-sm font-semibold text-[var(--pricing-text)]">
                    {formatVnd(checkout.order.amountVnd)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--pricing-text-secondary)]">{copy.paymentCode}</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono-tabular font-semibold text-[var(--pricing-text)]">
                      {checkout.order.paymentCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyPaymentCode(checkout.order.paymentCode)}
                      aria-label="Copy payment code"
                      className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-[var(--pricing-border)] bg-[var(--pricing-card)] text-[var(--pricing-text-secondary)] hover:text-[var(--pricing-text)]"
                    >
                      {copiedCode ? (
                        <Check strokeWidth={1.75} className="h-3.5 w-3.5 text-[var(--pricing-success)]" />
                      ) : (
                        <Copy strokeWidth={1.75} className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--pricing-text-secondary)]">{copy.provider}</span>
                  <span className="font-medium uppercase text-[var(--pricing-text)]">
                    {checkout.order.provider}
                  </span>
                </div>
              </div>

              {checkout.order.qrUrl && (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-[var(--pricing-border)] bg-[var(--pricing-card)] p-4">
                  <img
                    src={checkout.order.qrUrl}
                    alt={`VietQR code for ${checkout.order.paymentCode}`}
                    className="h-52 w-52 rounded-lg border border-[var(--pricing-border)] object-contain"
                  />
                  <p className="text-center text-xs text-[var(--pricing-text-secondary)]">
                    {copy.qrNoteBefore}
                    <strong className="font-mono-tabular text-[var(--pricing-text)]">
                      {checkout.order.paymentCode}
                    </strong>
                    {copy.qrNoteAfter}
                  </p>
                </div>
              )}

              {(checkout.sandboxMode || !checkout.order.qrUrl) && (
                <div className="space-y-3 rounded-xl border border-[var(--pricing-starter-icon-border)] bg-[var(--pricing-warning-bg)] p-3.5 text-xs text-[var(--pricing-warning)]">
                  <div className="flex items-start gap-2">
                    <ShieldAlert strokeWidth={1.75} className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-semibold">{copy.sandboxTitle}</p>
                      <p className="mt-0.5 leading-[1.45]">{copy.sandboxDesc}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={confirmingWebhook}
                    onClick={() => void handleSimulatePayment()}
                    className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[var(--pricing-accent)] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[var(--pricing-accent-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {confirmingWebhook && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{copy.simulateBtn}</span>
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end border-t border-[var(--pricing-border)] bg-[var(--pricing-muted)] px-5 py-3">
              <button
                type="button"
                disabled={confirmingWebhook}
                onClick={() => {
                  setCheckout(null);
                  setCheckoutError(null);
                }}
                className="cursor-pointer rounded-lg border border-[var(--pricing-border-strong)] bg-[var(--pricing-card)] px-3.5 py-1.5 text-xs font-medium text-[var(--pricing-text)] hover:bg-[var(--pricing-muted)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {copy.close}
              </button>
            </div>
          </div>
        </div>
      )}

      {activeInvoice && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={copy.invoiceTitle}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
          onClick={() => setActiveInvoice(null)}
        >
          <div
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--pricing-border)] bg-white shadow-[var(--shadow-float)]"
            onClick={(e) => e.stopPropagation()}
          >
            <InvoiceContent
              order={activeInvoice}
              userLabel={userDisplayLabel}
              userEmail={userEmail}
              copy={copy}
            />
            <div className="flex items-center justify-end gap-2 border-t border-[#E5E7EB] bg-[#F3F4F6] px-5 py-3">
              <button
                type="button"
                onClick={() => setActiveInvoice(null)}
                className="cursor-pointer rounded-lg border border-[#D1D5DB] bg-white px-3.5 py-1.5 text-xs font-medium text-[#20242C] hover:bg-[#F8F9FB]"
              >
                {copy.close}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#B4233A] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#961C30]"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>{copy.printSavePdf}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {mounted &&
        activeInvoice &&
        createPortal(
          <div id="tsptw-dispatch-print-root" className="hidden print:block">
            <InvoiceContent
              order={activeInvoice}
              userLabel={userDisplayLabel}
              userEmail={userEmail}
              copy={copy}
            />
          </div>,
          document.body,
        )}
    </PageShell>
  );
}
