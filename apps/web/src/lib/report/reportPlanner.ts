import {
  BLOCK_GAP_MM,
  hasConvergenceCurve,
  MIN_ROUTE_MAP_HEIGHT_MM,
  MM_TO_PX,
  PAGE_USABLE_HEIGHT_MM,
  type PlannedPage,
  type ReportBlockId,
  type ReportBlockSpec,
  type ReportSectionFlags,
} from "@/components/report/reportTokens";
import type { ReportModel } from "./reportAnalytics";

export interface PlannedReportBlockSpec extends ReportBlockSpec {
  preferNewPageBefore?: boolean;
}

export interface PackReportPagesParams {
  blocks: PlannedReportBlockSpec[];
  measuredHeightsPx?: Partial<Record<ReportBlockId, number>>;
  usableHeightPx?: number;
  blockGapPx?: number;
  appendix?: {
    enabled: boolean;
    totalRows: number;
    headerHeightPx?: number;
    rowHeightPx?: number;
    totalsHeightPx?: number;
  };
}

const DEFAULT_APPENDIX_HEADER_HEIGHT_PX = 32;
const DEFAULT_APPENDIX_ROW_HEIGHT_PX = 20;
const DEFAULT_APPENDIX_TOTALS_HEIGHT_PX = 28;

export function getEnabledReportBlocks(
  model: ReportModel,
  sections: ReportSectionFlags,
): PlannedReportBlockSpec[] {
  const blocks: PlannedReportBlockSpec[] = [];

  if (sections.executiveSummary) {
    blocks.push({
      id: "executive-overview",
      fallbackHeightPx: 235,
    });
  }

  if (sections.routeAndConvergence) {
    const minMapHeightPx = Math.round(MIN_ROUTE_MAP_HEIGHT_MM * MM_TO_PX);
    const convergenceHeightPx = hasConvergenceCurve(model) ? 156 : 0;
    const routeBlockMinHeightPx = minMapHeightPx + convergenceHeightPx;
    blocks.push({
      id: "route-and-convergence",
      stretchy: true,
      minHeightPx: routeBlockMinHeightPx,
      fallbackHeightPx: routeBlockMinHeightPx,
    });
  }

  if (sections.headroomAndDiagnostics) {
    if (!model.header.feasible) {
      blocks.push({
        id: "violations-callout",
        fallbackHeightPx: 112,
      });
    }
    blocks.push({
      id: "headroom-and-cascade",
      fallbackHeightPx: 195,
    });
    blocks.push({
      id: "bottleneck-tables",
      fallbackHeightPx: 310,
    });
  }

  const allPriorSectionsEnabled =
    sections.executiveSummary &&
    sections.routeAndConvergence &&
    sections.headroomAndDiagnostics;

  if (sections.sequenceAndProfile) {
    blocks.push({
      id: "problem-and-profile",
      fallbackHeightPx: 145,
      preferNewPageBefore: allPriorSectionsEnabled,
    });
    blocks.push({
      id: "solution-sequence",
      fallbackHeightPx: 295,
    });
  }

  if (sections.auditAndDiagnostics) {
    blocks.push({
      id: "audit-and-diagnostics",
      fallbackHeightPx: 235,
    });
  }

  if (sections.solverAnalytics !== false && model.analytics.hasData) {
    blocks.push({
      id: "solver-analytics",
      fallbackHeightPx: 740,
      preferNewPageBefore: true,
    });
  }

  return blocks;
}

function resolveBaseBlockHeight(
  block: PlannedReportBlockSpec,
  measuredHeightsPx?: Partial<Record<ReportBlockId, number>>,
): number {
  const measured = measuredHeightsPx?.[block.id];
  const rawHeight =
    typeof measured === "number" && Number.isFinite(measured) && measured > 0
      ? measured
      : block.fallbackHeightPx;

  if (block.stretchy) {
    return Math.max(block.minHeightPx ?? block.fallbackHeightPx, rawHeight);
  }
  return rawHeight;
}

