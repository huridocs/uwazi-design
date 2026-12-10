import { useAtomValue, useSetAtom, useStore } from "jotai";
import { useCallback, useId, useLayoutEffect, useRef } from "react";
import { breakpointAtom } from "../atoms/viewport";
import { SHEET_STACK, sheetDetachedAtom, sheetStackAtom } from "../atoms/sheetStack";

export interface SheetLayer {
  /** Position in its own stack, 0 = its first sheet. -1 while not registered.
   *  A detached layer (`sheetDetachedAtom`) starts a stack, so it is 0. */
  index: number;
  /** Layers in its own stack, this one included. */
  count: number;
  /** Layers of its own stack above this one (0 = that stack's top). */
  depth: number;
  /** Nothing at all is open above it: the one live layer. */
  isTop: boolean;
  /** Position among every open layer, for z-order. */
  z: number;
  /** True when this layer is on a phone and registered. */
  stacked: boolean;
  /** The top edge of this layer while more than one is open, in rem. */
  offsetRem: number;
  /** The name of the layer under this one ("Back to …"), when it gave one. */
  belowLabel?: string;
  /** Close EVERY layer on the stack, top first (a stacked layer's ×). */
  closeAll: () => void;
}

/** What each open layer can be closed with and called, by stack id. Module
 *  state rather than an atom: the handlers are closures, and nothing renders
 *  from them. Read only when a layer's Back or Close all is pressed. */
const layerRegistry = new Map<
  string,
  { close: () => void; label?: string; passive: () => boolean; contains: (n: Node | null) => boolean }
>();

/** Where the last press or key landed, to tell a sheet opened from inside a passive
 *  sheet (it stacks on it) from one the page opened (it does not). */
let lastPress: Node | null = null;
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", (e) => (lastPress = e.target as Node | null), true);
  document.addEventListener("keydown", (e) => (lastPress = e.target as Node | null), true);
}

/** Register a layer on the phone stack while `open`. Returns where it sits.
 *  Push on open, pop on close or unmount, in a layout effect so the stack is
 *  right before any focus or inert effect reads it. */
export function useSheetLayer(
  open: boolean,
  /** How this layer closes, and what to call it from the layer above. */
  opts: {
    onClose?: () => void;
    label?: string;
    /** This layer is not modal right now: the page around it is live. */
    passive?: () => boolean;
    /** Whether a node is inside this layer's panel. */
    contains?: (n: Node | null) => boolean;
  } = {},
): SheetLayer {
  const id = useId();
  // Latest handler and label, without re-registering on every render.
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const mobile = useAtomValue(breakpointAtom) === "mobile";
  const stack = useAtomValue(sheetStackAtom);
  const setStack = useSetAtom(sheetStackAtom);
  const detached = useAtomValue(sheetDetachedAtom);
  const setDetached = useSetAtom(sheetDetachedAtom);
  const store = useStore();
  const active = open && mobile;

  useLayoutEffect(() => {
    if (!active) return;
    /* The layer under this one is passive, and what opened this one is not
       inside it (the press, or the focus for a keyboard): the page opened it.
       It starts its own stack; the passive sheet is not its parent. A Select,
       a dialog or a connected record opened from inside the passive sheet
       stacks on it as before. */
    const below = store.get(sheetStackAtom).filter((x) => x !== id).pop();
    const under = below ? layerRegistry.get(below) : undefined;
    if (under?.passive()) {
      const focus = document.activeElement;
      const from = lastPress?.isConnected ? lastPress : focus;
      if (!under.contains(from)) setDetached((d) => (d.includes(id) ? d : [...d, id]));
    }
    setStack((s) => (s.includes(id) ? s : [...s, id]));
    layerRegistry.set(id, {
      close: () => optsRef.current.onClose?.(),
      get label() {
        return optsRef.current.label;
      },
      passive: () => optsRef.current.passive?.() ?? false,
      contains: (n) => optsRef.current.contains?.(n) ?? false,
    });
    return () => {
      layerRegistry.delete(id);
      setStack((s) => s.filter((x) => x !== id));
      setDetached((d) => d.filter((x) => x !== id));
    };
  }, [active, id, setStack, setDetached, store]);

  const z = active ? stack.indexOf(id) : -1;
  // This layer's own stack: from the last detached layer at or under it, up to
  // the next detached layer above it.
  let start = 0;
  for (let i = z; i > 0; i--) {
    if (detached.includes(stack[i])) {
      start = i;
      break;
    }
  }
  let end = stack.length;
  for (let i = Math.max(z, 0) + 1; i < stack.length; i++) {
    if (detached.includes(stack[i])) {
      end = i;
      break;
    }
  }

  // Top first, so each layer's own close runs while it is still the top (an
  // overlay's close pops whichever entity is on top of ITS stack). Only this
  // layer's own stack and whatever is above it: never the passive sheet under
  // a detached one.
  const closeAll = useCallback(() => {
    for (const layerId of stack.slice(start).reverse()) layerRegistry.get(layerId)?.close();
  }, [stack, start]);

  const index = z < 0 ? -1 : z - start;
  const count = z < 0 ? stack.length : end - start;
  const depth = index < 0 ? 0 : count - 1 - index;
  // Only the top `visible` layers are staggered; the rest sit at the base.
  const shown = Math.max(0, index - Math.max(0, count - SHEET_STACK.visible));
  return {
    index,
    count,
    depth,
    isTop: z < 0 || z === stack.length - 1,
    z,
    stacked: index >= 0,
    offsetRem: SHEET_STACK.base + SHEET_STACK.step * shown,
    belowLabel: index > 0 ? layerRegistry.get(stack[z - 1])?.label : undefined,
    closeAll,
  };
}

