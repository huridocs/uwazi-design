import { ReactNode, useEffect, useId, useLayoutEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, X } from "lucide-react";
import { CloseAllButton } from "./CloseAllButton";
import { useFocusTrap } from "../../hooks/useFocusTrap";
import { useSheetLayer } from "../../hooks/useSheetLayer";
import { useOverlayLayer } from "../../hooks/useOverlayLayer";
import { SHEET_STACK, sheetZ } from "../../atoms/sheetStack";

interface MobileBottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  /** The sheet's content. A `bare` sheet's content draws its own header, so it
   *  can take the layer's Back and Close as a render prop (`SheetChrome`) and
   *  put them on ITS header row. */
  children: ReactNode | ((chrome: SheetChrome) => ReactNode);
  /** The height it opens at. "low" also gives the sheet that third detent
   *  (40dvh), under half and full: a drag down from half rests there before
   *  it closes. Other sheets have half and full only. */
  defaultSnap?: Snap;
  /** No header row: the content brings its own title and close (an entity
   *  preview). The back button of a stacked layer then rides the handle row. */
  bare?: boolean;
  /** Name for the dialog when `bare` (no visible title to label it). */
  ariaLabel?: string;
  /** A bar under the body, above the safe area (a settings sheet's Done). */
  footer?: ReactNode;
  /** Below full height the sheet is not modal: no scrim, the page above it
   *  takes taps and drags, and Tab is not held in the sheet (a record over the
   *  Network or Sync canvas, which stays the thing being read). At full
   *  height, or under another layer, it is modal as any sheet. */
  nonModalBelowFull?: boolean;
  /** The sheet holds a form: it goes to full height (and so modal) when this
   *  turns true. A sheet that is passive below full does the same when a text
   *  field in it takes the focus: the keyboard's inset is taken out of the
   *  sheet's height, and at 40dvh that left the form no room. */
  raised?: boolean;
  /** What the sheet shows, when the page can swap it while the sheet stays
   *  open (the record over the Network canvas): on close the focus goes back
   *  to what opened this content, not the first (`useFocusTrap`). */
  contentKey?: unknown;
}

type Snap = "low" | "half" | "full";
const SNAP_VH: Record<Snap, number> = { low: 40, half: 60, full: 92 };

/** A stacked layer's controls, for content that draws its own header. */
export interface SheetChrome {
  /** Back to the layer below (layers ≥1), or null on the first layer. */
  back: ReactNode;
  /** What the header's close does: pop this sheet on the first layer, close
   *  the whole stack on the layers above it. */
  close: () => void;
  closeLabel: string;
  /** A layer above the first: the header's close is the labelled "Close all"
   *  (`CloseAllButton`), and a footer's dismiss button should be Back (`pop`). */
  upper: boolean;
  /** Close this layer only (Back, Escape, a drag down). */
  pop: () => void;
  /** The layer beneath, for "Back to …". */
  belowLabel?: string;
}

/** 44px hit area around a 24px icon button, without growing the row it sits
 *  in (the pseudo-element extends the target, not the box). */
const HIT_44 = "relative after:absolute after:-inset-2.5 after:content-['']";

