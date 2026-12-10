import { useMemo, useState } from "react";
import { atom, useAtomValue, useSetAtom } from "jotai";
import { ConfirmDelete } from "./ConfirmDelete";
import { Select } from "./Select";
import { useSettingsNotify } from "../../hooks/useSettingsNotify";
import { useRelationTypeUndo } from "../../hooks/useRelationTypeUndo";
import {
  groupUsageAtom,
  languageUsageAtom,
  relationTypeUsageAtom,
  thesaurusUsageAtom,
  userUsageAtom,
} from "../../atoms/settingsUsage";
import {
  deleteRelationTypeAtom,
  settingsRelationTypesAtom,
  type RelationTypeDeletion,
} from "../../atoms/relationTypes";
import type { RelationTypeDef } from "../../atoms/references";
import { NO_LABEL_RELATION_TYPE } from "../../data/references";
import { deleteThesaurusAtom } from "../../atoms/thesauri";
import { deleteGroupAtom, deleteUserAtom, type GroupWithMembers } from "../../atoms/users";
import { removeAccessMemberAtom } from "../../atoms/entityChanges";
import { dataSourceAtom } from "../../atoms/dataSource";
import { pageMenuLinks } from "../../utils/settingsUsage";
import { menuSettings } from "../../atoms/siteMenu";
import { defaultLanguageAtom } from "../../atoms/languages";
import { pagesStore, pageTitle, type SitePage } from "../../atoms/sitePages";
import { consumeFailureAtom } from "../../atoms/devSwitches";
import type {
  SettingsLanguage,
  SettingsThesaurus,
  SettingsUser,
} from "../../data/settings";

/** One delete dialog per Settings domain: each reads its usage selector
 *  (`atoms/settingsUsage.ts`), refuses where Uwazi refuses, performs the
 *  delete it describes, and records it (`useSettingsNotify`). A page whose
 *  list is its own state passes `onDelete` to drop the row; a page on a store
 *  needs nothing. Each mounts only while open, so its selector runs only then. */

/** Several deletes' impacts as one: with more than one record, each line and
 *  each refusal names the record it is about. */
function mergeImpacts(items: { name: string; impact: { lines: string[]; block: string | null } }[]) {
  const named = (name: string, text: string) => (items.length > 1 ? `${name}: ${text}` : text);
  const blocks = items.flatMap((i) => (i.impact.block ? [named(i.name, i.impact.block)] : []));
  return {
    lines: items.flatMap((i) => i.impact.lines.map((l) => named(i.name, l))),
    block: blocks.length ? blocks.join(" ") : null,
  };
}

export function ThesaurusDelete({
  thesauri,
  onCancel,
  onDone = onCancel,
}: {
  thesauri: SettingsThesaurus[];
  onCancel: () => void;
  onDone?: () => void;
}) {
  return thesauri.length ? <ThesaurusDeleteOpen thesauri={thesauri} onCancel={onCancel} onDone={onDone} /> : null;
}

function ThesaurusDeleteOpen({ thesauri, onCancel, onDone }: { thesauri: SettingsThesaurus[]; onCancel: () => void; onDone: () => void }) {
  const usages = useAtomValue(
    useMemo(() => atom((get) => thesauri.map((t) => get(thesaurusUsageAtom(t.id)))), [thesauri]),
  );
  const corpus = useAtomValue(dataSourceAtom);
  const deleteThesaurus = useSetAtom(deleteThesaurusAtom);
  const { record } = useSettingsNotify();
  const values = thesauri.reduce((n, t) => n + t.itemCount, 0);
  const valueWord = `${values.toLocaleString()} ${values === 1 ? "value" : "values"}`;
  const one = thesauri.length === 1 ? thesauri[0] : null;
  return (
    <ConfirmDelete
      open
      title={one ? "Delete thesaurus" : "Delete thesauri"}
      message={
        one
          ? `Delete the ${one.name} thesaurus and its ${valueWord}? No template uses it.`
          : `Delete ${thesauri.length} thesauri (${thesauri.map((t) => t.name).join(", ")}) and their ${valueWord}? No template uses them.`
      }
      impact={mergeImpacts(thesauri.map((t, i) => ({ name: t.name, impact: usages[i] })))}
      onCancel={onCancel}
      onConfirm={() => {
        thesauri.forEach((t, i) => {
          deleteThesaurus({ corpus, id: t.id });
          record({ method: "DELETE", domain: "thesaurus", noun: "thesaurus", id: t.id, name: t.name, notify: i === 0 });
        });
        onDone();
      }}
    />
  );
}

