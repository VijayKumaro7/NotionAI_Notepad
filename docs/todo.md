# Notion AI Notepad - Project TODO

## Phase 1: Design System & Setup

- [x] Design system with hand-drawn sketch aesthetic (warm cream, charcoal lines, organic shapes)
- [x] Typography setup (bold marker-style headers, monospaced typewriter fonts)
- [x] Global styling and CSS variables for sketch aesthetic
- [x] Create reusable UI component library with sketch design

## Phase 2: Core Note-Taking Features

- [x] Rich text editor with markdown support
- [x] Hierarchical folder and page organization system
- [x] IndexedDB implementation for local browser storage
- [x] Client-side encryption for data security
- [x] Real-time auto-save functionality
- [x] Create, read, update, delete (CRUD) operations for notes

## Phase 3: Search & Organization

- [x] Full-text search across all notes
- [x] Tagging system for notes
- [x] Filter and organize notes by tags
- [x] Search result highlighting and navigation

## Phase 4: AI Capabilities

- [x] AI-powered content generation within notes
- [x] Auto-completion suggestions
- [x] Text summarization feature
- [x] Content expansion feature
- [x] Tone adjustment (formal, casual, friendly, etc.)
- [x] Grammar correction
- [x] Intelligent content suggestions based on context

## Phase 5: Voice & Transcription

- [x] Voice memo recording functionality
- [x] Automatic speech-to-text transcription
- [x] Timestamp markers for voice notes
- [x] Integration of transcribed text into notes

## Phase 6: Export & Cloud Backup

- [x] Export notes to Markdown format
- [x] Export notes to PDF format
- [x] Export notes to plain text format
- [x] Encrypted cloud backup to S3 storage
- [x] Cross-device sync capability
- [x] Disaster recovery mechanism

## Disaster Recovery

- [x] Say what a restore would do before it does any of it
- [x] Keep a newer local note rather than writing the archive over it
- [x] Date what a restore writes, so the next sync does not undo it
- [x] Carry version history and the bin in the archive, not just notes
- [x] Back up on a cadence rather than when somebody remembers
- [x] Prove a stored archive still decrypts, before it is needed
- [x] Say what a backup cannot hold, next to the restore button

## Phase 7: Testing & Optimization

- [x] Unit tests for core functionality
- [x] Integration tests for features

## Two Devices, One Server, A Real Database

- [x] Drive the real encryption, merge and storage together rather than plain objects
- [x] A pulled note arrives readable, with the other device's clock on it
- [x] A conflict writes both versions, and the losing copy lands in the same folder
- [x] A deletion whose tombstone is owed is not resurrected
- [x] A row this browser has no key for is left alone, and harms nothing beside it
- [x] Cover the order `runSync` applies a plan in, by calling it rather than mirroring it

## Deleting A Note While The Server Is Refusing

- [x] Drop the autosave's hold on a note that has been deleted
- [x] Prove a deletion whose tombstone is owed is not undone by the row still there
- [x] Prove it stays deleted across repeated syncs, not just the first
- [x] Wait for the sync the hook starts on mount, rather than racing it

## Testing the Wiring, Not Only the Decisions

- [x] A harness that can render a component and drive a hook
- [x] Cover the sync-to-editor refresh, end to end through the real hook
- [x] Cover the autosave guard on a note the sync installed
- [x] Cover a pending edit being written down before the pull
- [x] Stop merely opening a note re-dating it, and beating a newer edit
- [x] Performance optimization
- [ ] Browser compatibility testing
- [x] Security audit for encryption
- [ ] User experience testing

## Reading A Whole Workspace Without Freezing It

- [x] Measure where the time actually goes before changing anything
- [x] Decrypt a batch of notes together rather than one after another
- [x] Stop the base64 decode costing more than the cryptography it feeds
- [x] Guard both by asserting the shape, not by timing anything

## A Copy Button That Lied

- [x] Confirm real Firefox/Safari runs are blocked here — this sandbox's
      network policy refuses the Playwright browser download, so this is a
      static audit rather than a run
- [x] Find the places a browser API can fail in ways Chromium's default
      config does not surface
- [x] One helper, used everywhere a copy button exists, that says whether it
      actually worked instead of assuming
- [ ] `Browser compatibility testing` stays open — this closed one class of
      finding, not the item

## A Recording Labelled By Assumption, Not By What It Was

- [x] Same method as the copy button: find where this app assumes Chromium's
      behaviour is every browser's. `VoiceMemo.tsx` records with
      `new MediaRecorder(stream)` and no explicit type, then hardcodes the
      resulting Blob as `audio/webm` — true on Chrome and Firefox, false on
      Safari, which has no webm support and records `audio/mp4` instead
- [x] Read `mediaRecorder.mimeType` — the spec-defined, actual negotiated
      type — rather than assuming, for both the Blob label used for playback
      and transcription, and the extension a download is saved under
- [x] The server side was already ready for this: `getFileExtension` in
      `_core/voiceTranscription.ts` has mapped `audio/mp4` to `.m4a` all
      along. Only the client was sending the wrong label
- [x] Prove it: a fake `MediaRecorder` reporting `audio/mp4`, the way Safari's
      would, and assert the download extension and the mimeType sent to
      transcription both follow it rather than staying `.webm` — failing
      against the pre-fix code and passing against the fix
- [ ] `Browser compatibility testing` stays open — two classes closed now
      (clipboard, this one), not the item itself; nothing here rules out a
      third

## A Drag That Never Started, In One Browser Only

- [x] Same method again: `Sidebar.tsx`'s `handleNoteDragStart` and
      `handleFolderDragStart` set `dataTransfer.effectAllowed` and tracked
      the dragged item entirely through React state, but never called
      `dataTransfer.setData`. Chrome does not require that call to begin a
      drag; Firefox does, by spec, and refuses to start the drag at all
      without it — so every drop handler in this file would be unreachable
      there, silently, with nothing to see in a Chromium-only sandbox
- [x] Call `setData` in both — the value itself is never read back, since
      every drop handler already goes through `draggedItem` state, but the
      call has to happen for Firefox to let the drag begin in the first
      place
- [x] First test for this component: render the real `Sidebar`, fire a real
      `dragstart` with a fake `DataTransfer` (jsdom has none), and assert
      `setData` was called for both a note row and a folder row — failing
      against the pre-fix code and passing against the fix
- [ ] `Browser compatibility testing` stays open — three classes closed now
      (clipboard, voice memo mimeType, this one); still not a claim that a
      fourth does not exist

## A Help Dialog That Named The Wrong Key, On Its Own Platform

- [x] A fourth sweep for this sandbox's own sweep found nothing new, so the
      same method was turned on the platform axis instead of the browser
      one: where does this app assume one keyboard is everyone's, the way
      it was assuming one engine was. `lib/shortcuts.ts` already does this
      correctly everywhere — `matchesShortcut` reads `navigator.platform`
      to decide whether "Cmd" means Meta or Control, and `formatKeys`
      renders `⌘`/`Ctrl` to match — except `ShortcutsModal.tsx`'s own
      footer tip, which hardcoded the literal text `Cmd+?` instead of
      calling `formatKeys` like every shortcut row above it does
- [x] Fixed by looking up the `help` shortcut and formatting its keys, with
      the old literal string kept only as a fallback for the case where it
      is not found
- [x] First test for this component: render the real dialog on a stubbed
      `navigator.platform`, and check the footer's own `<kbd>` specifically
      — the shortcut list above it renders the same shortcut's keys too,
      in a plain `<div>`, so a bare text query would have matched both and
      proven nothing. Fails against the pre-fix code (`Cmd+?` on Windows),
      passes against the fix (`Ctrl+?`)

## Profiling The Real Browser Instead Of Guessing From The Code

- [x] Seed a 300-note workspace and take a real CPU profile of a cold reload
- [x] Take one of opening a note and typing in that same workspace
- [x] Check a hypothesis before shipping it — `shared/crdt.ts`'s `encodeUpdate`
      looked like the same base64 anti-pattern already fixed elsewhere;
      benchmarked instead of assumed, and it is already the faster of the two
      shapes at every size tried, so it was left alone
- [x] Conclude honestly: both profiles ran 78–86% idle, no function attributed
      over 2% of sampled time, and the largest single contributor during
      typing was React's own reconciler, not application code. There is
      nothing further to fix that this profiling found — not a claim that
      every scenario was tried, but the two most obvious ones (a cold load
      and typing) came back clean after the decrypt and base64 fixes above

## A Real Browser, At Least One

- [x] Run the actual build in a real engine, not jsdom — nothing else in this repo did
- [x] Prove content is ciphertext on disk in real IndexedDB, not just in a polyfill
- [x] Prove a note survives a real reload, through the real autosave debounce
- [ ] The same, in Firefox and Safari — left undone; only Chromium is installed here

## A Recording That Outlived Its Own Reference

- [x] Find the blob: URL that was created once per recording and never
      revoked — `exportService.ts` and `TwoFactorSettings.tsx` already
      revoke theirs, `VoiceMemo.tsx` never did
- [x] Revoke it wherever the recording is discarded: delete, a successful
      transcription, and unmount — not just where the state setter clears it
- [x] Fold `VoiceMemo`'s own hand-built download anchor into the existing
      `downloadBlob` helper, which appends to the document before clicking;
      the local copy didn't, the same no-op risk `TwoFactorSettings.tsx`
      already documents
- [x] Add the `@vitejs/plugin-react` `vitest.config.ts` was missing — no
      client test had rendered a component with real JSX before, so the gap
      was invisible until this one tried to
- [x] Prove it: `URL.revokeObjectURL` spied on through record → delete,
      record → transcribe, and unmount, each failing against the pre-fix
      component and passing against the fix
- [x] A follow-up review of that fix found two more real paths: a transcribe
      request still in flight after the recording it was transcribing was
      deleted and replaced unconditionally discarded the replacement, and
      unmounting mid-recording (before Stop was ever clicked) left the
      microphone and the one-second timer running with nothing to stop them
- [x] Verified live, not just in jsdom: the real component driven in real
      Chromium via a throwaway dev route, a genuine `MediaRecorder` recording
      fake-device audio, real `URL.createObjectURL`/`revokeObjectURL` spied
      on — create/revoke paired across delete, download and unmount, with no
      orphaned or double-revoked URLs across repeated cycles

## A Reconnect That Outlived The Disconnect That Should Have Stopped It

- [x] `collaborationClient.ts` already carries one fix for "leaving a shared
      note reconnects a second later anyway" — `closedByUs`, checked by the
      close handler before it schedules a reconnect. It only guards the
      synchronous case. A drop that happens moments before `disconnect()` is
      called has already scheduled a reconnect by then, and nothing told
      that pending timer to stop
- [x] `connect()` unconditionally clears `closedByUs` at its own first line
      — written for the legitimate case of a deliberate reconnect after a
      deliberate disconnect — so the stale timer firing later undoes the
      disconnect it was supposed to have no part of, and reopens a socket to
      a room the component has already unmounted out of, with a `doc` that
      may already be destroyed on the other end of its callbacks
- [x] Fixed by keeping the timer's own handle and cancelling it in
      `disconnect()`, the same shape `stopHeartbeat` already uses for its
      `setInterval`
- [x] Proved it: scheduled a reconnect with a close, then called
      `disconnect()` before the backoff elapsed, then advanced the clock a
      full minute — failing against the pre-fix code (a second socket opens
      anyway) and passing against the fix (none does)

## A Help Dialog That Listed Shortcuts Nothing Answered To

- [x] `ShortcutsModal` lists the entire Formatting category — Bold, Italic,
      Underline, Code, Heading 1/2/3, Bullet List, Numbered List, Quote —
      each with a correctly platform-formatted key combo next to it, as
      though pressing it did something. None of them did:
      `useKeyboardShortcuts`'s global handler only lets
      `help`/`command-palette`/`open-search` through while focus sits in an
      `<input>` or `<textarea>`, and `NotesApp.tsx` never registered the rest
      of the Formatting category as handlers regardless — so even focus
      outside the editor wouldn't have helped. The note body is a
      `<textarea>` (`RichTextEditor.tsx`), which is the one place a person
      is actually focused while they'd reach for Cmd+B
