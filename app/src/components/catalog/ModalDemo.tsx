import { useState } from "react";
import { Modal, MODAL_BUTTON, MODAL_COMMIT } from "../shared/Modal";
import { BAR_GHOST } from "../shared/warmButton";
import { MODAL_INPUT, ModalField, ModalList, ModalListRow, ModalSearchRow, ModalStatus, ModalTypeDot } from "../shared/ModalParts";
import { LayerBack, LayerBreadcrumb, LayerRail } from "../shared/ModalLayers";

const DEMO_TYPES = [
  { name: "Person", color: "#8B5CF6" },
  { name: "Court Case", color: "#2563EB" },
  { name: "Country", color: "#059669" },
  { name: "Judgment", color: "#D97706" },
];

/** Opens a picker built from the shared body parts (`ModalParts.tsx`). */
export function ModalPartsDemo() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const shown = DEMO_TYPES.filter((t) => t.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)} className={`${MODAL_BUTTON} ${BAR_GHOST} cursor-pointer`}>
        Open picker
      </button>
      {open && (
        <Modal
          size="md"
          height="md:h-[min(34rem,100%)]"
          onClose={() => setOpen(false)}
          title="Create entity"
          subtitle="choose a template"
          flush
        >
          <ModalSearchRow value={q} onChange={setQ} placeholder="Search templates" ariaLabel="Search templates" autoFocus />
          <ModalList>
            {shown.length === 0 && <ModalStatus as="li">No template matches that name.</ModalStatus>}
            {shown.map((t, i) => (
              <ModalListRow
                key={t.name}
                onClick={() => setOpen(false)}
                leading={<ModalTypeDot color={t.color} />}
                title={t.name}
                meta={i === 0 ? "Default" : undefined}
              />
            ))}
          </ModalList>
        </Modal>
      )}
    </div>
  );
}

/** Opens the shared `Modal` at each width tier. */
export function ModalDemo() {
  const [size, setSize] = useState<"sm" | "md" | "lg" | "xl" | null>(null);
  return (
    <div className="flex items-center gap-2">
      {(["sm", "md", "lg", "xl"] as const).map((s) => (
        <button key={s} type="button" onClick={() => setSize(s)} className={`${MODAL_BUTTON} ${BAR_GHOST} cursor-pointer`}>
          Open {s}
        </button>
      ))}
      {size && (
        <Modal
          size={size}
          onClose={() => setSize(null)}
          title={`Modal · ${size}`}
          subtitle="inline subtitle"
          footer={
            <>
              <button type="button" onClick={() => setSize(null)} className={`${MODAL_BUTTON} ${BAR_GHOST} cursor-pointer`}>
                Cancel
              </button>
              <button type="button" onClick={() => setSize(null)} className={MODAL_COMMIT}>
                Save
              </button>
            </>
          }
        >
          <p className="text-sm text-ink-secondary">Body on the main gutter.</p>
        </Modal>
      )}
    </div>
  );
}

/** A `full` modal with layers (`ModalLayers.tsx`): the open layer's form at
 *  the 40rem measure, and under it, when `layers` is 2 or more, the layer it
 *  was opened from as a rail. Escape closes the top layer; × the dialog. */
export function LayeredModalExample({ layers: initial = 1, onClose }: { layers?: number; onClose: () => void }) {
  const [layers, setLayers] = useState(initial);
  const names = ["New Court Case", "New Person", "New Organization", "New Country"];
  const pop = () => (layers > 1 ? setLayers(layers - 1) : onClose());
  const crumbs = names.slice(0, layers).map((label, i) => ({ label, ...(i === layers - 2 ? { onClick: pop } : {}) }));
  const id = `layer-${layers}`;
  return (
    <Modal
      size="full"
      flush
      dismissOnScrim={false}
      onClose={onClose}
      onEscape={pop}
      closeLabel={layers > 1 ? "Close every layer" : "Close"}
      title={names[layers - 1]}
      hideTitle
      leading={layers > 1 ? <span className="md:hidden"><LayerBack to={names[layers - 2]} onClick={pop} /></span> : undefined}
      header={<LayerBreadcrumb crumbs={crumbs} label="Entities being created" />}
      footer={
        <>
          <button type="button" onClick={pop} className={`${MODAL_BUTTON} ${BAR_GHOST} cursor-pointer`}>
            Cancel
          </button>
          <button type="button" onClick={pop} className={MODAL_COMMIT}>
            Save
          </button>
        </>
      }
    >
      <div className="bleed-flush flex-1 min-h-0 flex">
        {layers > 1 && (
          <LayerRail
            label="Opened from"
            mark={<ModalTypeDot color={DEMO_TYPES[(layers - 2) % DEMO_TYPES.length].color} />}
            kicker={names[layers - 2]}
            title="Velásquez Rodríguez v. Honduras"
            progress="3 of 5 required filled"
            waiting="People involved"
            note={"Save adds this entity to People involved and returns there."}
            above={layers - 2}
            onBack={pop}
          />
        )}
        <div data-gutter-host className="gutter-host-main flex-1 min-w-0 overflow-auto py-4">
          <div data-measure className="mx-auto w-full max-w-[40rem] space-y-3">
            <ModalField label="Title*" htmlFor={`${id}-title`}>
              <input id={`${id}-title`} className={MODAL_INPUT} defaultValue={layers > 1 ? "Zoraida Quispe" : ""} />
            </ModalField>
            <ModalField label="Description" htmlFor={`${id}-description`} hint="The form keeps the 40rem measure in a pane of any width.">
              <input id={`${id}-description`} className={MODAL_INPUT} />
            </ModalField>
            {layers < names.length && (
              <button type="button" onClick={() => setLayers(layers + 1)} className={`${MODAL_BUTTON} ${BAR_GHOST} cursor-pointer`}>
                Open a layer: {names[layers]}
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** Opens the `full` modal with one layer or with a second one stacked. */
export function ModalLayersDemo() {
  const [layers, setLayers] = useState<number | null>(null);
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={() => setLayers(1)} className={`${MODAL_BUTTON} ${BAR_GHOST} cursor-pointer`}>
        Open full
      </button>
      <button type="button" onClick={() => setLayers(2)} className={`${MODAL_BUTTON} ${BAR_GHOST} cursor-pointer`}>
        Open stacked
      </button>
      {layers && <LayeredModalExample layers={layers} onClose={() => setLayers(null)} />}
    </div>
  );
}
