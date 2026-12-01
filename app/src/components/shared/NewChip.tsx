/** Marks something an action will create that the reader did not enter as a
 *  record of its own: a related entity typed by title, a thesaurus value
 *  that its thesaurus lacks. Carbon, the data accent; the word carries the
 *  meaning, the colour only sets it apart from the value beside it. */
export function NewChip({ label = "new" }: { label?: string }) {
  return (
    <span data-component="NewChip" className="inline-flex w-fit shrink-0 px-1.5 text-meta font-medium rounded-md bg-carbon-tint text-carbon-label">
      {label}
    </span>
  );
}
