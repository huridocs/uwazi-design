/* The seeded "name from the other end" of each collection's relationship
 * types, by registry id: what a record reads when another record's link of
 * this type points at it ("succeeded" → "succeeded by"). Uwazi stores one
 * `type` per relationship and has no such label; this is the prototype's
 * addition (handoff/DATA-SEAMS.md). Settings › Relationship types edits it.
 *
 * Left out on purpose: types that read the same from both ends (conflicts
 * with, contradicts, synced with, Relacionado a), CEJIL's types no field or
 * reference uses (Multi Select, Sexo, Tipo, Estado, Descriptores, Medidas de
 * Protección), and the Sample's untyped fallback. A type without one names
 * its incoming groups by the source template and the field. Casing follows
 * each collection's own type names (Nepal and Las Vegas are lower case). */
import type { Corpus } from "./entityChanges";

export const RELATION_TYPE_INVERSES: Partial<Record<Corpus, Record<string, string>>> = {
  mock: {
    mentions: "Mentioned in",
    relates_to: "Related to",
    cites: "Cited by",
    refers_to: "Referred to by",
    victim: "Victim in",
    petitioner: "Petitioner in",
    respondent_state: "Respondent in",
    judgment_of: "Judgment of",
    signed_by: "Signed",
    nationality: "Nationals",
    member_of: "Members",
    hearing_of: "Hearing of",
  },
  nepal: {
    occurred_at: "scene of",
    organised_by: "organised",
    involved: "involved in",
    responded_by: "responded to",
    led_to: "caused by",
    part_of: "includes",
    member_of: "members",
    held_office: "held by",
    succeeded: "succeeded by",
    located_in: "contains",
    reports_on: "reported by",
    supports: "supported by",
    disputes: "disputed by",
    geolocates: "geolocated in",
    depicts: "shown in",
    documents: "documented in",
    published_in: "publishes",
    geolocated_by: "media geolocated",
    claimed_by: "claims",
    concerns: "subject of",
    issued_by: "issued",
    targets: "targeted by",
    in_response_to: "prompted",
    casualty_of: "casualties",
    incident_at: "incidents at",
    treated_at: "casualties treated",
  },
  vegas: {
    captures: "captured in",
    recorded_at: "recordings made here",
    depicts: "depicted in",
    derived_from: "source of",
    occurred_at: "scene of",
    fired_from: "shots fired from",
    part_of: "includes",
    followed_by: "preceded by",
    documents: "documented in",
    issued_by: "issued",
    supports: "supported by",
    disputes: "disputed by",
    supersedes: "replaced by",
    geolocated_by: "recordings positioned",
    synced_by: "recordings synced",
    published_in: "publishes",
  },
  cejil: {
    "58b2f3a35d59f31e1345b53f": "Causa", // CorteIDH (Causa › Documentos de la CorteIDH)
    "58b2f3a35d59f31e1345b540": "Causa", // CIDH (Causa › Documentos de la CIDH)
    "58b2f3a35d59f31e1345b541": "Voto separado en", // Votos separados
    "5ab920b0163b080aaa4430ec": "Organismos", // Paises
    "5ab920b1163b080aaa4430f3": "Intervino en", // Jueces intervinientes
    "5ab920b2163b080aaa4430fa": "Registros de este país", // País
    "5ab920b2163b080aaa4430fc": "Documentos de este mecanismo", // Mecanismo
    "5ab920b3163b080aaa44310f": "Firmó", // Firmantes
    "5ab920b5163b080aaa44311e": "Firmó voto separado", // Firmante Voto separado
    "5bda1b9179c9836e9331e41b": "Causa", // Geolocalización de los hechos del caso
  },
};

/* Types whose name says nothing about the role ("Cites", "Relacionado a"):
 * the outline lists their links after every other group, both ends in one
 * group under the type's name, with fewer rows open. Settings › Relationship
 * types sets it per type. Nepal, Las Vegas and Travesía name every type by
 * its role (Travesía's by the template it links to). */
export const RELATION_TYPE_GENERIC: Partial<Record<Corpus, string[]>> = {
  mock: ["mentions", "relates_to", "cites", "refers_to"],
  cejil: ["58b2f3a35d59f31e1345b53e"], // Relacionado a
};