- [x] `RichTextEditor.tsx`'s toolbar already had the right action for each
      of these (`insertMarkdown`, wired to each button's `onClick`) — the gap
      was never in what to do, only in reaching it from the keyboard. Added
      a `formattingActions` map, keyed by the same shortcut ids
      `lib/shortcuts.ts` already defines, and pointed both the toolbar
      buttons and a new `onKeyDown` on the textarea at the same functions,
      so the two paths can't drift apart the way two independent copies of
      the same `insertMarkdown` call would
- [x] Heading 3 has no toolbar button — the toolbar only ever offered H1/H2
      — but `ShortcutsModal` still lists it like every other Formatting
      shortcut. Wired it into `formattingActions` anyway, keyboard-only,
      rather than leaving the one shortcut in the category that happens to
      have no button still doing nothing
- [x] The toolbar's own tooltip for Bold/Italic/Underline carried a
      hardcoded `"Ctrl+B"`-style literal that was never actually rendered
      (`title` read `btn.label`, not the dead `shortcut` field) — so it
      wasn't a live bug, but it was the same landmine `ShortcutsModal`'s
      footer tip already was: the day someone wires it up, it is wrong on a
      Mac. Replaced it with a lookup through `formatKeys`, now actually
      rendered, and extended it to every Formatting button rather than only
      the three that happened to have it
- [x] First test for this component: fires a real `keydown` with
      `ctrlKey`/`metaKey` set against a stubbed `navigator.platform`, and
      asserts `onChange` receives the same wrapped text clicking the
      toolbar button would have produced — covering both platforms, the
      keyboard-only Heading 3 case, and that a bare key with no modifier
      does nothing. Fails against the pre-fix code, which had no
      `onKeyDown` on the textarea at all

## A Help Dialog's Promise With Nothing Behind It At All

- [x] Same sweep, one category over: `lib/shortcuts.ts` has declared
      `command-palette` (Cmd+/) since the shortcut list existed,
      `ShortcutsModal` has always listed it with a correct platform-formatted
      key combo, and `useKeyboardShortcuts` even special-cases it to fire
      while typing in a note — the same treatment given to Help and Search.
      Unlike Bold or Italic, nothing was missing a wire: there was no feature
      on the other end of it anywhere in the codebase to wire to
- [x] Built `CommandPalette.tsx` — a small quick-actions dialog, filterable by
      typing, navigable with arrow keys, opened by the shortcut that already
      claimed to open it. Seven actions: New Note, New Folder, Search Notes,
      Version History, Share Note, Toggle Theme, Keyboard Shortcuts — each
      reusing the exact function `NotesApp.tsx` already had for its toolbar
      or its own (now real) keyboard shortcut, not a second copy of the same
      logic
- [x] `new-folder` and `toggle-theme` were two more Navigation/General
      shortcuts `ShortcutsModal` listed with nothing behind them, found while
      building the palette's own action list. Wired both as real global
      shortcuts too — not just reachable through the palette — since showing
      a key combo next to a palette row that does not work when pressed
      directly outside it would have been the same lie at a smaller scale
- [x] An action the palette cannot usefully run is left out of the list
      entirely, not shown disabled: Share Note and Version History need a
      note open, and hiding them is more honest than a greyed-out row inviting
      a click that would open a dialog with nothing in it
- [x] First test for this component: filtering, arrow-key navigation with
      wraparound, Enter running the selected command, click running the
      clicked one, the dialog resetting on reopen, and the shortcut hint
      reading `Ctrl+N`/`⌘N` by platform like everywhere else in the app
- [x] Verified live in real Chromium against the production build: opened
      the palette with Ctrl+/ from inside the note editor itself — the one
      case the fix is actually for — filtered down to "New Folder", ran it
      with Enter, and confirmed a folder actually landed in IndexedDB and the
      palette closed
- [x] `delete-note` (Cmd+Delete) was the one Editing-category shortcut left
      in the same advertised-but-unwired state after the palette's own two
      finds. Wired it to the same `removeNote` the sidebar's delete button
      already calls — soft-delete, so there is a Recently Deleted net under
      it the same as every other way of deleting a note
- [x] `undo`/`redo` (Cmd+Z / Cmd+Shift+Z) were left unwired here because their
      state lives private inside `RichTextEditor.tsx`; wired in a follow-up
      (see "Undo And Redo, Reached From The Keyboard" below)
- [x] Verified live in real Chromium against the production build: opened a
      note, clicked outside any input, pressed Ctrl+Delete, and confirmed the
      note count in IndexedDB dropped by one and the editor closed — the
      exact shape `removeNote` already produces from the sidebar's own
      delete button

## Undo And Redo, Reached From The Keyboard

- [x] Handle `undo` and `redo` in the textarea's `onKeyDown`, through the same
      functions the toolbar buttons call — focus is in the textarea whenever
      these keys are pressed, so no ref has to cross the component boundary
- [x] Refresh the character and word counts on undo and redo, which left them
      showing the pre-undo text
- [x] Prove it: Ctrl+Z / Ctrl+Shift+Z and Cmd+Z through a stateful harness,
      the empty-history case, and the counts — three of the four fail against
      the pre-fix component
- [ ] Not wired when focus is outside the editor; nothing is lost, the keys do
      nothing there

## A Save Shortcut That Only Said It Saved

- [x] `save` (Cmd+S) was a bare "Note saved" toast over a two-second autosave
      debounce, so it announced a write that may not have happened — and
      would have announced it even if the write then failed
- [x] Hand the debounce's flush to the page as `saveNow`, resolving to whether
      the write landed, and toast the answer; nothing pending counts as saved
- [x] Prove it through the real hook: an edit still inside the window reaches
      the store, nothing pending resolves true, and a failing write resolves
      false with the error set and the stored text untouched
- [ ] Not verified in a real browser; only the jsdom hook tests were run

## A Restore That Depends On An Ordering Nobody Tested

- [x] Read the path rather than assume it: `restoreDeletedNote` pushes nothing,
      so a restored note survives only if the next sync reads it as newer than
      the tombstone and, when the tombstone is still owed, sends the tombstone
      before the note
- [x] Prove it through the real hook against a stateful fake server that follows
      the real procedure's semantics: tombstone landed, tombstone still owed,
      and a second sync after both
- [x] No bug found. The tests pin the behaviour; moving `flushOwed` after the
      `plan.push` loop makes two of the three fail
- [x] The gap this left — a restore not pushed until the next sync — is closed
      in "A Restore That Is Told To The Server" below

## A Full-Height Layout Taller Than The Screen It Is On

- [x] Same sweep as the clipboard, voice memo and drag finds, on the mobile
      axis: `h-screen` is `100vh`, which on mobile browsers includes the area
      behind the collapsing URL bar, so a fixed-height shell with its own
      scrolling regions is taller than the visible screen and its bottom is
      clipped
- [x] Swap `h-screen` for `h-dvh` in the app shell and the shared-note view
      (five places, including their loading states so the page does not change
      height when it loads); leave `min-h-screen` pages alone, which scroll
- [x] Checked in real Chromium at 390x664, 390x844 and 1280x720: the shell is
      exactly the viewport tall and the page does not overflow; `pnpm test:e2e`
      still passes
- [ ] Not verified on a real phone: headless Chromium has no collapsing URL
      bar, so `dvh` and `vh` are equal there and the clipping itself cannot be
      reproduced here
- [ ] `Browser compatibility testing` stays open — four classes closed now

## A Backup That Could Be Of Nothing, Or One Edit Short

- [x] Follow the "success message without checking" thread from Cmd+S to the
      backup paths: `handleBackup`, `runCloudBackup`, the restore preview and
      the account export all read notes through `getAllNotesForExport`
- [x] It read the store directly, so an edit inside the two-second autosave
      window was missing from the file; it now writes the pending edit first
- [x] It swallowed a read failure into `[]`, which became a successful backup of
      zero notes, a cloud archive that reset the backup schedule, a restore plan
      with nothing to displace, and an empty "download everything" above the
      delete-account button; it now throws, and each caller's existing failure
      message is finally true
- [x] Prove it through the real hook: an in-window edit is included, a failing
      read rejects instead of returning `[]`, and an edit that cannot be saved
      rejects instead of being left out; all three fail against the old code
- [ ] Not exercised through the UI buttons themselves, only the hook

## A Restore That Is Told To The Server

- [x] `restoreDeletedNote` now pushes the restored note straight away through
      `pushNoteToServer`, instead of leaving the server to find out at the next
      sync: another device stops showing the note as deleted at once
- [x] It also replaces a tombstone the first attempt never landed. A successful
      push clears what was owed for the note, a failed one records the note as
      owed in place of the deletion, so no stale tombstone is left to be flushed
      at the server ahead of the note
- [x] Prove it through the real hook, with no sync in between: the server holds
      the note after a restore when the tombstone had landed, and when it was
      still owed the queue empties and the server never sees the tombstone; both
      fail against the old code
- [x] Check what the change did to the guard written last time: the mutation
      that moved `flushOwed` after the note pushes no longer fails anything,
      because the restore no longer leaves a tombstone to flush in the wrong
      order. The older tests are outcome checks now and their comments say so
- [ ] Not exercised through the Recently Deleted panel, only the hook

## An Undo History That Followed You To The Next Note

- [x] Found while reading what the new Cmd+Z could reach: `RichTextEditor` has no
      `key` and is never remounted, so its undo history (state) belonged to the
      first note it showed. Switching notes, typing and pressing Cmd+Z wrote the
      previous note's text into the new one
- [x] Reproduced in real Chromium, not only in jsdom: undo in a second note gave
      the first note's `alpha one`; the same run on the fix gives the second
      note's own starting text
- [x] `noteId` prop (required) resets the history when it changes, done during
      render so the new note never renders against the old history
- [x] The character and word counts were state only the editor's own typing
      updated, so AI inserts, voice transcription, restored versions and sync
      left them stale; derived from `content` now
- [x] Prove it: three component tests (no undo into the previous note, nothing to
      undo right after a switch, counts follow content changed from outside),
      all failing against the old component
- [x] Undo stepping over an external change (an AI insertion not being its own
      history entry): fixed in "An Insertion You Could Not Undo" below

## A Transcription That Overwrote What You Typed While It Ran

- [x] Looked for the editor's bug (component mounted once, state from the first
      note) in the other panels: `VoiceMemo` is mounted once too, and a
      transcription takes seconds
- [x] `handleVoiceTranscription` built the new content from `currentNote.content`
      as of the click, and `updateCurrentNote` applies a patch to whichever note
      is current when it runs. Typing in the note while it transcribed, or
      switching notes, meant the reply replaced the note's content with the old
      text plus the transcript, and autosave then saved it
- [x] `updateCurrentNote` accepts a function handed the latest note; the voice
      handler appends through it, so nothing typed in the meantime is lost
- [x] `VoiceMemo` takes the note's id (required) and does not insert a
      transcription whose note is no longer open; the recording is kept and a
      message says why
- [x] Prove it: the updater sees content set a moment earlier in the same batch,
      and a transcription that lands after the note changed is not inserted,
      while one for the same note is; both new behaviours fail against the old
      code
- [ ] Not exercised through `NotesApp` itself, only the two pieces it connects.
      A real recording needs a microphone and the transcription needs a server
- [ ] The AI assistant and chat insert on a click, from the current closure, so
      they do not have this shape; checked by reading, not by a test

## A Selection The Assistant Kept After It Was Gone

- [x] Followed the assistant's `selectedText || noteContent` back to where
      `selectedText` comes from: a page-wide `mouseup` reading
      `window.getSelection()`
- [x] Mouse-only (a Shift+arrow selection never arrived; one edited away stayed),
      never cleared on a note switch (note B could be rewritten from note A's
      selection), and documented not to report text inside a `<textarea>` in
      Firefox
- [x] `RichTextEditor` reports the selection from its own textarea's `select`
      event via `onSelectionChange`; `NotesApp.tsx` clears it on a note change
      and the page-wide handler is gone
