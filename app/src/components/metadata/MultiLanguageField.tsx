import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { ChevronRight, Languages, RotateCw, Sparkles } from "lucide-react";
import { LANGUAGE_NAMES, languageDir, type Language } from "../../atoms/language";
import { UwaziLoader } from "../shared/UwaziLoader";
import { mockTranslate } from "../../utils/mockTranslate";
import { useResizeWidth } from "../../hooks/useResizeWidth";

/** How far the summary row has folded; see `MultiLanguageField`. */
type Step = 0 | 1 | 2 | 3;

/** One field, every language — the in-place translation control.
 *
 *  Uwazi stores a value per language, and the edit form has only ever shown the
 *  one the header picker is pointing at. So a title's other three languages
 *  were editable only by switching the whole form's reading language and coming
 *  back, and there was no way to see, from the field, that two of them were
 *  empty. This is that seam surfaced ON the field:
 *
 *  - The big input above stays the CURRENT language. This block never renders a
 *    second editor for it — two boxes holding one value, one of them scrolled
 *    out of view, is how a form teaches you not to trust it.
 *  - The summary row is ALWAYS MOUNTED, at a fixed height, whether the panel is
 *    open or shut and whether or not anything is translating. Opening the panel
 *    is a disclosure the user asked for; the summary appearing under them is
 *    not, and this sits directly above the next field.
 *  - Each row reserves its status slot at a fixed width, so the working loader,
 *    the "Auto" marker and the re-translate button swap inside it without the
 *    input beside them changing size.
 *
 *  Auto-translate fills EMPTY languages only. Overwriting a human's sentence
 *  from a button labelled with no target is the one move that would make people
 *  stop pressing it; re-translating a filled row is per-row, and says which row
 *  it is about. */

export interface MultiLanguageFieldProps {
  /** The field's name, for accessible labels ("Spanish title"). */
  label: string;
  /** `field-title` etc. — row inputs derive `${idPrefix}-lang-es` from it. */
  idPrefix: string;
  languages: Language[];
  current: Language;
  values: Record<Language, string>;
  /** Which languages hold a machine-written value not yet reviewed by a human. */
  machine: Partial<Record<Language, boolean>>;
  /** `machine` defaults false: any call that isn't the translator is a person. */
  onChange: (lang: Language, value: string, machine?: boolean) => void;
  /** Authored translations, when the data has real ones. See mockTranslate. */
  authored?: Partial<Record<Language, string>>;
  /** The field above is a textarea, so these rows are too. A paragraph in a
   *  one-line box is not a translation anyone will proofread. The language code
   *  and the status slot stay anchored to the first line either way. */
  multiline?: boolean;
  /** The field's `FieldMessage`, rendered at the END of the summary row.
   *
   *  It used to sit on its own reserved line BETWEEN the input and this row —
   *  and a reserved line is empty almost always, so every translatable field
   *  paid a blank 16px band plus two gaps for a message that shows on blur.
   *  Both are the same thing (an 11px footnote to the box above) and both are
   *  always mounted, so they share one line. The height is the row's, not the
   *  message's, so a message arriving still shifts nothing. Callers passing
   *  this drop their own `reserve`. */
  messageSlot?: ReactNode;
  /** The slot holds a message now: the controls fold to their smallest step,
   *  so a message that names its rule ("… is required by the Court Case
   *  template.") has the line. */
  hasMessage?: boolean;
  /** The entity form's flavour: the disclosure is a compact chip in the
   *  field's label row ("+3 languages", drawn into the
   *  `[data-part="lang-slot"]` of the section this sits in), and the field
   *  has no Auto-translate of its own:
   *  the form's bar has one for every field. The line under the field then
   *  holds only the message, at its reserved height. */
  chip?: boolean;
  /** Bumped by the form's Auto-translate: this field fills its empty
   *  languages from the current one, if it has a source. */
  translateNonce?: number;
}