function RelationTypeDeleteOpen({
  type,
  onCancel,
  onDeleted,
}: {
  type: RelationTypeDef;
  onCancel: () => void;
  onDeleted?: (deletion: RelationTypeDeletion, movedTo: string | null) => void;
}) {
  const usage = useAtomValue(relationTypeUsageAtom(type.id));
  const registry = useAtomValue(settingsRelationTypesAtom);
  const remove = useSetAtom(deleteRelationTypeAtom);
  const prepareUndo = useRelationTypeUndo();
  const { record } = useSettingsNotify();
  const [to, setTo] = useState("");
  // Move-to choices: every other type, and No label (the Relationships
  // panel's fallback for an untyped reference).
  const options = [
    ...registry.filter((t) => t.id !== type.id).map((t) => ({ value: t.id, label: t.label })),
    { value: NO_LABEL_RELATION_TYPE, label: "No label" },
  ];
  const target = options.find((o) => o.value === to);
  const n = usage.references;
  return (
    <ConfirmDelete
      open
      title="Delete relationship type"
      message={
        usage.reassignable
          ? `Delete ${type.label}? Its ${n.toLocaleString()} ${n === 1 ? "reference moves" : "references move"} to the type you choose, then the type is deleted. Undo in the notifications puts both back.`
          : `Delete ${type.label}? No references or relationship fields use it.`
      }
      impact={usage}
      confirmLabel={usage.reassignable ? "Move and delete" : "Delete"}
      confirmDisabled={usage.reassignable && !target}
      onCancel={onCancel}
      onConfirm={() => {
        const deletion = remove({ id: type.id, to: usage.reassignable ? to : null });
        if (!deletion) return onCancel();
        // One notification, carrying the registry's Undo (it works from
        // anywhere, not only while this page is open).
        record({
          method: "DELETE",
          domain: "relationType",
          noun: "relationship type",
          id: type.id,
          name: type.label,
          detail:
            deletion.moved && target
              ? `${deletion.moved.refIds.length.toLocaleString()} references moved to ${target.label}. Undo puts the type and its references back.`
              : "Undo puts the type back.",
          action: prepareUndo(deletion),
        });
        onDeleted?.(deletion, usage.reassignable && target ? target.label : null);
        onCancel();
      }}
    >
      {usage.reassignable && (
        <div className="space-y-1">
          <span className="block text-xs font-medium text-ink-secondary">Move references to</span>
          <Select
            value={to}
            options={[{ value: "", label: "Choose a type", disabled: true }, ...options]}
            onChange={setTo}
            ariaLabel="Move references to"
          />
        </div>
      )}
    </ConfirmDelete>
  );
}

export function UserDelete({ user, onCancel }: { user: SettingsUser | null; onCancel: () => void }) {
  return user ? <UserDeleteOpen user={user} onCancel={onCancel} /> : null;
}

function UserDeleteOpen({ user, onCancel }: { user: SettingsUser; onCancel: () => void }) {
  const usage = useAtomValue(userUsageAtom(user.id));
  const deleteUser = useSetAtom(deleteUserAtom);
  const unshare = useSetAtom(removeAccessMemberAtom);
  const { record } = useSettingsNotify();
  return (
    <ConfirmDelete
      open
      title="Delete user"
      message={`Delete ${user.username}? They can no longer sign in to this collection.`}
      impact={usage}
      onCancel={onCancel}
      onConfirm={() => {
        if (!deleteUser(user.id)) return onCancel();
        unshare(user.id);
        record({ method: "DELETE", domain: "user", noun: "user", id: user.id, name: user.username });
        onCancel();
      }}
    />
  );
}