- [x] Prove it: reports the selected range, reports empty once it collapses,
      and needs no listener; the first two fail against the old component
- [ ] Not reproduced in Firefox (Chromium only here), and not seen in a real
      browser at all: the AI column is signed-in only and the browser suite runs
      in local mode
- [ ] The clearing on a note switch is an effect in `NotesApp.tsx` with no test
      of its own

## An Insertion You Could Not Undo

- [x] The gap left open after the per-note history fix: the history learned only
      about the editor's own typing, so undo stepped over an AI insertion, a
      voice transcription, a restored version or a sync, and with nothing typed
      yet it was disabled, so the insertion could not be taken back at all
- [x] A change to `content` that is not the current history entry, on the same
      note, is recorded as a step of its own, while rendering so the history
      and the content never disagree for a frame; the note-id reset comes first
      so a switch is never mistaken for an outside change
- [x] Prove it with a parent that applies `onChange`, which is what the app does:
      an outside change can be undone, redone, undoes the insertion and not the
      typing before it, and the editor's own typing adds no extra entry. The
      first three fail against the old editor; the fourth is a guard. The older
      note-switch tests moved onto the same kind of parent
- [x] A test that does not feed `onChange` back is not modelling the app; the
      redo test also checks the value between undo and redo, or an undo and a
      redo that both do nothing would pass
- [ ] Not seen in a real browser: an AI insertion needs a signed-in session and
      a voice transcription needs a microphone and a server
- [ ] A sync that installs another device's newer text is now one Ctrl+Z from
      being reverted to the local text, which then autosaves; that is what undo
      means, but it can overwrite the other device's edit. Left as it is

## An Answer About The Last Note

- [x] Same family as the voice panel: `AIAssistant` is mounted once, its request
      takes seconds, and its result is an answer about one note's text. A reply
      that arrived after a switch was shown anyway, and a result already showing
      stayed on screen in the next note, where Insert put it
- [x] `noteId` prop (required): the result and the loading state reset while
      rendering, so the old answer never paints beside the new note, and the
      request in flight is cancelled in an effect; the typed prompt is kept
- [x] First test file for this component: a late reply is not shown and the
      panel is ready again, the request is aborted and not merely ignored, a
      result on screen does not follow into another note, and a reply for the
      same note is still shown; three fail against the old component
- [x] `AIChatBox` deliberately unchanged: a conversation, not one answer
- [ ] Not seen in a real browser: the AI column is signed-in only and the
      browser suite runs in local mode

## Completed Features

### Core Infrastructure

- Hand-drawn sketch aesthetic design system with warm cream, charcoal, and organic shapes
- Custom typography with Caveat (marker-style headers) and JetBrains Mono (code)
- IndexedDB database with AES-GCM encryption for secure local storage
- Auto-save functionality with 2-second debounce

### Note Management

- Rich text editor with markdown toolbar (bold, italic, headings, lists, code, quotes, links)
- Undo/redo functionality with history management
- Character and word count display
- Hierarchical folder organization with create/edit/delete operations
- Full-text search across all notes and folders
- Note tagging system for organization

### AI Features

- Content generation from prompts
- Auto-completion suggestions
- Text summarization (short/medium/long options)
- Content expansion
- Tone adjustment (formal, casual, friendly, professional, creative)
- Grammar and spelling correction
- Intelligent suggestions based on context
- Title generation
- Key point extraction
- Brainstorming ideas

### Voice & Transcription

- Voice memo recording with duration tracking
- Audio playback and download
- Automatic transcription with timestamp markers
- Integration of transcribed text into notes

### Export & Backup

- Export to Markdown format
- Export to plain text format
- Export to HTML format
- Export to JSON format
- CSV export for multiple notes
- Full backup creation with metadata
- Automatic filename generation with timestamps

### Testing

- Comprehensive unit tests for storage operations
- Encryption/decryption tests
- Export service tests
- All tests passing successfully

## UI Redesign - Notion-like Modern Theme

- [x] Update color scheme to dark theme with cool accent colors
- [x] Redesign sidebar with Notion-style hierarchy and smooth interactions
- [x] Modernize editor toolbar with icon-based controls
- [x] Add smooth animations and transitions throughout
- [x] Update AI assistant panel styling
- [x] Update voice memo component styling
- [x] Implement Notion-like drag-and-drop for notes/folders
- [x] Add smooth page transitions and loading states

## Drag-and-Drop Implementation

- [x] Add order field to notes and folders schema
- [x] Create drag-and-drop event handlers
- [x] Implement visual feedback during drag operations
- [x] Add drop zone detection and reordering logic
- [x] Persist reorder changes to IndexedDB
- [x] Add smooth animations for reordered items
- [x] Test cross-folder drag operations
- [x] Test nested folder drag operations

## Premium UI/UX Redesign

- [x] Create sophisticated landing page with compelling homepage
- [x] Implement Sign-In/Log-Out authentication functionality
- [x] Build Dark Mode toggle with persistent theme storage
- [x] Create subscription model showcase with pricing tiers
- [x] Build templates sneak peek section with high-quality examples
- [x] Enhance overall visual design with premium aesthetics
- [x] Add smooth animations and transitions
- [x] Implement responsive design for all screen sizes

## Quick-Start Note/Project Creation

- [x] Add quick-start buttons on landing page for creating notes and projects
- [x] Create template selection modal with preview
- [x] Implement template initialization with pre-filled content
- [x] Add smooth transitions between landing page and editor
- [x] Create project plan template with sections and structure
- [x] Create meeting notes template with agenda and action items
- [x] Create daily journal template with prompts
- [x] Add ability to start from blank note
- [x] Implement auto-save for newly created notes
- [x] Add template customization options

## Recently Deleted Feature

- [x] Update storage schema to track deleted notes with timestamps
- [x] Implement soft delete functionality for notes
- [x] Create Recently Deleted folder UI component
- [x] Add restore note functionality
- [x] Add permanent delete functionality
- [x] Implement 30-day auto-cleanup for expired deleted notes
- [x] Add visual indicators for deletion date and restore deadline
- [x] Create tests for Recently Deleted feature

## Version History Feature

- [x] Update storage schema with versions store and metadata
- [x] Implement automatic version snapshot creation on edits
- [x] Create version history UI component with timeline
- [x] Implement version comparison and diff view
- [x] Add version preview functionality
- [x] Implement version restore with confirmation
- [x] Add change summary generation
- [x] Create tests for version history functionality

## Collaborative Sharing Feature

- [x] Update storage schema with sharing and permissions
- [x] Implement sharing link generation with unique tokens
- [x] Create Share modal UI with permission controls
- [x] Build shared note access validation
- [x] Implement permission enforcement (view/comment/edit)
- [x] Add comment system for collaborative feedback
- [x] Create shared notes view for recipients
- [x] Implement access revocation and link expiry
- [x] Add sharing history and activity log
- [x] Create tests for sharing functionality

## Sync That Says What It Is Doing

- [x] Remember pushes the server did not take, and send them again
- [x] Sync on returning to the tab and on the network coming back, not once per load
- [x] Retry on a slow beat while something is owed, and stay silent when nothing is
- [x] Flush owed pushes before pulling, so a pending deletion is not resurrected
- [x] Header indicator: synced, syncing, or how many changes are waiting and why
- [x] Name the sidebar's icon-only delete and expand controls

## Taking Your Data With You

- [x] Read every saved conversation back out, past the sidebar's 50-row cap
- [x] account.export, ownership-guarded by shape and rate limited
- [x] One archive of notes, folders and chats, with a manifest of what it omits
- [x] Keep "could not ask" apart from "none saved"
- [x] Put the download directly above the delete button

## Account Deletion

- [x] Erase every row an account owns, backups and S3 objects included
- [x] Require the strongest proof the account has (code, else password)
- [x] Rate limit deletion attempts per account
- [x] Account panel with a danger zone and a typed confirmation phrase
- [x] Offer to erase the browser's own copy, without assuming it
- [x] State what deletion does and does not do, on the privacy page

## Keyboard Shortcuts Feature

- [x] Create keyboard shortcuts configuration
- [x] Implement keyboard event listeners
- [x] Build help modal UI with shortcut categories
- [x] Add Cmd+? shortcut to open help modal
- [x] Implement Cmd+N for new note
- [x] Implement Cmd+/ for command palette
- [x] Implement Cmd+S for save
- [x] Add keyboard shortcut indicators to UI
- [x] Create tests for keyboard shortcuts

## Real-Time Collaboration Feature

- [x] Set up WebSocket server infrastructure
- [x] Implement presence tracking and user sessions
- [x] Build live cursor position tracking
- [x] Create presence indicators UI component
- [x] Implement real-time content synchronization
- [x] Add conflict resolution for simultaneous edits
- [x] Build operational transformation (OT) for concurrent editing
- [x] Create live cursor display with user colors
- [x] Implement session management and cleanup
- [x] Add tests for real-time collaboration

## Apple-Inspired UI Redesign & Resources

- [x] Generate product screenshots and demo images
- [x] Create tutorial and how-to guide images
- [x] Redesign landing page with Apple-style animations
- [x] Implement parallax scrolling effects
- [x] Add scroll-triggered animations
- [x] Create resources section with tutorials
- [x] Add product showcase gallery
- [x] Implement smooth page transitions
- [x] Add advanced micro-interactions
- [x] Optimize animations for performance

## Stopping the Stylesheet From Overruling the Call Site

- [x] Move `.btn-notion*`, `.input-notion` and `.editor-*` into `@layer components`
- [x] Make the button classes self-sufficient so they need no shadcn `Button` underneath
- [x] Render the 50 notion buttons as plain `<button>` elements
- [x] Add `.btn-notion-sm` and `.btn-notion-destructive` for the states the cva variants carried
- [x] Give `Input`, `Textarea` and `SelectTrigger` a `variant="notion"` instead of a class fight
- [x] Drop the two `!important` workarounds the trap had forced
- [x] Prove it inert by diffing computed styles in Chromium, light and dark
- [x] One rule the audit missed, found later: `.container` — both the base
      definition and its own 768px override — sat unlayered at the bottom of
      the file the whole time. Nothing currently writes `className="container"`
      anywhere, so it changed nothing visible; moved into `@layer components`
      alongside `.btn-notion`, consolidated with its responsive override, so
      the day something does use it, a call-site utility wins rather than
      losing silently. Confirmed in the built CSS that cascade layer order is
      `base < components < utilities`, so `@layer components` is correctly
      outranked by any Tailwind utility class, same as `.btn-notion` already is

## Never Losing the Other Side of an Edit

- [x] Record what this device and the server last agreed, per note
- [x] Detect a real conflict instead of picking a winner on the clock
- [x] Keep the losing version as a note of its own rather than overwriting it
- [x] Pull before flushing, so an owed push cannot erase the other version first
- [x] Record the baseline on direct pushes, so a pending push is not read as a conflict
- [x] Say when the server holds notes this browser has no key for
- [x] Key portability, so a second device can read its own notes at all
- [x] Refresh the open editor when a sync replaces the note being looked at

## The Note You Are Looking At

- [x] Persist the debounced edit locally before the pull, so the merge can see it
- [x] Refresh the open editor when the merge replaced its note
- [x] Close it when the merge deleted it, instead of autosaving it back
- [x] Keep what is being typed when the store is behind

## Carrying the Key to Another Device

- [x] Read the key bytes out without making the live key extractable
- [x] A checksummed phrase that catches every single-character typo and transposition
- [x] Re-encrypt this device's notes, deleted notes and versions onto an imported key
- [x] Leave untouched anything the old key cannot open — it is what the new key is for
- [x] Reveal, copy and download the phrase from the account panel
- [x] Say in the export manifest where the key is, now that there is somewhere
- [x] Encrypt version history at rest, so it can travel too

## Version History That Is Actually Encrypted

- [x] Encrypt the snapshot, and set `isEncrypted` from what was done to it
- [x] Fix restore, which threw on every encrypted note and did nothing
- [x] Read the plaintext rows already in people's browsers rather than dropping them
- [x] Refuse to restore a snapshot this browser cannot read, instead of writing base64 over the note
- [x] Decrypt the preview, so it is not a screen of base64
- [x] Carry version history onto an imported key with everything else

