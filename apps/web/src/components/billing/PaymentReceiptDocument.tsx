"use client";

import React from "react";
import type { BillingOrderItem, PlanInfo, SubscriptionInfo } from "@tsptw/shared";
import { BrandLogo } from "@/components/brand/BrandLogo";

export interface PaymentReceiptDocumentProps {
  order: BillingOrderItem;
  plan: PlanInfo | null;
  subscription: SubscriptionInfo | null;
  customer: {
    id?: string | null;
    name: string;
    email?: string | null;
  };
  language: "en" | "vi";
}

const RECEIPT_COPY = {
  en: {
    docTitle: "PAYMENT RECEIPT",
    brandSubtitle: "HUST · ROUTE OPTIMIZER",
    invoiceNo: "Invoice No.",
    transactionId: "Payment ID",
    billedTo: "BILLED TO",
    customerId: "Customer ID",
    paymentDetails: "PAYMENT DETAILS",
    invoiceDate: "Invoice Date",
    paymentDate: "Payment Date",
    provider: "Payment Provider",
    status: "Payment Status",
    currency: "Currency",
    serviceDetails: "SERVICE DETAILS",
    colDescription: "Description",
    colPlan: "Plan",
    colCycle: "Billing Cycle",
    colQty: "Qty",
    colUnitPrice: "Unit Price",
    colAmount: "Amount",
    subscriptionItemTitle: "TSPTW Studio Subscription",
    monthly: "Monthly",
    annual: "Annual",
    subtotal: "Subtotal",
    discount: "Annual Discount (20%)",
    total: "Total",
    totalPaid: "TOTAL PAID",
    amountDue: "AMOUNT DUE",
    subscriptionInfo: "SUBSCRIPTION INFORMATION",
    planLabel: "Plan",
    cycleLabel: "Billing Cycle",
    periodLabel: "Billing Period",
    nextBillingLabel: "Next Billing Date",
    statusPaid: "PAID",
    statusPending: "PENDING",
    statusFailed: "FAILED",
    statusExpired: "EXPIRED",
    thankYou: "Thank you for choosing TSPTW Studio.",
    receiptNote:
      "This is an electronically generated payment receipt for TSPTW Studio (HUST · Route Optimizer). Retain this document for your accounting records.",
    solvesPerMonth: (n: number) => `${n.toLocaleString("en-US")} solves/mo`,
    unlimitedSolves: "Unlimited solves",
    maxStops: (n: number) => `Max N=${n.toLocaleString("en-US")}`,
  },
  vi: {
    docTitle: "BIÊN LAI THANH TOÁN",
    brandSubtitle: "HUST · ROUTE OPTIMIZER",
    invoiceNo: "Số hóa đơn",
    transactionId: "Mã giao dịch",
    billedTo: "KHÁCH HÀNG",
    customerId: "Mã khách hàng",
    paymentDetails: "CHI TIẾT THANH TOÁN",
    invoiceDate: "Ngày lập",
    paymentDate: "Ngày thanh toán",
    provider: "Cổng thanh toán",
    status: "Trạng thái",
    currency: "Tiền tệ",
    serviceDetails: "CHI TIẾT DỊCH VỤ",
    colDescription: "Mô tả",
    colPlan: "Gói",
    colCycle: "Chu kỳ",
    colQty: "SL",
    colUnitPrice: "Đơn giá",
    colAmount: "Thành tiền",
    subscriptionItemTitle: "Đăng ký TSPTW Studio",
    monthly: "Hàng tháng",
    annual: "Hàng năm",
    subtotal: "Tạm tính",
    discount: "Chiết khấu năm (20%)",
    total: "Tổng cộng",
    totalPaid: "ĐÃ THANH TOÁN",
    amountDue: "CẦN THANH TOÁN",
    subscriptionInfo: "THÔNG TIN GÓI ĐĂNG KÝ",
    planLabel: "Gói dịch vụ",
    cycleLabel: "Chu kỳ",
    periodLabel: "Kỳ sử dụng",
    nextBillingLabel: "Ngày gia hạn tiếp theo",
    statusPaid: "ĐÃ THANH TOÁN",
    statusPending: "CHỜ THANH TOÁN",
    statusFailed: "THẤT BẠI",
    statusExpired: "HẾT HẠN",
    thankYou: "Cảm ơn bạn đã tin dùng TSPTW Studio.",
    receiptNote:
      "Đây là biên lai thanh toán điện tử được xuất tự động từ TSPTW Studio (HUST · Route Optimizer). Vui lòng lưu trữ phục vụ đối soát kế toán.",
    solvesPerMonth: (n: number) => `${n.toLocaleString("en-US")} lượt/tháng`,
    unlimitedSolves: "Không giới hạn lượt giải",
    maxStops: (n: number) => `Tối đa N=${n.toLocaleString("en-US")}`,
  },
} as const;

