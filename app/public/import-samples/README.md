# Import samples

Files to try Import spreadsheet with (Create menu, "Import spreadsheet", or Tools, Import CSV).
Each holds rows that fit and rows that do not, on purpose.

| File | Collection, template | What it shows |
|---|---|---|
| `sample-court-cases.csv` | Sample, Court Case | `id` column (one update, one id of another template), a `__es` column, ISO and dd/mm/yyyy dates, a date that does not exist, unknown thesaurus values, `group::value`, relationship titles with `\|` (existing, new, part of a title), a row with no title, a column no property matches |
| `sample-documents-1250.csv` | Sample, Document | 1,250 rows: runs as a background import, with rows that fail |
| `sample-judgments.zip` | Sample, Judgment | `import.csv` with `file` and `attachments`, one file missing, one file in a folder |
| `cejil-audiencias.csv` | CEJIL, Audiencia | semicolon-separated, Spanish headers, multiselect with `\|`, a property with no grid column (País) |
| `nepal-casualties.csv` | Nepal, Casualty record | a required select left empty (Incomplete), a number that is not one |
| `nepal-locations.csv` | Nepal, Location | geolocation as `lat\|lon` and `lat, lon`, two that are not locations |