## A Share List That Followed The Wrong Note

- [x] `ShareModal` wrote the reply of `getNoteShares` and `createNoteShare` into
      state whichever note was open when it landed, so one note's links could
      appear beside another's
- [x] `setShares([newShare, ...shares])` and `shares.filter(...)` after an await
      used the list from the click's render; a link created during a revoke
      brought the revoked one back on screen
- [x] Replies are dropped unless they are for the open note, and the updates are
      functional
- [x] Prove it: `ShareModal.test.tsx`, three tests, each failing against the old
      component for its own reason (the third checked with only the functional
      update reverted)
- [ ] The revoke itself was never wrong, only what the dialog showed afterwards;
      not checked against a real server
- [ ] `loadShares` is not abortable, so a slow listing still runs to completion

## An Insertion That Found The Editor By Searching The Page

- [x] `handleAIInsert` read the cursor from `document.querySelector("textarea")`,
      the first textarea in the document; correct only while the editor renders
      first
- [x] The editor reports its range with the selection; `NotesApp` keeps it per
      note and `insertAtRange` splices it into the latest content, clamped, with
      append as the fallback
- [x] Prove it: `insertText.test.ts` (cursor, selection, none, stale range,
      reversed range) and the editor's reported range
- [ ] A latent hazard, not a live bug: nothing failed before, so there is no
      failing-before test for the old code path
- [ ] Not exercised through `NotesApp` or in a real browser; the AI column is
      signed-in only

## A Preview That Was Not The Version Being Restored

- [x] `VersionHistory.showPreview` painted whichever decryption finished last, so
      a slow earlier click could replace the preview, and the `readable` flag
      that disables Restore, for a version that was no longer selected
- [x] Restore acts on the selected version, so the text on screen and the text
      restored could differ
- [x] The preview is tied to the version it was opened for; other answers are
      dropped
- [x] A restore that threw, or was refused, only logged to the console; both now
      show an error toast
- [x] Prove it: `VersionHistory.test.tsx`, four tests, all failing against the
      old component
- [ ] Not exercised in a real browser or against real encrypted snapshots
- [x] The dialog disables the version list while a restore is running

## A Permanent Delete That Left The History Behind

- [x] `permanentlyDeleteNote` and `cleanupExpiredDeletedNotes` deleted only the
      bin row; the note's snapshots stayed in `noteVersions` for good
- [x] Both delete the note's versions in the same transaction as the bin row
- [x] A note that is only in the bin keeps its history, so a restore is whole
- [x] Prove it: `storage.permanentDelete.test.ts`; the two tests for the fix fail
      against the old code, the two guards pass either way
- [x] History left behind by notes permanently deleted before this change is
      swept by `removeOrphanedVersions` on load; versions under a day old are
      kept, since their note may be about to be written
- [x] Version titles were stored in clear text next to the encrypted body, so a
      deleted note's title was readable in the store even though its text was
      not — this turned out to be one symptom of a title-wide gap, not a
      version-history-only one; see "A Title That Was Never Encrypted" below
- [ ] Not exercised through the Recently Deleted panel or in a real browser

## A Search With No Results That Showed Everything

- [x] The "reload the workspace when the list is empty" effect in `NotesApp.tsx`
      fired after a search with no matches, restoring every note
- [x] `searchedQuery` marks an empty list as a result while a search is on
- [x] Prove it: an e2e test in real Chromium, failing against the old build
      (the note came back) and passing now; its first version passed against the
      broken build, so it asserts the list stays empty after a settle
- [x] The sidebar said "No notes" for a search with no matches, which reads as
      every folder in the workspace being empty rather than a search finding
      nothing. `Sidebar` takes a `searchActive` flag, set from `!!searchedQuery`
      in `NotesApp.tsx`, and the per-folder empty state reads "No matches"
      while it's set
- [x] Prove it: `Sidebar.test.tsx` renders with `notes={[]}` and asserts "No
      notes" without the flag, "No matches" (and not "No notes") with it; live
      in real Chromium, a search for a nonsense string showed "No matches" and
      clearing it brought the real note straight back
- [x] Run in CI: the `Browser tests` job in `ci.yml` runs `pnpm test:e2e`

## A Search Box That Was Empty But Still Filtering

- [x] Emptying the search box left the list filtered until Enter was pressed on
      an empty box
- [x] An effect ends the search when the box goes empty while one is applied
- [x] Prove it: an e2e test in real Chromium, failing against the previous build
      (the note stayed hidden) and passing now
- [x] The sidebar's per-folder "No notes" during a search is fixed above, in
      "A Search With No Results That Showed Everything"
- [x] The automatic cloud backup decided from `notes.length` — the (possibly
      search- or tag-filtered) list on screen, not the workspace — so a backup
      due while a filter had emptied that list was skipped for up to the next
      10-minute tick, read as "no notes yet" instead of "nothing matches
      right now"
- [x] Added `getNoteCount()` (`lib/storage.ts`): an `IDBObjectStore.count()`
      on the notes store, which only ever holds active notes (`deleteNote`
      moves a note to the deleted-notes store rather than flagging it in
      place) — a real total, and cheap, since counting never decrypts
      anything. The backup tick in `NotesApp.tsx` awaits it instead of
      reading `notes.length`
- [x] Prove it: `storage.test.ts` saves notes with no encryption key at all
      and counts them, and separately proves the count drops to zero only
      once a note is actually deleted, not merely filtered out of view
- [ ] Not exercised through the Cloud Backups panel itself: the tick needs a
      signed-in session with cloud backup configured, so this is covered by
      the storage-level unit test rather than live

## A Restore That Left The Editor On The Old Text

- [x] `confirmRestore` reloaded the list but not `currentNote`, so a restore that
      touched the open note left the editor on the replaced text, and the next
      edit and autosave wrote it back over the restore
- [x] `restoreFromArchive` in `useNotes` does the restore and refreshes the open
      note through `resolveOpenNote`, installed so it does not re-enter the
      debounce
- [x] Prove it: `useNotes.restoreArchive.test.tsx`, against real IndexedDB; with
      the refresh removed the two behaviour tests fail, the guard passes either way
- [x] The Recently Deleted list is reloaded after a restore that brings the bin
      back: `restoreFromArchive` calls `loadDeletedNotes()` after writing the
      archive, covered by `useNotes.restoreArchive.test.tsx`
- [ ] Not exercised through the Cloud Backups panel: it needs a signed-in session
      and a configured bucket

## A Key Swap That Was Two Steps

- [x] Importing a key re-sealed every store under the new key, then stored the
      key as a second step; a failure between them left notes the browser's own
      key could not open, under "nothing was changed"
- [x] The records and the key are written in one transaction, after all the
      crypto; a synchronous throw aborts it
- [x] Prove it: `keyImport.atomic.test.ts` breaks the key write against real
      IndexedDB; it fails on the old code, where the old key could no longer
      decrypt the notes
- [ ] The notes were never lost by this: the phrase still opens them, and
      importing it again would have recovered; the harm was the false message
      and a window in which nothing opened
- [ ] A tab writing a note between the read and the write is not covered; the
      page reloads straight after, so the window is small
- [ ] `replaceEncryptionKey` is now used only by tests

## A Reconnect That Buried The Edits Under Cursor Moves

- [x] The client queued every message it could not send and flushed all of them at
      once on connect; the server drops anything past 60 a second, silently,
      document updates included
- [x] Only `update` messages are queued; cursor moves and sync requests are not
- [x] The queue leaves 30 at a time, a second apart; the timer is cancelled on
      disconnect and on close
- [x] Prove it: four new tests in `collaborationClient.test.ts` fail against the
      old client; two older tests that asserted cursor moves were queued now
      assert updates are
- [ ] Not exercised against the real server's rate limit end to end, only the
      client against a fake socket
- [ ] A live update sent while the queue is draining goes out immediately rather
      than behind the queue; updates commute, so the order does not matter, but
      it does count against the server's 60 a second
- [x] The queue of updates had no upper bound; consecutive updates are now folded
      together (`Y.mergeUpdates`) up to 64K characters, so a long offline session
      leaves a queue the size of what changed, not of how many keys it took

## A Hook That Kept The Last Room's Document

- [x] `useCollaboration`'s cleanup cleared presence and cursors but not the
      document, role, permissions, undo flags or connection state, so a changed
      or disabled room showed the last one's
- [x] The cleanup resets them
- [x] Prove it: `useCollaboration.test.tsx`, eight tests through a stand-in
      client; the two room-change tests fail against the old hook, the six
      single-room tests pass either way and are the hook's first coverage
- [ ] `SharedNoteView` reads `collab.text` only while signed in with a server
      document, so the leak needed an in-app move between two share links to
      show; not reproduced in a real browser
- [ ] The hook's reconnect behaviour (offline edits, a second sync) is not
      covered here; it lives in the client and its tests

## A Save Shortcut That Did Nothing Where It Was Pressed

- [x] `useKeyboardShortcuts` allowed only `help`, `command-palette` and
      `open-search` while focus was in an input or textarea; the note body is a
      textarea, so Save, Share, Version History, New note, New folder and Toggle
      theme were dead in the editor, and Cmd+S fell through to the browser
- [x] Inverted: a field keeps `delete-note`, `undo`, `redo` and the Formatting
      keys; everything else reaches the app
- [x] Prove it: seventeen hook tests (seven fail against the old hook) and an
      e2e test that presses Ctrl+S in the real editor, which failed against the
      old build with no toast
- [ ] New note (Cmd+N), New folder (Cmd+Shift+N) and Toggle theme
      (Cmd+Shift+T) are chords browsers reserve, so the page may never see them;
      the hook now handles them if it does, which is not something a test here
      can show
- [ ] Not run on a Mac, where the chord is Cmd rather than Ctrl; `matchesShortcut`
      picks by `navigator.platform` and has its own tests

## Line markers go at the start of the line

Heading, list and quote shortcuts and buttons inserted their marker at the cursor, so mid-line text became `hello # world`. They now prefix every line the selection touches (`prefixLines` in `lib/insertText.ts`). Not tried on a Mac, Firefox or Safari.

## A Title That Was Never Encrypted

- [x] Content has been AES-GCM encrypted at rest since this app had encryption
      at all; `title` never was — not in `NOTES_STORE`, not in
      `DELETED_NOTES_STORE`, not in `VERSIONS_STORE`. Every note's title sat in
      IndexedDB in the clear, next to a body it was supposedly protecting. The
      server side was never exposed: `encryptNotePayload` in `syncService.ts`
      JSON-stringifies the whole note, title included, and encrypts that as one
      opaque blob before it is synced — the gap was purely local-at-rest
- [x] `saveNote`, `getNote`, `decryptNotesInPlace` (shared by `getAllNotes`,
      `getNotesByFolder`, `getNotesByTag`, `getDeletedNotes`), `searchNotes`,
      `createNoteVersion`, `getAllNoteVersions`, `putNoteVersions` and
      `putDeletedNotes` all encrypt and decrypt `title` the same way they
      already did `content`
- [x] A new `decryptTitle` helper is lenient in one direction only, the same
      asymmetry `readVersionContent` already uses for content, but without a
      strict side: a title that is not shaped like ciphertext, or that fails to
      decrypt, is handed back exactly as it was rather than refused. Title is a
      label, not something a restore writes destructively over existing
      content, so there is no case here that needs `readVersionContent`'s
      "return null and refuse" half — every existing note's title is in
      exactly this state the moment this feature ships, and it heals itself the
      next time the note is naturally saved. No forced migration script
- [x] `getNoteVersions` and `getNoteVersion` take an optional `encryptionKey`
      now and decrypt the title eagerly, because `VersionHistory.tsx` renders
      `version.title` straight from their result with no decryption step of
      its own — the same reasoning `decryptNotesInPlace` already follows for
      the notes list
