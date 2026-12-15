# Uwazi 2026 — interaction patterns: a11y, motion, style

For devs migrating `huridocs/uwazi` (branch `production`) onto the 2026 prototype's
design language. Companion files: [`TOKENS-MAPPING.md`](./TOKENS-MAPPING.md) (the
colour/token layer) and [`uwazi-semantic-tokens.css`](./uwazi-semantic-tokens.css).

Tokens tell you *which colour*. This file tells you *how the component behaves* —
the patterns that came out of the July 2026 a11y audit and the motion work, both
of which cost more to rediscover than to copy. Every rule below is load-bearing:
each one fixes a real bug that shipped in the prototype first.

Sources of truth in this repo: `app/src/index.css` (keyframes), `app/src/hooks/`,
`app/src/components/shared/`, `CLAUDE.md`.

---

## Part 1 — Accessibility

### 1.1 Clickable rows are never `role="button"`

Rows and cards host nested controls (checkboxes, chevrons, page tags, delete
buttons). An interactive ancestor wrapping interactive children is invalid for
assistive tech, and `role="button"` on the container swallows the children.

**The pattern**: the container is a plain `<div>` with an `onClick` (mouse path
only). The keyboard/AT path is a **stretched invisible primary-action button**
rendered as the first child. Content sits above it in a `relative` wrapper so
nested controls stay clickable.

```tsx
// ListCardRow.tsx — copy this shape for any new clickable row
<div ref={ref} onClick={onClick} className={`relative ${baseClasses} ${selected ? "bg-parchment" : ""}`}>
  <button
    type="button"
    aria-pressed={selected}
    aria-label={ariaLabel}   // names the row: "Open Case 12.045", never a generic "Open row"
    onClick={(e) => { e.stopPropagation(); onClick(); }}
    onKeyDown={onKeyDown}
    className="absolute inset-0 w-full cursor-pointer focus:outline-none
               focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ink/20"
  />
  <div className="relative">{children}</div>
</div>
```

Why each part matters:

- `absolute inset-0` — the whole row is the hit target and the focus ring frames it.
- `aria-pressed={selected}` — selection state is announced; don't duplicate it in
  the label text.
- `aria-label` — the row needs an accessible name; the button has no text content.
- `stopPropagation()` — without it the container's `onClick` fires twice.
- `focus-visible:ring-inset` — an outset ring is clipped by the row's `overflow`.
- Enter/Space come free from the native `<button>`. Don't hand-roll key handlers.

In the prototype this shell backs `ListCardRow`, `EntityCard` and `DataTable` rows. In Uwazi, the equivalent surfaces are the library card list, the
table rows, and the file/attachment lists.

> A row with **no** nested controls may be `as="button"` (a real `<button>` shell).
> The moment a control lands inside, switch to the stretched-button form.