export function MultiLanguageField({
  label, idPrefix, languages, current, values, machine, onChange, authored,
  multiline = false,
  messageSlot,
  hasMessage = false,
  chip = false,
  translateNonce = 0,
}: MultiLanguageFieldProps) {
  const [open, setOpen] = useState(false);
  /* The label row's slot, found from this field's own section. */
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (chip) setSlot(rootRef.current?.closest(".pin-host")?.querySelector<HTMLElement>('[data-part="lang-slot"]') ?? null);
  }, [chip]);
  const [working, setWorking] = useState<Language[]>([]);
  // Every stream in flight, so unmounting mid-translation doesn't setState on a
  // dead form — the trap the since-removed `copyPreviewAtom` fell into (CLAUDE.md, click-to-fill).
  const timers = useRef<number[]>([]);
  useEffect(() => () => { timers.current.forEach(window.clearTimeout); }, []);

  const others = languages.filter((l) => l !== current);
  const source = values[current]?.trim() ?? "";
  const empties = others.filter((l) => !values[l]?.trim());
  const canTranslate = source.length > 0 && empties.length > 0 && working.length === 0;

  /** Stream one language in, word by word — the Bert idiom, because a value
   *  landing whole in a field the user isn't looking at reads as a glitch. */
  const translate = (lang: Language) => {
    const full = mockTranslate(source, lang, authored);
    setWorking((prev) => (prev.includes(lang) ? prev : [...prev, lang]));
    onChange(lang, "", true);
    const tokens = full.split(/(\s+)/);
    let i = 0;
    const step = () => {
      i += 2;
      onChange(lang, tokens.slice(0, i).join(""), true);
      if (i < tokens.length) timers.current.push(window.setTimeout(step, 26));
      else setWorking((prev) => prev.filter((l) => l !== lang));
    };
    timers.current.push(window.setTimeout(step, 120));
  };

  const translateEmpty = () => { setOpen(true); empties.forEach(translate); };
  /* The form's Auto-translate: fill what is empty and open the panel, so
     nothing machine-written is saved unseen. */
  const seenNonce = useRef(translateNonce);
  useEffect(() => {
    if (seenNonce.current === translateNonce) return;
    seenNonce.current = translateNonce;
    if (canTranslate) translateEmpty();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a request, read once
  }, [translateNonce]);

  const setText = `${others.length} other languages set`;
  const emptyText = `${Math.max(empties.length, 1)} of ${others.length} other languages empty`;
  const summary = empties.length === 0 ? setText : emptyText;
  const shortSummary = `${others.length - empties.length}/${others.length}`;
  const setCount = others.length - empties.length;
  const chipText = setCount === 0 ? "Languages" : `+${setCount} ${setCount === 1 ? "language" : "languages"}`;
  /** A language holds a machine-written value no one has edited. */
  const unreviewed = working.length === 0 && others.some((l) => !!machine[l] && !!values[l]?.trim());

  /* The summary row folds on its own width, in steps, so it stays one line in
     every pane the record renders in (the 360px drawer included). Each step
     drops the lowest-priority text still showing:
       0  › 🌐 Languages · 3 other languages set   [✨ Auto-translate]
       1  › 🌐 Languages · 3/3                     [✨ Auto-translate]
       2  › 🌐 3/3                                 [✨ Auto-translate]
       3  › 🌐 3/3                                 [✨]
     The step comes from the row's width against hidden probes of each step,
     not from the viewport, the same way `DrawerTabs` folds. The probes carry
     both status wordings in one grid cell, so a step never depends on which
     wording is showing and changing it moves nothing. */
  const [availW, setAvailW] = useState(0);
  const [w0, setW0] = useState(0);
  const [w1, setW1] = useState(0);
  const [w2, setW2] = useState(0);
  const availRef = useResizeWidth(setAvailW);
  const probeRefs = [useResizeWidth(setW0), useResizeWidth(setW1), useResizeWidth(setW2)];
  const fits = (w: number) => w > 0 && w <= availW + 0.5;
  const step: Step = hasMessage ? 3 : availW === 0 ? 0 : fits(w0) ? 0 : fits(w1) ? 1 : fits(w2) ? 2 : 3;

  const translateTitle =
    source.length === 0
      ? `Write the ${LANGUAGE_NAMES[current]} ${label.toLowerCase()} first`
      : empties.length === 0
        ? "Every language has a value — use the re-translate button on a row"
        : `Fill ${empties.map((l) => LANGUAGE_NAMES[l]).join(", ")} from ${LANGUAGE_NAMES[current]}`;

  const controls = (s: Step, probe: boolean) => (
    <>
      <button
        type="button"
        data-part="toggle"
        tabIndex={probe ? -1 : undefined}
        onClick={probe ? undefined : () => setOpen((v) => !v)}
        aria-expanded={probe ? undefined : open}
        aria-controls={probe ? undefined : `${idPrefix}-langs`}
        aria-label={`Languages: ${summary}`}
        title={probe ? undefined : summary}
        className="inline-flex items-center gap-1.5 h-6 px-1.5 -ms-1.5 min-w-0 rounded-md
          whitespace-nowrap text-meta text-ink-tertiary hover:text-ink-secondary hover:bg-warm
          transition-colors cursor-pointer focus:outline-none
          focus-visible:ring-2 focus-visible:ring-carbon/40"
      >
        <ChevronRight
          size={11}
          className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`}
          aria-hidden
        />
        <Languages size={11} className="shrink-0" aria-hidden />
        {s < 2 && (
          <>
            <span className="shrink-0">Languages</span>
            <span className="shrink-0 text-ink-muted">·</span>
          </>
        )}
        {s === 0 ? (
          /* Both wordings share one grid cell; the one not showing is invisible
             and only holds the width. */
          <span className="grid grid-cols-[minmax(0,max-content)] min-w-0 text-start text-ink-tertiary tabular-nums">
            <span className={`col-start-1 row-start-1 truncate ${empties.length === 0 || probe ? "" : "invisible"}`}>
              {setText}
            </span>
            <span className={`col-start-1 row-start-1 truncate ${empties.length > 0 && !probe ? "" : "invisible"}`}>
              {emptyText}
            </span>
          </span>
        ) : (
          <span className="min-w-0 truncate text-start text-ink-tertiary tabular-nums">{shortSummary}</span>
        )}
      </button>
      <button
        type="button"
        data-part="auto-translate"
        tabIndex={probe ? -1 : undefined}
        onClick={probe ? undefined : translateEmpty}
        aria-disabled={!canTranslate || undefined}
        aria-label={s === 3 ? "Auto-translate" : undefined}
        title={probe ? undefined : translateTitle}
        className={`inline-flex items-center justify-center gap-1.5 h-6 rounded-md text-meta
          shrink-0 whitespace-nowrap border transition-colors cursor-pointer focus:outline-none
          focus-visible:ring-2 focus-visible:ring-carbon/40 ${s === 3 ? "w-6" : "px-2"} ${
            canTranslate
              ? "text-carbon-label border-carbon/30 bg-carbon-tint/40 hover:bg-carbon-tint"
              : "text-ink-muted border-border bg-paper cursor-default"
          }`}
      >
        <Sparkles size={11} className="shrink-0" aria-hidden />
        {s < 3 && "Auto-translate"}
      </button>
    </>
  );

  const panel = open && (
        <div id={`${idPrefix}-langs`} data-part="panel" className="mt-1 space-y-1">
          {others.map((lang) => {
            const busy = working.includes(lang);
            const isMachine = !!machine[lang] && !busy;
            const value = values[lang] ?? "";
            return (
              <div key={lang} data-part="language" data-language={lang} className="flex items-start gap-2">
                {/* The language's own name, not its code — and the column is
                    sized for the widest of them (`w-[4.5rem]`, Français) so the
                    inputs beside them stay in one line down the panel whatever
                    languages the collection carries. Not `uppercase`: these are
                    proper nouns, and ESPAÑOL shouts where the codes did not. */}
                <label
                  htmlFor={`${idPrefix}-lang-${lang.toLowerCase()}`}
                  dir={languageDir(lang)}
                  className="w-[4.5rem] shrink-0 h-8 flex items-center text-meta font-medium text-ink-tertiary truncate"
                >
                  {LANGUAGE_NAMES[lang]}
                </label>
                {(() => {
                  const shared = {
                    id: `${idPrefix}-lang-${lang.toLowerCase()}`,
                    dir: languageDir(lang),
                    value,
                    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                      onChange(lang, e.target.value),
                    placeholder: `No ${LANGUAGE_NAMES[lang]} ${label.toLowerCase()} yet`,
                    "aria-label": `${LANGUAGE_NAMES[lang]} ${label.toLowerCase()}`,
                    // These rows are SECONDARY to the box above them and should
                    // read that way: an h-8 line against the field's own h-9+,
                    // stacked at `space-y-1`. Same type size, less air.
                    className: `flex-1 min-w-0 px-3 text-sm text-ink bg-paper rounded-md
                      border transition-shadow placeholder:text-ink-muted
                      focus:outline-none focus:ring-2 focus:ring-carbon/20 focus:border-carbon/40
                      ${isMachine ? "border-carbon/30" : "border-border"}`,
                  };
                  return multiline ? (
                    <textarea {...shared} rows={3} className={`${shared.className} py-1 resize-y`} />
                  ) : (
                    <input {...shared} type="text" className={`${shared.className} h-8`} />
                  );
                })()}
                {/* Reserved status slot — the loader, the marker and the button
                    all live at this one width so the input never resizes. */}
                <div data-part="status" className="w-[5.5rem] shrink-0 flex items-center justify-end gap-1 h-8">
                  {busy ? (
                    <span className="inline-flex items-center gap-1 text-meta text-ink-tertiary">
                      <UwaziLoader size="xs" color="carbon" animate />
                      <span aria-live="polite">Translating</span>
                    </span>
                  ) : (
                    <>
                      {isMachine && (
                        <span
                          title="Machine translated — editing this row clears the marker"
                          className="inline-flex items-center h-4 px-1.5 rounded-md
                            bg-carbon-tint text-meta leading-none text-carbon-label"
                        >
                          Auto
                        </span>
                      )}
                      <button
                        type="button"
                        data-part="retranslate"
                        onClick={() => translate(lang)}
                        aria-disabled={!source || undefined}
                        title={
                          source
                            ? `Re-translate ${LANGUAGE_NAMES[lang]} from ${LANGUAGE_NAMES[current]}${value ? " — replaces what is there" : ""}`
                            : `Write the ${LANGUAGE_NAMES[current]} ${label.toLowerCase()} first`
                        }
                        aria-label={`Re-translate ${LANGUAGE_NAMES[lang]} ${label.toLowerCase()}`}
                        className={`flex items-center justify-center w-6 h-6 rounded-md
                          transition-colors focus:outline-none focus-visible:ring-2
                          focus-visible:ring-carbon/40 ${
                            source
                              ? "text-ink-muted hover:text-ink hover:bg-warm cursor-pointer"
                              : "text-ink-muted/50 cursor-default"
                          }`}
                      >
                        <RotateCw size={11} aria-hidden />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      );

  if (chip)
    return (
      <div ref={rootRef} data-component="MultiLanguageField" data-state={open ? "open" : "closed"} className="relative">
        {slot &&
          createPortal(
            <button
              type="button"
              data-part="toggle"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              aria-controls={`${idPrefix}-langs`}
              aria-label={`${label} in other languages: ${summary}${unreviewed ? ". Machine translated, not reviewed" : ""}`}
              title={unreviewed ? `${summary}. Machine translated: editing a language clears its mark` : summary}
              data-machine={unreviewed || undefined}
              // Drawn 16px high, as the label row; the hit box is 24px
              // (`before`), and 44px on phones (`touch-target`).
              className={`touch-target relative before:absolute before:inset-x-0 before:-inset-y-1 before:content-['']
                inline-flex items-center gap-1 h-4 min-w-6 px-1 rounded-md whitespace-nowrap text-meta tabular-nums
                hover:bg-warm transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-carbon/40 ${
                  working.length ? "text-carbon-label" : "text-ink-tertiary hover:text-ink-secondary"
                }`}
            >
              <Languages size={11} className="shrink-0" aria-hidden />
              {/* How many other languages hold a value, in words: "+3
                  languages". With none set it is the bare noun; the tooltip
                  and the accessible name carry the full count either way. */}
              {chipText}
              {/* The panel's own mark, while a language holds a machine
                  value nobody has edited. */}
              {unreviewed && (
                <span data-part="machine" aria-hidden className="inline-flex items-center h-4 px-1.5 rounded-md bg-carbon-tint text-meta leading-none text-carbon-label">
                  Auto
                </span>
              )}
              <ChevronRight size={10} className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden />
            </button>,
            slot,
          )}
        {/* The message's line, reserved whether or not there is one. */}
        <div data-part="summary" className="flex items-center h-4 -mt-0.5 min-w-0">
          {messageSlot && <div data-part="message" className="min-w-0 truncate">{messageSlot}</div>}
        </div>
        {panel}
      </div>
    );

  return (
    <div data-component="MultiLanguageField" data-step={step} data-state={open ? "open" : "closed"} className="relative">
      {/* Summary row — always mounted, fixed height, whatever the panel does.
          The two controls are ONE left-aligned cluster. They were `justify-between`
          across the form's full width, which on a wide pane put a foot of empty
          paper between a disclosure and the button that acts on it and read as
          two unrelated controls at opposite ends of the field. Nothing here
          belongs at the right margin: this row is a footnote to the box above
          it, so it starts where that box starts and ends where it runs out of
          words. `-mt-1` pulls it up under the message slot's reserved line —
          it is part of the Title field, not a band between Title and Icon. */}
      <div ref={availRef} data-part="summary" className="flex items-center gap-2 h-6 -mt-1 min-w-0">
        {controls(step, false)}
        {/* `min-w-0` so a long message yields rather than pushing the cluster;
            the input still points at it via `aria-describedby`, so the full
            string reaches a screen reader whatever the pane's width. */}
        {messageSlot && <div data-part="message" className="min-w-0 truncate">{messageSlot}</div>}
      </div>
      {/* The probes: steps 0–2 laid out at their natural width and never
          painted. A zero-size clipping box holds them so they add no scroll
          overflow to the pane. Step 3 needs no probe; it is the floor. */}
      <div
        aria-hidden
        data-part="probe"
        className="pointer-events-none absolute top-0 start-0 w-0 h-0 overflow-hidden"
        style={{ visibility: "hidden" }}
      >
        {([0, 1, 2] as const).map((s) => (
          <div key={s} ref={probeRefs[s]} className="flex items-center gap-2 h-6 w-max">
            {controls(s, true)}
          </div>
        ))}
      </div>

      {/* The panel. Opened deliberately, so it may take its own height. */}
      {panel}
    </div>
  );
}