- [x] `restoreNoteVersion` used to assign `title: version.title` raw. Once
      `createNoteVersion` started encrypting titles this would have written
      ciphertext literally into a live note's title the moment a version was
      restored — the same "base64 over a perfectly good note" class of bug
      this codebase already fixed once for content. Fixed by passing
      `encryptionKey` through to `getNoteVersion`, which now hands back an
      already-decrypted title; `restoreNoteVersion` itself needed no further
      change
- [x] `reEncryptLocalContent` (recovery-phrase key import) re-seals a title
      under the new key only when it is genuinely ciphertext under the old one.
      A title that is merely still-plaintext — every title on the device the
      day this shipped — is left exactly as it is and is **not** counted in
      `leftAlone`: it is not a record this key failed to open, so counting it
      would have told someone their import partially failed when nothing had
- [x] Audited `cloudBackup.ts`, `dataExport.ts` and the archive restore path:
      both read already-decrypted plaintext titles out of `getAllNotes` /
      `getAllNoteVersions` / `getDeletedNotes` and write them back through
      `saveNote` / `putNoteVersions` / `putDeletedNotes`, so once those encrypt
      and decrypt title, backups and restores do too with no changes of their
      own needed
- [x] Prove it: `titleEncryption.test.ts`, fifteen tests against real
      IndexedDB. Three fail outright without the fix (title is stored exactly
      as written, not re-encrypted on key import); the regression test for the
      dangerous case — restoring a version writing ciphertext into a live
      note's title — was separately confirmed to fail by reverting only
      `getNoteVersion`'s decrypt step and rerunning it, which is what the test
      exists to catch
- [x] `bulkDecrypt.test.ts`'s concurrency counts doubled (one decrypt per note
      for the title, one for the body) without the peaks changing: each note's
      title and body decrypt one after the other, and all notes in a batch
      still proceed together, so the peak stays at the note count rather than
      doubling to it
- [ ] Not exercised in a real browser past "a title round-trips, searches, and
      survives a restore without garbling" — the exact byte layout of a legacy
      plaintext title sitting in an actual person's existing IndexedDB (rather
      than one written by this session's own test fixtures) was not available
      to test against
- [ ] A title and a body encrypted under the same key with no AAD binding them
      to each other or to the note's id — the same posture `content` already
      has for local storage, not a new gap this introduces, but worth naming:
      nothing here stops a title from one note's row and a content field from
      another's being swapped by something that already has write access to
      the store

## A Live Cursor That Never Moved

- [x] `LiveCursors.tsx` measured where to draw a collaborator's cursor by
      reading `editor.textContent` off the textarea's wrapper `<div>` and
      slicing it to the cursor's position. A `<textarea>`'s text is never DOM
      content — React sets it through the `value` property, not as child
      text nodes — so that `textContent` is empty for the entire lifetime of
      the element, confirmed with a plain `jsdom` check outside any
      framework. Every collaborator's cursor rendered at the same fixed
      point, whatever their real position was, because slicing an empty
      string is always an empty string
- [x] The font was read from the wrapper too, rather than the textarea that
      actually carries the `font-mono` class, so even a correct text source
      would have measured at the wrong character width
- [x] `cursorPixelPosition` (`lib/cursorPosition.ts`) finds the real
      `<textarea>` inside the wrapper and mirrors the text before the cursor
      into an off-screen clone built with the textarea's own font, padding
      and content width — so it wraps exactly where the textarea wraps —
      then reads a zero-width marker placed right after it, corrected for
      the wrapper's own border and for how far the textarea has scrolled
- [x] Prove it: `cursorPosition.test.ts` stubs
      `Element.prototype.getBoundingClientRect` (not `HTMLElement.prototype`,
      which does not carry the method) to pin which element's text and
      scroll position feed the measurement and that the arithmetic is right;
      four of six tests fail when fed the original `container.textContent`
      in place of `textarea.value`
- [x] What jsdom cannot show — whether the mirror wraps at the same point
      the real textarea does — was checked in real Chromium outside the
      app: a 300px textarea styled like `.editor-textarea`, a paragraph long
      enough to wrap several times, the real function called across the
      whole text. The vertical position never went backwards, visited nine
      distinct lines, returned to the left padding after each wrap, and
      started exactly at the textarea's own 24px `padding-left`
- [ ] Not exercised through the actual collaboration feature end to end:
      `LiveCursors` only renders with a signed-in session and a server-backed
      document, which needs a database this environment does not have
      configured. The real-Chromium check above drives the same function
      against the same CSS, outside the app, as the nearest substitute
- [ ] Only checked at one textarea width and one font size; a very long
      unbroken run with no spaces (nothing for `white-space: pre-wrap` to
      break on) was not tried

## A Template Fill-In That Could Have Eaten A Link

- [x] `extractPlaceholders` deliberately skips a markdown link's label
      (`[Docs](url)`) — its regex checks for a following `(` — because a
      link and a placeholder share the same brackets, and its own comment
      says filling one in would corrupt the document. `applyTemplateValues`,
      the function that actually writes the filled-in values back, had no
      such check: `/\[([^[\]\n]*)\]/g` matches a link's label exactly the
      same as a real placeholder
- [x] Reproduced directly: filling a `Docs` placeholder in a string
      containing both `[Docs](https://example.com/docs)` and a separate
      `[Docs]` placeholder turned the link into
      `4 March(https://example.com/docs)` — the link destroyed, not
      personalised
- [x] No current template in `noteTemplates` contains a markdown link, so
      this had never actually fired in the app; found by noticing the
      asymmetry between the two functions' regexes, not by reproducing a
      failure live
- [x] Fixed by giving `applyTemplateValues` the same `(\()?` capture and
      skip `extractPlaceholders` already uses
- [x] Prove it: `templates.test.ts`'s new case fills a token used both as a
      link label and, separately, as a real placeholder in the same string,
      and checks only the real placeholder changed. Confirmed it fails
      against the original regex before restoring the fix
- [ ] Still latent in the sense that nothing stops a future template from
      introducing this exact token collision on purpose; the fix removes the
      mechanism, not the possibility of someone writing a template where a
      placeholder and a link share a name by choice (which would now just
      leave the link alone, the safer of the two wrong answers)

## A Custom Name That Outlived Its Template

- [x] `openPreview` resets `placeholderValues`, `brief` and `editedByHand`
      when a different template is opened, but left `customName` alone.
      Preview one template, type a name into "Note Name (Optional)", back
      out without creating a note, open a different template: its Note Name
      field still showed the first template's typed name, and creating the
      note from there gave it that wrong name
- [x] The same family of bug `handleSelectTemplate`'s
      `template.id === previewTemplate?.id` guard already fixed for
      `placeholderValues` leaking through the grid's own "Use Template"
      shortcut — found this time through `openPreview` instead
- [x] Fixed by adding `setCustomName("")` next to the resets `openPreview`
      already does
- [x] Prove it: `TemplateSelector.test.tsx`'s new case fails against the
      pre-fix code with the exact symptom (the stale name where blank was
      expected). Also checked live in real Chromium against the production
      build: the Note Name field read empty for the second template, and
      the note it created was titled after that template, not the stale name
- [ ] Found but not fixed in the same pass: the preview's own "Back" button
      (not the header's "Back to templates" ✕) calls `setPreviewTemplate(null)`
      directly rather than `closePreview`, so it skips `inFlight.abandon()`.
      A draft still in flight when that button is clicked is not marked
      abandoned, and if a different template's preview is opened before it
      resolves, that draft's answer can land in the new template's blanks.
      Reproducing it needs a controllable mock of
      `templates.draftBlanks.mutate` and a signed-in `useAuth`, neither of
      which the existing test file sets up yet

## A Drag That Undid Itself The Moment Anyone Typed

- [x] Dragging a note into a new folder, or past its siblings in the same
      one, writes the move straight to IndexedDB and reports the new list
      through `onNotesChange` — wired in `NotesApp.tsx` to a bare `setNotes`.
      `currentNote` is separate React state, and nothing told it the note it
      is showing just moved
- [x] Reproduced: open a note, drag its sidebar row into a different folder
      (the row updates, the store has the new `folderId`), then type one
      character into the editor. The autosave effect rearms on every
      keystroke with whatever `currentNote` is, and two seconds later writes
      that whole object — including the _old_ `folderId` — back over the row
      the drag had just moved. The note silently lands back in its original
      folder, with no error and nothing on screen to explain it
- [x] `Sidebar.reorder.test.tsx` always renders with `currentNote={null}`,
      which is exactly why this was never caught: that is the one condition
      under which the bug cannot fire, since there is no open editor to go
      stale
- [x] Found via a forked investigation across Sidebar.tsx, useDragDrop.ts and
      useNotes.ts's autosave effect, after my own pass through
      ConflictNotice, PresenceIndicators, the WebSocket collaboration server,
      shared/crdt.ts and AIChatBox turned up nothing new — a reminder that a
      fresh read of a file already covered elsewhere in the sweep is sometimes
      the one that finds something
- [x] Fixed with `handleNotesChange` in `NotesApp.tsx`: still calls
      `setNotes`, but also patches just `folderId` and `order` onto
      `currentNote` (through `updateCurrentNote`, which merges rather than
      replaces) whenever the updated list says the open note's copy of either
      field has moved. Patching only those two fields, rather than replacing
      `currentNote` with the list's copy outright, is what keeps an unsaved
      edit typed in the meantime from being thrown away by a drag that moved
      a _different_ note's position in the same list
- [x] Prove it: content is encrypted at rest, so a store-reading unit test
      cannot see what was actually typed. The regression test is in
      `e2e/local-notes.spec.ts` instead — drag the open note onto a freshly
      created folder, type into it, wait out the full autosave debounce, and
      check the store's `folderId` (which the test can read) against the
      editor's own displayed value (which it reads through the DOM instead
      of the store). Confirmed it fails against the pre-fix wiring with the
      note's `folderId` reverted to the folder it started in
- [ ] Not checked: whether the same staleness exists for the sync path
      pulling in a folder move from another device while this one has the
      note open and is mid-edit. `resolveOpenNote` already reconciles a
      sync's content/deletion against `currentNote`, but it was not audited
      here for whether a remote `folderId` change on the open note survives
      a concurrent local edit the same way this fix makes a local drag survive
      one

## A "Turn Off" That Stayed Armed Past An Unrelated Action

- [x] `TwoFactorSettings.tsx`'s "Turn off" button is a deliberate two-click
      confirm, gated on `confirmDisable` state: first click arms it
      ("Confirm turning it off"), second click actually disables. Nothing
      reset `confirmDisable` except `reset()` (closing the dialog, or a
      successful disable) — not when the person did something else instead
- [x] Reproduced: enter a code, click "Turn off" (arms the confirm), then
      reconsider and click "New recovery codes" instead — an unrelated,
      already-completed action that happens to share the same code field
      and sit in the same button row. New codes show, click "I have saved
      them" to get back to the enabled panel: the button still reads
      "Confirm turning it off", with no code even entered this time. Type a
      fresh code and click it once: two-step is disabled on the first
      click, not the second — the exact guard this UI exists to provide
- [x] Found by reading the component for the same sibling-state-not-reset
      shape this codebase has hit repeatedly elsewhere (a confirmation or a
      per-context field that one action resets and a neighbouring one
      forgets to) — this is also the finding parked as a suggested task at
      the end of the previous round, picked up directly this round since
      the fix, test and verification were already worked out
- [x] Fixed by adding `setConfirmDisable(false)` to `regenerate`'s
      `onSuccess`, next to the `setCode("")` already there
- [x] Prove it: `TwoFactorSettings.test.tsx`'s new case arms the
      confirmation, regenerates codes, returns to the enabled panel with a
      freshly typed code, and checks the button reads "Turn off" rather
      than "Confirm turning it off". Confirmed it fails against the pre-fix
      code with the exact wrong string ("Confirm turning it off" where
      "Turn off" was expected)
- [ ] Not checked: whether the same arm survives a _successful_ "Turn off"
      click that the server then refuses (a wrong or reused code) — the
      mutation's `onError` only toasts, and `confirmDisable` is left exactly
      as it was, so the button stays armed for a retry with a fresh code.
      That might be the right behaviour (the person is still mid-attempt)
      or might deserve its own look; not investigated this round