**One tab stop per card in a long list** (Library cards, `cardKeys.ts`): the
stretched button is the card's only stop. Its nested controls sit at
`tabIndex={-1}` while focus is outside them; the inline-end arrow from the card
enters them, arrows, Home and End move between them, Tab and Shift+Tab work
inside, and leaving the card puts them back at -1. Thirty cards are thirty stops,
not about 210. Skip links after the masthead ("Skip to the footer", "Skip to the
side panel") pass the results.

### 1.2 Always-mounted slide-overs get `inert` while closed

Drawers that stay mounted and translate off-pane keep their controls in the tab
order. Tabbing into a closed drawer makes the browser force-scroll the
`overflow-hidden` pane to reveal the focused control — which visually parks the
"closed" drawer on top of the content. It looks like a rendering bug; it's a focus bug.

```tsx
const trapRef = useFocusTrap<HTMLElement>(open);

useEffect(() => {
  trapRef.current?.toggleAttribute("inert", !open);
}, [open, trapRef]);
```

Applies to every persistent overlay: filters drawers, notification drawers, entity
overlays. `inert` is baseline-supported; no polyfill needed.

Pair it with a scrim that flips `pointer-events`, and a transform (not `display`)
for the slide, so the transition still animates:

```tsx
<div
  aria-hidden={!open}
  onClick={onClose}
  className={`absolute inset-0 z-30 transition-opacity ${
    open ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
  }`}
/>
<aside
  ref={trapRef}
  role="dialog"
  aria-modal="true"
  aria-label={title}
  className={`absolute top-0 bottom-0 z-40 bg-paper shadow-lg flex flex-col
              transition-transform duration-200 ease-out
              ${rtl ? "left-0" : "right-0"}
              ${open ? "translate-x-0" : rtl ? "-translate-x-full" : "translate-x-full"}`}
  style={{ width: `min(100%, ${width / 16}rem)`,
           borderInlineStart: "1px solid var(--border-primary)" }}
/>
```

Note the RTL handling: the drawer slides from the **inline end**, and the border uses
the logical `borderInlineStart`. Uwazi ships Arabic — don't hardcode `right`/`left`.

### 1.3 Every overlay traps focus and closes on Escape

`hooks/useFocusTrap.ts` — attach the ref to the **panel**, not the scrim.

```tsx
export function useFocusTrap<T extends HTMLElement>(active: boolean) { … }

// usage
const panelRef = useFocusTrap<HTMLDivElement>(isOpen);
useEffect(() => {
  if (!isOpen) return;
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}, [isOpen, onClose]);
```

What the hook guarantees:

- Initial focus moves to the first focusable child — **unless** something inside is
  already focused, so an `autoFocus` input isn't stolen.
- Tab / Shift+Tab wrap at the edges instead of escaping to the page behind.
- On deactivate, focus is **restored to the trigger**. Skipping this drops keyboard
  users at `<body>` and they have to tab from the top of the page again.
- The `keydown` listener is registered in the **capture** phase so nested widgets
  can't eat Tab first.
- Hidden children are filtered by `offsetParent !== null`, which is what makes it
  work for always-mounted slide-overs as well as unmounting modals.

Used by every modal and overlay in the prototype. New modal ⇒ trap + Escape, no
exceptions.

### 1.4 Hover-revealed actions need `group-focus-within`

`opacity-0 group-hover:opacity-100` alone means keyboard users tab to an **invisible**
button. Always pair the two:

```tsx
<button
  className="p-1 rounded opacity-0 group-hover:opacity-100 group-focus-within:opacity-100
             hover:bg-warm text-ink-muted hover:text-ink transition-all"
>
```

Grep for the anti-pattern before you ship:
`grep -rn 'group-hover:opacity-100' | grep -v 'group-focus-within'`

### 1.5 SVG interactive elements draw their own focus ring

Inside a zoom/pan transform, the browser's default outline is scaled, clipped, or
invisible. Give SVG nodes explicit semantics **and** a drawn ring:

```tsx
{focusedNodeId === n.id && !n.selected && (
  <circle cx={n.x} cy={n.y} r={n.r + 5} fill="none"
          stroke="var(--accent-blue)" strokeWidth={1.5} />
)}
<circle
  cx={n.x} cy={n.y} r={n.r} fill={n.color}
  tabIndex={0}
  role="button"
  aria-label={`${n.title} — ${n.typeName}, ${n.evidenceCount} evidence`}
  onFocus={() => setFocusedNodeId(n.id)}
  onBlur={() => setFocusedNodeId(null)}
  onKeyDown={(e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(n); }
  }}
/>
```

Rules: `tabIndex` + `role` + `aria-label` + Enter/Space + a **carbon halo** drawn as
a sibling `<circle>`. Focus should also surface whatever hover surfaces (the tooltip),
so keyboard users get the same identification.

Two adjacent SVG gotchas that bite in the same file:

- **Wheel zoom** — React's `onWheel` is passive since v17, so `preventDefault()` is
  ignored and browser page-zoom kicks in past your clamp. Attach natively:
  `el.addEventListener("wheel", onWheel, { passive: false })`.
- **Tooltips** — render as HTML overlays positioned via `getBoundingClientRect()`,
  never as SVG inside the zoom transform (they scale with the graph and clip at the
  viewport edge).

### 1.6 EntityPill labels never use the raw type colour

Entity type colours are chosen to be distinguishable, not readable. Small text in the
raw hue on a 12% tint of itself fails WCAG — violet `#8B5CF6` lands just under 4.5:1.

The rule: **the dot keeps the true colour; the label doesn't.** Pale colours fall back
to ink entirely; saturated ones mix toward ink.

```tsx
function luminance(hex: string): number {
  const h = hex.replace("#", "");
  if (h.length < 6) return 0.5;
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const isPale = luminance(color) > 0.6;
const textColor = isPale
  ? "var(--text-primary)"
  : `color-mix(in srgb, ${color} var(--label-mix), var(--text-primary))`;
```

`--label-mix` is 55% (`tokens.css`). It is set by dark mode, the harder case:
at 55% every colour in the 22-colour CEJIL palette clears 4.5:1 on its own tint
in both themes. Check new type colours against that palette, in dark mode.

Mixing with `var(--text-primary)` is what makes it **theme-aware**: the same
expression darkens labels in light mode and lightens them in dark. A hardcoded
mix target needs a `dark:` branch and will drift.

Pill shape: `rounded-md`, dot `rounded-[2px]`, background `${color}20`, border
`1px solid ${color}40`.

### 1.7 Live regions on anything that updates itself

Streams, toasts, task progress and beacons need to announce. Cheapest correct form is
a visually-hidden polite region next to a purely-visual indicator:

```tsx
<span aria-live="polite" className="sr-only">{flash?.message ?? ""}</span>
```

Use `role="status"` for transient state, `role="log"` for append-only threads (the
agent transcript uses `role="log"` + `aria-live="polite"`).

---

## Part 2 — Motion

All keyframes live in `app/src/index.css`. Copy the block wholesale — the durations
and easings are tuned as a set, and mixing them with Tailwind's defaults reads as two
different products.

### 2.1 Easing curves

| Curve | Value | Used for |
|---|---|---|
| Spring | `cubic-bezier(0.34, 1.4, 0.5, 1)` | beacon morph, panel content |
| Springier | `cubic-bezier(0.34, 1.45, 0.5, 1)` | attention pop |
| Settle | `cubic-bezier(0.22, 1, 0.36, 1)` | modal entrance |
| `ease-out` | — | everything small and one-way |

Overshoot is reserved for **notification/attention** surfaces. Content entrances
settle; they don't bounce.

### 2.2 Beacon — width morph + attention pop

The notification pill animates its `width` rather than mounting/unmounting, so it
morphs between collapsed (icon only), live-activity (label + %), and flash states.

```css
/* Springy easing shared by the pill ↔ panel transition */
.beacon-spring {
  transition-timing-function: cubic-bezier(0.34, 1.4, 0.5, 1);
}

/* Panel content settles in just after the shell finishes growing */
@keyframes beacon-content-in {
  from { opacity: 0; transform: translateY(-0.375rem) scale(0.97); }
  to   { opacity: 1; transform: translateY(0) scale(1); }
}
.animate-beacon-content {
  animation: beacon-content-in 0.28s cubic-bezier(0.34, 1.4, 0.5, 1) 0.04s both;
}

/* Live-activity rail content swap */
@keyframes beacon-rail-in {
  from { opacity: 0; transform: translateY(0.25rem); }
  to   { opacity: 1; transform: translateY(0); }
}
.animate-beacon-rail { animation: beacon-rail-in 0.22s ease-out; }

/* Attention pop — fires when a new activity/notification lands */
@keyframes beacon-pop {
  0%   { transform: scale(1); }
  42%  { transform: scale(1.055); }
  100% { transform: scale(1); }
}
.animate-beacon-pop { animation: beacon-pop 0.46s cubic-bezier(0.34, 1.45, 0.5, 1); }
```

```tsx
<div
  className={`relative rounded-md beacon-spring ${open ? "bg-vellum" : "bg-warm"}
              ${pop ? "animate-beacon-pop" : ""}`}
  style={{ width, transitionProperty: "width, box-shadow", transitionDuration: "0.42s" }}
>
  {/* Clip wrapper keeps rail content rounded through the width morph */}
  <div className="overflow-hidden" style={{ borderRadius: "inherit" }}>…</div>
</div>
```

Two details that are easy to lose:

- The **width** is inline (it's computed), the **easing** is a class. Splitting them
  is what lets the same curve apply to `box-shadow` in the same transition.
- The `overflow-hidden` clip wrapper with `borderRadius: "inherit"` — without it,
  rail content spills square corners during the morph.
- The pop scales `1.055`, not `1.1`. At navbar size anything larger reads as a jitter.

### 2.3 Modal entrance — rise + settle, with a fading scrim

```css
@keyframes agent-modal-in {
  from { opacity: 0; transform: translateY(14px) scale(0.985); }
  to   { opacity: 1; transform: translateY(0) scale(1); }
}
.animate-agent-modal {
  animation: agent-modal-in 0.34s cubic-bezier(0.22, 1, 0.36, 1);
}

@keyframes agent-scrim-in {
  from { opacity: 0; }
  to   { opacity: 1; }
}
.animate-agent-scrim { animation: agent-scrim-in 0.28s ease-out; }
```

The scrim (`0.28s`) finishes **before** the panel (`0.34s`) so the background dims
into place and the panel arrives on top of a settled backdrop. Keep the offset if you
retime these.

### 2.4 Small entrances

```css
@keyframes fade-in-up {
  from { opacity: 0; transform: translateY(4px); }
  to   { opacity: 1; transform: translateY(0); }
}
.animate-fade-in-up { animation: fade-in-up 0.15s ease-out; }
```

`0.15s` / `4px` — the default for anything appearing in place: floating menus,
new notification cards, popovers, inline additions. Deliberately below the threshold
where it reads as an *animation* rather than a *response*.

Related, same family:

```css
@keyframes slide-in-right {                 /* toasts */
  from { opacity: 0; transform: translateX(100%); }
  to   { opacity: 1; transform: translateX(0); }
}
.animate-slide-in-right { animation: slide-in-right 0.2s ease-out; }

@keyframes flash-highlight {                /* "here it is" pulse on a target */
  0%, 100% { opacity: 1; }
  50%      { opacity: 0.3; }
}
.flash-highlight { animation: flash-highlight 0.3s ease-in-out 3; }

@keyframes flash-card {                     /* row landed / changed */
  0%   { background-color: var(--highlight-yellow); }
  100% { background-color: transparent; }
}
.flash-card { animation: flash-card 1s ease-out; }
```

### 2.5 Reduced motion — required, not optional

Every animation class must appear in a `prefers-reduced-motion` block. The prototype
keeps them next to their definitions:

```css
@media (prefers-reduced-motion: reduce) {
  .agent-dot { animation: none; opacity: 0.6; }
  .animate-agent-modal,
  .animate-agent-scrim { animation: none; }
}

@media (prefers-reduced-motion: reduce) {
  .beacon-spring { transition-duration: 0.001ms !important; }
  .animate-beacon-content,
  .animate-beacon-rail,
  .animate-beacon-pop { animation: none !important; }
}
```

Two distinct treatments — pick per animation:

- **Transitions** collapse to `0.001ms` (not `0`) so `transitionend` handlers still
  fire and state machines don't hang.
- **Animations** go to `none`, but if the animation was carrying a resting style
  (like `.agent-dot`'s opacity), restate that style — otherwise the element is left
  in its pre-animation state.

An indeterminate loader is the one place to consider keeping motion: it's the only
signal that work is in flight. The prototype stops it anyway and relies on the `%`
text; if you keep it, make it a slow opacity pulse, never a transform.

---

## Part 3 — Style rules

These extend the list in [`TOKENS-MAPPING.md`](./TOKENS-MAPPING.md#style-rules-that-come-with-the-tokens);
repeated here in short form because they're the ones reviewers catch most often.

**Layout in `rem`, never raw px.** Tailwind spacing utilities are fine — v4's numeric
scale is dynamic, so `h-13` = 3.25rem just works. Raw px only for borders, shadows and
sub-pixel details. When a value must be computed, divide: `width: min(100%, ${width / 16}rem)`.

**Selected card/row = `bg-parchment`.** One selected colour everywhere
(`--bg-primary`, `#F5F0E8` light). Not `bg-warm`, not `bg-vellum`, not an inline
`color-mix`. Don't introduce a second selected colour for a new surface — if
parchment doesn't read as selected there, the surrounding surface is wrong.

**No thick left-border accents.** No inset border accents either. Signal state with a
small dot, an icon colour, or a background tint. Active sidebar items are
`bg-warm text-ink` with the *same* icon colour as inactive — the background change
alone carries the state.

**Seal is danger only.** `--accent-seal` `#E8432A` marks destructive actions and error
states, nothing else. **Ink** is the primary action colour; **carbon** is data, links
and info. A red primary button is always a bug in this system.

**Badges and pills are `w-fit`** so they don't stretch to fill a flex or grid cell.

### Non-default state: a dot, a count, or nothing

A control holding sticky state has to admit it. Which marker depends on one
question — **can the control already show its own state?**

| Case | Marker |
|---|---|
| State is **not legible** from the control (icon-only trigger, fixed label) | **Dot** |
| State is **countable and worth knowing** ("3 filters on") | **Count badge** |
| Control already **displays its value** (a select reading "Title", a segmented control with its active segment lit) | **Nothing** |

**Never both** on one control, and **never a row that appears only when active** —
a marker that mounts on first use shifts the layout underneath it (see the
layout-shift rule). Reserve the space or render nothing.

The third row is the one that keeps the signal worth reading: dotting a control
that already states its value is duplication, and once everything carries a dot
the dot means nothing.

```tsx
// The trigger must be `relative`. Dot sits in the top inline-end corner,
// slightly outside the glyph so it never crowds it.
<button className="relative inline-flex items-center justify-center w-8 h-8 rounded-md …">
  <SlidersHorizontal size={14} />
  {isNonDefault && (
    <span
      className="absolute -top-0.5 -end-0.5 w-1.5 h-1.5 rounded-full"
      style={{ backgroundColor: "var(--accent-blue)" }}
    />
  )}
</button>
```

Exact treatment, so it stays one mark everywhere:

- **Size** `w-1.5 h-1.5` (6px), `rounded-full`. Big enough to read at 100% zoom,
  small enough not to read as a badge.
- **Colour** carbon (`var(--accent-blue)`) — **not** the control's own ink. Carbon
  is the app's "data/attention" accent; ink would blend into the glyph it sits on.
  Never seal: this is information, not danger.
- **Position** `-top-0.5 -end-0.5` on a `relative` trigger. **Logical `-end-`, not
  `-right-`** — it must mirror under RTL, and Uwazi ships Arabic.
- **Dark mode** automatic: carbon is a real var and reads on both `bg-warm` and
  `bg-vellum` triggers. No `dark:` variant.
- **Pair it with the active surface** the control already uses (`bg-vellum
  text-ink`); the dot sharpens that state, it doesn't replace it.
- The dot is decorative — the accessible name carries the state
  (`aria-label="Display options, 3 hidden"`), so screen readers don't depend on it.

A count badge is the *inline* counterpart: it sits in the button's flow (not
absolutely positioned), `bg-ink text-paper`, ~14px, `tabular-nums` — see
`FiltersButton`. Inline because a number needs room and must not overlap a glyph.

### On a tab strip: `count` is inventory, `dot` is live state

Tabs carry two signals that answer different questions, and mixing them up
produces exactly the shift the previous rule forbids.

| | `count` | `dot` |
|---|---|---|
| answers | "how much is in there?" | "is something I set still on?" |
| source | the data | the user |
| when | always, for tabs that have one | only while that tab is **unselected** |
| where | in the flow, beside the label | absolute, outside the corner |
| may appear later? | **no** — it would resize its tab | yes — it costs no width |

A count that can be ABSENT is not a count. The Library's Filters tab carried
`activeFilterCount || undefined`: it mounted the moment you ticked your first
facet, widened its own tab, and shoved the Results tab sideways under the
pointer. The quantity was never the point — "something you set is still on back
there" is one bit, and the dot says it for free.

The dot is drawn only on non-active tabs: on the tab you're looking at, the state
IS visible, and a marker restating it is the duplication the dot rule warns about.
Same mark as the Display menu's (6px, carbon, `-top-0.5 -end-0.5` on a `relative`
trigger, logical `-end-` for RTL), because it says the same thing.

**Both strips had to drop `overflow-hidden`** to stop clipping a dot that sits
just outside a tab's corner; the end tabs round themselves instead
(`rounded-s-md` / `rounded-e-md`, logical, so the frame survives RTL).

Keep dots rare or they stop meaning anything. In this app exactly two states earn
one: **active relationship facets** (one `activeFilterCountAtom` behind every
Relationships tab in every strip) and **a live document query** (`docSearchQueryAtom`,
which keeps marking the page from a box two tabs away). Files, Metadata, ToC and
Template got none — their only "state" is local and dies on tab switch, so there
is nothing still in effect to point at.

### Never shift layout on state change

A row that appears only when it has something to say — an "N active / Clear all"
summary, a count line, a chip sheet — shoves everything below it the moment a user
ticks a box. Inside a scrollable column that isn't a polish issue: the facet you
were reaching for slides out from under the cursor as you click it.

Three remedies, in order of preference:

1. **Move the signal onto a control that's already there.** A count badge on the tab
   that owns the panel costs no new height and can't shift anything.
2. **Render nothing.** If the state is legible elsewhere, don't restate it.
3. **Reserve the space** — mount permanently and toggle only the contents
   (`invisible` + `aria-hidden`), never a conditional mount. Last resort.

**Worked example — the Filters panel's "N active" row.** It began as a conditional
mount and shoved the facet list on every tick. The fix was to reserve a fixed band,
and that was **also wrong**, for two reasons: it pays a permanent empty strip in a
scrollable column for a message that is usually absent, and it left a *second*
account of the same state — an active-filters sheet docked at the foot of the same
panel already listed those filters, and it mounted on first activation too.

The answer was neither mount nor reserve. The count moved onto the Filters tab (a
control already on screen) and the full account moved into one always-present
constraint summary. Zero new elements, zero reserved emptiness, one place that
answers "what's affecting this data".

The lesson generalises: when a signal needs somewhere to live, look for a control
that is already paying for its space before you add a row.

**Action buttons are warm and borderless.**

```tsx
className="bg-warm text-ink-secondary hover:bg-parchment hover:text-ink rounded-md"
```

Not black, not vellum, not outlined, not pill-shaped. This was landed by explicit
rejection of the alternatives — the settings action bar is the canonical example.

**Dark mode is automatic.** Only the real vars flip. If a component looks wrong in
dark, the bug is a hardcoded hex or a fake var name — not a missing `dark:` variant.
`dark:` variants should be rare to nonexistent.

**Never write a hex fallback in `var()`.** `var(--ink, #1a1a1a)` paints the fallback
forever (that var doesn't exist) and silently kills dark mode; inside `color-mix()`
it invalidates the whole declaration and the element renders unstyled. Both shipped
as real bugs here. The real names are in `TOKENS-MAPPING.md`.

---

## Part 4 — Search surfaces

Three rules that came out of building the Library's search: the highlight, the
snippet, and the query parse. Each fixed a bug that was invisible until the
surface sat next to the thing it described.

### 4.1 A highlight must not change text metrics

A mark that adds width or weight re-wraps the line it sits in — the same sentence
breaks differently highlighted than plain, and a column of snippets jitters as the
query changes under it.

```tsx
const MARK_CLASS = "rounded-[2px] px-0.5 -mx-0.5 bg-highlight-active/70 text-ink";
```

- `px-0.5` paints the tint slightly past the glyphs; **`-mx-0.5` cancels exactly
  that width**, so the mark occupies the same horizontal space as the plain text.
- **No `font-weight`.** The mark inherits it, so a hit inside a semibold title stays
  semibold and one in body copy stays regular. Changing weight changes glyph advance
  widths, which re-wraps the line — the thing the negative margin just paid to avoid.
- `-mx-*` is symmetric, so this is RTL-safe.

See `HighlightedText`. Marking is done by **string-split, never
`dangerouslySetInnerHTML`** — snippets carry arbitrary corpus text.

Colour is the *active* highlight token at 70% (`--highlight-yellow-active`), not the
base yellow: at low alpha over warm paper the base reads muddy rather than marked.

### 4.2 Don't render an affordance the data can't back

A page tag, a count, or a jump target that isn't real is worse than none. It looks
authoritative, and it stays invisible exactly until the user puts it beside the
thing it claims to describe.

**Worked example.** Full-text snippets claim `p.N` **only where the page is real**.
CEJIL carries genuine per-page text, so its snippets get a page tag *and* a
jump-to-page. The mock corpus shares one rendition across every doc-bearing entity —
text that isn't page-mapped and isn't even the PDF rendered beside it — so those
snippets carry `page: null`: excerpt only, no tag, no jump. The invented number was
unnoticeable in the Library and plainly wrong the moment a snippet sat next to the
actual document.

Rule: derive the affordance from the data and let it be **absent**. Don't fabricate
a plausible value to keep a layout regular — the regularity is worth less than the
claim being true.

### 4.3 One matching semantics — filter, snippet and mark share a tokenizer

If the thing that FILTERS, the thing that EXCERPTS and the thing that MARKS each
parse the query themselves, they drift. The failure is silent and confusing: a row
matches but nothing highlights inside it, or a phrase marks a word it didn't match on.

Keep **one** tokenizer (`utils/queryTokens.ts`) and have all three consume it.
`tokenizeQuery` treats `"quoted phrases"` as single tokens and `AND`/`OR`/`NOT` as
operators; `highlightTerms` derives the literal strings to mark from that same parse.
The filter, the snippet matcher and `HighlightedText` all read it, so what matches
and what gets marked cannot disagree.

If matching folds diacritics, the mark must fold identically and then map hits back
to the ORIGINAL string's indices — the mark has to wrap the source characters,
accents and case intact.

The same class of bug already bit once on this surface: two `clearAll`
implementations over one filter state drifted, one forgetting the search box and the
other the AND/OR modes. One state, one parser, one clear.

### 4.4 A dense row owes the reader its evidence — as a mark, not a snippet

A card can carry an excerpt. A table row and a one-line chronology cannot, and they
are exactly the layouts that render thousands of results at once. When the query hit
a property the row doesn't display, or the document body, the row looks like it
matched nothing — and a screen of those reads as a broken filter, not a result list.

Three rules, in order:

1. **Only mark what the row can't already show.** Title and Country are marked in
   place; that mark IS the evidence, and a marker beside it is duplication. Compute
   the marker against what the row *renders* — per ROW, not per table: a Country
   column showing an em-dash proves nothing, so an entity whose Country property
   matched while `country` is empty still earns its marker. (That case shipped
   wrong first.)
2. **The marker is a glyph with a route, not a label.** One 1rem carbon glyph per
   origin — `Tag` for a property, `FileText` for the body. Hover *and focus* build
   the excerpt for that ONE entity and show it in a portalled, rect-positioned
   popover (rows live in `overflow-auto` panes that clip a nested one); clicking
   opens the entity where the evidence is — the Metadata tab focused on the field,
   or the document scrolled to the page. Hover-only evidence fails keyboard and
   touch; a text label truncates at any width a dense row can spare.
3. **The slot is reserved by the surface, for the duration of the query.** A fixed
   table column / a fixed-width span in the row, mounted while a query is active;
   per-row contents come and go *inside* it. Refining a query then never moves a
   title or a column under the cursor. The slot's own appearance is bound to
   empty-query → query — the one transition that replaces every row anyway (§3,
   "never shift layout on state change").

Cost check before you ship one: the marker's origin scan must be O(what's rendered)
and reuse the memoised blobs the filter already built. Measured on the 4,398-entity
corpus, a keystroke cost the same with markers (444 ms) as without (449 ms) — the
number is the pre-existing full-text pass, and a per-row scan that shows up next to
it is a per-row scan doing the filter's work twice.

Excerpts stay lazy: building them for every rendered row is the mistake the Results
tab avoids by capping, and these surfaces render far more rows than that tab renders
cards. See `components/library/MatchOrigin.tsx` and `hiddenMatchOrigin`.

---

## Part 5 — Creating entities

Uwazi's creation paths (the side panel, Upload PDF(s) to create, Import CSV)
share nothing: each chooses a template its own way and each applies its own
required rule. The prototype sends every path through two surfaces, the
single form (in one full-viewport modal) and the batch grid, behind one menu. The rules below are what
those surfaces need to stay one system. Data and server side:
[`DATA-SEAMS.md`](./DATA-SEAMS.md) §10.

### 5.1 One Create menu, and the button names the template

The Library footer has one split button (`components/library/CreateMenu.tsx`),
not separate Create, Upload and Import buttons.

- **The main half names what it will make**: "New Diligencia", and opens the
  Create entity modal (5.2) on it. The template is
  the one the Library is filtered to, else the last used in this collection,
  else the collection's only template. With none of those it reads "New
  entity…" and opens the template list. The template flagged default is never
  taken in silence: in CEJIL that was Diligencia, and every upload became one.
- **The chevron opens the rest in two groups**: New entity (the button's
  template, two other recent ones, "All templates…") and Many at once (Batch
  entry, Upload files, Import spreadsheet). A waiting batch draft adds a last
  row, "Resume batch entry · 14 rows, 3 files"; Batch entry then opens that
  draft too.
- **Keyboard**: `aria-haspopup="menu"` and `aria-expanded` on the chevron;
  `role="menu"` with two `role="group"`s; ArrowUp/Down cross both groups,
  Home/End, Escape closes and returns focus to the chevron; the menu closes
  when focus leaves it.
- **Phones** have no grid. The Actions sheet keeps a Create group (New
  <template>, Another template…, Upload files, Resume upload) and says in one
  line that Batch entry and spreadsheet import need a wider screen, rather than
  hiding them.

### 5.2 One modal for the single form, with layers

Creating one entity happens in one dialog the size of the viewport
(`components/library/CreateEntityModal.tsx` on `Modal` size `full`), from
every route: the Create menu, the template list, Upload of one file, a
relationship field's "New Person “typed title”". Uwazi's side panel is too
narrow for a form beside its document, and a second entity made on the way
replaced the first.

- **The frame** has the same 1rem inset on all four sides, and is full screen
  on phones.
- **The title is the template switch.** The header reads "New" and a quiet
  select with the template's dot and name, beside the current-page text and
  not inside it. Changing the template keeps the focus on the select. Its list
  opens from the trigger's inline-start edge, inside the viewport in LTR and
  RTL, and ends with one line,
  "Changing it keeps the values both templates share." Template is not a field
  in the form.
- **The form uses the width it has.** Under 64rem of form pane: one column at
  a 40rem measure, centred. From 64rem: two columns, up to 80rem. A value that
  is one short line (short text, date, number, link, select) takes one column;
  title, files, long text, lists of values, places and relationship fields
  span both. Template order reads row by row, and a short field alone on its
  row fills it, so no row has a hole.
- **An outline from 80rem.** A sticky column at the inline end lists the
  fields in order, each required or not and filled or empty (a shape and
  screen-reader text, not colour alone). A row scrolls to its field and
  focuses its input, or the first control of its widget; never a control in
  the label row.
- **Document beside the form.** With a PDF listed the document takes a pane
  beside the form, read from the local file; nothing is uploaded before Save.
  Without a PDF there is no empty pane. The split is a `separator` the reader
  can drag or move with the arrow keys; each side keeps 24rem and the width
  lasts the session. It reports the form's share in percent.
- **Languages do not take a row per field.** A text field's other languages
  are a chip in its label row ("0/3") that opens them under the field. One
  Auto-translate for the whole form sits in the action bar. A run opens the
  languages of every field it filled, and the chip keeps an "Auto" mark until
  a person edits the machine value. The chip is a 24px target, 44px on phones.
- **Nothing shifts.** The line under a field is reserved for its message, and
  the bar's slots are fixed whatever they hold.
- **Click-to-fill needs a source.** A field listens only while a document is
  beside the form. Escape first ends listening, then closes.
- **An entity made on the way is a layer, not a second dialog**
  (`components/shared/ModalLayers.tsx`). The form that asked folds to a rail at
  the start edge (template, title, required filled, and the field that waits,
  marked); the new entity's form takes the rest, its title prefilled from what
  was typed. The header shows the path, "New Diligencia › New Person", and
  folds the middle past three. Layers nest.
- **A child's template is fixed** to the one the field takes: its title is
  plain text with no control, and the form opens with one line saying which
  field set it.
- **A layer is named by its title** as typed, else "New <template>", in the
  path, the rail and the back control.
- **Escape goes to the topmost thing**: a picker or menu, an entity preview
  opened from a pill, a listening field, then the layer. A dialog must ignore
  an Escape that something inside it already handled.
- **Every draft in the stack guards the page.** A draft put aside for a child
  still triggers the unsaved-changes prompt on reload, tab close and
  navigation, and the question names each one.
- **A dropped file belongs to the open layer**, wherever on the dialog it
  lands. Nothing dropped on the dialog may navigate the browser.
- **No notifications indicator in the dialog.** After a child is saved the
  parent's action bar says "Created Ana Ministerio · Undo" in a fixed status
  slot until the next save or close; Undo there is confirmed in the same slot
  and the notification's Undo then reads "Already undone".
  Undo of a child removes it from the parent's field.
- **A discard names what it leaves behind**: a child already saved stays in
  the collection, unlinked, and the question says so by name.
- **Only the top layer is live.** Cancel, Escape, the rail and the parent's
  crumb close it alone: at once when it holds nothing, after the discard
  question that names it when it does. × closes every layer after one
  question naming each draft that holds something.
- **Saving a layer returns to its parent**: the new entity is added to the
  field that waited and the focus lands on that field. The parent is kept as
  it stood (values, connections, files), so nothing typed is lost while a
  child is open.
- **The parent's document stays** beside a child that has none of its own, so
  a person named in a judgment is filled in from the judgment.
- **Focus and ids.** A layer that opens puts the focus on its Title. The rail
  is a `nav` with a name; its card is one button, "Back to New Diligencia:
  <title>". The modal's form uses its own id prefix, since an edit form with
  the same field names can be mounted under it. The view under the modal keeps
  its own focused entity, page and selection.
- **Phones**: each layer is full screen; a child replaces its parent, with a
  Back chevron (44px) before the title. No rail, no document pane.

### 5.3 The batch grid

One grid behind Batch entry, Upload of several files, paste and Import up to
1,000 rows (`components/library/BatchEntryModal.tsx`, rules in
`utils/batchGrid.ts`). It shows one row per entity to be created, with every
problem on its row, before anything is written.

**Layout that never moves.** From the top: template tabs, the grid, the focused
cell's line (fixed height, `aria-live="polite"`), the counts strip (fixed
height), the footer. The last three are always mounted; their contents change.

**The counts strip is the review.** Ready, incomplete, to fix, new related
entities, new thesaurus values, files. "To fix" and "incomplete" go to the
first such cell; the two "new" counts list what Create will also make. The
commit names the number it will create ("Create 12 entities"). There is no
separate review step.

**Nothing is created in silence.**
- A thesaurus value its thesaurus lacks is "to fix" until the reader chooses
  "Add … to <thesaurus>" or a near match.
- A relationship title that matches nothing is marked new and counted. One that
  is part of several titles, or the exact title of several entities, is "to fix"
  until the reader picks one ("Use the Person created 12/03/2026").
- A title that is another row of the batch links to that row's entity, never to
  a second copy.

**Rows that fail stay.** Create makes the Ready rows (and Incomplete rows from
files or an import, unless unticked) and leaves the rest in the grid with the
reason on each. A run that fails creates nothing.

**Grid semantics.** `role="grid"` with `aria-rowcount` and `aria-colcount`;
rows carry `aria-rowindex`, cells `role="gridcell"` and `aria-colindex`; a
cell with a problem points at the line with `aria-describedby`. Keys: Tab
across, Enter and the arrows down and up (Enter on the last row adds one),
Left/Right leave a cell at its text's edge, Cmd/Ctrl+D fills from above,
Cmd/Ctrl+Z undoes the last grid edit. Row number, Status and Title are pinned.

**Draw only the rows in view past 50.** With every row mounted a keystroke
took about 150 ms at 300 rows. Past 50 rows a tab draws the rows in view,
twelve each side and the focused row; spacer rows keep the scroll height. A
move to a row that is not drawn scrolls to it first, then focuses it. The row
checks are cached per row object, so a keystroke re-checks its own row and the
rows whose relationship cells may name it.

**Closing keeps the work.** Close, Escape and × close at once and keep the
draft (one per collection) for the session, with Resume and Discard in the
notifications. Files keep uploading while the rows are reviewed. Nothing typed
is lost without a question.

**After a run.** One notification ("13 entities created", what else was
created, rows left) with Show them and Undo (and Show incomplete, the batch ANDed
with Incomplete, when the run made incomplete entities), and a line stating Undo's scope:
until one is edited, linked or published. Undo returns the rows to the draft.

**Status chips** use the semantic colours: Ready green, Incomplete vellum, "N to fix" amber,
"new" carbon, Not created seal. A cell that blocks its row has the warning
tint; colour is never the only signal (the chip and the line say it in words).

---

## Part 6 — Passwords

### 6.1 Password strength is shown, never enforced

For huridocs/Internal-Issues#591. Where a password is set (Account › Change
Password, Users › the user form, the set-password page from the welcome and
recovery emails), `PasswordStrength` sits under the field: three segments and
one line. Before anything is typed the line is guidance: "At least N
characters. A short phrase works well." Then "Weak.", "Fair." or "Strong." and
what to do ("Make it longer. A short phrase works well.", "A little longer
reads as strong."); Strong has no second sentence. The line never shows the
password's character count: the minimum appears only in the guidance.

- It blocks nothing: no minimum, no error, Save stays enabled. The 72-byte
  bcrypt truncation is unchanged and not mentioned.
- N is the one policy number, `PASSWORD_POLICY.minLength` in
  `app/src/utils/passwordStrength.ts`. The team has not settled it (the issue
  proposes 15, OWASP ASVS L1 allows 8), so nothing else is a length: every
  boundary and every line of copy derives from it, and changing it changes
  only that line.
- The estimate is length first, counted in Unicode code points: N or more is
  Strong (the guidance says "at least N"), the last third of the way to N
  (two thirds of N, rounded up) is Fair, shorter is Weak. At 8, 12, 15 and 20
  Fair starts at 6, 8, 10 and 14. A fixed Fair floor would collide with a low
  minimum; half of N would call 4 characters Fair at 8. A password on a short
  local list of the most common ones, or one character repeated, is Weak at
  any length and any minimum ("password" is Weak at a minimum of 8).
- The guidance counts correctly ("At least 1 character") and binds the
  word after each full stop, and the last two words, with a no-break space, so
  no wrap strands a word.
- It is not an entropy measure, not a breach check (nothing leaves the
  browser) and not a composition rule: it never asks for a digit, a capital or
  a symbol, and does not reward them.
- Weak and Fair are amber, Strong is green; the word and the number of filled
  segments carry the level, never colour alone. Seal is not used: nothing here
  is an error.
- The line is always mounted at one height, so typing moves nothing. The input
  points at it with `aria-describedby`; a polite live region announces the
  level when it changes, after typing pauses, not each character.
- Every field that sets a password has Show / Hide and takes paste and
  password managers (`autocomplete="new-password"`).
- Log in and the current-password confirmation check an existing password and
  show nothing.

---

## Review checklist

Before merging a component onto the 2026 language:

- [ ] Clickable row uses the stretched-button pattern, not `role="button"`
- [ ] Persistent overlay toggles `inert` while closed
- [ ] Modal/overlay has `useFocusTrap` + Escape + focus restore
- [ ] Every `group-hover:opacity-100` has a `group-focus-within:opacity-100` beside it
- [ ] SVG interactives have `tabIndex` + `role` + `aria-label` + Enter/Space + drawn ring
- [ ] Coloured labels pass contrast in both themes (mix toward `--text-primary`)
- [ ] Self-updating regions have `aria-live` / `role="status"` / `role="log"`
- [ ] Every new animation appears in a `prefers-reduced-motion` block
- [ ] Sticky-state control carries a dot (illegible state) or a count (countable) — never both, never a marker that mounts on activation
- [ ] Tab strips: `count` only for always-present inventory, `dot` only for live user-set state on non-active tabs
- [ ] Nothing mounts on state change inside a scrollable column — signal moved onto an existing control, or space reserved
- [ ] Highlight marks don't change text metrics (padding cancelled by equal negative margin, weight inherited)
- [ ] No page tag, count or jump target the data can't back — absent beats invented
- [ ] Dense rows show WHERE they matched when the row can't; marker reserved by the surface, computed per row, keyboard-reachable, excerpt built lazily
- [ ] Filter, snippet and mark all read one tokenizer
- [ ] No raw px in layout; no hex fallbacks in `var()`; no second selected colour
- [ ] A create control names the template it will use; none is taken from the default flag in silence
- [ ] A bulk create shows its counts (ready, to fix, new values, new related entities, files) before the commit, keeps the rows it could not create, and gets one notification with Undo and its scope
- [ ] Nothing is added to a thesaurus or created as a related entity without the reader choosing it
- [ ] A grid or list past a few dozen editable rows draws only the rows in view, and keeps the focused row drawn
- [ ] Verified in light **and** dark, and in RTL if the component has directional layout
