declare global {
  interface Window {
    __gapChartTips?: boolean;
  }
}

type Item = HTMLElement | SVGElement;
type Anchor = { x: number; y: number } | DOMRect | Element;
let initialized = false;
let tip: HTMLElement;
let owner: Element | null = null;

function itemAt(target: EventTarget | null) {
  return target instanceof Element ? target.closest<Item>("[data-tip]") : null;
}

function normalize(group: Element, current?: Item) {
  const items = Array.from(group.querySelectorAll<Item>("[data-tip]"));
  const active = current ?? items.find((item) => item.tabIndex === 0) ?? items[0];
  for (const item of items) {
    const index = item === active ? 0 : -1;
    if (item.getAttribute("tabindex") !== String(index)) item.tabIndex = index;
  }
  return items;
}

export function normalizeTipGroups(root?: ParentNode): void {
  if (typeof document === "undefined") return;
  if (root instanceof Element && root.matches("[data-tip-group]")) normalize(root);
  (root ?? document).querySelectorAll("[data-tip-group]").forEach((group) => normalize(group));
}

export function hideTip(): void {
  if (!tip || tip.hidden) return;
  owner = null;
  tip.removeAttribute("data-open");
  tip.hidden = true;
  tip.dispatchEvent(new Event("gap-tip-hide", { bubbles: true }));
}

export function showTip(text: string, at: Anchor): void {
  initChartTips();
  if (!tip) return;
  owner = at instanceof Element ? at : null;
  const [head, ...body] = text.split("\n");
  tip.children[0].textContent = head;
  tip.children[1].textContent = body.join("\n");
  tip.hidden = false;
  const anchor = at instanceof Element ? at.getBoundingClientRect() : at;
  const box = anchor instanceof DOMRect ? anchor : null;
  const gap = box ? 8 : 12;
  const center = anchor.x + (box?.width ?? 0) / 2;
  const above = anchor.y - gap - tip.offsetHeight;
  const below = (box?.bottom ?? anchor.y) + gap;
  const right = document.documentElement.clientWidth - tip.offsetWidth - 8;
  tip.style.left = `${Math.max(8, Math.min(center - tip.offsetWidth / 2, right))}px`;
  tip.style.top = `${above < 0 ? below : above}px`;
  tip.toggleAttribute("data-open", true);
}

export function initChartTips(): void {
  if (initialized || typeof window === "undefined" || !document.body) return;
  initialized = true;
  if (window.__gapChartTips) {
    tip = document.getElementById("gap-charttip")!;
    return;
  }
  window.__gapChartTips = true;
  tip = document.createElement("div");
  tip.id = "gap-charttip";
  tip.className = "gap-tip";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  for (const part of ["head", "body"]) {
    const span = document.createElement("span");
    span.className = `gap-tip-${part}`;
    tip.append(span);
  }
  document.body.append(tip);
  normalizeTipGroups();

  const show = (item: Item) => showTip(item.dataset.tip!, item);
  let tapped: Item | null = null;
  document.addEventListener("pointerover", (event) => {
    if (event.pointerType === "touch") return;
    const item = itemAt(event.target);
    if (item && item !== itemAt(event.relatedTarget)) show(item);
  });
  document.addEventListener("pointerout", (event) => {
    if (event.pointerType === "touch") return;
    const item = itemAt(event.target);
    if (item && item === owner && item !== itemAt(event.relatedTarget)) hideTip();
  });
  document.addEventListener("pointerdown", (event) => {
    tapped = null;
    if (event.pointerType !== "touch") return;
    tapped = itemAt(event.target);
    if (tapped && tapped !== owner) show(tapped);
    else hideTip();
  }, true);
  document.addEventListener("focusin", (event) => {
    const item = itemAt(event.target);
    if (!item) return;
    const group = item.closest("[data-tip-group]");
    if (group) normalize(group, item);
    if (item !== tapped) show(item);
    item.setAttribute("aria-describedby", tip.id);
  });
  document.addEventListener("focusout", (event) => {
    const item = itemAt(event.target);
    item?.removeAttribute("aria-describedby");
    if (item && item === owner) hideTip();
  });
  document.addEventListener("keydown", (event) => {
    tapped = null;
    if (event.key === "Escape") return hideTip();
    const item = itemAt(event.target);
    const group = item?.closest("[data-tip-group]");
    if (!item || !group) return;
    const items = Array.from(group.querySelectorAll<Item>("[data-tip]"));
    const index = items.indexOf(item);
    const last = items.length - 1;
    const destinations: Record<string, number> = {
      ArrowRight: Math.min(index + 1, last), ArrowDown: Math.min(index + 1, last),
      ArrowLeft: Math.max(index - 1, 0), ArrowUp: Math.max(index - 1, 0),
      Home: 0, End: last,
    };
    const next = destinations[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items[next].focus({ preventScroll: true });
  });
  // Scrolling moves the anchor: keep a keyboard-focused item's tip with it (focus itself may
  // scroll the page), hide any other tip.
  window.addEventListener("scroll", () => {
    if (owner && owner === document.activeElement) showTip((owner as Item).dataset.tip!, owner);
    else hideTip();
  }, { capture: true, passive: true });
  window.addEventListener("resize", hideTip);
}
