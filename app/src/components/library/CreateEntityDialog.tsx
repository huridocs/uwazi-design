import { useMemo, useState } from "react";
import type { EntityType } from "../../data/entities";
import { Modal } from "../shared/Modal";
import { ModalList, ModalListRow, ModalSearchRow, ModalSectionLabel, ModalStatus, ModalTypeDot } from "../shared/ModalParts";

/** Create entity, step one: which template. The new entity then opens in the
 *  Create entity modal on its form (`startDraftAtom`), because a template is
 *  the one thing the form can't ask for — it decides which fields there are.
 *
 *  Also the question every creation path asks when `templateChoiceAtom` has
 *  no answer (Batch entry, Upload): `title` names the path, and the choice
 *  goes to `onChoose` before anything is created.
 *
 *  Lists the ACTIVE corpus's templates, in their own order, with a search box
 *  for the corpora that have many (CEJIL has nineteen). With `recent`, the
 *  templates used lately lead the list under "Recent" and every template
 *  follows under "All templates"; a search lists matches only. The shared
 *  `Modal` (portalled: the Library pane is `overflow-hidden`); opened from the
 *  phone's Actions sheet it is the next sheet layer, with Back. */
export function CreateEntityDialog({
  types,
  defaultTypeId,
  recent = [],
  onChoose,
  onClose,
  title = "New entity",
  subtitle = "choose a template",
}: {
  types: EntityType[];
  /** Recently used template ids, newest first. */
  recent?: string[];
  /** The corpus's default template, listed first and tagged. */
  defaultTypeId?: string;
  onChoose: (typeId: string) => void;
  onClose: () => void;
  title?: string;
  subtitle?: string;
}) {
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matching = q ? types.filter((t) => t.name.toLowerCase().includes(q)) : types;
    const def = matching.find((t) => t.id === defaultTypeId);
    return def ? [def, ...matching.filter((t) => t !== def)] : matching;
  }, [types, query, defaultTypeId]);
  const recentTypes = query.trim() ? [] : recent.map((id) => types.find((t) => t.id === id)).filter((t): t is EntityType => !!t);
  const row = (t: EntityType, key: string) => (
    <ModalListRow
      key={key}
      onClick={() => onChoose(t.id)}
      leading={<ModalTypeDot color={t.color} />}
      title={t.name}
      meta={t.id === defaultTypeId ? "Default" : undefined}
    />
  );

  return (
    <Modal
      component="CreateEntityDialog"
      // The picker tier: the width and fixed height Copy From and Change
      // template use, so a template list doesn't read as a lesser dialog.
      size="md"
      height="md:h-[min(34rem,100%)]"
      onClose={onClose}
      title={title}
      titleId="create-entity-title"
      subtitle={subtitle}
      flush
    >
      <ModalSearchRow
        value={query}
        onChange={setQuery}
        placeholder="Search templates"
        ariaLabel="Search templates"
        autoFocus
      />
      <ModalList>
        {shown.length === 0 && <ModalStatus as="li">No template matches “{query.trim()}”.</ModalStatus>}
        {recentTypes.length > 0 && (
          <>
            <ModalSectionLabel row>Recent</ModalSectionLabel>
            {recentTypes.map((t) => row(t, `recent:${t.id}`))}
            <ModalSectionLabel row>All templates</ModalSectionLabel>
          </>
        )}
        {shown.map((t) => row(t, t.id))}
      </ModalList>
    </Modal>
  );
}
