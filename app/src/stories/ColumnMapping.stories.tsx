import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ColumnMapping, type MappingColumn } from "../components/shared/ColumnMapping";

/** Source columns placed on the properties here, one row each, with what
 *  their values would do before anything is placed. */
const TARGETS = [
  { id: "title", label: "Title*" },
  { id: "date", label: "Date*" },
  { id: "kind", label: "Kind" },
  { id: "case", label: "Case" },
  { id: "notes", label: "Notes" },
];

const COLUMNS: MappingColumn[] = [
  { name: "Title", samples: ["Statement 14", "Statement 15", "Ballistics report"], target: "title", report: { tone: "ok", text: "All 438 rows have a title." } },
  { name: "Date", samples: ["2019-03-12", "31/02/2019", "02/05/2019"], target: "date", mark: "remembered", report: { tone: "warn", text: "12 values are not dates; use dd/mm/yyyy. First: row 14, “31/02/2019”." } },
  { name: "Kind", samples: ["Testimony", "Expert", "Ocular"], target: "kind", report: { tone: "warn", text: "1 value is not in Kinds: “Ocular”." } },
  { name: "Case", samples: ["Case 12.045", "Case 13.110"], target: "case", report: { tone: "new", text: "1 new Case will be created: “Case 13.110”." } },
  { name: "Archive box", samples: ["Box 4", "Box 5"], target: "", report: { tone: "skip", text: "No property has this name." } },
];

function Demo({ columns }: { columns: MappingColumn[] }) {
  const [cols, setCols] = useState(columns);
  return (
    <ColumnMapping
      label="Columns of statements.csv"
      targets={TARGETS}
      columns={cols.map((c) =>
        c.name === "Kind" && c.report?.tone === "warn"
          ? {
              ...c,
              action: (
                <label className="inline-flex items-center gap-1.5 text-xs text-ink-secondary">
                  <input type="checkbox" className="w-3.5 h-3.5 accent-ink" /> Add it to Kinds
                </label>
              ),
            }
          : c,
      )}
      onTarget={(j, target) => setCols((prev) => prev.map((c, k) => (k === j ? { ...c, target, report: target ? { tone: "ok", text: "All values fit." } : { tone: "skip", text: "Not imported." } } : c)))}
    />
  );
}

const meta = {
  title: "Shared/ColumnMapping",
  component: ColumnMapping,
  parameters: { layout: "padded" },
  args: { label: "Columns of statements.csv", targets: TARGETS, columns: COLUMNS, onTarget: () => {} },
} satisfies Meta<typeof ColumnMapping>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { render: () => <Demo columns={COLUMNS} /> };

/** Without reports: only where each column goes. */
export const Minimal: Story = { render: () => <Demo columns={COLUMNS.slice(0, 3).map(({ report: _report, mark: _mark, ...c }) => c)} /> };

/** Nothing matched: every column is left out until a property is chosen. */
export const Empty: Story = {
  render: () => <Demo columns={["Column 1", "Column 2", "Column 3"].map((name, i) => ({ name, samples: [["a", "b"], ["12/03/2019"], []][i], target: "", report: { tone: "skip" as const, text: i === 2 ? "The column has no header." : "No property has this name." } }))} />,
};

/** Every report tone, and a long name and long values, which truncate. */
export const AllStates: Story = {
  render: () => (
    <Demo
      columns={[
        ...COLUMNS,
        { name: "Summary of the facts as recorded by the registry clerk at intake", samples: ["A very long first value that does not fit the column and is cut with an ellipsis", "Another"], target: "notes", report: { tone: "info", text: "3 rows have no value. Notes is required: they are created as Incomplete." } },
      ]}
    />
  ),
};
