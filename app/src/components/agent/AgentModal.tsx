import { useEffect, useRef, useState, Fragment, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { X, ChevronDown, ChevronRight, Plus, Search, Bell, ArrowUp } from "lucide-react";
import { searchTitles } from "../../utils/titleMatch";
import { UwaziLoader } from "../shared/UwaziLoader";
import { EntityPill } from "../shared/EntityPill";
import { SectionLabel } from "../shared/SectionLabel";
import {
  agentOpenAtom,
  agentScopeAtom,
  agentChainAtom,
  agentMessagesAtom,
  scopePresets,
  scopeLabels,
  sourceChain,
  shortcutLabel,
  type ContextSource,
  type ScopeId,
  type ChainNode,
  type NodeKind,
  type AgentMessage,
} from "../../atoms/agent";
import { appViewAtom, type AppView } from "../../atoms/navigation";

const VIEW_LABEL: Record<AppView, string> = {
  entity: "Library",
  library: "Library",
  settings: "Settings",
  "import-csv": "Import CSV",
  catalog: "Component catalog",
  login: "Log in",
  "set-password": "Set password",
  "unlock-account": "Unlock account",
};
import { languageAtom } from "../../atoms/language";
import { selectedRefIdsAtom } from "../../atoms/filters";
import { currentPageAtom } from "../../atoms/selection";
import { referencesAtom, referencesFor } from "../../atoms/references";
import { filesAtom } from "../../atoms/files";
import { entitiesAtom } from "../../atoms/entities";
import { tasksAtom } from "../../atoms/notifications";
import { focusedEntityIdAtom } from "../../atoms/focusedEntity";
import { libraryOpenEntityIdAtom } from "../../atoms/library";
import { libraryEntitiesAtom, libraryTypesAtom } from "../../atoms/dataSource";
import { getEntity, getEntityType } from "../../data/entities";
import { getEntityProfile } from "../../data/entityProfiles";
import { relationTypes, type Reference } from "../../data/references";
import type { MetadataField } from "../../data/metadata";
import { useFocusTrap } from "../../hooks/useFocusTrap";
import { useOverlayLayer } from "../../hooks/useOverlayLayer";
import { breakpointAtom } from "../../atoms/viewport";
import { MobileBottomSheet } from "../layout/MobileBottomSheet";
import { CloseAllButton } from "../layout/CloseAllButton";

interface Chip {
  source: ContextSource;
  label: string;
  value: string;
}

export function AgentModal() {
  const [open, setOpen] = useAtom(agentOpenAtom);
  // Phones draw Bert as a bottom sheet, which brings its own focus trap,
  // layer and Escape.
  const mobile = useAtomValue(breakpointAtom) === "mobile";
  const trapRef = useFocusTrap<HTMLDivElement>(open && !mobile);
  const { isTopNow } = useOverlayLayer(open && !mobile);
  const [scope, setScope] = useAtom(agentScopeAtom);
  const [chainNodes, setChainNodes] = useAtom(agentChainAtom);
  const [messages, setMessages] = useAtom(agentMessagesAtom);
  const appView = useAtomValue(appViewAtom);
  const language = useAtomValue(languageAtom);
  const selectedRefIds = useAtomValue(selectedRefIdsAtom);
  const currentPage = useAtomValue(currentPageAtom);
  const references = useAtomValue(referencesAtom);
  const files = useAtomValue(filesAtom);
  const entities = useAtomValue(entitiesAtom);
  const setTasks = useSetAtom(tasksAtom);

  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [focused, setFocused] = useState(false);
  const threadRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<number | null>(null);

  useEffect(() => () => { if (streamRef.current) window.clearTimeout(streamRef.current); }, []);

  // ⌘K / Ctrl-K toggles from anywhere; Escape closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === "Escape" && open && !mobile && isTopNow()) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, mobile, setOpen, isTopNow]);

  useEffect(() => {
    if (open) threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight });
  }, [messages, thinking, open]);

  // Resolve the enabled sources against the live app state. Everything Bert
  // says is grounded in the FOCUSED entity's real profile (CEJIL-aware), not
  // the static sample document.
  // One label per view. The chained ternary sent every view it didn't name,
  // the Library and Settings included, to "Component catalog" (M24).
  const viewLabel = VIEW_LABEL[appView];
  // The record Bert is about: the one open in the entity view, or the one the
  // Library previews in its drawer. With neither, Bert is about the Library
  // and the chain ends there (UX audit M10: it named a record nobody opened).
  const focusedId = useAtomValue(focusedEntityIdAtom);
  const previewedId = useAtomValue(libraryOpenEntityIdAtom);
  const subjectId = appView === "entity" ? focusedId : appView === "library" ? previewedId : null;
  const libraryEntities = useAtomValue(libraryEntitiesAtom);
  const libraryTypes = useAtomValue(libraryTypesAtom);
  const focusedEntity = subjectId ? getEntity(subjectId) : undefined;
  const focusedProfile = getEntityProfile(subjectId ?? focusedId);
  const docTitle =
    focusedProfile.document?.[language]?.title ?? focusedEntity?.title ?? "Untitled document";

  // Grounding target: the LAST entity attached to the context chain wins over
  // the subject — attaching "Entity…" via + Add genuinely retargets
  // what Bert answers about, not just the chip row.
  const attachedEntityNode = [...chainNodes].reverse().find((n) => n.kind === "entity");
  const groundId = attachedEntityNode?.refId ?? subjectId ?? focusedId;
  /** Whether Bert has a record to talk about; without one it answers about the Library. */
  const hasSubject = !!(attachedEntityNode || subjectId);
  const groundEntity = getEntity(groundId);
  const groundProfile = getEntityProfile(groundId);
  const scopedRefs = referencesFor(groundId, references);
  const scalarFields = (groundProfile.metadata[language] ?? []).filter(
    (f): f is MetadataField => f.type !== "relationship" && !!f.value?.trim(),
  );
  const resolve = (s: ContextSource): Chip | null => {
    switch (s) {
      case "view":
        return { source: s, label: "View", value: viewLabel };
      case "document":
        return subjectId ? { source: s, label: "Document", value: docTitle } : null;
      case "selection":
        return selectedRefIds.size > 0
          ? { source: s, label: "Selection", value: `${selectedRefIds.size} reference${selectedRefIds.size > 1 ? "s" : ""}` }
          : null;
      case "library":
        return { source: s, label: "Library", value: "Whole library" };
    }
  };
  // Context is a narrowing chain along `sourceChain` (broad → narrow). The
  // selection link is appended automatically when working on a document and
  // something is selected.
  const effectiveSources: ContextSource[] = [...scopePresets[scope]];
  if ((scope === "auto" || scope === "document") && selectedRefIds.size > 0) {
    effectiveSources.push("selection");
  }
  const scopeChips = sourceChain
    .filter((s) => effectiveSources.includes(s))
    .map(resolve)
    .filter((c): c is Chip => c !== null);
  const scopeText = scopeLabels[scope];

  // Dynamically chained nodes (deeper scope / facets / attachments).
  const nodeMeta = (n: ChainNode): { label: string; value: string } => {
    switch (n.kind) {
      case "page": return { label: "Page", value: `Page ${currentPage}` };
      case "selection": return { label: "Selection", value: `${selectedRefIds.size} ref${selectedRefIds.size !== 1 ? "s" : ""}` };
      case "template": return { label: "Template", value: "Structure" };
      case "connections": return { label: "Relationships", value: `${references.length}` };
      case "files": return { label: "Files", value: `${files.length}` };
      case "entity": return { label: "Entity", value: n.title ?? "Entity" };
      case "file": return { label: "File", value: n.title ?? "File" };
    }
  };
  const hasKind = (k: NodeKind) => chainNodes.some((n) => n.kind === k);
  const addNode = (kind: NodeKind, extra?: { refId: string; title: string }) =>
    setChainNodes((prev) => [...prev, { uid: `${kind}-${Date.now()}`, kind, ...extra }]);
  const removeNode = (uid: string) => setChainNodes((prev) => prev.filter((n) => n.uid !== uid));

  // The full context chain Bert sees: scope spine + appended nodes.
  const chain = [
    ...scopeChips.map((c) => ({
      key: c.source,
      label: c.label,
      value: c.source === "document" ? shortDoc(c.value) : c.value,
      uid: null as string | null,
    })),
    ...chainNodes.map((n) => {
      const m = nodeMeta(n);
      return { key: n.uid, label: m.label, value: m.value, uid: n.uid };
    }),
  ];
  const sendActive = focused || input.trim().length > 0;

  // Replies are still MOCK (no model behind them) but grounded in the focused
  // entity's real data — its metadata fields, its actual connections, real
  // snippets — so the prototype demos what a wired agent would say.
  const docShort = shortDoc(docTitle);
  const ctx = chain.length ? chain.map((c) => c.value).join(" › ") : "no context";
  const entityLabel = groundEntity?.title ?? docShort;
  const typeName = groundEntity ? getEntityType(groundEntity.typeId)?.name : undefined;

  // With no record open or previewed: the Library's answers (find, count,
  // filter) over the collection shown, matched on title, country and the
  // card's values.
  const libraryReplyFor = (q: string): string => {
    const STOP = new Set(["how", "many", "much", "what", "which", "where", "when", "find", "show", "list", "count", "cases", "case", "records", "record", "involve", "involving", "about", "mention", "with", "from", "that", "this", "there", "have", "does", "filter", "only", "the", "and", "for", "are", "in", "of", "to", "a"]);
    const words = (q.match(/[\p{L}\p{N}][\p{L}\p{N}.'-]*/gu) ?? []).filter(
      (t) => t.length > 2 && !STOP.has(t.toLowerCase()),
    );
    const terms = words.map((t) => t.toLowerCase());
    const textOf = (e: (typeof libraryEntities)[number]) =>
      [e.title, e.country ?? "", ...(e.fields ?? []).map((f) => String(f.value ?? ""))].join(" ").toLowerCase();
    const matches = terms.length ? libraryEntities.filter((e) => terms.every((t) => textOf(e).includes(t))) : [];
    const named = words.length ? `“${words.join(" ")}”` : "";
    if (/how many|count|number of/i.test(q)) {
      if (!terms.length) return `The Library holds ${libraryEntities.length.toLocaleString()} records. Name a country, a person or a subject and I'll count those.`;
      return `${matches.length.toLocaleString()} of the Library's ${libraryEntities.length.toLocaleString()} records mention ${named}. Search for it to see them, or ask me to list them.`;
    }
    if (/filter|narrow|only/i.test(q)) {
      const byType = libraryTypes
        .map((t) => ({ name: t.name, n: libraryEntities.filter((e) => e.typeId === t.id).length }))
        .filter((t) => t.n > 0)
        .sort((a, b) => b.n - a.n)
        .slice(0, 4)
        .map((t) => `• ${t.name}: ${t.n.toLocaleString()}`);
      return `The Filters tab in the drawer narrows the Library by template, country, date and the template's own fields. The largest templates here:\n\n${byType.join("\n")}\n\nTell me what to keep and I'll say which filters to set.`;
    }
    if (/find|search|similar|related|cases?|list|show/i.test(q) && terms.length) {
      if (!matches.length) return `Nothing in the Library mentions ${named}. Try other words, or a shorter form of the name.`;
      const rows = matches.slice(0, 5).map((e) => {
        const t = getEntityType(e.typeId)?.name;
        return `• ${e.title}${t ? ` (${t})` : ""}`;
      });
      return `${matches.length.toLocaleString()} record${matches.length === 1 ? "" : "s"} mention ${named}${matches.length > 5 ? "; the first five" : ""}:\n\n${rows.join("\n")}\n\nOpen one, and I can work on it with you.`;
    }
    if (/summar|gist|tl;?dr|document|re-?process|extract|metadata|fields?/i.test(q)) {
      return "No record is open. Open one or preview it in the Library, and I'll work on that record.";
    }
    return `Working across the Library: ${libraryEntities.length.toLocaleString()} records. Ask me to find, count or filter them.`;
  };

  const replyFor = (q: string): string => {
    if (!hasSubject) return libraryReplyFor(q);
    // Top connected entities by evidence, from the entity's real references.
    const topRelated = (n: number) => {
      const byTarget = new Map<string, Reference[]>();
      for (const r of scopedRefs) {
        const list = byTarget.get(r.targetEntityId) ?? [];
        list.push(r);
        byTarget.set(r.targetEntityId, list);
      }
      return [...byTarget.entries()]
        .sort((a, b) => b[1].length - a[1].length)
        .slice(0, n)
        .map(([id, refs]) => {
          const e = getEntity(id);
          const t = e ? getEntityType(e.typeId)?.name : undefined;
          return `• ${e?.title ?? id}${t ? ` (${t}` : ""}${t ? ` · ${refs.length} reference${refs.length !== 1 ? "s" : ""})` : ""}`;
        });
    };

    if (/summar|gist|tl;?dr|overview/i.test(q)) {
      const longField = scalarFields.find((f) => (f.value?.length ?? 0) > 120);
      const shortFields = scalarFields.filter((f) => f !== longField).slice(0, 3);
      const lines = [
        `Here's the short version of ${entityLabel}${typeName ? ` (${typeName})` : ""}:`,
        "",
        ...(longField ? [`${longField.value!.split(/(?<=\.)\s/)[0]}`, ""] : []),
        ...shortFields.map((f) => `• ${f.label}: ${f.value}`),
        `• ${scopedRefs.length} connection${scopedRefs.length !== 1 ? "s" : ""} in scope`,
        "",
        "Want me to expand any of these?",
      ];
      return lines.join("\n");
    }
    if (/find|search|related|similar|cases?/i.test(q)) {
      const related = topRelated(3);
      if (related.length === 0)
        return `Searching ${ctx}… ${entityLabel} has no relationships yet — link an entity first and I'll trace outward from there.`;
      return `Searching ${ctx}… the most-evidenced relationships of ${entityLabel}:\n\n${related.join("\n")}\n\nOpen any of them, or refine the search?`;
    }
    if (/extract|metadata|fields?|fill/i.test(q)) {
      if (scalarFields.length === 0)
        return `${entityLabel} has no filled metadata fields yet. Point me at a document and I can propose values for the template.`;
      const rows = scalarFields
        .slice(0, 5)
        .map((f) => `• ${f.label} — ${f.value!.length > 80 ? `${f.value!.slice(0, 77)}…` : f.value}`);
      return `The filled fields on ${entityLabel}:\n\n${rows.join("\n")}\n\nI can write updates straight into the template; just confirm.`;
    }
    if (/inherit|provenance|derived|\bvia\b|rollup/i.test(q)) {
      const relFields = (groundProfile.metadata[language] ?? []).filter(
        (f) => f.type === "relationship",
      );
      const inheriting = relFields.filter(
        (f) => f.inheritProperty || (f.inheritPath?.length ?? 0) > 0 || f.inheritLeaf,
      );
      if (inheriting.length === 0)
        return `${entityLabel} has no inheriting fields — its relationship fields are plain links. Connect it to a template with inherited properties and I'll trace the values.`;
      const rows = inheriting.map((f) => {
        const what = f.inheritLabel ?? f.inheritLeaf ?? f.inheritProperty;
        const hops = f.inheritPath?.length
          ? ` via ${f.inheritPath.map((s) => s.label ?? s.relationType).join(" → ")}`
          : "";
        const n = f.connectedEntityIds.length;
        return `• ${f.label} inherits ${what}${hops} from ${n} connected entit${n === 1 ? "y" : "ies"}${f.reduce ? ` (rolled up as ${f.reduce})` : ""}`;
      });
      return `Inherited values on ${entityLabel} resolve live from the graph — nothing is stored:\n\n${rows.join("\n")}\n\nEach value carries its provenance trail; click "via …" on a row to walk it.`;
    }
    if (/relationship|connect|graph|link/i.test(q)) {
      const byType = new Map<string, number>();
      for (const r of scopedRefs) byType.set(r.relationType, (byType.get(r.relationType) ?? 0) + 1);
      const parts = [...byType.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([t, n]) => `${n} ${relationTypes.find((rt) => rt.id === t)?.label ?? t}`);
      const entityCount = new Set(scopedRefs.map((r) => r.targetEntityId)).size;
      return `Tracing relationships for ${entityLabel}: ${scopedRefs.length} reference${scopedRefs.length !== 1 ? "s" : ""} across ${entityCount} entit${entityCount === 1 ? "y" : "ies"}${parts.length ? ` — ${parts.join(", ")}` : ""}. The graph view has the full picture; want me to group it by relationship type?`;
    }
    return `Working in context of ${ctx}. I'd ground my answer in the documents in scope and cite the passages as I go, then summarise what I find.`;
  };

  // Stream a reply in token by token so it feels like Bert is typing.
  const stream = (full: string) => {
    setThinking(false);
    const id = `a-${Date.now()}`;
    setMessages((prev) => [...prev, { id, role: "agent", text: "" }]);
    const tokens = full.split(/(\s+)/);
    let i = 0;
    const step = () => {
      i += 2;
      const partial = tokens.slice(0, i).join("");
      setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, text: partial } : m)));
      if (i < tokens.length) streamRef.current = window.setTimeout(step, 26);
    };
    step();
  };

  const send = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setMessages((prev) => [...prev, { id: `u-${prev.length}-${trimmed.length}`, role: "user", text: trimmed }]);
    setInput("");
    setThinking(true);
    if (streamRef.current) window.clearTimeout(streamRef.current);

    const isTask = hasSubject && /re-?process|reprocess|re-?run|re-?index/i.test(trimmed);
    const delay = 500 + Math.round(Math.random() * 500);
    window.setTimeout(() => {
      if (isTask) {
        setTasks((prev) => [
          ...prev,
          { id: `agent-${prev.length}-${docTitle.length}`, label: "Re-processing document", detail: docTitle, current: 0, total: 100 },
        ]);
        stream(`On it — I've started re-processing “${docShort}”. You can close this; I'll keep working and you can track progress in your notifications.`);
      } else {
        stream(replyFor(trimmed));
      }
    }, delay);
  };

  if (!open && !mobile) return null;

  // A record's suggestions when there is one; the Library's otherwise.
  const libraryCountry = libraryEntities.find((e) => e.country)?.country;
  const suggestions = hasSubject
    ? ["Summarize this document", "Find related cases", "Re-process this document"]
    : [
        libraryCountry ? `Find records about ${libraryCountry}` : "Find records about a country",
        libraryCountry ? `How many records involve ${libraryCountry}?` : "How many records are there?",
        "Which filters narrow this down?",
      ];

  const contextRow = (
    <div data-part="context" className="flex items-center gap-1.5 flex-wrap pb-2.5">
      <Dropdown
        trigger={
          <span
            data-gutter-align="box"
            className="inline-flex items-center gap-1 h-6 px-1.5 text-meta font-medium text-ink-secondary rounded-md hover:bg-warm transition-colors"
          >
            <span className="text-ink-tertiary">Context</span>
            <span className="text-ink font-semibold">{scopeText}</span>
            <ChevronDown size={11} className="text-ink-muted" aria-hidden />
          </span>
        }
      >
        {(close) => (
          <div data-part="scope-menu" className="py-1">
            {(Object.keys(scopePresets) as ScopeId[]).map((id) => (
              <button
                type="button"
                key={id}
                data-state={id === scope ? "active" : "inactive"}
                onClick={() => {
                  setScope(id);
                  close();
                }}
                className={`flex w-full px-3 py-1.5 text-xs transition-colors ${
                  id === scope ? "font-semibold text-ink bg-warm" : "text-ink-secondary hover:bg-warm"
                }`}
              >
                {scopeLabels[id]}
              </button>
            ))}
          </div>
        )}
      </Dropdown>

      {chain.length > 0 && <span className="w-px h-3.5 bg-border" aria-hidden />}

      {/* The full context chain (scope spine + appended nodes), broad →
          narrow. Appended nodes can be removed; scope nodes follow the
          selector. */}
      {chain.map((chip, i) => (
        <Fragment key={chip.key}>
          {i > 0 && <ChevronRight size={12} className="text-ink-muted shrink-0" aria-hidden />}
          <span
            data-part="context-chip"
            title={`${chip.label}: ${chip.value}`}
            className={`inline-flex items-center gap-1 h-6 ps-2 text-meta rounded-md bg-carbon-tint/50 ${
              chip.uid ? "pe-0.5" : "pe-2"
            }`}
          >
            <span className="text-carbon font-semibold">{chip.label}</span>
            <span className="text-ink-secondary truncate max-w-[10rem]">{chip.value}</span>
            {chip.uid && (
              <button
                type="button"
                data-part="context-chip-remove"
                onClick={() => removeNode(chip.uid!)}
                className="flex items-center justify-center w-4 h-4 rounded text-carbon/50 hover:text-carbon hover:bg-carbon/10 transition-colors"
                aria-label={`Remove ${chip.label}`}
              >
                <X size={11} aria-hidden />
              </button>
            )}
          </span>
        </Fragment>
      ))}

      {/* Dynamic chaining: append a deeper scope step, a facet, or an item. */}
      <Dropdown
        trigger={
          <span className="inline-flex items-center gap-0.5 h-6 px-1.5 text-meta font-medium text-ink-tertiary rounded-md hover:bg-warm hover:text-ink-secondary transition-colors">
            <Plus size={12} aria-hidden /> Add
          </span>
        }
      >
        {(close) => (
          <AddMenu
            close={close}
            hasKind={hasKind}
            hasSelection={selectedRefIds.size > 0}
            entities={entities}
            files={files}
            onAdd={(kind, extra) => addNode(kind, extra)}
          />
        )}
      </Dropdown>
    </div>
  );

  const thread = (
    <>
      {/* Thread — role="log" + polite live region so streamed replies are
          announced to screen readers as they arrive. */}
      <div
        ref={threadRef}
        role="log"
        aria-live="polite"
        data-part="thread"
        className="bleed flex-1 overflow-y-auto py-4 min-h-[11rem]"
      >
        {messages.length === 0 ? (
          <div data-part="empty" className="h-full flex flex-col items-center justify-center text-center gap-2.5 py-6">
            <div className="flex items-center justify-center w-9 h-9 rounded-full bg-warm">
              <BertMark px={10} gap={3} />
            </div>
            <p className="text-sm font-semibold text-ink">Hi, I'm Bert.</p>
            <p className="text-xs text-ink-tertiary max-w-[19rem] leading-relaxed">
              A friendly hand for serious work — I'll act in the context shown above.
            </p>
            <div data-part="suggestions" className="flex flex-col gap-1 w-full max-w-[20rem] mt-1">
              {suggestions.map((s) => (
                <button
                  type="button"
                  key={s}
                  onClick={() => send(s)}
                  className="px-3 py-2 text-tab text-ink-secondary bg-warm hover:bg-parchment hover:text-ink rounded-lg transition-colors text-start"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ol data-part="messages" className="flex flex-col gap-4">
            {messages.map((m) => (
              <MessageBubble key={m.id} message={m} />
            ))}
            {thinking && (
              <li data-part="thinking" className="flex items-center gap-2">
                <div className="flex items-center justify-center w-6 h-6 rounded-full bg-warm shrink-0">
                  <BertMark px={6} gap={2} />
                </div>
                <div className="flex items-center gap-1 px-3 h-9 bg-warm/60 rounded-2xl rounded-tl-md">
                  {[0, 0.15, 0.3].map((d) => (
                    <span
                      key={d}
                      className="agent-dot w-1.5 h-1.5 rounded-full bg-carbon"
                      style={{ animationDelay: `${d}s` }}
                    />
                  ))}
                </div>
              </li>
            )}
          </ol>
        )}
      </div>
    </>
  );

  const composer = (
    <div data-part="composer" className="pt-2 pb-5 shrink-0">
      <div className="flex items-center gap-2 bg-warm border border-border-soft rounded-xl pl-3.5 pr-2 py-2 focus-within:ring-2 focus-within:ring-carbon/20 focus-within:border-carbon/30 transition-shadow">
        <textarea
          // Not on phones: the sheet is mounted while closed, and focus there
          // would raise the keyboard over the suggestions.
          autoFocus={!mobile}
          aria-label="Message Bert"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(input);
            }
          }}
          rows={1}
          placeholder="Ask Bert anything, or describe a task…"
          className="flex-1 bg-transparent text-sm text-ink placeholder:text-ink-muted resize-none focus:outline-none max-h-32 py-0.5"
        />
        {/* Send: active while the input is focused or has text; the Uwazi
            mark animates while Bert is thinking. preventDefault on mousedown
            keeps the textarea focused through the click. */}
        <button
          type="button"
          data-part="send"
          data-state={thinking ? "thinking" : "idle"}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => send(input)}
          className={`flex items-center justify-center w-7 h-7 rounded-lg transition-colors shrink-0 ${
            sendActive ? "bg-ink hover:bg-ink/90" : "bg-vellum"
          }`}
          aria-label="Send"
        >
          {thinking ? (
            <UwaziLoader size="xs" color={sendActive ? "white" : "muted"} animate />
          ) : (
            <ArrowUp size={15} className={sendActive ? "text-paper" : "text-ink-muted"} aria-hidden />
          )}
        </button>
      </div>
      <p data-part="note" className="mt-1.5 flex items-center gap-1 text-meta text-ink-tertiary">
        <Bell size={10} aria-hidden /> Long-running tasks keep running in notifications after you close this.
      </p>
    </div>
  );

  const identity = (
    /* Bert's mark, the two Uwazi squares (seal above carbon), in a tight
       lockup with the name. */
    <div data-part="identity" className="flex items-center gap-1.5">
      <span className="flex items-center">
        <BertMark px={6} gap={2} entrance />
      </span>
      <h2 id="agent-modal-title" data-part="title" className="text-sm font-semibold text-ink leading-none">Bert</h2>
    </div>
  );

  /* Phones: a bottom sheet on the sheet stack, as every nested view there.
     It opens at full height, so the thread has room above the keyboard, and
     the composer sits at the sheet's foot. The sheet owns the scrim, the
     focus trap, Escape and the drag handle; it stays mounted while closed
     (inert), so it slides both ways. */
  if (mobile)
    return (
      <MobileBottomSheet open={open} onClose={() => setOpen(false)} bare ariaLabel="Bert" defaultSnap="full">
        {(chrome) => (
          <div data-component="AgentModal" data-variant="sheet" data-gutter-host className="gutter-host-rail h-full flex flex-col">
            <div data-part="header" className="bleed shrink-0 border-b border-border-soft">
              <div data-part="title-bar" className="flex items-center gap-2 h-11">
                {chrome.back}
                {identity}
                {chrome.upper ? (
                  <span className="ms-auto flex"><CloseAllButton onClick={chrome.close} /></span>
                ) : (
                  <button
                    type="button"
                    data-part="close"
                    onClick={chrome.close}
                    className="touch-target ms-auto flex items-center justify-center w-7 h-7 rounded-md text-ink-muted hover:bg-warm hover:text-ink-secondary transition-colors"
                    aria-label="Close Bert"
                    data-gutter-align="box"
                  >
                    <X size={17} aria-hidden />
                  </button>
                )}
              </div>
              {contextRow}
            </div>
            {thread}
            {composer}
          </div>
        )}
      </MobileBottomSheet>
    );

  return (
    // Tablets and desktops: a landscape panel anchored to the lower third.
    <div data-component="AgentModal" className="fixed inset-0 z-[80] flex items-end justify-center p-4 pb-[calc(8vh+var(--kb,0px))]">
      {/* Scrim */}
      <div data-part="scrim" className="absolute inset-0 bg-ink/30 animate-agent-scrim" onClick={() => setOpen(false)} aria-hidden />

      {/* Panel. "Bert" — named in tribute to a long-time HURIDOCS member. */}
      <div
        ref={trapRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="agent-modal-title"
        data-part="panel"
        // The rail-tier gutter host (20px). The header zone and the thread are
        // `bleed` bands, so the rule and the scrollbar reach the panel edge.
        data-gutter-host
        className="gutter-host-rail relative w-full max-w-[46rem] max-h-[min(70vh,34rem)] bg-paper border border-border rounded-xl shadow-2xl flex flex-col animate-agent-modal overflow-hidden"
      >
        {/* Header + context (one calm top zone) */}
        <div data-part="header" className="bleed shrink-0 border-b border-border-soft">
          <div data-part="title-bar" className="flex items-center gap-2 h-11">
            {identity}
            <kbd data-part="shortcut" className="[@media(pointer:coarse)]:hidden px-1.5 py-0.5 text-meta font-medium text-ink-tertiary bg-warm rounded leading-none">{shortcutLabel}</kbd>
            <button
              type="button"
              data-part="close"
              onClick={() => setOpen(false)}
              className="ms-auto flex items-center justify-center w-7 h-7 rounded-md text-ink-muted hover:bg-warm hover:text-ink-secondary transition-colors"
              aria-label="Close Bert"
              data-gutter-align="box"
            >
              <X size={17} aria-hidden />
            </button>
          </div>
          {contextRow}
        </div>
        {thread}
        {composer}
      </div>
    </div>
  );
}

