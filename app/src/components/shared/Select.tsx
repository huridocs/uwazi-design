import { TOOL_BUTTON } from "./toolButton";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useAtomValue } from "jotai";
import { breakpointAtom } from "../../atoms/viewport";
import { MobileBottomSheet } from "../layout/MobileBottomSheet";
import { SheetDone } from "../layout/SheetDone";

export interface SelectOption {
  value: string;
  label: string;
  /** Listed but not choosable — e.g. a language this entity has no translation
   *  for. Shown greyed rather than hidden: which languages EXIST is part of what
   *  the control tells you. */
  disabled?: boolean;
  /** Trailing secondary text in the OPTION row — a count, a size, a hint.
   *
   *  Option-only on purpose: `steady` sizes the trigger from the labels, so a
   *  hint here cannot widen the control. That is what lets a tab dropdown show
   *  "Relationships 456" in its menu while the trigger reserves only the widest
   *  tab NAME and the language picker beside it never moves. */
  hint?: string;
  /** A carbon dot on the option — live state behind that choice. The same 6px
   *  mark the tab strip and `DrawerTabs` use, so a signal does not change shape
   *  when the strip it lives on collapses into this control. */
  dot?: boolean;
}

/** A calm, borderless dropdown matching the app's action style: bg-warm trigger
 *  with a controlled chevron (consistent caret padding) and a popover menu.
 *  Reusable wherever a native <select> would otherwise leak browser chrome. */
