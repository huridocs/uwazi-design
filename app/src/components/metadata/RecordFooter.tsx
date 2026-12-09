import { useAtomValue } from "jotai";
import { languageAtom } from "../../atoms/language";
import { dateFormatAtom } from "../../atoms/settingsSingletons";
import { getEntity, type EntityIntake } from "../../data/entities";
import { getEntityProfile } from "../../data/entityProfiles";
import { formatRecordDate } from "../../utils/dates";
import { shortHash } from "../../utils/fileHash";
import { ProvenanceLine } from "../shared/ProvenanceLine";

/** The line that closes a record: when it was created, and when it was last
 *  edited if it ever was.
 *
 *  NOT a card and NOT a field. It says nothing about the entity's subject — it
 *  is provenance about the RECORD — so giving it a bordered card and an
 *  uppercase head would file it among the entity's own properties, which is
 *  where a reader would then look for it and be wrong. A quiet full-width line
 *  under everything is what it is.
 *
 *  It is also deliberately OUTSIDE the masonry rather than a `MasonryItem`. As a
 *  grid child it would be packed into a column like any other card and end up
 *  beside the last field instead of after the record; as a sibling of the grid
 *  it can only ever be last, which is the one thing this line has to be.
 *
 *  "Edited" appears only when there IS an edit date and it differs from the
 *  created one. A record created and never touched says so by saying less; a
 *  record whose two dates are the same day was not edited, it was made.
 *
 *  A record created in this session also carries its intake facts
 *  (`Entity.intake`): who created it, and on a `ProvenanceLine` where it came
 *  from (the uploaded file and its SHA-256, the row of a batch, the record a
 *  reference was made from). */
export function RecordFooter({ entityId }: { entityId: string }) {
  const language = useAtomValue(languageAtom);
  const datePattern = useAtomValue(dateFormatAtom);
  const entity = getEntity(entityId);
  const created = entity?.createdAt;
  if (!created) return null;
  const edited =
    entity?.updatedAt && entity.updatedAt !== created ? entity.updatedAt : undefined;
  const intake = entity?.intake;

  return (
    <footer data-component="RecordFooter" className="text-meta text-ink-tertiary pt-1 space-y-0.5">
      <p>
        <span data-part="created">
          Created <time dateTime={intake?.createdAt ?? created}>{formatRecordDate(created, datePattern)}</time>
          {intake && <> by {intake.createdBy}</>}
        </span>
        {edited && (
          <>
            {" · "}
            <span data-part="edited">
              Edited <time dateTime={edited}>{formatRecordDate(edited, datePattern)}</time>
            </span>
          </>
        )}
      </p>
      {intake && <IntakeSourceLine entityId={entityId} intake={intake} />}
    </footer>
  );
}

const others = (n: number, noun: string) => `${n.toLocaleString()} ${noun}${n === 1 ? "" : "s"}`;

/** Where a new record came from, as one `↳ from …` line. A record made on
 *  the form has none: the line under "Created … by …" says all there is. */
function IntakeSourceLine({ entityId, intake }: { entityId: string; intake: EntityIntake }) {
  const { source, batch } = intake;
  if (source.kind === "form") return null;
  if (source.kind === "batch")
    return (
      <ProvenanceLine label="from" className="flex-wrap">
        <span data-part="source">
          Batch entry, row {source.row}
          {batch ? ` of ${batch.size.toLocaleString()}` : ""}
        </span>
      </ProvenanceLine>
    );
  if (source.kind === "import")
    return (
      <ProvenanceLine label="from" className="flex-wrap">
        <span data-part="source" className="min-w-0 truncate">{source.filename}</span>
        <span>· row {source.row.toLocaleString()}</span>
      </ProvenanceLine>
    );
  if (source.kind === "reference") {
    const from = getEntity(source.fromEntityId);
    return (
      <ProvenanceLine label="from a reference in" className="flex-wrap">
        <span data-part="source" className="min-w-0 truncate">{from?.title ?? "another entity"}</span>
      </ProvenanceLine>
    );
  }
  const file = (getEntityProfile(entityId).files ?? []).find((f) => f.name === source.filename);
  return (
    <>
      <ProvenanceLine label="from" className="flex-wrap">
        <span data-part="source" className="min-w-0 truncate">{source.filename}</span>
        {batch && batch.size > 1 && <span>· uploaded with {others(batch.size - 1, "other file")}</span>}
      </ProvenanceLine>
      {/* Its own line: the hash wrapped behind the source read as a fragment. */}
      {file?.sha256 && (
        <p data-part="hash" title={`SHA-256 ${file.sha256}`} className="tabular-nums">
          SHA-256 {shortHash(file.sha256)}
        </p>
      )}
    </>
  );
}