## A Reset-Link Notice That Outlived The Form That Asked For It

- [x] `EmailSignInForm.tsx`'s `register` and `requestPasswordReset` ("forgot")
      mutations share one `notice` state. The only place that ever cleared it
      was the three mode-switch buttons setting it to `null` on click —
      nothing stopped either mutation's own `onSuccess`, arriving later, from
      writing straight back into it
- [x] Reproduced: on "Forgot password", type an email and submit. Before the
      (slow) reply lands, click "Back to sign in". A moment later the reset
      mutation's `onSuccess` fires and calls `setNotice(message)` — the
      deliberately-vague "If that email has an account, a reset link is on
      the way" now renders under the sign-in form, about a request the
      person is no longer making. The same happens in reverse for
      `register`'s "check your email to verify" notice landing under
      whichever form was switched to next
- [x] Found via a forked investigation across this file, `VersionHistory.tsx`,
      `RecentlyDeleted.tsx` and `SharedWithMe.tsx` — the other three were
      already correctly guarded; this is the exact "stale reply, no
      ownership check" shape this codebase has fixed repeatedly elsewhere
      (`ShareModal`, `AIChatBox`, `CollaboratorsPanel`), just not yet here
- [x] Fixed with `noticeFor`, a ref recording which mode (`register` or
      `forgot`) the pending request was submitted under. Each mutation's
      `onSuccess` checks it before calling `setNotice`; the mode-switch
      buttons clear it alongside the `notice` they already clear
- [x] Prove it: `EmailSignInForm.test.tsx`'s new case submits the reset
      form, switches back to sign-in before the reply, then fires the
      captured `onSuccess` and checks the notice never appears. Confirmed
      it fails against the pre-fix code with the stale message rendered
      under the sign-in form
- [ ] Not seen in a live browser: this sandbox has no mail provider
      configured, so the sign-in page never offers email sign-in here. The
      fully-mocked component test is the established way this file is
      checked (its one existing test already uses the same approach)

(The "Turn off" confirmation-reset fix above was independently found and
fixed by a parallel session too, as "A Disable Confirmation That Outlived
The Click That Armed It" — same bug, same one-line fix, same test; merged
to one entry here rather than kept twice.)

## A Management Call That Proved A Code But Never Resealed

- [x] `verifySecondFactor` (the sign-in check) reseals a two-step secret under
      the current `JWT_SECRET` the moment a valid code proves the account can
      still open it, so `JWT_SECRET_PREVIOUS` is eventually not needed for
      that account. `requireCurrentCode` — which `disable` and
      `regenerateRecoveryCodes` both call — got the exact same proof and did
      nothing with it: it used the plain `decryptSecret`, which throws away
      whether the current or the previous key opened the secret