function formatVnd(amountVnd: number): string {
  if (amountVnd <= 0) return "0 đ";
  return `${amountVnd.toLocaleString("en-US")} đ`;
}

function formatPlanName(planId: string, plan: PlanInfo | null): string {
  if (plan?.name) return plan.name;
  if (planId === "free") return "Free";
  if (planId === "starter") return "Starter";
  if (planId === "pro") return "Pro";
  if (planId === "enterprise") return "Enterprise";
  return planId;
}

function formatDate(iso: string, language: "en" | "vi"): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(language === "vi" ? "vi-VN" : "en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatDateTime(iso: string, language: "en" | "vi"): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(language === "vi" ? "vi-VN" : "en-GB", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getStatusPresentation(
  status: BillingOrderItem["status"],
  copy: (typeof RECEIPT_COPY)["en"] | (typeof RECEIPT_COPY)["vi"],
): { label: string; className: string } {
  if (status === "paid") {
    return {
      label: copy.statusPaid,
      className: "border border-[#B7DFCE] bg-[#ECFDF5] text-[#16805D]",
    };
  }
  if (status === "pending") {
    return {
      label: copy.statusPending,
      className: "border border-[#F0D9A3] bg-[#FEF9EC] text-[#926619]",
    };
  }
  if (status === "failed") {
    return {
      label: copy.statusFailed,
      className: "border border-[#E7B6BF] bg-[#FFF3F4] text-[#B4233A]",
    };
  }
  return {
    label: copy.statusExpired,
    className: "border border-[#E5E7EB] bg-[#F3F4F6] text-[#525866]",
  };
}

