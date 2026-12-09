import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type HTMLAttributes,
  type KeyboardEvent,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, X } from "lucide-react";
import { useFocusTrap } from "../../hooks/useFocusTrap";
import { useSheetLayer } from "../../hooks/useSheetLayer";
import { useOverlayLayer } from "../../hooks/useOverlayLayer";
import { SHEET_STACK, sheetZ } from "../../atoms/sheetStack";
import { COMMIT_FILL } from "./warmButton";
import { CloseAllButton } from "../layout/CloseAllButton";
import { SettingsBarContext } from "../settings/SettingsButton";

/** Width tiers. A modal picks the narrowest that holds its content. `grid` is
 *  for a spreadsheet-like body (batch entry) and nothing else: it takes most of
 *  a desktop window, up to 80rem. `full` is the viewport less the scrim's 1rem
 *  inset, in width and height, for a task that needs panes side by side
 *  (creating an entity beside its document, with the entities made on the
 *  way as layers: `ModalLayers.tsx`). */
export type ModalSize = "sm" | "md" | "lg" | "xl" | "grid" | "full";

const WIDTH: Record<ModalSize, string> = {
  sm: "md:max-w-[28rem]",
  md: "md:max-w-[32rem]",
  lg: "md:max-w-[40rem]",
  xl: "md:max-w-[48rem]",
  grid: "md:max-w-[48rem] lg:max-w-[min(80rem,calc(100vw-4rem))]",
  full: "md:max-w-none",
};

/** The element a `scope="pane"` modal covers, when it is called from deeper
 *  than the pane it belongs to.
 *
 *  A pane modal is `absolute inset-0`: it covers its nearest positioned
 *  ancestor. Copy From is called from the metadata edit body, which sits
 *  BELOW the pane's header and tab strip, so the scrim stopped at the tabs
 *  and left the entity's title, its close X and the tab strip live above it.
 *  A pane that must be covered top to bottom names its root here and the
 *  modal portals into it (the `FiltersHostProvider` idiom). No provider: the
 *  nearest positioned ancestor, as before. */
const ModalHostContext = createContext<HTMLElement | null>(null);

export function ModalHostProvider({ host, children }: { host: HTMLElement | null; children: ReactNode }) {
  return <ModalHostContext.Provider value={host}>{children}</ModalHostContext.Provider>;
}

/** The app's one modal: scrim, panel, header, body, footer.
 *
 *  - Scrim: `bg-overlay` (the token, both themes). A click on it closes,
 *    unless `dismissOnScrim` is false.
 *  - Panel: `bg-paper`, `rounded-lg`, a `border` hairline and `shadow-xl`.
 *    The hairline is what separates the panel from the scrim in dark mode.
 *    Below `md` an `sm` modal stays a centred card; every wider tier fills
 *    the screen, since a form at 28rem+ has no room to float on a phone.
 *  - The panel is a gutter host on the MAIN tier (16px). Header, body and
 *    footer are `bleed` lanes: their rules reach the panel edge, their content
 *    sits on the gutter. A row inside the body that must reach the edge (a
 *    toolbar strip, a hoverable list row) takes `bleed` itself and carries no
 *    `px-*` of its own.
 *  - Header: 3rem in every modal. Title `text-sm font-semibold`; a subtitle
 *    runs INLINE after it (`text-meta`, truncating), never on a second line,
 *    so no header is taller than another. A leading slot (an icon) and an
 *    actions slot before the close X.
 *  - Footer: a 3rem bar on the bar ladder (`warmButton.ts`) — one commit
 *    (ink, or seal for a destructive confirm, or the success fill on a Save),
 *    everything else `BAR_GHOST`. No borders on its buttons.
 *  - A11y: `role="dialog"`, `aria-modal`, `aria-labelledby` the title, focus
 *    trapped in the panel and restored to the trigger on close, Escape closes.
 *    Escape stops at the modal, so the drawer or overlay under it stays open.
 *    A control inside that handles Escape itself (an open list) calls
 *    `preventDefault()` and the modal leaves it alone.
 *
 *  `scope="viewport"` portals to `document.body` (or renders in place with
 *  `portal={false}` when a host above it must still see clicks inside it as
 *  its own); `scope="pane"` fills the nearest positioned ancestor instead. */