- [x] Reproduced: enroll, rotate `JWT_SECRET` (keeping `JWT_SECRET_PREVIOUS`),
      call `regenerateRecoveryCodes` with a valid code — succeeds, but the
      stored secret is still sealed under the previous key. Drop
      `JWT_SECRET_PREVIOUS` (the expected end of a rotation's grace period)
      and call `disable` with a fresh, otherwise-valid code: it throws the
      raw AES-GCM "Unsupported state or unable to authenticate data" error,
      which `asTrpcError`'s `TwoFactorError` branch does not catch, so it
      falls through to the generic rethrow — the account cannot turn
      two-step off, regenerate codes, or sign in again until it does
      (`verifySecondFactor` has the identical problem by then, since the
      secret was never migrated off the dropped key)
- [x] Found via a forked investigation across server/totp.ts, twoFactor.ts,
      password.ts, emailAuth.ts, googleAuth.ts, googleRoutes.ts, recaptcha.ts,
      recoveryPhrase.ts and keyImport.ts — everything else there came back
      clean (constant-time comparisons, replay-safe step-claiming, PKCE/state
      handling, checksum math all verified by hand); flagged honestly as a
      narrower, longer-tailed finding than this session's usual two-click
      repro, since it only bites after a rotation's grace period actually
      ends
- [x] Fixed by having `requireCurrentCode` use `decryptSecretAged` and reseal
      exactly as `verifySecondFactor` already does, right after the code's
      step is successfully claimed
- [x] Prove it: `twoFactor.test.ts`'s two new cases in the "after JWT_SECRET
      is rotated" block — one calls `regenerateRecoveryCodes` and checks the
      secret reads `current: true` afterward, the other drops
      `JWT_SECRET_PREVIOUS` after that call and confirms `disable` still
      succeeds with a fresh code. Both fail against the pre-fix
      `requireCurrentCode`, the second with the exact decrypt error quoted
      above
- [ ] Not fixed, and out of scope for this round: `asTrpcError`'s fallback
      (`throw error;`) still lets an unrecognised error type — this one
      included, had the reseal fix not closed it — reach the client
      unwrapped. Whether every such path should instead get a generic
      "something went wrong" `TwoFactorError` wrapper, rather than relying on
      each call site being exhaustively covered, was not investigated

## A "Broken Backup" Warning That Outlived The Backup It Was About

- [x] `describeBackupHealth` in `lib/backupSchedule.ts` reported "The last
      backup could not be decrypted" whenever `lastVerified.ok` was false,
      with no regard for _when_ that check ran relative to the newest backup
      actually taken since
- [x] Reproduced: a weekly verification finds one archive unreadable
      (`lastVerified: {ok: false, at: T}`). The automatic backup itself runs
      daily, so by the time the next weekly verification is due, several
      newer backups have succeeded (`lastBackupAt` now well after `T`) —
      and the dialog still shows "The last backup could not be decrypted",
      describing an archive that is no longer the one anyone would restore
      from, as if every backup since had also failed
- [x] `writeBackupJournal` merges rather than replaces by design (its own
      comment: "recording a backup does not erase the verification beside
      it"), so nothing resets `lastVerified` when a new backup succeeds —
      the staleness has to be noticed by comparing `lastVerified.at` against
      `lastBackupAt`, which the function already receives as input but never
      compared
- [x] Found by reading the function against its own two inputs and noticing
      it only used one of them, after extensive forked investigation this
      round (Login.tsx, App.tsx, SharedNoteView.tsx, NoServerNotice.tsx,
      DemoExpiredDialog.tsx, CookieNotice.tsx, server/totp.ts and siblings)
      came back with nothing both new and currently reachable
- [x] Fixed: "broken" is now reported only when `lastVerified.at >=
lastBackupAt` — the failure is genuinely about the current newest
      archive. Once a newer backup exists, the state falls through to the
      ordinary age-based ok/stale reading, the same as never having
      verified at all, rather than carrying a stale verdict forward
- [x] Prove it: `backupSchedule.test.ts`'s new case gives a ten-day-old
      failed verification alongside a backup taken an hour ago and expects
      anything but "broken". Confirmed it fails against the pre-fix code
      (which reports "broken" unconditionally) by reverting the comparison
      and restoring it after
- [ ] Not seen in a browser: cloud backup needs a signed-in session with
      S3 configured, which this sandbox does not have
- [ ] A related question not investigated: should a _successful_ re-check
      of an old failure actively clear anything, or is "falls through to
      the age check" always the right downgrade? Not pursued, since the
      current fix only needed to stop a false positive, not add a new
      positive signal

## An Undo Button That Could Fail With Nobody Told

- [x] A parallel session's "Offer Undo after deleting a note" landed on
      `main` while this branch was mid-round (merged in cleanly). Its Undo
      action, in `NotesApp.tsx`'s `deleteNoteWithUndo`, called
      `restoreDeletedNote(noteId)` with a bare `void`, discarding the
      promise
- [x] `restoreDeletedNote` is written to throw on failure deliberately —
      every other caller (`RecentlyDeleted.tsx`'s own Restore button, the
      Version History restore callback) wraps it in `try`/`catch` and shows
      its own `toast.error`. The Undo button was the one caller that did
      not, so a failed restore produced an unhandled promise rejection and,
      worse, _nothing visible_ to say Undo had not worked — the deleted
      note just stayed deleted with no further explanation from this call
      site
- [x] Concretely reachable, not just theoretical: `restoreNote` in
      `lib/storage.ts` rejects with "Deleted note not found" whenever the
      note is no longer in the bin at the moment it is called — which
      happens on a second click of the same Undo button (the toast's action
      button is not disabled or removed after use, so a double click, or a
      slow first click with the toast still showing, fires
      `restoreDeletedNote` twice; the first succeeds and removes the row
      from the bin, so the second always fails)
- [x] Fixed with a one-line `.catch(() => {})` on the Undo button's call,
      not a new toast of its own: `restoreDeletedNote`'s existing `catch`
      block already calls `setProblem` before it rethrows, and `NotesApp`'s
      own effect already turns a non-null `problem` into `toast.error`. A
      second explicit toast here would have doubled up with that existing
      one (confirmed this double-toast already exists, latently, in
      `RecentlyDeleted.tsx`'s own Restore button for the same reason — left
      alone as pre-existing and out of scope); the fix only needed to stop
      the rejection from being unhandled, not add new user-facing text
- [x] Prove it: a new e2e test fires two native `click()`s on the Undo
      button in one `evaluate` call (so React cannot remove the button
      between them), and asserts no `pageerror` fires. Confirmed it fails
      against the pre-fix `onClick` with the exact predicted console error
      (`Error: Deleted note not found`) by reverting the `.catch` and
      rebuilding, then restored the fix and reran — passes, alongside the
      existing single-click Undo test and the full 32-test e2e suite
- [ ] The existing double-toast in `RecentlyDeleted.tsx`'s Restore button
      (one from its own `catch`, one from the hook's `problem` effect) was
      found while reasoning about this fix but is pre-existing, cosmetic
      (extra noise, not wrong information) and out of scope for this round

## A Tag Rename That Clicking Away Threw Out

- [x] A parallel session's tagging feature (adding/removing tags on a note,
      and renaming or merging a tag across every note that carries it)
      landed on `main` and merged into this branch cleanly. Its tag-rename
      box, in `Sidebar.tsx`, had `onBlur={() => setRenamingTag(null)}` —
      clicking away from the box discarded whatever was typed,
      unconditionally, with no save and no feedback
- [x] This codebase had already fixed the exact same bug, in the exact same
      file, for the folder-rename box: "clearing the box and clicking away
      left an empty field open," fixed so blur with a non-empty name saves
      it (`handleUpdateFolder`) and blur with nothing typed cancels. The tag
      rename box, written later, did not carry that fix over — its blur
      handler never looked at what was typed at all, so even a fully
      typed, deliberate rename was thrown away the moment focus left the
      box for any reason other than pressing Enter: clicking a note,
      clicking elsewhere in the sidebar, tabbing away
- [x] Fixed by reusing `finishRename` (already defined, already used by the
      Enter handler) in `onBlur` instead of a bare `setRenamingTag(null)`:
      it already cancels when the draft is blank and saves otherwise, so no
      new guard was needed, only pointing blur at the function that was
      already correct
- [x] Checked for the double-fire this mirrors in the folder box (Enter
      saves, which can itself trigger a native blur on the input being
      unmounted, which could call the save a second time): the folder box
      already does this and is proven safe in its own tests, and a second
      `renameTag` call here is harmless by construction — once the first
      call has renamed `from` away, `renameTag`'s own empty-`affected`
      check makes a repeat call a no-op
- [x] Prove it: two new `Sidebar.tags.test.tsx` cases (blur with a typed
      name calls `onRenameTag`, blur with only whitespace does not and
      closes the box) and a new e2e test that renames a tag by typing and
      then clicking into the editor instead of pressing Enter, checking the
      new name is shown and the old one is gone. All three fail against the
      pre-fix `onBlur` — the unit tests directly, the e2e test with the
      predicted symptom (the tag stays "ideas", never becomes "plans") —
      confirmed by reverting the fix and rebuilding, then restored and
      reran clean alongside the full 35-test e2e suite, `pnpm check`,
      `pnpm test` (3201 passed) and `pnpm build`
- [ ] Not checked: whether the same gap exists in any other per-item rename
      box added since the folder fix; this was found by noticing the new
      tag box specifically, not by an exhaustive sweep

## A Tag Cut In Half At The Length Limit

- [x] The same new tagging feature's `cleanTag` (`lib/noteTags.ts`) cuts a
      typed tag to `MAX_TAG_LENGTH` (100 UTF-16 units) with a bare
      `.slice(0, MAX_TAG_LENGTH)`, the exact anti-pattern this codebase has
      already fixed in several other places for exactly this reason:
      `exportFilename`'s file name, `titleFrom`'s saved chat title, and
      `applyTextToYText`'s collaborative edits all cut a string to a fixed
      length and all needed a follow-up fix once someone typed an emoji
      near the boundary. A character made of two UTF-16 units (an emoji)
      landing across the cut leaves a lone high surrogate dangling at the
      end, which has no UTF-8 form
- [x] Concretely reachable: type (or paste) a tag of 98 plain characters
      plus an emoji plus more text — a name nobody would call unusual for
      a long project or client name used as a tag — and the stored tag
      ends in a lone surrogate. That tag is plaintext (never encrypted,
      unlike title and content) and goes straight into the sync push as
      JSON over HTTP, where the lone surrogate has no UTF-8 encoding and
      arrives as U+FFFD: a different string synced to the server than the
      one actually typed, with nothing to say so
- [x] Found by noticing `MAX_TAG_LENGTH` is 100 — the same number
      `exportFilename` already cuts at, for the same reason (matching the
      server's limit) — and checking whether the newer function had
      carried over the surrogate guard the older one needed. It had not
- [x] Fixed the same way `exportFilename` already does it: after the
      existing cut, drop a trailing lone high surrogate with a regex check
      rather than importing `cutUnits` from `shared/chat.ts`, which is a
      chat-specific module for a tag-cleaning one to reach into
- [x] Prove it: a new `cleanTag` test mirrors `exportService.test.ts`'s own
      emoji-at-the-boundary case exactly (padding at `MAX_TAG_LENGTH - 2`,
      `- 1` and `0`, checking no lone surrogate and that the string
      round-trips through UTF-8 unchanged). Confirmed it fails against the
      pre-fix `cleanTag` with the exact predicted symptom (the result ends
      in a lone surrogate, which prints as a replacement character), by
      reverting the fix and rerunning, then restored and reran clean
      alongside the rest of `noteTags.test.ts`, `pnpm check`, the full
      `pnpm test` (3202 passed) and `pnpm build`
- [ ] Not checked against a real sync push to a real server: reasoned from
      how JSON/UTF-8 encodes a lone surrogate (as U+FFFD, per spec), not
      observed over the wire, since this sandbox has no database

## A Pasted Tag List That Overflowed The Limit In Silence

- [x] A forked investigation of `CollaboratorsPanel.tsx` (not yet read
      closely this session) raised a real-looking mechanism — every
      mutation's `onSuccess` calls `refresh()`, which closes over `noteId`
      from the render it runs in, and TanStack Query v5's `useMutation`
      re-syncs its options to the latest render in a `useEffect` (confirmed
      by reading the installed `@tanstack/react-query` source), so a
      mutation that settles after a note switch could invalidate the wrong
      note's lists. Checked for a live repro and could not find one: the
      only thing that could move `currentNote.id` to a _different_ note
      while `ShareModal`/`CollaboratorsPanel` stays mounted would be
      clicking a different sidebar row, and a Playwright check confirmed
      Radix's modal `Dialog` overlay blocks that click entirely (the row's
      own click handler never fires while the dialog is open); no keyboard
      shortcut switches notes either, and `resolveOpenNote` never changes
      the open note's id. Documented, not fixed, for the same reason the
      `SharedNoteView` ref-reset gap and the `DemoExpiredDialog` edge case
      were left alone in earlier rounds: real mechanism, no reachable path
      today
- [x] Found instead, while re-reading `NoteTags.tsx` for anything the
      rename-box and surrogate-pair fixes might have missed: pasting a
      comma-separated list into the tag box builds on `tags` one entry at a
      time (`commit`), and `addTag` silently returns the same array once
      `tags.length >= MAX_TAGS` (50) — so a paste that pushes past the
      limit adds what fits and drops the rest with nothing to say so. The
      same silent-partial-success shape this codebase has fixed repeatedly
      elsewhere (a reorder whose write fails, a restore that silently does
      nothing), just reached through a paste instead of a storage failure
- [x] Concretely reachable: a note already near 50 tags, pasting a
      longer list (copied from another note, a spreadsheet column, a
      project's full label set) silently keeps only as many as fit
- [x] Fixed in `commit`: walk the pasted entries one at a time instead of a
      bare `reduce`, and note when a non-empty, non-duplicate entry was
      rejected specifically because the list was already at the limit
      (rather than because it was blank or already there, neither of which
      deserves a complaint) — then one `toast.error` names the limit
- [x] Prove it: two new `NoteTags.test.tsx` cases — pasting past the limit
      toasts and still adds what fits, pasting a mix of a duplicate and a
      genuinely new tag that both fit toasts nothing. The first fails
      against the pre-fix `commit` (confirmed by reverting and rerunning:
      the tags are still added correctly, only the missing toast fails),
      restored and reran clean alongside the rest of `NoteTags.test.tsx`,
      `pnpm check`, the full `pnpm test` (3204 passed) and `pnpm build`
- [ ] Not seen in a real browser: this is one component test among several
      for this file, matching how the box's other behaviour (add, remove,
      blur-saves) is already tested, not through `pnpm test:e2e`

## A Moved Note Landing Inside A Folder It Could Not See

- [x] A parallel session's move-from-row work (moving a note or folder
      without dragging, reordering with Alt+Up/Alt+Down, numbering
      duplicate folder names, always-visible row actions on touch) landed
      on `main` and merged into this branch with three small conflicts (one
      real logic overlap, resolved by keeping the newer, ref-based
      `replaceNotes` in `useNotes.ts` over the older local
      `handleNotesChange` it superseded; two were independent blocks of
      test/feature code appended at the same spot, resolved by keeping
      both)
- [x] `renderMoveControl`'s "Move to a folder" button always means "append
      at the end" — it has no position picker — and passes
      `sortedFolderNotes(target).length` as the target index.
      `sortedFolderNotes` reads from whichever `notes` this render of
      `Sidebar` was handed, which is the **same** list a search or tag
      filter narrows everywhere else in this app. While filtered, that list
      can be missing most or all of the target folder's real notes, so
      `moveNoteToFolder` (`lib/dragDropUtils.ts`) computed the new note's
      `order` by averaging against whatever of the target folder happened
      to still be visible — in the worst case, an empty list, which put the
      moved note's `order` at the literal `calculateNewOrder([], 0)` special
      case: `0`, landing it before every real note already there instead of
      after them
- [x] Concretely reachable, no live-browser caveat needed: filter the
      sidebar by a tag, and use the "Move to a folder" button on a note
      that has it to send it to a folder holding notes that do not carry
      that tag (or any notes at all, from the filtered list's point of
      view). The same happens mid-search, through either the button or an
      ordinary drag, to any folder holding notes the search does not match
      — a pre-existing hazard in drag-and-drop itself, reachable for the
      first time as a _guaranteed_ repro through the brand new button,
      which is what this round actually fixes cleanly; the search+drag case
      is improved as a side effect (appending past the end is now correct
      there too) but a drop between two specific, visible notes mid-search
      is not, and is noted as a remaining, narrower gap rather than chased
      further
- [x] Fixed in `moveNoteToFolder`: appending (`targetIndex` at or past the
      end of the list it was given) now orders by `Date.now()` instead of
      delegating to `calculateNewOrder`, the same way a freshly created note
      already gets its order. That needs nothing from the possibly-filtered
      list at all, so there is nothing left for a filter to make incomplete.
      `calculateNewOrder` itself, and the position-aware branch for a drop
      between two specific notes, are both unchanged — folders are never
      filtered, so `moveFolder`'s own sibling computation was never at risk
- [x] Prove it: a new `dragDropUtils.test.ts` case builds the exact
      split — a target folder whose real notes (orders 10, 20, 30) are not
      all in the list the caller passes — and checks the result lands after
      `Date.now()` captured before the call, not squeezed at `11`. Fails
      against the pre-fix code with exactly that number. A new e2e test
      reproduces it through the real UI (tag two untagged notes' folder as
      the destination, tag a third note elsewhere, filter to it, move it to
      that folder) and checks the real, decrypted `order` column afterward;
      it is deterministic, not a one-off flake, confirmed by running it
      three times clean and then twice more against the reverted code,
      both failing the same way. Writing it surfaced two unrelated races in
      the test itself, not the app: filling a note's title too early can
      land on the _previous_ note if its own creation has not finished
      switching yet (the title box is one persistent DOM node, reused
      across notes), and a freshly created note's default name can already
      be numbered (`Untitled Note 2`) if an earlier rename in the same
      folder has not autosaved to the store yet, which `uniqueTitle` reads
      from. Both are now guarded with an explicit wait on the title box's
      own value before typing into it, rather than trusted to settle in
      time
- [ ] The drop-between-two-visible-notes case, mid-search, in either the
      folder tree or (now) the tag-filtered list, still averages against a
      possibly-incomplete neighbour list — not fixed, since a real fix needs
      the target folder's full contents, which nothing here keeps once a
      filter has replaced `notes` with something narrower

## A Moved Folder That Could Duplicate A Sibling's Name

- [x] The same batch of upstream work that added the "Move to a folder"
      button (and the order bug above) also added "Number folders that
      share a name with a sibling" — `createFolder` and `updateFolder` both
      call `uniqueTitle` against the destination's existing names, numbering
      a new or renamed folder " 2", " 3" and so on. `moveFolder`
      (`hooks/useDragDrop.ts`), used by both drag-and-drop and the new "Move
      folder" button, never did: it computes the new sibling list to place
      the folder among, but only used it for the `order` value, never to
      check the folder's own _name_ against it
- [x] The numbering commit's own message cites "move lists" becoming
      ambiguous as the reason two same-named folders are a problem worth
      fixing — and then left the one operation actually named "move" as the
      one place a brand new collision could still be created
- [x] Concretely reachable, not hypothetical: create a folder named "Work"
      inside Alpha, create an unrelated folder also named "Work" at the top
      level, then use its row's "Move folder" button (or drag it) into
      Alpha — both come out named "Work", exactly the side-by-side
      confusion, move lists included, the numbering feature exists to
      prevent
- [x] Fixed by computing the same `uniqueTitle(folder.name, siblings)` call
      `createFolder`/`updateFolder` already make, against the very sibling
      list `moveFolder` already builds for the order calculation — no new
      data needed. A same-parent reorder (Alt+Up/Down, or a drag that does
      not change the parent) passes the unchanged name against siblings that
      already exclude it, so it is a no-op there
- [x] Prove it: three new `useDragDrop.moveFolder.test.tsx` cases — numbers
      a move into a folder that already has the name, leaves an
      unambiguous move alone, and does not renumber a same-parent reorder.
      The first fails against the pre-fix `moveFolder` (confirmed by
      reverting and rerunning: the folder keeps its unnumbered name). A new
      e2e test reproduces it through the real UI (a collapsed subfolder
      named "Projects" inside Alpha, an unrelated top-level "Projects"
      moved into Alpha via its row's button) and reads the real, decrypted
      folder names back; it also fails against the reverted code with both
      folders still named "Projects". Restored and reran clean alongside
      the rest of `useDragDrop.*.test.tsx`, `pnpm check`, the full
      `pnpm test` (3231 passed), `pnpm build` and the full 45-test e2e
      suite

## A Deleted Recording Whose Transcription Still Landed

- [x] `VoiceMemo.tsx`'s Delete button (`clearRecording`) stays enabled the
      whole time a transcription is in flight — the existing
      `VoiceMemo.test.tsx` case for the adjacent bug (a newer recording
      made during an old transcription) says so explicitly in its own
      comment: "Delete stays enabled during transcription, so this race is
      real." That test proved the recording itself survives the race
      (right URL revoked, the new recording's button still there), but
      never checked the one thing that actually matters: whether
      `onTranscription` — the callback that inserts text into the note —
      still fires for a recording the person had just deleted. It does.
      `clearRecording` only revoked the URL and cleared local state; it
      never touched `inFlight`, so the pending request's `attempt` stayed
      current, and the reply landing later walked straight past
      `inFlight.owns(attempt)` and inserted the transcribed text into the
      note regardless
- [x] Concretely reachable, no caveat needed: start a recording, click
      Transcribe, click Delete before the reply lands (a realistic window —
      transcription calls a remote provider and takes real seconds), and
      the deleted recording's words still appear in the note moments later
- [x] Fixed by having `clearRecording` call `inFlight.abandon()` — the same
      call `stopTranscribing` already makes explicitly — and reset
      `isTranscribing` when it did, so the button row does not go on
      showing "Stop transcribing" for an attempt that no longer exists.
      Checked that this does not misfire from the function's OTHER call
      site, inside `handleTranscribe`'s own success path (`clearRecording`
      after a transcription it started): `abandon()` there just aborts an
      `AbortController` whose request has already resolved, a no-op, and
      sets `current` to `null` slightly ahead of the `finally` block's own
      `inFlight.settle(attempt)`, which then correctly finds nothing left
      to settle and skips redundantly
- [x] Prove it: a new `VoiceMemo.test.tsx` case under "transcribing a
      recording" — start recording, transcribe, delete before the
      controlled promise resolves, then resolve it, and check
      `onTranscription` was never called. Fails against the pre-fix
      `clearRecording` with exactly that (one call, carrying the deleted
      recording's text); restored and reran clean alongside the rest of
      `VoiceMemo.test.tsx` (13 tests), `pnpm check`, the full `pnpm test`
      (3232 passed) and `pnpm build`
- [ ] Not seen in a real browser or against a real microphone and
      transcription provider: every `VoiceMemo.tsx` fix in this codebase's
      history, this one included, is proven at the component level with a
      fake `MediaRecorder` and a controlled mutation promise, the same
      surface this test uses

## A Working Shortcut Nobody Could Find

- [x] `Sidebar.tsx`'s Alt+Up / Alt+Down reorder (`nudgeNote`, `nudgeFolder`,
      from a recent round's move-from-row work) is real and wired: it gives
      the focused row an `aria-keyshortcuts` hint for assistive tech, but
      that is invisible to a sighted person, and `lib/shortcuts.ts`'s
      `SHORTCUTS` array — the list the Keyboard Shortcuts dialog and the
      command palette's key hints both read from — never gained an entry
      for it. The exact inverse of this codebase's most repeated shortcut
      bug: every earlier instance was a shortcut _advertised_ in the help
      dialog that did not actually run anywhere (Formatting, the Command
      Palette's own rows, the footer's Cmd+?); this one _runs_, correctly,
      and was simply never advertised, so nobody browsing the help dialog
      would ever learn it exists
- [x] Concretely reachable as a documentation gap, not a behavioural one:
      open Keyboard Shortcuts (Cmd+/ → the footer tip, or Cmd+?) and search
      for "reorder" — nothing comes up, even though the feature works the
      moment a note or folder row has focus
- [x] Fixed with one new `SHORTCUTS` entry (`reorder-item`, category
      "General", keys `["Alt", "↑/↓"]`) — display-only: `ShortcutsModal`
      already renders any entry generically through `formatKeys`, and
      nothing calls `matchesShortcut`/`getShortcutById` for this id, so the
      real key handling already living directly in `Sidebar.tsx`'s own
      `onKeyDown`s is untouched and carries no risk from this change
- [x] Prove it: a new `shortcuts.test.ts` case (the entry exists and
      includes "Alt"), a new `ShortcutsModal.test.tsx` case (the dialog
      renders its name and keys), and a new e2e test that opens the real
      dialog with Ctrl+? and finds it. All three fail against the pre-fix
      `SHORTCUTS` (confirmed by reverting and rerunning, including the e2e
      one against a rebuilt app); restored and reran clean alongside
      `pnpm check`, the full `pnpm test` (3234 passed), `pnpm build` and
      the full e2e suite (one unrelated test, "Alt+ArrowDown … survives a
      reload", flaked once in the full run and passed cleanly on its own —
      this change never touches note creation or ordering, only
      `shortcuts.ts` and its own tests)

## A Cancel Button That Could Race Its Own Verify

- [x] Read through several files this round without landing on a concrete,
      cleanly fixable bug before this one: `AIChatBox.tsx`'s Delete button
      staying enabled while a conversation is generating (already safe —
      `startNewChat` abandons the in-flight attempt, and a late server-side
      write to a just-deleted conversation would just fail a foreign key
      check into the existing generic error path); the same
      reorder-during-search data-corruption risk flagged and deliberately
      deferred two rounds ago, reconsidered and still deferred for the same
      reason; `ActiveSessions.tsx`, `TwoFactorSettings.tsx`,
      `dataExport.ts`, `server/accountDeletion.ts`, `server/collab.ts`,
      `server/templateDrafting.ts` all read clean
- [x] `Login.tsx`'s 2FA screen has two buttons that can both be mid-request
      at once: the code auto-submits `verify.mutateAsync` on the sixth
      digit, and "Cancel and sign in as someone else" was only disabled by
      `cancel.isPending`, never by `verify.isPending`. Traced the
      consequence through `server/routers.ts`'s `verifyLogin` and
      `completeSecondFactor` in `server/session.ts`: `completeSecondFactor`
      calls `rotate({currentSessionId: pending.sid, ...})` against the
      pending session captured when the request started, and `cancel`
      calls `endSession`, which revokes that same session. If Cancel's
      request reaches the server first, the rotate a moment later finds
      nothing to rotate and throws `SessionUnavailableError` — and by then
      `handleCancel` has already invalidated `loginState`, switching
      `status` away from `"pending_2fa"`, so `handleVerify`'s catch sets
      `error` into a branch of the page that is no longer rendered. The
      person who clicked Cancel sees the sign-in form appear as asked; a
      verification failure they will never see happens a moment later,
      for nothing they can act on
- [x] Concretely reachable: type a 2FA code (it auto-submits) and click
      Cancel before the reply lands — two actions that make sense in
      sequence to someone who typed the code before remembering they meant
      to switch accounts, not a contrived double-click
- [x] Fixed with one added condition: the Cancel button's `disabled` now
      also checks `verify.isPending`. The "Lost your phone? Use a recovery
      code" toggle was deliberately left alone — it does not send a
      request, and the `error` paragraph it could land under is rendered
      outside that toggle's own conditional, so switching between the OTP
      and recovery-code forms mid-verify does not lose the reply the way
      leaving the whole `pending_2fa` branch does
- [x] Prove it: a new `Login.test.tsx` — this page had no test file at all
      before this round — with two cases: the button is enabled with
      nothing pending, and disabled while `verify.isPending`. The second
      fails against the pre-fix `disabled={cancel.isPending}` (confirmed by
      reverting and rerunning); restored and reran clean alongside
      `pnpm check`, the full `pnpm test` (3236 passed) and `pnpm build`
- [ ] Not seen in a real browser or against a real signed-in, 2FA-pending
      session: this sandbox has no database, so every mutation here —
      `verifyLogin`, `logout`, `loginState` — is mocked, the same
      limitation as every other session/auth-adjacent fix in this
      codebase's history. The server-side trace through `completeSecondFactor`
      and `endSession` is read from the source, not reproduced against a
      real race

## Reordering A Note Mid-Search Could Scramble Its Hidden Siblings

- [x] Revisited the narrower gap explicitly left open two rounds ago (see
      "A Moved Note Landing Inside A Folder It Could Not See"): a drop
      between two specific, visible notes mid-search. Chasing it through
      `Sidebar.tsx`'s new Alt+Up/Alt+Down nudge led to the same root cause
      again, but this time with no drag gesture needed at all —
      `reorderNotesInFolder` (`hooks/useDragDrop.ts`), called by both the
      nudge and by drag-and-drop's same-folder reorder, filters `notes` —
      the **same** search- or tag-narrowed list everywhere else in this
      app — down to one folder, then renumbers the result to sequential
      `0, 1, 2, ...`. A note in that folder the filter is hiding keeps
      whatever `order` it already had, now colliding or interleaving
      wrongly with the renumbered visible ones once the filter clears
- [x] Concretely reachable, no live-browser caveat needed this time either:
      put three notes in one folder, search for two of them (hiding the
      third), and nudge one of the two visible ones with Alt+Up or
      Alt+Down. `reorderNotesInFolder` sees only the two matches, so it
      reorders as if the folder held exactly two notes — the hidden third
      is never consulted and never written, but the two visible ones are
      renumbered `0, 1` regardless of where `2` (or higher) actually sat
- [x] Unlike the append case fixed two rounds ago, a same-folder reorder
      has no `Date.now()` escape hatch — it genuinely needs the target
      position among the folder's real notes, which the narrowed list
      cannot supply. Rather than guess, or quietly do nothing (which the
      two previous rounds both rejected for this exact reason — a silent
      no-op is its own bug), `reorderNotesInFolder` now takes a
      `listNarrowed` flag and refuses the whole operation with a
      `toast.error` telling the person to clear the filter first. `Sidebar`
      passes `searchActive || !!activeTagFilter`, the same two props it
      already reads for other narrowed-list messaging. The drop-to-a-
      specific-position-in-a-different-folder gap noted two rounds ago is
      a separate code path (`moveNoteToNewFolder`) and is still open
- [x] Prove it: a new case in `useDragDrop.reorder.test.tsx` — two notes,
      `listNarrowed: true` — asserts nothing is saved, `onNotesChange` is
      never called, and the toast fires. Fails against the pre-fix code by
      actually reordering (confirmed by reverting and rerunning); restored
      and reran clean alongside the file's other three cases, the full
      `pnpm check`, `pnpm test` (3237 passed), `pnpm build` and a new
      e2e test — three notes, search narrows to two, Alt+ArrowDown on one
      of them — checking the real decrypted `order` column is untouched
      and the toast is visible. That e2e test fails the same way
      (confirmed against a rebuilt pre-fix app) and passes restored,
      alongside the full 47-test e2e suite

## A Tag Chip's Remove Button Too Small To Hit

- [x] Two rounds in a row of extensive static reading (client and server:
      2FA, OAuth, email auth, password hashing, the collaboration
      WebSocket server, S3 backups, rate limiting) plus two dedicated
      subagents (one reading the full 1755-line `storage.ts`, one live-
      testing the running app through Playwright across version history,
      the command palette, reordering under a filter, and template
      drafting) found nothing new. This round's fix was spotted only after
      a parallel session's "Make row action buttons finger-sized on a
      touch screen" landed — the same WCAG 2.2 target-size theme, but in a
      file that fix never touched
- [x] `NoteTags.tsx`'s "Remove tag" button had no size or padding classes
      at all — `className="rounded-full hover:text-destructive"` with
      nothing but a bare `<X className="h-3 w-3">` inside. With no padding
      to pad out a hit target, the button's clickable box is exactly the
      icon's own 12×12px, well under WCAG 2.2's 24px minimum and smaller
      even than the 20px note-row buttons the parallel session just fixed
- [x] Concretely reachable, no caveat: every tag on every note has one of
      these, always visible (not hover-gated), on every device including
      touch, where a 12px target is hard to hit precisely
- [x] Fixed by padding the button out to a real `h-6 w-6` (24px) target,
      centred around the icon, with a matching `-m-1` negative margin so
      the chip's own visual footprint does not grow — checked with a
      screenshot and a live bounding-box read before settling on this
      approach, since the first instinct (just add `p-1.5`) would have
      made every tag chip visibly taller
- [x] Prove it: a new `NoteTags.test.tsx` case asserts the button's
      className contains `h-6`/`w-6` — fails against the pre-fix
      className (confirmed by reverting and rerunning). A new e2e test
      reads the button's real rendered bounding box and asserts it is at
      least 24×24 — fails the same way against a rebuilt pre-fix app
      (12×12 measured). Both restored and reran clean alongside
      `pnpm check`, the full `pnpm test` (3246 passed), `pnpm build`, and
      prettier