export function MobileBottomSheet({
  open,
  onClose,
  title,
  children,
  defaultSnap = "half",
  bare = false,
  ariaLabel,
  footer,
  nonModalBelowFull = false,
  raised = false,
  contentKey,
}: MobileBottomSheetProps) {
  /* Its place on the phone's sheet stack (atoms/sheetStack). The first layer
     keeps its own height; while something is stacked on it, it rises so its top
     edge peeks above the next one. Every later layer is near full height, its
     top a stagger step below the layer under it. Only the top layer is live. */
  const passiveRef = useRef(false);
  const panelBox = useRef<{ current: HTMLDivElement | null } | null>(null);
  const layer = useSheetLayer(open, {
    onClose,
    label: title ?? ariaLabel,
    passive: () => passiveRef.current,
    contains: (n) => !!n && !!panelBox.current?.current?.contains(n),
  });
  const stacked = layer.stacked && layer.count > 1;
  const live = open && layer.isTop;
  /* On the app's layer stack too (atoms/layerStack): Bert is not a sheet, and
     while it is open above the sheets their Escape is its. */
  const { isTopNow } = useOverlayLayer(open);
  const [snap, setSnap] = useState<Snap>(defaultSnap);
  /* A sheet that opens, or whose default changes while open (the Library's
     view changed under it), takes its default height in the same render, not
     an effect later: a sheet that opens passive must never draw one
     frame of scrim. A touch tap that opens it on pointer-up (the Network
     canvas) is followed by the browser's click at the same point, and that
     click landed on the scrim and closed the sheet again. */
  const [snapFor, setSnapFor] = useState({ open, defaultSnap, raised });
  if (snapFor.open !== open || snapFor.defaultSnap !== defaultSnap || snapFor.raised !== raised) {
    setSnapFor({ open, defaultSnap, raised });
    if (open && (snapFor.open !== open || snapFor.defaultSnap !== defaultSnap)) setSnap(raised ? "full" : defaultSnap);
    else if (open && raised) setSnap("full");
  }
  /* Not modal: the first layer below full height, with nothing stacked on it,
     where the caller asked for it. The scrim is gone, the page behind is
     live, and the dialog drops `aria-modal`. */
  const passive = nonModalBelowFull && live && snap !== "full" && layer.index <= 0;
  passiveRef.current = passive;
  /* A sheet the page opened over it (Filters, a Select in the masthead) does
     not stack on it (`sheetDetachedAtom`): this one keeps its place and its
     look under that sheet's scrim, inert, and draws no scrim of its own. */
  const parked = nonModalBelowFull && open && !live && snap !== "full" && layer.index <= 0 && layer.depth === 0;
  /* The sheet is `role="dialog"` + `aria-modal`, so it traps focus while open
     and gives it back to whatever opened it (the navbar hamburger, a split
     view's sheet trigger). A passive sheet takes and returns the focus the
     same way but does not hold Tab. The same ref drives the drag transform
     below. */
  const sheetRef = useFocusTrap<HTMLDivElement>(open, contentKey, { trap: !passive });
  panelBox.current = sheetRef;
  const dragStartY = useRef<number | null>(null);
  const dragStartHeight = useRef<number>(0);
  const titleId = useId();

  /* A CLOSED sheet stays mounted, pushed below the viewport by translateY, so
     without `inert` Tab walks into controls nobody can see — the FiltersSlideOver
     defect, again. A layout effect, so the attribute is gone before the focus
     trap's effect looks for something to focus. */
  useLayoutEffect(() => {
    sheetRef.current?.toggleAttribute("inert", !live);
  }, [live, sheetRef]);

  /* A sheet opened, or switched to another section while open (its title
     changes), starts at the top of its body; the body is the one element the
     sheet keeps mounted, so it would carry the last section's scroll. Before
     paint, so the old offset never shows. */
  const bodyRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (open && bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [open, title]);

  // Body scroll lock
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  // ESC closes the TOP layer only: one press, one layer.
  useEffect(() => {
    if (!live) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || !isTopNow()) return;
      /* A passive sheet shares the page: Escape is its own only while the
         focus is in it, or on nothing (then nothing else will take the key).
         In the search box or on the canvas the key belongs to that control. */
      if (passive) {
        const at = document.activeElement;
        const nowhere = !at || at === document.body;
        if (!nowhere && !sheetRef.current?.contains(at)) return;
      }
      e.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [live, onClose, isTopNow, passive, sheetRef]);

  // One detent per drag: low ↔ half ↔ full, and down from the lowest closes.
  const hasLow = defaultSnap === "low";
  // Drag handlers for the handle
  const handlePointerDown = (e: React.PointerEvent) => {
    dragStartY.current = e.clientY;
    dragStartHeight.current = SNAP_VH[snap];
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (dragStartY.current === null) return;
    const dy = e.clientY - dragStartY.current;
    if (Math.abs(dy) < 8) return;
    // Translate sheet visually during drag
    if (sheetRef.current) {
      sheetRef.current.style.transition = "none";
      sheetRef.current.style.transform = `translateY(${Math.max(0, dy)}px)`;
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (dragStartY.current === null) return;
    const dy = e.clientY - dragStartY.current;
    dragStartY.current = null;
    if (sheetRef.current) {
      sheetRef.current.style.transition = "";
      sheetRef.current.style.transform = "";
    }
    // Decide what to do based on drag distance. A stacked layer above the
    // first has one height, so a drag down pops it.
    if (dy > 120) {
      if (snap === "full" && layer.index <= 0) setSnap("half");
      else if (snap === "half" && hasLow && layer.index <= 0) setSnap("low");
      else onClose();
    } else if (dy < -60 && snap !== "full" && layer.index <= 0) {
      setSnap(snap === "low" ? "half" : "full");
    }
  };

  const snapVh = SNAP_VH[snap];
  const off = layer.offsetRem;
  // Depth below the top, capped at the staggered layers: scale and dim grow
  // with it so depth reads at a glance.
  const depth = Math.min(layer.depth, SHEET_STACK.visible - 1);
  const height = stacked && layer.index > 0 ? `calc(100dvh - ${off}rem)` : `${snapVh}dvh`;
  const lift = stacked && layer.index === 0 ? `translateY(calc(${off}rem - ${100 - snapVh}dvh))` : "translateY(0)";
  const transform = open
    ? `${lift} scale(${1 - SHEET_STACK.scaleStep * depth})`
    : "translateY(100%)";
  // Back pops ONE layer (as Escape and a drag down do); on the layers above
  // the first, × closes the whole stack. Two controls, two jobs.
  const upper = open && layer.index > 0;
  const back = upper ? (
    <button
      type="button"
      onClick={onClose}
      data-part="back"
      data-gutter-align="box"
      aria-label={layer.belowLabel ? `Back to ${layer.belowLabel}` : "Back"}
      className={`${HIT_44} shrink-0 p-1 rounded-md hover:bg-warm text-ink-muted hover:text-ink transition-colors cursor-pointer`}
    >
      <ArrowLeft size={16} aria-hidden className="rtl:rotate-180" />
    </button>
  ) : null;
  const chrome: SheetChrome = {
    back,
    close: upper ? layer.closeAll : onClose,
    closeLabel: upper ? "Close all" : title ?? ariaLabel ? `Close ${title ?? ariaLabel}` : "Close",
    upper,
    pop: onClose,
    belowLabel: layer.belowLabel,
  };

  /* Portalled to the body. A sheet opened from inside another sheet would
     otherwise be that sheet's DOM descendant: inside its `inert` (so the new top
     layer took no input) and inside its scale transform, which makes
     `position: fixed` resolve against the lower sheet instead of the screen.
     Context still flows through the portal. */
  return createPortal(
    <>
      {/* Backdrop */}
      <div
        data-component="MobileBottomSheet"
        data-part="backdrop"
        className="fixed inset-0 transition-opacity duration-200 motion-reduce:transition-none"
        style={{
          backgroundColor: "color-mix(in srgb, var(--text-primary) 30%, transparent)",
          // One scrim for the stack: the first layer's. The ones above it are
          // clear, but still take the tap that closes their own layer.
          opacity: open && layer.index <= 0 && !passive && !parked ? 1 : 0,
          pointerEvents: open && !passive && !parked ? "auto" : "none",
          zIndex: sheetZ(Math.max(0, layer.z)),
        }}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Sheet */}
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal={passive || parked ? undefined : "true"}
        data-modal={passive || parked ? "false" : "true"}
        onFocusCapture={
          passive
            ? (e) => {
                const t = e.target as HTMLElement;
                const typed =
                  t instanceof HTMLTextAreaElement ||
                  t.isContentEditable ||
                  (t instanceof HTMLInputElement &&
                    !["checkbox", "radio", "button", "submit", "range", "file", "color"].includes(t.type));
                if (typed) setSnap("full");
              }
            : undefined
        }
        aria-labelledby={title && !bare ? titleId : undefined}
        aria-label={bare ? ariaLabel : undefined}
        data-component="MobileBottomSheet"
        data-part="sheet"
        data-snap={snap}
        data-layer={layer.index}
        className="fixed left-0 right-0 bottom-0 flex flex-col bg-paper transition-[transform,height] duration-250 ease-out motion-reduce:transition-none"
        style={{
          height,
          transform,
          transformOrigin: "top center",
          borderTopLeftRadius: 12,
          borderTopRightRadius: 12,
          // Only while open: a closed sheet waits just below the viewport, and
          // its shadow drew a grey band along the bottom edge.
          boxShadow: open ? "0 -8px 24px rgba(0,0,0,0.15)" : "none",
          zIndex: sheetZ(Math.max(0, layer.z)) + 1,
          // Clear of the on-screen keyboard too (`--kb`, useKeyboardInset).
          paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + var(--kb, 0px))",
        }}
      >
        {/* The dim that says "under another layer". Drawn over the content,
            never taking a tap: the layer is inert while it shows. */}
        <div
          aria-hidden
          data-part="dim"
          className="absolute inset-0 pointer-events-none transition-opacity duration-250 motion-reduce:transition-none"
          style={{
            borderTopLeftRadius: 12,
            borderTopRightRadius: 12,
            backgroundColor: "color-mix(in srgb, var(--text-primary) 8%, transparent)",
            opacity: open ? Math.min(layer.depth, 3) / 2 : 0,
            zIndex: 1,
          }}
        />
        {/* Drag handle */}
        <div
          data-part="handle"
          className="relative flex justify-center pt-2 pb-1 cursor-grab active:cursor-grabbing touch-none"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <div
            className="rounded-full w-9 h-1"
            style={{ backgroundColor: "var(--border-soft)" }}
          />
        </div>

        {/* Header */}
        {!bare && (
          <div
            data-part="header"
            className="flex items-center justify-between gap-2 px-4 py-2 shrink-0"
            style={{ borderBottom: "1px solid var(--border-primary)" }}
          >
            {back}
            <h2 id={titleId} data-part="title" className="flex-1 min-w-0 truncate text-sm font-semibold text-ink">{title}</h2>
            {upper ? (
              <CloseAllButton onClick={layer.closeAll} />
            ) : (
              <button
                type="button"
                onClick={chrome.close}
                data-part="close"
                className={`${HIT_44} shrink-0 p-1 rounded-md hover:bg-warm text-ink-muted hover:text-ink transition-colors`}
                aria-label={chrome.closeLabel}
              >
                <X size={16} aria-hidden />
              </button>
            )}
          </div>
        )}

        {/* Content */}
        <div ref={bodyRef} data-part="body" className="flex-1 min-h-0 overflow-auto" style={{ overscrollBehavior: "contain" }}>
          {typeof children === "function" ? children(chrome) : children}
        </div>
        {footer ? (
          <div data-part="footer" className="shrink-0 px-4 py-2.5" style={{ borderTop: "1px solid var(--border-primary)" }}>
            {footer}
          </div>
        ) : null}
      </div>
    </>,
    document.body,
  );
}