export function GroupDelete({ group, onCancel }: { group: GroupWithMembers | null; onCancel: () => void }) {
  return group ? <GroupDeleteOpen group={group} onCancel={onCancel} /> : null;
}

function GroupDeleteOpen({ group, onCancel }: { group: GroupWithMembers; onCancel: () => void }) {
  const usage = useAtomValue(groupUsageAtom(group.id));
  const deleteGroup = useSetAtom(deleteGroupAtom);
  const unshare = useSetAtom(removeAccessMemberAtom);
  const { record } = useSettingsNotify();
  return (
    <ConfirmDelete
      open
      title="Delete group"
      message={
        group.memberCount
          ? `Delete the ${group.name} group? Its members keep their accounts.`
          : `Delete the ${group.name} group? It has no members.`
      }
      impact={usage}
      onCancel={onCancel}
      onConfirm={() => {
        deleteGroup(group.id);
        unshare(group.id);
        record({ method: "DELETE", domain: "group", noun: "group", id: group.id, name: group.name });
        onCancel();
      }}
    />
  );
}

export function LanguageDelete({
  language,
  onCancel,
  onDelete,
}: {
  language: SettingsLanguage | null;
  onCancel: () => void;
  onDelete: (l: SettingsLanguage) => void;
}) {
  return language ? <LanguageDeleteOpen language={language} onCancel={onCancel} onDelete={onDelete} /> : null;
}

function LanguageDeleteOpen({
  language,
  onCancel,
  onDelete,
}: {
  language: SettingsLanguage;
  onCancel: () => void;
  onDelete: (l: SettingsLanguage) => void;
}) {
  const usage = useAtomValue(languageUsageAtom(language));
  const { record } = useSettingsNotify();
  return (
    <ConfirmDelete
      open
      title="Uninstall language"
      message={`Uninstall ${language.label}? Other users will be affected by this action.`}
      impact={usage}
      confirmLabel="Uninstall"
      confirmWord="CONFIRM"
      onCancel={onCancel}
      onConfirm={() => {
        onDelete(language);
        record({
          log: false,
          method: "DELETE",
          domain: "language",
          noun: "language",
          id: language.key,
          name: language.label,
        });
        onCancel();
      }}
    />
  );
}

/** Delete one or more pages: Uwazi's "Do you want to delete the following
 *  items?" with their titles, plus each menu link that leads to one of them
 *  and what happens to it (it stays and leads to a missing page; Uwazi does
 *  not touch the menu). The pages go from the store, each logged; one Beacon
 *  card says it. */
/** The Relationship types list's delete, for its ticked rows. One type goes
 *  through the single dialog, which can move its references; with several,
 *  a type whose references would have to move is refused, because the move
 *  asks for one target type. */
export function RelationTypesDelete({
  types,
  onCancel,
  onDone,
}: {
  types: RelationTypeDef[];
  onCancel: () => void;
  onDone: () => void;
}) {
  if (!types.length) return null;
  if (types.length === 1) return <RelationTypeDeleteOpen type={types[0]} onCancel={onCancel} onDeleted={onDone} />;
  return <RelationTypesDeleteOpen types={types} onCancel={onCancel} onDone={onDone} />;
}

function RelationTypesDeleteOpen({ types, onCancel, onDone }: { types: RelationTypeDef[]; onCancel: () => void; onDone: () => void }) {
  const usages = useAtomValue(
    useMemo(() => atom((get) => types.map((t) => get(relationTypeUsageAtom(t.id)))), [types]),
  );
  const remove = useSetAtom(deleteRelationTypeAtom);
  const prepareUndo = useRelationTypeUndo();
  const { record } = useSettingsNotify();
  const impact = mergeImpacts(
    types.map((t, i) => ({
      name: t.label,
      impact: usages[i].reassignable
        ? { ...usages[i], block: "its references must move to another type first. Delete it on its own to choose that type." }
        : usages[i],
    })),
  );
  return (
    <ConfirmDelete
      open
      title="Delete relationship types"
      message={`Delete ${types.length} relationship types (${types.map((t) => t.label).join(", ")})? No references or relationship fields use them.`}
      impact={impact}
      onCancel={onCancel}
      onConfirm={() => {
        types.forEach((t) => {
          const deletion = remove({ id: t.id, to: null });
          if (!deletion) return;
          // One notification per type, each with its own Undo.
          record({
            method: "DELETE",
            domain: "relationType",
            noun: "relationship type",
            id: t.id,
            name: t.label,
            detail: "Undo puts the type back.",
            action: prepareUndo(deletion),
          });
        });
        onDone();
      }}
    />
  );
}

