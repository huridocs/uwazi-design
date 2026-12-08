import type { FocusEvent, KeyboardEvent } from "react";

/* One tab stop per Library card (UX audit H5). The stretched primary button is
   the card's stop; the controls inside it (the select box, property links,
   image links, Pin, Open) sit at tabIndex -1 while focus is outside them, so
   Tab moves card to card. From the primary button the inline-end arrow enters
   them; inside, the arrows, Home and End move between them, Tab and Shift+Tab
   reach them too, and Shift+Tab from the first returns to the primary button.
   Leaving the card puts them back at -1. Plain DOM, no state: a card renders
   nothing new when focus moves. */

const FOCUSABLE = "button, a[href], input, select, textarea, [tabindex]";

function primaryOf(card: HTMLElement) {
  return card.querySelector<HTMLElement>(':scope > [data-part="primary-action"]');
}

/** The card's inner controls in DOM order, drawn and enabled. */
function innerOf(card: HTMLElement): HTMLElement[] {
  const primary = primaryOf(card);
  return [...card.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) =>
      el !== primary &&
      !(el as HTMLButtonElement).disabled &&
      el.getAttribute("aria-hidden") !== "true" &&
      el.getClientRects().length > 0,
  );
}

function setStops(card: HTMLElement, on: boolean) {
  for (const el of innerOf(card)) el.tabIndex = on ? 0 : -1;
}

/** After each render: inner controls are -1 unless focus is on one of them. */
export function syncCardStops(card: HTMLElement | null) {
  if (!card) return;
  const active = document.activeElement;
  setStops(card, !!active && card.contains(active) && active !== primaryOf(card));
}

export function onCardFocus(e: FocusEvent<HTMLElement>) {
  const card = e.currentTarget;
  setStops(card, e.target !== primaryOf(card));
}

export function onCardBlur(e: FocusEvent<HTMLElement>) {
  const card = e.currentTarget;
  const next = e.relatedTarget as Node | null;
  if (!next || !card.contains(next)) setStops(card, false);
}

export function onCardKeyDown(e: KeyboardEvent<HTMLElement>) {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const card = e.currentTarget;
  const primary = primaryOf(card);
  const target = e.target as HTMLElement;
  // A field inside the card keeps its own arrows.
  if (target.matches("input:not([type=checkbox]), textarea, select")) return;
  const rtl = getComputedStyle(card).direction === "rtl";
  const forwardKey = rtl ? "ArrowLeft" : "ArrowRight";
  const backKey = rtl ? "ArrowRight" : "ArrowLeft";
  if (![forwardKey, backKey, "Home", "End"].includes(e.key)) return;
  const inner = innerOf(card);
  if (!inner.length) return;
  const i = inner.indexOf(target);
  let next: HTMLElement | null | undefined;
  if (target === primary) {
    // Home and End stay the page's on the card itself.
    if (e.key === forwardKey) next = inner[0];
  } else if (i >= 0) {
    if (e.key === forwardKey) next = inner[i + 1];
    else if (e.key === backKey) next = i === 0 ? primary : inner[i - 1];
    else if (e.key === "Home") next = inner[0];
    else next = inner[inner.length - 1];
  }
  if (!next) return;
  e.preventDefault();
  if (next !== primary) setStops(card, true);
  next.focus();
}