/** The "+ Add" menu for dynamic chaining — deepen the scope, attach a facet of
 *  the current entity, or attach a specific entity/file (with a search picker). */
function AddMenu({
  close,
  hasKind,
  hasSelection,
  entities,
  files,
  onAdd,
}: {
  close: () => void;
  hasKind: (k: NodeKind) => boolean;
  hasSelection: boolean;
  entities: { id: string; title: string; typeId: string }[];
  files: { id: string; name: string }[];
  onAdd: (kind: NodeKind, extra?: { refId: string; title: string }) => void;
}) {
  const [mode, setMode] = useState<"root" | "entity" | "file">("root");
  const [q, setQ] = useState("");

  if (mode === "entity" || mode === "file") {
    const isEntity = mode === "entity";
    const items = isEntity
      ? searchTitles(q, entities, (e) => e.title).slice(0, 40)
      : files.filter((f) => f.name.toLowerCase().includes(q.toLowerCase())).slice(0, 40);
    return (
      <div data-component="AddMenu" data-state={mode} className="w-64">
        <div data-part="search" className="relative border-b border-border-soft">
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Search ${isEntity ? "entities" : "files"}…`}
            aria-label={`Search ${isEntity ? "entities" : "files"}`}
            className="w-full h-8 pl-3 pr-8 text-xs bg-paper placeholder:text-ink-muted focus:outline-none"
          />
          <Search size={13} className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden />
        </div>
        <div data-part="results" className="max-h-50 overflow-auto py-1">
          {items.length === 0 ? (
            <div data-part="empty" className="px-3 py-2 text-xs text-ink-tertiary">No matches.</div>
          ) : (
            items.map((it) => (
              <button
                type="button"
                key={it.id}
                onClick={() => {
                  onAdd(isEntity ? "entity" : "file", {
                    refId: it.id,
                    title: isEntity ? (it as { title: string }).title : (it as { name: string }).name,
                  });
                  close();
                }}
                className="flex items-center gap-2 w-full px-3 py-1.5 text-xs text-start text-ink-secondary hover:bg-warm transition-colors"
              >
                {isEntity ? (
                  <EntityPill typeId={(it as { typeId: string }).typeId} label={(it as { title: string }).title} />
                ) : (
                  <span className="truncate">{(it as { name: string }).name}</span>
                )}
              </button>
            ))
          )}
        </div>
        <button
          type="button"
          data-part="back"
          onClick={() => { setMode("root"); setQ(""); }}
          className="w-full px-3 py-1.5 text-meta text-ink-tertiary hover:bg-warm border-t border-border-soft text-start"
        >
          ← Back
        </button>
      </div>
    );
  }

  const item = (label: string, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full px-3 py-1.5 text-xs text-ink-secondary hover:bg-warm transition-colors"
    >
      {label}
    </button>
  );
  const groupLabel = (t: string) => (
    <SectionLabel className="px-3 pt-1.5 pb-1">{t}</SectionLabel>
  );

  return (
    <div data-component="AddMenu" data-state="root" className="w-52 py-1">
      {groupLabel("Deepen")}
      {!hasKind("page") && item("Page", () => { onAdd("page"); close(); })}
      {hasSelection && !hasKind("selection") && item("Selection", () => { onAdd("selection"); close(); })}
      {groupLabel("Facets")}
      {!hasKind("template") && item("Template", () => { onAdd("template"); close(); })}
      {!hasKind("connections") && item("Relationships", () => { onAdd("connections"); close(); })}
      {!hasKind("files") && item("Files", () => { onAdd("files"); close(); })}
      {groupLabel("Attach")}
      {item("Entity…", () => setMode("entity"))}
      {item("File…", () => setMode("file"))}
    </div>
  );
}

/** Bert's identity mark — the two Uwazi squares, Seal above Carbon. */
function BertMark({ px = 6, gap = 2, entrance = false }: { px?: number; gap?: number; entrance?: boolean }) {
  return (
    <span data-component="BertMark" className="inline-flex flex-col" style={{ gap }} aria-hidden>
      <span
        className={`rounded-[2px] bg-seal ${entrance ? "animate-fade-in-up" : ""}`}
        style={{ width: px, height: px, ...(entrance ? { animationDelay: "0.03s", animationFillMode: "both" } : {}) }}
      />
      <span
        className={`rounded-[2px] bg-carbon ${entrance ? "animate-fade-in-up" : ""}`}
        style={{ width: px, height: px, ...(entrance ? { animationDelay: "0.12s", animationFillMode: "both" } : {}) }}
      />
    </span>
  );
}

/** Shorten a long document title for a context chip (keep the case name). */
function shortDoc(title: string): string {
  const parts = title.split(" — ");
  const pick = parts.find((p) => /\bv\.?\b|vs\.?|Case/i.test(p)) ?? parts[0];
  return pick.replace(/^Case of\s+/i, "").trim();
}

function MessageBubble({ message }: { message: AgentMessage }) {
  if (message.role === "user") {
    return (
      <li data-component="MessageBubble" data-variant="user" className="flex justify-end">
        <div data-part="text" className="max-w-[82%] px-3 py-2 text-sm text-ink bg-parchment rounded-2xl rounded-br-md">
          {message.text}
        </div>
      </li>
    );
  }
  return (
    <li data-component="MessageBubble" data-variant="agent" className="flex items-start gap-2">
      <div data-part="avatar" className="flex items-center justify-center w-6 h-6 rounded-full bg-warm shrink-0 mt-1.5">
        <BertMark px={6} gap={2} />
      </div>
      <div data-part="text" className="max-w-[86%] px-3 py-2 text-sm text-ink leading-relaxed whitespace-pre-line bg-warm/60 rounded-2xl rounded-tl-md">
        {message.text}
      </div>
    </li>
  );
}

/** Popover for the context controls. Rendered in a portal + clamped to the
 *  viewport so it's never clipped by the modal's `overflow-hidden` or pushed
 *  off an edge. */
function Dropdown({
  trigger,
  children,
}: {
  trigger: ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const MENU_W = 160;
    const place = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (!r) return;
      const left = Math.max(8, Math.min(r.left, window.innerWidth - MENU_W - 8));
      setPos({ top: r.bottom + 4, left });
    };
    place();
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node) && !btnRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        data-component="Dropdown"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {trigger}
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            data-part="dropdown-menu"
            style={{ position: "fixed", top: pos.top, left: pos.left, zIndex: 90 }}
            className="min-w-[10rem] bg-paper border border-border rounded-lg shadow-lg overflow-hidden"
          >
            {children(() => setOpen(false))}
          </div>,
          document.body,
        )}
    </>
  );
}
