# Linked research and execution sessions (v0.6)

The v0.5 real graphical workflow succeeded, and its screenshot was visually inspected: native editor and console on the left, live Variables and Resources on the right. The default right column is narrow, so v0.6 replaces horizontal tab overflow with two rows and increases graph label sizes. Native sash resizing remains available.

## Explicit asset links

The existing bounded note scan now also indexes basic relative inline Markdown links (including URL-encoded paths) and explicit-extension non-note wikilinks. Links only resolve against the existing local inventory. Ambiguous basenames, missing/excluded paths and outside-project paths are not guessed. External URLs are ignored. Fenced/inline code and comments are excluded. The scan limits the combined reference/issue count to 12,000. The original note graph is preserved, including its existing wikilink-resolution semantics. The Links view merges the two indexes without duplicates. It follows the active indexed editor or an explicitly chosen file, and lists referencing notes and outgoing saved links. Copy Link creates a relative Markdown link for a chosen destination note; it does not edit the note. Reference-style links, complex Markdown syntax, Obsidian plugin-specific metadata and actual code/data dependencies are outside scope. An explicit link is not proof of data use or scientific provenance.

## Sessions

The registry maps live host terminal objects to transient local IDs. Provider metadata is recorded only for terminals launched through Potr during this extension host lifetime. It distinguishes exact project launch cwd, known other cwd (excluded), and unknown cwd (labelled). Launch cwd does not prove current cwd. Focus calls only terminal.show(), never sends input. Explicit agent launches retain the existing fixed CLI invocation and provider authorization. Shell restoration is managed by Positron; Potr does not reconstruct past conversations, store prompts or infer that a provider is still running. No automatic external calls. Session registry is host-independent and unit-tested with terminal objects; the desktop smoke exercises actual terminals.

## Validation

The old full-dashboard and four-pane scenarios remain intact. Added graphical checks inspect the active R script's explicit note references and focus a real terminal. Synthetic data only. Real provider authentication, runtime process recovery across restart and native Windows/macOS GUI behavior remain unverified.
