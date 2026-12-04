import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  computeAnchoredPosition,
  isValidTooltipAnchor,
} from "../Tooltip";

class MockNode {}
class MockElement extends MockNode {}
class MockHTMLElement extends MockElement {}

const docElRect = {
  x: 0,
  y: 0,
  left: 0,
  top: 0,
  right: 1440,
  bottom: 900,
  width: 1440,
  height: 900,
  toJSON: () => ({}),
} as DOMRect;

const mockDoc: Record<string, unknown> = {
  nodeName: "#document",
  nodeType: 9,
  documentElement: Object.assign(new MockHTMLElement(), {
    nodeName: "HTML",
    nodeType: 1,
    clientWidth: 1440,
    clientHeight: 900,
    offsetWidth: 1440,
    offsetHeight: 900,
    clientLeft: 0,
    clientTop: 0,
    scrollWidth: 1440,
    scrollHeight: 900,
    scrollLeft: 0,
    scrollTop: 0,
    getBoundingClientRect: () => docElRect,
  }),
  body: null as unknown,
  defaultView: null as unknown,
};
(mockDoc.documentElement as Record<string, unknown>).ownerDocument = mockDoc;

const mockWin = {
  innerWidth: 1440,
  innerHeight: 900,
  visualViewport: { width: 1440, height: 900, offsetLeft: 0, offsetTop: 0 },
  devicePixelRatio: 1,
  scrollX: 0,
  scrollY: 0,
  pageXOffset: 0,
  pageYOffset: 0,
  Node: MockNode,
  Element: MockElement,
  HTMLElement: MockHTMLElement,
  document: mockDoc,
  getComputedStyle: (el?: { nodeName?: string }) => ({
    direction: "ltr",
    position: el?.nodeName === "DIV" ? "fixed" : "static",
    display: "block",
    boxSizing: "border-box",
    width: "170px",
    height: "28px",
    borderLeftWidth: "0px",
    borderRightWidth: "0px",
    borderTopWidth: "0px",
    borderBottomWidth: "0px",
    paddingLeft: "0px",
    paddingRight: "0px",
    paddingTop: "0px",
    paddingBottom: "0px",
    overflowX: "visible",
    overflowY: "visible",
    overflow: "visible",
    transform: "none",
    scale: "none",
    rotate: "none",
    translate: "none",
    perspective: "none",
    contain: "none",
    willChange: "auto",
    filter: "none",
    backdropFilter: "none",
  }),
};
mockDoc.defaultView = mockWin;
mockDoc.body = Object.assign(new MockHTMLElement(), {
  nodeName: "BODY",
  nodeType: 1,
  clientWidth: 1440,
  clientHeight: 900,
  offsetWidth: 1440,
  offsetHeight: 900,
  clientLeft: 0,
  clientTop: 0,
  scrollWidth: 1440,
  scrollHeight: 900,
  scrollLeft: 0,
  scrollTop: 0,
  ownerDocument: mockDoc,
  parentNode: mockDoc.documentElement,
  getBoundingClientRect: () => docElRect,
});

beforeAll(() => {
  (globalThis as unknown as Record<string, unknown>).window = mockWin;
  (globalThis as unknown as Record<string, unknown>).document = mockDoc;
  (globalThis as unknown as Record<string, unknown>).HTMLElement = MockHTMLElement;
  (globalThis as unknown as Record<string, unknown>).Element = MockElement;
  (globalThis as unknown as Record<string, unknown>).Node = MockNode;
  (globalThis as unknown as Record<string, unknown>).getComputedStyle = mockWin.getComputedStyle;
});

afterAll(() => {
  delete (globalThis as unknown as Record<string, unknown>).window;
  delete (globalThis as unknown as Record<string, unknown>).document;
  delete (globalThis as unknown as Record<string, unknown>).HTMLElement;
  delete (globalThis as unknown as Record<string, unknown>).Element;
  delete (globalThis as unknown as Record<string, unknown>).Node;
  delete (globalThis as unknown as Record<string, unknown>).getComputedStyle;
});

function makeMockElement(rect: Partial<DOMRect>, connected = true): HTMLElement {
  const fullRect = {
    x: rect.left ?? 0,
    y: rect.top ?? 0,
    left: rect.left ?? 0,
    top: rect.top ?? 0,
    right: (rect.left ?? 0) + (rect.width ?? 0),
    bottom: (rect.top ?? 0) + (rect.height ?? 0),
    width: rect.width ?? 0,
    height: rect.height ?? 0,
    toJSON: () => ({}),
  } as DOMRect;

  return Object.assign(new MockHTMLElement(), {
    nodeName: "DIV",
    isConnected: connected,
    offsetWidth: fullRect.width,
    offsetHeight: fullRect.height,
    offsetParent: mockDoc.body,
    parentNode: mockDoc.body,
    getBoundingClientRect: () => fullRect,
    getClientRects: () => [fullRect],
    nodeType: 1,
    ownerDocument: mockDoc,
  }) as unknown as HTMLElement;
}

describe("Tooltip anchoring & stuck-origin guard", () => {
  it("rejects disconnected triggers and zero-size rects so tooltips never anchor at (0,0)", async () => {
    const disconnected = makeMockElement({ left: 320, top: 20, width: 120, height: 32 }, false);
    const zeroRect = makeMockElement({ left: 0, top: 0, width: 0, height: 0 }, true);
    const floating = makeMockElement({ width: 150, height: 28 }, true);

    expect(isValidTooltipAnchor(null)).toBe(false);
    expect(isValidTooltipAnchor(disconnected)).toBe(false);
    expect(isValidTooltipAnchor(zeroRect)).toBe(false);

    expect(await computeAnchoredPosition(disconnected, floating, "bottom")).toBeNull();
    expect(await computeAnchoredPosition(zeroRect, floating, "bottom")).toBeNull();
  });

  it("positions portal tooltip within 8px of the trigger and never jumps to top-left logo", async () => {
    const trigger = makeMockElement({ left: 260, top: 14, width: 160, height: 32 }, true);
    const floating = makeMockElement({ width: 170, height: 28 }, true);

    expect(isValidTooltipAnchor(trigger)).toBe(true);
    const coords = await computeAnchoredPosition(trigger, floating, "bottom", 6);
    expect(coords).not.toBeNull();
    expect(coords!.x).toBeGreaterThanOrEqual(200);
    expect(Math.abs(coords!.y - (14 + 32 + 6))).toBeLessThanOrEqual(8);
  });
});
