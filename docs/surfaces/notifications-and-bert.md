# Notifications and Bert

Part of the conventions in the root `CLAUDE.md` (vocabulary, layout, accessibility apply here too).

- `Beacon` (navbar right cluster) is the indicator; `NotificationsSlideOver` is the log.
  - Beacon: a `rounded-md bg-warm` button with no edge, showing the `UwaziLoader` mark coloured by
    the most urgent unread item (seal, amber, carbon, ink), animated only while a task runs. It
    expands for a new task, on hover and on a flash, and collapses on phones.
  - Drawer: Tasks (`tasksAtom`) then notifications grouped New / Today / Earlier, cards
    tinted by kind, Retry on errors, Mark read, dismiss, Clear all. Opening does not mark read.
  - Toasts: the Beacon drains `toastsAtom` into notifications. `ToastContainer` renders only in
    the catalog.
- Bert (`components/agent/AgentModal.tsx`, `atoms/agent.ts`): "Ask Bert" or ⌘K / Ctrl K. The name
  shows in the UI; code keeps `agent*`. Identity is `BertMark` (two squares); `UwaziLoader` means
  working. Replies are mocked and streamed. Context is a narrowing chain (`agentScopeAtom`,
  `agentChainAtom`). Dropdowns portal because the modal clips.
- On phones Bert is a `MobileBottomSheet` on the sheet stack (`bare`, full height, its own
  header with the mark and the name): the composer sits at the sheet's foot, above the
  keyboard. The sheet owns the scrim, the focus trap, Escape and the drag handle, and stays
  mounted while closed; the composer does not take focus on open there. Tablets and desktops
  keep the landscape panel.
- Bert's subject is the record open in the entity view, or the one the Library previews in its
  drawer (`libraryOpenEntityIdAtom`), or an entity attached with + Add. With none, the chain ends at
  the view ("View › Library"), the Document chip is left out, the suggestions are the Library's
  (find, count, filter, naming a country from the collection shown), replies answer over the
  Library's records, and "Re-process" starts no task. It never falls back to the last record
  focused.