export function packReportPages(params: PackReportPagesParams): PlannedPage[] {
  const usableHeightPx =
    params.usableHeightPx ?? Math.floor(PAGE_USABLE_HEIGHT_MM * MM_TO_PX);
  const blockGapPx = params.blockGapPx ?? Math.round(BLOCK_GAP_MM * MM_TO_PX);

  const rawPages: Array<Omit<PlannedPage, "pageNumber" | "totalPages">> = [];

  let currentBlocks: PlannedPage["blocks"] = [];
  let usedHeightPx = 0;

  const flushCurrentBodyPage = () => {
    if (currentBlocks.length === 0) return;
    rawPages.push({
      kind: "body",
      blocks: currentBlocks,
      usedHeightPx,
      usableHeightPx,
      overflowPx: Math.max(0, usedHeightPx - usableHeightPx),
    });
    currentBlocks = [];
    usedHeightPx = 0;
  };

  for (const spec of params.blocks) {
    const baseHeight = resolveBaseBlockHeight(spec, params.measuredHeightsPx);

    if (currentBlocks.length > 0) {
      const nextHeight = usedHeightPx + blockGapPx + baseHeight;
      if (spec.preferNewPageBefore || nextHeight > usableHeightPx) {
        flushCurrentBodyPage();
      }
    }

    const heightBeforeAdd =
      currentBlocks.length === 0 ? baseHeight : usedHeightPx + blockGapPx + baseHeight;

    if (spec.stretchy) {
      const reclaimedPx = Math.max(0, usableHeightPx - heightBeforeAdd);
      const allocatedHeightPx = baseHeight + reclaimedPx;
      currentBlocks.push({
        id: spec.id,
        allocatedHeightPx,
      });
      usedHeightPx = heightBeforeAdd + reclaimedPx;
      flushCurrentBodyPage();
    } else {
      currentBlocks.push({ id: spec.id });
      usedHeightPx = heightBeforeAdd;
    }
  }

  flushCurrentBodyPage();

  const appendix = params.appendix;
  if (appendix && appendix.enabled && appendix.totalRows > 0) {
    const totalRows = Math.floor(appendix.totalRows);
    const headerHeightPx = appendix.headerHeightPx ?? DEFAULT_APPENDIX_HEADER_HEIGHT_PX;
    const rowHeightPx = Math.max(1, appendix.rowHeightPx ?? DEFAULT_APPENDIX_ROW_HEIGHT_PX);
    const totalsHeightPx = appendix.totalsHeightPx ?? DEFAULT_APPENDIX_TOTALS_HEIGHT_PX;

    const rowsPerRegularPage = Math.max(
      1,
      Math.floor((usableHeightPx - headerHeightPx) / rowHeightPx),
    );
    const rowsOnFinalPage = Math.max(
      1,
      Math.floor((usableHeightPx - headerHeightPx - totalsHeightPx) / rowHeightPx),
    );

    let cursor = 0;
    while (cursor < totalRows) {
      const remaining = totalRows - cursor;
      const allRemainingWithTotalsHeight =
        headerHeightPx + remaining * rowHeightPx + totalsHeightPx;

      if (allRemainingWithTotalsHeight <= usableHeightPx || remaining === 1) {
        const endIndex = totalRows;
        rawPages.push({
          kind: "appendix",
          blocks: [],
          appendixSlice: {
            startIndex: cursor,
            endIndex,
            isLastSlice: true,
          },
          usedHeightPx: allRemainingWithTotalsHeight,
          usableHeightPx,
          overflowPx: Math.max(0, allRemainingWithTotalsHeight - usableHeightPx),
        });
        cursor = endIndex;
      } else if (remaining <= rowsPerRegularPage) {
        const take = Math.max(1, Math.min(rowsOnFinalPage, remaining - 1));
        const endIndex = cursor + take;
        const sliceHeight = headerHeightPx + take * rowHeightPx;
        rawPages.push({
          kind: "appendix",
          blocks: [],
          appendixSlice: {
            startIndex: cursor,
            endIndex,
            isLastSlice: false,
          },
          usedHeightPx: sliceHeight,
          usableHeightPx,
          overflowPx: Math.max(0, sliceHeight - usableHeightPx),
        });
        cursor = endIndex;
      } else {
        const take = rowsPerRegularPage;
        const endIndex = cursor + take;
        const sliceHeight = headerHeightPx + take * rowHeightPx;
        rawPages.push({
          kind: "appendix",
          blocks: [],
          appendixSlice: {
            startIndex: cursor,
            endIndex,
            isLastSlice: false,
          },
          usedHeightPx: sliceHeight,
          usableHeightPx,
          overflowPx: Math.max(0, sliceHeight - usableHeightPx),
        });
        cursor = endIndex;
      }
    }
  }

  const totalPages = rawPages.length;
  return rawPages.map((page, index) => ({
    ...page,
    pageNumber: index + 1,
    totalPages,
  }));
}