export function Select({
  value,
  options,
  onChange,
  ariaLabel,
  align = "start",
  triggerPrefix,
  triggerIcon,
  tone = "default",
  ariaSuffix,
  triggerTitle,
  steady = false,
  id,
  sheetTitle,
  variant = "default",
  placement = "bottom",
  triggerText,
  joined = false,
}: {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  align?: "start" | "end";
  /** Names the axis in the trigger ("View: Cards") where the value alone would
   *  be ambiguous next to other dropdowns. Trigger only — the panel lists bare
   *  values, since an open panel already sits under its own trigger. */
  triggerPrefix?: string;
  /** A glyph before the value, for a control whose MEANING has changed rather
   *  than its value — see `tone`. Trigger only; the panel stays a bare list. */
  triggerIcon?: ReactNode;
  /** `carbon` marks the control as ACTIVE in the app's data accent: a select
   *  that is currently writing rather than filtering. Colour alone would be a
   *  weak signal and unavailable to anyone who can't see it, so a tone is meant
   *  to arrive with `triggerIcon` and `ariaSuffix`, never on its own. */
  tone?: "default" | "carbon";
  /** Appended to the accessible name after the value — "Language: EN, editing
   *  this language". The glyph says it visually; this says it out loud. */
  ariaSuffix?: string;
  /** Native tooltip on the trigger, for the same explanation on hover. */
  triggerTitle?: string;
  /** Hold the width of the WIDEST option, so picking a shorter value can't
   *  shrink the control.
   *
   *  Off by default, and deliberately: a settings form's Select lists template
   *  names, and reserving the longest one would blow a 40-character label out
   *  across the form. It is the toolbar that needs this — Sort · View · Display
   *  · Language sit in one row, and a trigger that resizes with its value shoves
   *  every control beside it. (Measured before this existed: the Sort trigger
   *  swung 65.45px on "Title" to 112.67px on "Connections".) */
  steady?: boolean;
  /** Put on the trigger, so a `<label htmlFor>` can name and focus it. */
  id?: string;
  /** On phones, open the options as a bottom sheet with this title (44px
   *  rows, Done) instead of a popover. Opt-in per use. */
  sheetTitle?: string;
  /** `bar`: the trigger of a pane's bottom bar, on the bar ladder's ghost
   *  rung (no fill, no edge at rest; warm on hover). `quiet`: the same, in
   *  caption colour and a 1.75rem box, for a choice set inside a line of
   *  caption text (the Library's page size). */
  variant?: "default" | "bar" | "quiet";
  /** What the trigger shows for an option, when shorter than its label in
   *  the list ("30" for "30 per page"). The accessible name keeps the label. */
  triggerText?: (label: string) => string;
  /** `top` opens the list above the trigger, for a control at the foot of
   *  the window. */
  placement?: "bottom" | "top";
  /** The trigger is the second half of a button group: square start corners
   *  and its border laid over the control before it, so the two read as one
   *  input (the Library's sort direction + Sort). */
  joined?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const asSheet = useAtomValue(breakpointAtom) === "mobile" && !!sheetTitle;
  const ref = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open || asSheet) return;
    const onClick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      // Consumed: the Escape that closes this list must not also reach a
      // window-level Escape (the Library's clear-selection) after it.
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, asSheet]);

  const current = options.find((o) => o.value === value) ?? options[0];

  return (
    <div
      ref={ref}
      data-component="Select"
      className="relative shrink-0"
      // An open list claims its Escape before it bubbles to a dialog's panel,
      // so the dialog stays open (Modal leaves a prevented Escape alone).
      onKeyDown={(e) => {
        if (open && !asSheet && e.key === "Escape") {
          e.preventDefault();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        id={id}
        data-part="trigger"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        // The name has to carry the VALUE, not just the axis. `aria-label`
        // overrides the button's content, so "View" alone is all a screen reader
        // ever got — the current view was announced by nothing, while the
        // segmented control it replaced put `aria-pressed` on every segment.
        // "View: Cards" restores it, and Sort and Language gain the same thing
        // ("Sort: Date added", "Language: EN") — they had the identical hole.
        aria-label={[
          ariaLabel && current ? `${ariaLabel}: ${current.label}` : ariaLabel,
          ariaSuffix,
        ]
          .filter(Boolean)
          .join(", ")}
        title={triggerTitle}
        // The transparent border is load-bearing: the menu below has a real 1px
        // one, so without a matching edge here the option labels sit a pixel
        // inboard of the trigger's. Same border + same px-3 on both = one text
        // column. `gap-1` because a 14px chevron carries ~3.5px of its own
        // slack — 6px of gap read as 9.5 and detached the caret from the label.
        // Hover is a BACKGROUND TINT and nothing else. It used to darken the
        // border and raise a shadow too — a lift, on a flat toolbar, on a control
        // that doesn't move when you press it.
        //
        // `bg-parchment`, which is what a paper surface hovers to everywhere else
        // here (EntityCard, the popover rows, the footer buttons) — NOT `bg-warm`:
        // measured, warm is #FCFAF8 against this pill's #FFFFFF, a step of three
        // on one channel that simply does not render. The pill meets the toolbar's
        // own parchment on hover and keeps its border, so it settles INTO the bar
        // rather than rising off it, which is the direction that was wanted.
        // `transition-colors`, not `transition-all`: colour is all that changes now.
        className={`touch-target inline-flex items-center gap-1 ${variant === "quiet" ? "h-7 ps-1.5 pe-1" : "h-8 ps-3 pe-2"} text-xs font-medium
          ${joined ? "rounded-e-md rounded-s-none -ms-px focus-visible:relative focus-visible:z-10" : "rounded-md"} transition-colors cursor-pointer
          focus:outline-none focus-visible:ring-2 focus-visible:ring-ink/35 ${
            tone === "carbon"
              ? "text-carbon-label bg-carbon-tint/40 border border-carbon/30 hover:bg-carbon-tint"
              : variant === "bar"
                ? "text-ink-secondary border border-transparent hover:bg-warm hover:text-ink"
                : variant === "quiet"
                ? "text-ink-tertiary border border-transparent hover:bg-warm hover:text-ink"
                : `border ${TOOL_BUTTON}`
          }`}
      >
        {triggerIcon && (
          <span data-part="icon" className="shrink-0 flex items-center">
            {triggerIcon}
          </span>
        )}
        {/* Prefix and value are ONE run. As two loose spans they are two inline
            boxes, so an RTL page lays them end-to-start and "View: Cards"
            renders as "Cards :View". `<bdi>` resolves direction from its own
            first strong character, so a Latin pair stays Latin-ordered inside an
            RTL toolbar and a translated pair orders itself correctly too. */}
        <bdi data-part="value" className="flex items-center gap-1 min-w-0">
          {triggerPrefix && (
            <span data-part="prefix" className="shrink-0 text-ink-secondary">
              {triggerPrefix}
            </span>
          )}
          {steady ? (
            // Every label laid out in ONE grid cell, only the current one
            // visible: the cell is as wide as the widest label RENDERS. A
            // `ch`-count reserve was the other way to do this and it guesses —
            // it over-reserved by up to 49px on the same font, which parks dead
            // space inside the trigger and pushes the caret off the label.
            <span className="grid min-w-0">
              {options.map((o) => (
                <span
                  key={o.value}
                  // The four that aren't showing are spacers, not content — the
                  // button is named by `aria-label`, and an AT user should never
                  // meet "CardsListMapTimelineResults".
                  aria-hidden={o.value !== current?.value}
                  className={`col-start-1 row-start-1 truncate text-start ${
                    o.value === current?.value ? "" : "invisible"
                  }`}
                >
                  {triggerText ? triggerText(o.label) : o.label}
                </span>
              ))}
            </span>
          ) : (
            <span className="truncate">{current && (triggerText ? triggerText(current.label) : current.label)}</span>
          )}
        </bdi>
        <ChevronDown size={14} data-part="chevron" aria-hidden className={`${variant === "quiet" ? "text-ink-tertiary" : "text-ink-secondary"} shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {asSheet ? (
        <MobileBottomSheet open={open} onClose={() => setOpen(false)} title={sheetTitle} footer={<SheetDone onClick={() => setOpen(false)} />}>
          <div role="listbox" id={listId} aria-label={ariaLabel} className="px-2 py-2">
            {options.map((o) => (
              <button
                key={o.value}
                type="button"
                role="option"
                data-part="option"
                aria-selected={o.value === value}
                disabled={o.disabled}
                onClick={() => {
                  if (o.disabled) return;
                  onChange(o.value);
                  setOpen(false);
                }}
                className={`flex items-center gap-2 w-full min-h-11 px-2 rounded text-sm text-start transition-colors ${
                  o.disabled ? "text-ink-muted/50 cursor-not-allowed" : o.value === value ? "text-ink font-semibold" : "text-ink-secondary hover:bg-warm cursor-pointer"
                }`}
              >
                <span className="w-4 shrink-0 flex justify-center text-carbon">{o.value === value ? <Check size={15} aria-hidden /> : null}</span>
                <span className="truncate">{o.label}</span>
                {o.hint !== undefined && <span className="ms-auto shrink-0 text-xs text-ink-tertiary">{o.hint}</span>}
              </button>
            ))}
          </div>
        </MobileBottomSheet>
      ) : open && (
        <div
          role="listbox"
          id={listId}
          data-part="listbox"
          // The panel is named too — landing in an unnamed listbox tells you
          // nothing about what you are choosing.
          aria-label={ariaLabel}
          // No blanket 10rem floor: it was three times the Language trigger, so
          // that panel hung far past its control and stranded EN/ES/FR/AR at the
          // start of a box nothing lined up with. The options size it now, which
          // is the same text the trigger is sized from.
          className={`absolute z-30 ${placement === "top" ? "bottom-full mb-1" : "top-full mt-1"} w-max min-w-full rounded-md bg-paper border border-border
            py-1 animate-fade-in-up ${align === "end" ? "end-0" : "start-0"}`}
          style={{ boxShadow: "0 6px 18px rgba(0,0,0,0.12)" }}
        >
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              role="option"
              data-part="option"
              aria-selected={o.value === value}
              disabled={o.disabled}
              onClick={() => {
                if (o.disabled) return;
                onChange(o.value);
                setOpen(false);
              }}
              className={`flex items-center gap-2 w-full px-3 py-1.5 text-xs text-start transition-colors ${
                o.disabled
                  ? "text-ink-muted/50 cursor-not-allowed"
                  : o.value === value
                    ? "bg-vellum text-ink font-semibold cursor-pointer"
                    : "text-ink-secondary hover:bg-warm cursor-pointer"
              }`}
            >
              {o.dot && (
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: "var(--accent-blue)" }}
                />
              )}
              <span className="truncate">{o.label}</span>
              {o.hint !== undefined && (
                <span className="ms-auto shrink-0 text-meta text-ink-tertiary">{o.hint}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