export function PaymentReceiptDocument({
  order,
  plan,
  subscription,
  customer,
  language,
}: PaymentReceiptDocumentProps) {
  const copy = RECEIPT_COPY[language];
  const statusInfo = getStatusPresentation(order.status, copy);
  const planName = formatPlanName(order.planId, plan);
  const isAnnual = order.billingCycle === "annual";
  const cycleLabel = isAnnual ? copy.annual : copy.monthly;

  const annualListTotal =
    isAnnual && plan && plan.priceVndMonth > 0 ? plan.priceVndMonth * 12 : null;
  const discountVnd =
    annualListTotal !== null && annualListTotal > order.amountVnd
      ? annualListTotal - order.amountVnd
      : 0;
  const unitPriceVnd = discountVnd > 0 && annualListTotal !== null ? annualListTotal : order.amountVnd;
  const subtotalVnd = unitPriceVnd;

  const isSubscriptionOrder =
    order.planId === "starter" || order.planId === "pro" || order.planId === "enterprise";
  const matchingSub =
    order.status === "paid" && subscription && subscription.planId === order.planId
      ? subscription
      : null;

  const planSpecParts: string[] = [];
  if (plan) {
    planSpecParts.push(
      plan.monthlySolveLimit !== null
        ? copy.solvesPerMonth(plan.monthlySolveLimit)
        : copy.unlimitedSolves,
    );
    planSpecParts.push(copy.maxStops(plan.maxN));
    planSpecParts.push(`${plan.maxTimeLimitSec}s`);
  }

  const resolvedCustomerId = customer.id || order.userId || null;

  return (
    <article className="tsptw-receipt-sheet flex flex-col bg-white p-7 text-[#20242C]">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E5E7EB] pb-5">
          <div className="flex items-start gap-3">
            <BrandLogo variant="mark" size="md" />
            <div>
              <div className="text-[15px] font-bold tracking-tight text-[#20242C]">
                TSPTW STUDIO
              </div>
              <div className="mt-0.5 text-[11px] font-semibold uppercase tracking-wider text-[#B4233A]">
                {copy.brandSubtitle}
              </div>
            </div>
          </div>

          <div className="text-right">
            <h3 className="text-[19px] font-bold leading-tight tracking-tight text-[#20242C]">
              {copy.docTitle}
            </h3>
            <div className="mt-2 flex justify-end">
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${statusInfo.className}`}
              >
                {statusInfo.label}
              </span>
            </div>
            <dl className="mt-2.5 space-y-1 text-[11px]">
              <div className="flex items-center justify-end gap-2">
                <dt className="text-[#5A626E]">{copy.invoiceNo}</dt>
                <dd className="font-mono-tabular font-semibold text-[#20242C]">
                  {order.paymentCode}
                </dd>
              </div>
              <div className="flex items-center justify-end gap-2">
                <dt className="text-[#5A626E]">{copy.transactionId}</dt>
                <dd className="font-mono-tabular text-[10px] text-[#5A626E]">
                  {order.id}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        <section className="grid grid-cols-1 gap-6 border-b border-[#E5E7EB] py-5 sm:grid-cols-2">
          <div>
            <h4 className="text-[10px] font-semibold uppercase tracking-wider text-[#5A626E]">
              {copy.billedTo}
            </h4>
            <div className="mt-2 space-y-1 text-[11px]">
              <p className="text-[13px] font-semibold text-[#20242C]">{customer.name}</p>
              {customer.email && <p className="text-[#5A626E]">{customer.email}</p>}
              {resolvedCustomerId && (
                <div className="pt-1">
                  <div className="text-[10px] uppercase tracking-wide text-[#5A626E]">
                    {copy.customerId}
                  </div>
                  <div className="font-mono-tabular break-all text-[10px] text-[#20242C]">
                    {resolvedCustomerId}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div>
            <h4 className="text-[10px] font-semibold uppercase tracking-wider text-[#5A626E]">
              {copy.paymentDetails}
            </h4>
            <dl className="mt-2 space-y-1.5 text-[11px]">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[#5A626E]">{copy.invoiceDate}</dt>
                <dd className="font-mono-tabular font-medium text-[#20242C]">
                  {formatDateTime(order.createdAt, language)}
                </dd>
              </div>
              {order.paidAt && (
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-[#5A626E]">{copy.paymentDate}</dt>
                  <dd className="font-mono-tabular font-medium text-[#16805D]">
                    {formatDateTime(order.paidAt, language)}
                  </dd>
                </div>
              )}
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[#5A626E]">{copy.provider}</dt>
                <dd className="font-medium uppercase text-[#20242C]">{order.provider}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[#5A626E]">{copy.status}</dt>
                <dd className="font-semibold text-[#20242C]">{statusInfo.label}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[#5A626E]">{copy.currency}</dt>
                <dd className="font-mono-tabular font-medium text-[#20242C]">
                  {order.currency}
                </dd>
              </div>
            </dl>
          </div>
        </section>

        <section className="py-5">
          <h4 className="mb-2.5 text-[10px] font-semibold uppercase tracking-wider text-[#5A626E]">
            {copy.serviceDetails}
          </h4>
          <div className="overflow-hidden rounded-lg border border-[#E5E7EB]">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F3F4F6] text-[10px] uppercase tracking-wide text-[#5A626E]">
                  <th className="px-3 py-2 font-semibold">{copy.colDescription}</th>
                  <th className="px-2.5 py-2 font-semibold">{copy.colPlan}</th>
                  <th className="px-2.5 py-2 font-semibold">{copy.colCycle}</th>
                  <th className="px-2 py-2 text-center font-semibold">{copy.colQty}</th>
                  <th className="px-2.5 py-2 text-right font-semibold">{copy.colUnitPrice}</th>
                  <th className="px-3 py-2 text-right font-semibold">{copy.colAmount}</th>
                </tr>
              </thead>
              <tbody>
                <tr className="bg-white">
                  <td className="px-3 py-3 align-top">
                    <div className="font-semibold text-[#20242C]">
                      {copy.subscriptionItemTitle}
                    </div>
                    {planSpecParts.length > 0 && (
                      <div className="mt-0.5 text-[10px] text-[#5A626E]">
                        {planSpecParts.join(" · ")}
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-3 align-top font-medium text-[#20242C]">
                    {planName}
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-3 align-top text-[#5A626E]">
                    {cycleLabel}
                  </td>
                  <td className="font-mono-tabular whitespace-nowrap px-2 py-3 text-center align-top text-[#20242C]">
                    1
                  </td>
                  <td className="font-mono-tabular whitespace-nowrap px-2.5 py-3 text-right align-top text-[#20242C]">
                    {formatVnd(unitPriceVnd)}
                  </td>
                  <td className="font-mono-tabular whitespace-nowrap px-3 py-3 text-right align-top font-semibold text-[#20242C]">
                    {formatVnd(order.amountVnd)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="flex justify-end pb-5">
          <div className="w-full max-w-[270px] space-y-2 text-[11px]">
            <div className="flex items-center justify-between text-[#5A626E]">
              <span>{copy.subtotal}</span>
              <span className="font-mono-tabular font-medium text-[#20242C]">
                {formatVnd(subtotalVnd)}
              </span>
            </div>
            {discountVnd > 0 && (
              <div className="flex items-center justify-between text-[#16805D]">
                <span>{copy.discount}</span>
                <span className="font-mono-tabular font-medium">
                  -{formatVnd(discountVnd)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-[#E5E7EB] pt-2 text-[#5A626E]">
              <span>{copy.total}</span>
              <span className="font-mono-tabular font-semibold text-[#20242C]">
                {formatVnd(order.amountVnd)}
              </span>
            </div>
            <div className="flex items-baseline justify-between border-t-2 border-[#20242C] pt-2.5">
              <span className="text-[11px] font-bold uppercase tracking-wide text-[#20242C]">
                {order.status === "paid" ? copy.totalPaid : copy.amountDue}
              </span>
              <span className="font-mono-tabular text-[18px] font-bold text-[#B4233A]">
                {formatVnd(order.amountVnd)}
              </span>
            </div>
          </div>
        </section>

        {isSubscriptionOrder && (
          <section className="rounded-lg border border-[#E5E7EB] bg-[#F8F9FB] p-4">
            <h4 className="text-[10px] font-semibold uppercase tracking-wider text-[#5A626E]">
              {copy.subscriptionInfo}
            </h4>
            <dl className="mt-2.5 grid grid-cols-2 gap-x-6 gap-y-2.5 text-[11px] sm:grid-cols-4">
              <div>
                <dt className="text-[10px] text-[#5A626E]">{copy.planLabel}</dt>
                <dd className="mt-0.5 font-semibold text-[#20242C]">{planName}</dd>
              </div>
              <div>
                <dt className="text-[10px] text-[#5A626E]">{copy.cycleLabel}</dt>
                <dd className="mt-0.5 font-semibold text-[#20242C]">{cycleLabel}</dd>
              </div>
              {matchingSub?.currentPeriodStart && matchingSub?.currentPeriodEnd && (
                <div>
                  <dt className="text-[10px] text-[#5A626E]">{copy.periodLabel}</dt>
                  <dd className="font-mono-tabular mt-0.5 font-medium text-[#20242C]">
                    {formatDate(matchingSub.currentPeriodStart, language)} –{" "}
                    {formatDate(matchingSub.currentPeriodEnd, language)}
                  </dd>
                </div>
              )}
              {matchingSub?.currentPeriodEnd && (
                <div>
                  <dt className="text-[10px] text-[#5A626E]">{copy.nextBillingLabel}</dt>
                  <dd className="font-mono-tabular mt-0.5 font-medium text-[#20242C]">
                    {formatDate(matchingSub.currentPeriodEnd, language)}
                  </dd>
                </div>
              )}
            </dl>
          </section>
        )}
      </div>

      <footer className="mt-8 border-t border-[#E5E7EB] pt-4 text-center">
        <p className="text-[11px] font-semibold text-[#20242C]">{copy.thankYou}</p>
        <p className="mt-1 text-[10px] leading-relaxed text-[#5A626E]">{copy.receiptNote}</p>
      </footer>
    </article>
  );
}
