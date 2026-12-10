import { useEffect, useId, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import type { Entity } from "../../data/entities";
import type { Corpus } from "../../data/entityChanges";
import type { Language } from "../../atoms/language";
import { templateMirror } from "../../data/templates/mirror";
import { EntityPill } from "../shared/EntityPill";
import { BAR_GHOST, COMMIT_FILL } from "../shared/warmButton";
import { entityCardLine } from "../../utils/entityFields";
import { formatDate } from "../../utils/dateFormat";
import {
  asNewLabel,
  closeMessage,
  homonymNotes,
  resolveTitle,
  twinLabel,
  twinsMessage,
  useLabel,
  type TitleKey,
} from "../../utils/titleMatch";

/** A template's entity with its title keyed (`titleKey`). */
export type KeyedTarget = { id: string; title: string; entity: Entity } & TitleKey;

/** One name of the list as the reader settled it. */
type Choice = { kind: "use"; id: string } | { kind: "new" };

/** What one name will do on commit. */
type RowState =
  | { kind: "existing"; entity: Entity; chosen: boolean }
  | { kind: "already"; entity: Entity }
  | { kind: "repeat"; of: string }
  | { kind: "new"; chosen: boolean; near?: KeyedTarget }
  | { kind: "twins"; twins: KeyedTarget[] }
  | { kind: "close"; close: KeyedTarget[]; count: number };

/**
 * The relationship picker's "Add several" review: each name of a typed or
 * pasted list, resolved as Batch entry's relationship cells resolve a title
 * (`resolveTitle`, the same wording), before anything is created. An
 * existing entity shows its pill and card line; a new one says what its
 * template still requires; a name that several titles match waits for the
 * reader's choice. One commit, "Add 5 (2 new)", hands back the field's items
 * in list order. Escape returns to the picker.
 */
export function NameReviewList({
  names,
  targets,
  connectedIds,
  typeId,
  typeName,
  fieldTitle,
  corpus,
  language,
  onBack,
  onCommit,
}: {
  names: string[];
  targets: readonly KeyedTarget[];
  connectedIds: readonly string[];
  typeId: string;
  /** The template's name ("Person"). */
  typeName: string;
  /** The field's title ("People involved"). */
  fieldTitle: string;
  corpus: Corpus;
  language: Language;
  onBack: () => void;
  onCommit: (items: ({ id: string } | { create: string })[]) => void;
}) {
  const [rows, setRows] = useState(() => names.map((text) => ({ text, choice: undefined as Choice | undefined })));
  const rootRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const baseId = useId();
  // The whole review in view (its commit is at the end; on a phone it opened
  // under the fold), and the heading takes the focus, so it is read out.
  useEffect(() => {
    rootRef.current?.scrollIntoView({ block: "nearest" });
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  // What a title-only entity of the template still lacks: it is created
  // Incomplete (derived, `missingRequired`), and the row says so first.
  const lacking = useMemo(() => {
    const t = templateMirror(corpus, typeId);
    return (t?.properties ?? []).filter((p) => p.required).map((p) => p.label);
  }, [corpus, typeId]);

  const states = useMemo(() => {
    const connected = new Set(connectedIds);
    const used = new Map<string, string>();
    const byId = new Map(targets.map((t) => [t.id, t]));
    return rows.map(({ text, choice }): RowState => {
      const settle = (entity: Entity, chosen: boolean): RowState => {
        if (connected.has(entity.id)) return { kind: "already", entity };
        const first = used.get(entity.id);
        if (first !== undefined) return { kind: "repeat", of: first };
        used.set(entity.id, text);
        return { kind: "existing", entity, chosen };
      };
      if (choice?.kind === "use") {
        const t = byId.get(choice.id);
        if (t) return settle(t.entity, true);
      }
      if (choice?.kind === "new") return { kind: "new", chosen: true };
      const r = resolveTitle(text, targets);
      if (r.kind === "existing") return settle(r.target.entity, false);
      if (r.kind === "twins") return { kind: "twins", twins: r.twins };
      if (r.kind === "close") return { kind: "close", close: r.close.slice(0, 3), count: r.close.length };
      return { kind: "new", chosen: false, near: r.near ? targets.find((t) => t.title === r.near) : undefined };
    });
  }, [rows, targets, connectedIds]);

  const toAdd = states.filter((s) => s.kind === "existing" || s.kind === "new").length;
  const fresh = states.filter((s) => s.kind === "new").length;
  const toFix = states.filter((s) => s.kind === "twins" || s.kind === "close").length;
  const ready = toFix === 0 && toAdd > 0;

  const choose = (i: number, choice: Choice | undefined) => setRows((prev) => prev.map((r, j) => (j === i ? { ...r, choice } : r)));
  const remove = (i: number) => {
    // The list is the reader's: removing the last name goes back.
    if (rows.length === 1) return onBack();
    setRows((prev) => prev.filter((_, j) => j !== i));
  };
  const commit = () => {
    if (!ready) return;
    onCommit(
      states.flatMap((s, i): ({ id: string } | { create: string })[] =>
        s.kind === "existing" ? [{ id: s.entity.id }] : s.kind === "new" ? [{ create: rows[i].text }] : [],
      ),
    );
  };

  const summary = [
    states.filter((s) => s.kind === "existing").length && `${states.filter((s) => s.kind === "existing").length} existing`,
    fresh && `${fresh} new`,
    toFix && `${toFix} to choose`,
    states.filter((s) => s.kind === "already").length && `${states.filter((s) => s.kind === "already").length} already in ${fieldTitle}`,
  ]
    .filter(Boolean)
    .join(", ");

  const action = "inline-flex items-center min-h-7 px-2 py-0.5 text-xs font-medium text-start rounded-md bg-warm text-ink-secondary hover:bg-parchment hover:text-ink transition-colors";

  return (
    <div
      ref={rootRef}
      data-component="NameReviewList"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        // Back to the picker, not out of the dialog that holds the form.
        e.preventDefault();
        e.stopPropagation();
        onBack();
      }}
    >
      <h4
        ref={headingRef}
        tabIndex={-1}
        data-part="heading"
        className="px-3 py-2 text-xs font-medium text-ink border-b border-border/40 focus:outline-none"
      >
        Add {rows.length} names to {fieldTitle}
      </h4>
      <ul data-part="names" aria-label={`Names to add to ${fieldTitle}`} className="max-h-[17.5rem] overflow-auto">
        {rows.map((row, i) => {
          const s = states[i];
          const nameId = `${baseId}-${i}`;
          const notes =
            s.kind === "twins"
              ? homonymNotes(s.twins.map((t) => ({ id: t.id, detail: entityCardLine(t.entity, language) || undefined, createdAt: t.entity.createdAt ? formatDate(t.entity.createdAt) : undefined })))
              : null;
          return (
            <li key={`${row.text}-${i}`} data-part="name" data-state={s.kind} className="flex items-start gap-2 px-3 py-2 border-t border-border/40 first:border-t-0">
              <div className="min-w-0 flex-1 space-y-1">
                <p id={nameId} className="text-xs font-medium text-ink break-words">
                  {row.text}
                </p>
                {(s.kind === "existing" || s.kind === "already") && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <EntityPill typeId={s.entity.typeId} label={s.entity.title} />
                    <span className="min-w-0 text-xs text-ink-tertiary">
                      {s.kind === "already" ? `Already in ${fieldTitle}.` : entityCardLine(s.entity, language)}
                    </span>
                  </div>
                )}
                {s.kind === "repeat" && <p className="text-xs text-ink-tertiary">The same {typeName} as “{s.of}”: added once.</p>}
                {s.kind === "new" && (
                  <p className="text-xs text-ink-tertiary">
                    New {typeName}
                    {lacking.length > 0 && `, created incomplete: ${lacking.join(", ")} ${lacking.length === 1 ? "is" : "are"} required.`}
                  </p>
                )}
                {(s.kind === "twins" || s.kind === "close") && (
                  <p className="text-xs text-ink-secondary">
                    {s.kind === "twins" ? twinsMessage(s.twins.length, typeName, row.text) : closeMessage(s.count, typeName, row.text)}
                  </p>
                )}
                <div className="flex flex-wrap gap-1">
                  {s.kind === "twins" &&
                    s.twins.map((t) => (
                      <button key={t.id} type="button" data-part="pick" aria-describedby={nameId} onClick={() => choose(i, { kind: "use", id: t.id })} className={action}>
                        {twinLabel(typeName, notes!.get(t.id))}
                      </button>
                    ))}
                  {s.kind === "close" && (
                    <>
                      {s.close.map((t) => (
                        <button key={t.id} type="button" data-part="pick" aria-describedby={nameId} onClick={() => choose(i, { kind: "use", id: t.id })} className={action}>
                          {useLabel(t.title)}
                        </button>
                      ))}
                      <button type="button" data-part="as-new" aria-describedby={nameId} onClick={() => choose(i, { kind: "new" })} className={action}>
                        {asNewLabel(row.text, typeName)}
                      </button>
                    </>
                  )}
                  {s.kind === "new" && !s.chosen && s.near && (
                    <button type="button" data-part="pick" aria-describedby={nameId} onClick={() => choose(i, { kind: "use", id: s.near!.id })} className={action}>
                      {useLabel(s.near.title)}
                    </button>
                  )}
                  {((s.kind === "existing" && s.chosen) || (s.kind === "new" && s.chosen)) && (
                    <button type="button" data-part="change" aria-describedby={nameId} onClick={() => choose(i, undefined)} className={`${action} bg-transparent`}>
                      Change
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                data-part="remove"
                aria-label={`Remove “${row.text}” from the list`}
                onClick={() => remove(i)}
                className="flex items-center justify-center w-6 h-6 shrink-0 rounded text-ink-muted hover:bg-warm hover:text-ink transition-colors cursor-pointer"
              >
                <X size={13} aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
      <div data-part="footer" className="flex flex-wrap items-center gap-2 px-3 py-2 border-t border-border/40">
        <p role="status" data-part="summary" className="min-w-0 flex-1 basis-40 text-xs text-ink-tertiary">
          {toFix ? `${summary}. Choose for ${toFix === 1 ? "1 name" : `${toFix} names`} first.` : `${summary}.`}
        </p>
        <div className="flex items-center gap-1 ms-auto">
          <button type="button" data-part="back" onClick={onBack} className={`h-7 px-2.5 text-xs font-medium rounded-md transition-colors ${BAR_GHOST}`}>
            Back
          </button>
          <button
            type="button"
            data-part="commit"
            aria-disabled={!ready || undefined}
            onClick={commit}
            className={`h-7 px-2.5 text-xs font-medium rounded-md transition-colors ${ready ? `${COMMIT_FILL} cursor-pointer` : "bg-vellum text-ink-muted cursor-not-allowed"}`}
          >
            Add {toAdd}
            {fresh > 0 && ` (${fresh} new)`}
          </button>
        </div>
      </div>
    </div>
  );
}
