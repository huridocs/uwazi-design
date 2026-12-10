import { useState } from "react";
import { useAtomValue } from "jotai";
import { Spline, Trash2 } from "lucide-react";
import { SettingsListPage, useSettingsSearch } from "../SettingsListPage";
import { SettingsEmptyState } from "../SettingsEmptyState";
import { SettingsTable, type Column } from "../SettingsTable";
import { RelationTypeEditor } from "./RelationTypeEditor";
import {
  RelationTypesDelete,
  RelationTypeReferenceCount,
  RelationTypeTemplates,
} from "../../shared/SettingsDeletes";
import type { RelationTypeDef } from "../../../atoms/references";
import { settingsRelationTypesAtom } from "../../../atoms/relationTypes";

/** Settings › Relationship types: the collection's one registry
 *  (`atoms/relationTypes.ts`), which the Relationships panel and the template
 *  editor's relationship fields read too. */
export function RelationTypesPage() {
  const types = useAtomValue(settingsRelationTypesAtom);
  // Delete is for ticked rows, from the selection bar, as every Settings list.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState<RelationTypeDef[]>([]);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const search = useSettingsSearch(types, (r) => r.label);

  if (editing) return <RelationTypeEditor typeId={editing} onClose={() => setEditing(null)} />;

  const columns: Column<RelationTypeDef>[] = [
    {
      id: "name",
      header: "Label",
      cell: (r) => (
        <div className="flex items-center gap-2">
          <Spline size={14} className="text-ink-muted shrink-0" />
          <span className="font-medium text-ink truncate">{r.label}</span>
        </div>
      ),
    },
    {
      id: "templates",
      header: "Templates",
      cell: (r) => <RelationTypeTemplates id={r.id} />,
    },
    {
      id: "usage",
      header: "References",
      width: "9rem",
      cell: (r) => (
        <span className="text-xs text-ink-tertiary tabular-nums">
          <RelationTypeReferenceCount id={r.id} />
        </span>
      ),
    },
  ];
  const ticked = types.filter((t) => selected.has(t.id));

  return (
    <SettingsListPage
      component="RelationTypesPage"
      title="Relationship types"
      intro="The labels available when connecting entities."
      search={{ value: search.query, onChange: search.setQuery, label: "Search relationship types" }}
      lead={{ label: "Add relationship type", onClick: () => setEditing("new") }}
      selection={{
        count: ticked.length,
        total: types.length,
        onClear: () => setSelected(new Set()),
        actions: [{ id: "delete", label: "Delete", icon: <Trash2 size={13} />, danger: true, onClick: () => setDeleting(ticked) }],
      }}
      overlays={
        <RelationTypesDelete
          types={deleting}
          onCancel={() => setDeleting([])}
          onDone={() => {
            setDeleting([]);
            setSelected(new Set());
          }}
        />
      }
    >
      <SettingsTable
        corpusScoped
        columns={columns}
        data={search.rows}
        getRowId={(r) => r.id}
        selection={{ selected, onChange: setSelected, label: (r) => r.label }}
        onRowClick={(r) => setEditing(r.id)}
        rowAriaLabel={(r) => `Edit ${r.label}`}
        emptyState={
          <SettingsEmptyState
            icon={<Spline size={16} />}
            title="No relationship types yet"
            hint="A relationship type is the label on a connection between two entities."
            action={{ label: "Add relationship type", onClick: () => setEditing("new") }}
            query={search.query}
            onClearQuery={search.clear}
          />
        }
      />
    </SettingsListPage>
  );
}
