import { useId, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { SettingsEditor } from "../SettingsEditor";
import { SettingsSection } from "../SettingsSection";
import { SettingsField, TextInput } from "../SettingsField";
import { useSettingsDraft } from "../../../hooks/useSettingsDraft";
import { useSettingsNotify } from "../../../hooks/useSettingsNotify";
import { relationTypeUsageAtom } from "../../../atoms/settingsUsage";
import {
  relationTypeNameIssue,
  saveRelationTypeAtom,
  settingsRelationTypesAtom,
} from "../../../atoms/relationTypes";
import { LastSavedLine } from "../../shared/LastSavedLine";
import { MissingRecord } from "../../shared/MissingRecord";
import { Checkbox } from "../../shared/Checkbox";
import { noStrayWords } from "../../../utils/typography";

/** Relationship-type detail/editor — opened from the list (list → detail).
 *  A type is a name and, in the prototype only, its name from the other end
 *  and whether it is generic (Uwazi stores one `type` per relationship, with
 *  neither: handoff/DATA-SEAMS.md). Saves go to the registry by id, so a rename reaches
 *  every reference and field. */
export function RelationTypeEditor({ typeId, onClose }: { typeId: string | "new"; onClose: () => void }) {
  const { record } = useSettingsNotify();
  const types = useAtomValue(settingsRelationTypesAtom);
  const saveType = useSetAtom(saveRelationTypeAtom);
  const isNew = typeId === "new";
  const base = isNew ? undefined : types.find((t) => t.id === typeId);
  const missing = !isNew && !base;

  const { draft, setField, dirty } = useSettingsDraft({
    id: `relation-type:${typeId}`,
    label: "Relationship type edits",
    name: base?.label,
    saved: { name: base?.label ?? "", inverse: base?.inverseLabel ?? "", generic: !!base?.generic },
  });
  const { name, inverse, generic } = draft;
  const setName = setField("name");
  const setInverse = setField("inverse");
  const setGeneric = setField("generic");
  const genericHelpId = useId();
  // Uwazi validates on Save (`mode: 'onSubmit'`); after a refused Save the
  // message follows the input.
  const [attempted, setAttempted] = useState(false);
  const issue = relationTypeNameIssue(types, isNew ? null : typeId, name);

  const save = () => {
    setAttempted(true);
    if (issue || missing) return;
    const id = saveType({ id: isNew ? null : typeId, name, inverse, generic });
    if (!id) return;
    record({
      method: isNew ? "CREATE" : "UPDATE",
      domain: "relationType",
      noun: "relationship type",
      id,
      name: name.trim(),
    });
    onClose();
  };

  return (
    <SettingsEditor
      component="RelationTypeEditor"
      path={["Relationship types"]}
      title={isNew ? "Add relationship type" : base?.label ?? ""}
      onBack={onClose}
      isNew={isNew}
      createLabel="Create relationship type"
      dirty={dirty}
      valid={!missing}
      saveBlocked={attempted && !!issue}
      onSave={save}
      footerStart={<LastSavedLine domain="relationType" id={base?.id} />}
    >
      {missing && <MissingRecord noun="relationship type" />}
      <SettingsSection>
        <div className="max-w-sm">
          <SettingsField label="Name" issue={attempted && issue ? { severity: "error", message: issue } : null}>
            <TextInput id="relationship-type-name" value={name} onChange={(e) => setName(e.target.value)} />
          </SettingsField>
        </div>
        <div className="max-w-sm">
          <SettingsField
            label="Name from the other end"
            description={noStrayWords(
              "What the linked record calls this relationship: “Succeeded by” for “Succeeded”. Leave it empty when the name reads the same from both ends.",
            )}
          >
            <TextInput id="relationship-type-inverse" value={inverse} onChange={(e) => setInverse(e.target.value)} />
          </SettingsField>
          <label data-part="generic" className="mt-3 flex items-start gap-3 cursor-pointer">
            <span className="pt-0.5">
              <Checkbox checked={generic} onChange={(e) => setGeneric(e.target.checked)} ariaLabel="Generic" describedBy={genericHelpId} />
            </span>
            <span className="min-w-0 flex flex-col gap-1">
              <span className="text-sm font-medium text-ink">Generic: says nothing about the role</span>
              <span id={genericHelpId} className="text-xs text-ink-tertiary text-pretty">
                {noStrayWords("As “Cites” or “Relates to”. Relationships lists these links after the others, both ends in one group.")}
              </span>
            </span>
          </label>
        </div>
        {base && <UsageLine id={base.id} />}
      </SettingsSection>
    </SettingsEditor>
  );
}

/** What uses the type: the same facts its delete dialog lists. */
function UsageLine({ id }: { id: string }) {
  const usage = useAtomValue(relationTypeUsageAtom(id));
  return (
    <p className="text-xs text-ink-tertiary">
      {usage.lines.length ? usage.lines.join(" ") : "No references or relationship fields use it."}
    </p>
  );
}