export function PagesDelete({ pages, onCancel, onDone }: { pages: SitePage[]; onCancel: () => void; onDone: () => void }) {
  return pages.length ? <PagesDeleteOpen pages={pages} onCancel={onCancel} onDone={onDone} /> : null;
}

function PagesDeleteOpen({ pages, onCancel, onDone }: { pages: SitePage[]; onCancel: () => void; onDone: () => void }) {
  const { record, fail } = useSettingsNotify();
  const menu = useAtomValue(menuSettings.valueAtom).links;
  const lang = useAtomValue(defaultLanguageAtom)?.key ?? "en";
  const remove = useSetAtom(pagesStore.deleteAtom);
  const consumeFailure = useSetAtom(consumeFailureAtom);
  const lines = pages.flatMap((p) => {
    const links = pageMenuLinks([p.id, p.slug, ...(p.aliases ?? [])], menu);
    return links.map(
      (l) => `The menu link “${l.title}” (${l.url}) leads to “${pageTitle(p, lang)}”. It stays in the menu and will lead to a missing page.`,
    );
  });
  return (
    <ConfirmDelete
      open
      title="Are you sure?"
      message={
        // Spans: the dialog sets this inside its own paragraph.
        <>
          <span className="block">Do you want to delete the following items?</span>
          <span data-part="items" className="block mt-2">
            {pages.map((p) => (
              <span key={p.id} className="block ps-3 font-medium">
                • {pageTitle(p, lang)}
              </span>
            ))}
          </span>
          {!lines.length && (
            <span className="block mt-2 text-ink-tertiary">
              No menu link leads to {pages.length === 1 ? "it" : "them"}; nothing else changes.
            </span>
          )}
        </>
      }
      impact={{ lines, block: null }}
      onCancel={onCancel}
      onConfirm={() => {
        // A failed delete keeps the pages and says why (Uwazi says nothing).
        const injected = consumeFailure("delete");
        if (injected) {
          fail(undefined, injected);
          return onCancel();
        }
        pages.forEach((p, i) => {
          try {
            remove({ id: p.id });
          } catch (e) {
            fail("An error occurred", `“${pageTitle(p, lang)}” was not deleted: ${e instanceof Error ? e.message : String(e)}`);
            return;
          }
          record({
            method: "DELETE",
            domain: "page",
            noun: "page",
            id: p.id,
            name: pageTitle(p, lang),
            message: "Deleted successfully.",
            notify: i === 0,
          });
        });
        onDone();
      }}
    />
  );
}

/** A relationship type's reference count and templates, from the selector
 *  its delete reads. */
export function RelationTypeReferenceCount({ id }: { id: string }) {
  const usage = useAtomValue(relationTypeUsageAtom(id));
  return (
    <>
      {usage.pending ? "…" : usage.references.toLocaleString()}{" "}
      <span className="text-ink-tertiary">{!usage.pending && usage.references === 1 ? "reference" : "references"}</span>
    </>
  );
}

export function RelationTypeTemplates({ id }: { id: string }) {
  const usage = useAtomValue(relationTypeUsageAtom(id));
  return (
    <span className="flex flex-wrap gap-1">
      {usage.templates.map((t) => (
        <span key={t} className="text-meta text-ink-secondary bg-vellum px-1.5 py-px rounded-md w-fit whitespace-nowrap">
          {t}
        </span>
      ))}
    </span>
  );
}