export function Modal({
  onClose,
  onEscape,
  title,
  titleId: titleIdProp,
  subtitle,
  leading,
  headerActions,
  hideTitle = false,
  header,
  footer,
  children,
  size = "md",
  height,
  maxHeight,
  scope = "viewport",
  portal = true,
  dismissOnScrim = true,
  closeLabel = "Close",
  describedBy,
  component,
  bodyClassName = "py-4",
  flush = false,
  panelProps,
  scrimProps,
  panelRef: panelRefProp,
  titleRef,
  z = "z-50",
}: {
  onClose: () => void;
  /** Escape, when it is not Close: a modal with layers closes its top layer
   *  on Escape and the whole dialog on ×. Default: `onClose`. */
  onEscape?: () => void;
  title: ReactNode;
  /** When the title id is referenced elsewhere (a fieldset's `aria-labelledby`). */
  titleId?: string;
  subtitle?: ReactNode;
  leading?: ReactNode;
  headerActions?: ReactNode;
  /** Keep the title for `aria-labelledby` but show `header` in its place. */
  hideTitle?: boolean;
  /** Replaces the title block (the title stays, visually hidden, when `hideTitle`). */
  header?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  size?: ModalSize;
  /** A fixed panel height, as a literal class (e.g. `md:h-[min(34rem,100%)]`),
   *  for a modal whose body filters a list or swaps steps: the panel must not
   *  resize as rows come and go. Default `md:h-auto`. */
  height?: string;
  /** The panel's height cap, as a literal class. Default `md:max-h-[min(90vh,100%)]`. */
  maxHeight?: string;
  scope?: "viewport" | "pane";
  portal?: boolean;
  dismissOnScrim?: boolean;
  closeLabel?: string;
  describedBy?: string;
  /** `data-component` on the scrim, for tests and the catalog. */
  component?: string;
  bodyClassName?: string;
  /** The body is not a padded lane: its children lay out their own strips
   *  (each a `bleed` row). The body still scrolls as one when `flush` is off. */
  flush?: boolean;
  panelProps?: Record<string, string | undefined>;
  /** Extra attributes and handlers on the scrim (a drop target, a `data-mode`). */
  scrimProps?: HTMLAttributes<HTMLDivElement> & Record<`data-${string}`, string | undefined>;
  /** The panel element, for a modal that places its own first focus. */
  panelRef?: MutableRefObject<HTMLDivElement | null>;
  /** The title, for a modal that moves focus to it (a step change). The
   *  title is then focusable programmatically (`tabIndex={-1}`), and paints
   *  no ring: it is where a screen reader starts reading, not a control, and
   *  Chrome matches `:focus-visible` on a scripted focus after a keypress, so
   *  the ring showed on every open from the keyboard. */
  titleRef?: MutableRefObject<HTMLHeadingElement | null>;
  z?: string;
}) {
  const autoId = useId();
  const titleId = titleIdProp ?? `modal-${autoId}`;
  const paneHost = useContext(ModalHostContext);
  /* On a phone a dialog is a layer on the sheet stack (atoms/sheetStack). As
     the first layer it keeps its own shape; opened from inside a sheet it is a
     sheet itself, near full height, staggered on the ones below — whatever its
     size — and viewport-scoped, since a pane is only a slice of the screen. */
  const layer = useSheetLayer(true, { onClose, label: typeof title === "string" ? title : undefined });
  const sheet = layer.stacked && layer.index >= 1;
  /* The layer registers in a layout effect, so the first render is not yet a
     sheet; when it becomes one the panel moves to a portal on <body> and
     remounts, and the control the trap had focused goes with it. `sheet` as
     the trap's content key places the first focus again in the new panel. */
  const panelRef = useFocusTrap<HTMLDivElement>(true, sheet);
  // On the app's layer stack too, so an overlay under the dialog ignores
  // presses and Escape while it is open (see atoms/layerStack).
  const overlay = useOverlayLayer(true);
  const escape = onEscape ?? onClose;
  const onCloseRef = useRef(escape);
  onCloseRef.current = escape;
  const layerTopRef = useRef(layer.isTop);
  layerTopRef.current = layer.isTop;
  /* Escape is the panel's (below), so a control inside can claim it first.
     A key that arrives with the focus on <body> (dropped there by a press
     outside every control) never reaches the panel: the top dialog takes it
     from the document instead. */
  useEffect(() => {
    const onDocKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.target !== document.body) return;
      if (!overlay.isTopNow() || !layerTopRef.current) return;
      e.stopPropagation();
      e.preventDefault();
      onCloseRef.current();
    };
    document.addEventListener("keydown", onDocKey, true);
    return () => document.removeEventListener("keydown", onDocKey, true);
  }, [overlay.isTopNow]);
  const fullOnPhone = size !== "sm" && !sheet;
  const depth = Math.min(layer.depth, SHEET_STACK.visible - 1);
  useLayoutEffect(() => {
    panelRef.current?.toggleAttribute("inert", !layer.isTop);
  }, [layer.isTop, panelRef]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    // A dialog under another one leaves Escape to the top layer. So does
    // one with an overlay open inside it (an entity preview's slide-over is
    // in this panel's DOM and listens on the document, after this handler).
    if (!layer.isTop || !overlay.isTopNow()) return;
    e.stopPropagation();
    // Claimed, so a sheet listening on the document doesn't close too.
    e.preventDefault();
    escape();
  };

  // A dialog opened from inside a settings footer is not part of that bar:
  // its body buttons take their page look, and its own footer sets the bar
  // context again where it needs it.
  const node = (
    <SettingsBarContext.Provider value={false}>
      <div
        data-component={component}
        {...scrimProps}
        className={
          sheet
            ? "fixed inset-0"
            : `${scope === "pane" ? "absolute" : "fixed"} inset-0 ${z} flex bg-overlay ${
                // Full-screen on a phone: its footer rises above the keyboard (`--kb`).
                fullOnPhone
                  ? // `full` keeps the 1rem inset on all four sides: its panel is
                    // as tall as the scrim's box, so a bottom padding of 0 would
                    // put its footer on the viewport's edge.
                    `pb-[var(--kb,0px)] ${size === "full" ? "md:pb-4" : "md:pb-0"} md:items-center md:justify-center md:p-4`
                  : // A small dialog (a confirm) is a bottom sheet on a phone.
                    "items-end justify-center pb-[var(--kb,0px)] md:pb-0 md:items-center md:p-4"
              }`
        }
        // A stacked sheet's scrim is clear (the first layer's dims the page) but
        // still takes the tap that closes it.
        style={layer.stacked ? { zIndex: sheetZ(layer.index) } : undefined}
        onMouseDown={(e) => {
          if (!dismissOnScrim || e.target !== e.currentTarget) return;
          // The press's default action would move focus to <body> after
          // onClose has given it back to the trigger.
          e.preventDefault();
          onClose();
        }}
      >
        <div
          ref={(el) => {
            panelRef.current = el;
            if (panelRefProp) panelRefProp.current = el;
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={describedBy}
          data-part="panel"
          data-gutter-host
          // Focusable, so a press on its text or padding moves focus to the
          // panel instead of dropping it to <body>, where Escape (handled here)
          // never arrives. Not a tab stop, and no ring: it is not a control.
          tabIndex={-1}
          onKeyDown={onKeyDown}
          {...panelProps}
          className={
            sheet
              ? "gutter-host-main absolute inset-x-0 bottom-0 flex flex-col outline-none bg-paper overflow-hidden animate-fade-in-up transition-transform duration-250 motion-reduce:transition-none motion-reduce:animate-none"
              : `gutter-host-main w-full ${WIDTH[size]} flex flex-col outline-none bg-paper shadow-xl overflow-hidden animate-fade-in-up ${
                  fullOnPhone
                    ? "h-full md:rounded-lg md:border md:border-border"
                    : "max-h-full rounded-t-xl border-t border-border pb-[env(safe-area-inset-bottom,0px)] md:pb-0 md:rounded-lg md:border"
                } ${height ?? (size === "full" ? "md:h-full" : "md:h-auto")} ${
                  maxHeight ?? (size === "full" ? "md:max-h-full" : "md:max-h-[min(90vh,100%)]")
                }`
          }
          style={
            sheet
              ? {
                  height: `calc(100dvh - ${layer.offsetRem}rem)`,
                  borderTopLeftRadius: 12,
                  borderTopRightRadius: 12,
                  boxShadow: "0 -8px 24px rgba(0,0,0,0.15)",
                  paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + var(--kb, 0px))",
                  transform: `scale(${1 - SHEET_STACK.scaleStep * depth})`,
                  transformOrigin: "top center",
                }
              : layer.stacked && depth > 0
                ? { transform: `scale(${1 - SHEET_STACK.scaleStep * depth})`, transformOrigin: "top center" }
                : undefined
          }
        >
          {/* A div, not <header>: a dialog stacked on a sheet would otherwise
              add a second banner landmark. */}
          <div
            data-part="header"
            className="bleed shrink-0 flex items-center gap-2 h-12 border-b border-border"
          >
            {sheet && (
              <button
                type="button"
                data-part="back"
                data-gutter-align="box"
                onClick={onClose}
                aria-label={layer.belowLabel ? `Back to ${layer.belowLabel}` : "Back"}
                className="relative after:absolute after:-inset-2.5 after:content-[''] shrink-0 p-1 rounded-md text-ink-muted hover:bg-warm hover:text-ink transition-colors cursor-pointer"
              >
                <ArrowLeft size={16} aria-hidden className="rtl:rotate-180" />
              </button>
            )}
            {leading}
            <div className="min-w-0 flex-1 flex items-baseline gap-2">
              <h2
                id={titleId}
                ref={titleRef}
                tabIndex={titleRef ? -1 : undefined}
                data-part="title"
                className={
                  hideTitle
                    ? "sr-only"
                    : "shrink-0 max-w-full text-sm font-semibold text-ink truncate focus:outline-none"
                }
              >
                {title}
              </h2>
              {header}
              {subtitle && (
                <p data-part="subtitle" className="min-w-0 text-meta text-ink-tertiary truncate">
                  {subtitle}
                </p>
              )}
            </div>
            {headerActions}
            {/* A stacked sheet closes the whole stack with a LABELLED control;
                Back (above) pops one. Elsewhere the × closes this dialog. */}
            {sheet ? (
              <CloseAllButton onClick={layer.closeAll} />
            ) : (
              <button
                type="button"
                data-part="close"
                data-gutter-align="box"
                onClick={onClose}
                aria-label={closeLabel}
                // On phones the × takes Back's 44px target.
                className="relative max-md:after:absolute max-md:after:-inset-2.5 max-md:after:content-[''] shrink-0 p-1 rounded-md text-ink-muted hover:bg-warm hover:text-ink transition-colors cursor-pointer"
              >
                <X size={16} aria-hidden />
              </button>
            )}
          </div>
          {flush ? (
            <div data-part="body" className="bleed flex-1 min-h-0 flex flex-col">
              {children}
            </div>
          ) : (
            <div data-part="body" className={`bleed flex-1 min-h-0 overflow-auto ${bodyClassName}`}>
              {children}
            </div>
          )}
          {footer && (
            <footer
              data-part="footer"
              className="bleed shrink-0 flex items-center justify-end gap-2 h-12 border-t border-border"
            >
              <SettingsBarContext.Provider value={true}>{footer}</SettingsBarContext.Provider>
            </footer>
          )}
        </div>
      </div>
    </SettingsBarContext.Provider>
  );

  if (sheet) return createPortal(node, document.body);
  if (scope === "pane") return paneHost ? createPortal(node, paneHost) : node;
  return portal ? createPortal(node, document.body) : node;
}

/** Footer buttons: the modal's commit and its ghosts. Same metrics as the
 *  action bars' buttons. */
// 44px tall on a phone: a touch target.
export const MODAL_BUTTON = "px-3 py-1.5 max-md:min-h-11 max-md:px-4 text-xs font-medium rounded-md transition-colors";
export const MODAL_COMMIT = `${MODAL_BUTTON} ${COMMIT_FILL} cursor-pointer`;
export const MODAL_COMMIT_DISABLED = `${MODAL_BUTTON} bg-action/40 text-on-action cursor-not-allowed`;
export const MODAL_DANGER = `${MODAL_BUTTON} bg-seal-fill text-white hover:bg-seal-fill/90 cursor-pointer`;
