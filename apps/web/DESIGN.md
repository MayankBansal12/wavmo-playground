# Wavmo · A writing surface and its tools

The first line is the most important control. A person arriving at a blank page can type immediately. A returning writer can pick up a sentence. Everything else should help the writer get back to that line.

Try the real editor at `/` and the isolated examples at `/design`. The playground uses the editor, selection tools, page settings, and drawing components from the product. Its edits and appearance changes live only in memory and reset on reload.

## What I learned from Skiper UI

These observations cover the public site and interactive demos in desktop Chrome and phone-sized touch emulation. Sizes are measurements at a 1360 × 846 desktop viewport. They describe the reference. Wavmo has its own implementation, artwork, fonts and dimensions.

### The landing page uses two typographic scales

On the [home page](https://skiper-ui.com/), the most expressive element is a tightly set, animated display face at 96 px with a 96 px line height. Small, tracked serif capitals above and below give it the proportions of a book cover. The compact navigation uses 13 px Inter. The contrast between those scales gives the page its personality even before the motion starts.

The header occupies a centered strip about 744 px wide. Its warm gray background (#F5F4F3), 16 px corners, 10 px inset, white 32 px controls with 12 px corners and 8 px gaps do most of the work of grouping. The logo and the primary action carry the blue. At phone width the secondary links drop away and the two main actions stack.

**Wavmo** uses the dramatic scale in the playground type specimen. The actual document opens at the writer’s preferred size. A folded blue W, a small uppercase name, free space on both sides of the toolbar and white controls on a warm surface give the page an identity even before the writer adds a title.

### The gallery lets the work explain itself

The landing grid varies the shapes of its frames. The [component catalog](https://skiper-ui.com/components) settles into equal columns with a repeated image ratio, a name on the left and a quieter identifier on the right. Counts sit above the baseline in brackets. Search, sorting and source filters float above a blurred lower edge. In the desktop gallery, hovering the second tile played its video while the adjacent videos stayed paused. Animation answers the question of what that particular component does.

**Wavmo** gives a blank document three miniature examples. A dated leaf, a pen gesture and a book cover communicate the result before a click. The pointer moves inside a tile, while the tile and its caption stay put. All three choices work with a tap or keyboard. Any actual writing removes the row. Focus mode skips it altogether.

### The sidebar is also a position indicator

Open the index in the [Dynamic Island demo](https://skiper-ui.com/v1/skiper2). The selected item extends one horizontal tick into the list. Its text turns blue. Neighboring ticks stay short and the lower edge fades away. Switching the grouping changes the list from a numeric index to named collections. The component stays in place. On the phone layout the index can occupy most of the stage.

**Wavmo** uses the extended tick for the current heading. Heading levels determine indentation. The outline includes a section count, an independent scroll area, a return link after a jump and a word count at its foot. On touch, a single reorder switch reveals the move controls for every section. We keep the ends of a document legible, since even the last heading may be the one the writer needs.

### Different popups imply different commitments

The [navigation menu](https://skiper-ui.com/) unfolds into the width of the header, with very large tightly spaced links over blurred content. Account and legal information sit in separate strips. The command palette instead dims the entire page and presents an inset search field, grouped rows, a white active row and a quiet footer showing the current destination. The [region picker demo](https://skiper-ui.com/v1/skiper20) uses a darker surface, a search field, large circular flags, full-width row feedback and a close control. The density changes with the task.

**Wavmo** keeps writing commands local. A slash opens a filterable list at the caret. Formatting and Find float over the page so a line stays in place when tools open. Selection tools follow the passage. Pinned tools keep a stable edge above the page on desktop or above the keyboard on narrow screens. Find keeps the current match above the keyboard and groups less common actions behind the disclosure on small screens. Page settings open at the control that owns them, with visible scope and a reset action. The file menu puts save status below the actions. Before replacing any writing, a short confirmation names the action, explains recovery and offers a safe way back to the same line. Version history earns a modal because comparing and restoring two drafts needs sustained attention. On phones it shows two complete cards side by side, with stepped navigation for longer histories. Escape should take the writer back to the same selection. Cmd/Ctrl+K stays available for links.

### The demos keep the object and change its context

In the [theme toggle demo](https://skiper-ui.com/v1/skiper4), opening information creates a split view with the live controls still available. The options panel changes scale and gap near the example. In the [music state](https://skiper-ui.com/v1/skiper2), the small dark shape expands around artwork, track details and playback controls. The [sign-in example](https://skiper-ui.com/v1/skiper56) gives a single field almost the whole stage. The [quick start guide](https://skiper-ui.com/docs/quick-start) pairs small monospace labels with spacious paragraphs and a recessed command field.

**Wavmo** keeps one live diagram through expansion. The toolbar follows the diagram’s center, accounting for the outline and playground index. The expanded surface uses a narrow perimeter and a subdued backdrop. Escape clears a selected shape first. With nothing selected, Escape returns to writing. Clicking a paragraph or the return arrow resumes writing directly. A new canvas accepts pen strokes immediately. If the engine is still loading, the small SVG surface keeps the stroke until the pointer lifts, then hands its points to the editable scene. Tool changes stay quick and the drawing surface never scales under a moving pointer.

## Workspace

On the document page the left pill owns the file, its title and typography. The grid opens the document library. The right pill opens the AI assistant. The desktop rail contains creation, navigation, search and focus. On phones its actions move to the header and Wavmo menu. The library has one centered bar and no rail.

A drawing owns its toolbar, which sticks to the visible canvas and leaves with it. A new inline sketch keeps its position and size on the paper. On a phone, expansion frames the selected shape or fits the whole diagram when nothing is selected. The selection toolbar follows the text and flips away from the edges. Pinned formatting stays available for the next keystroke. Click away to return to prose. Keep a confirmation for replacing a document.

The library occupies the writing column. Its previews use saved text and static drawing images. Searching shows excerpts and opens the chosen document at the highlighted passage. Both library search and Find can locate diagram text and formulas. A text replacement skips these blocks. A folder is a name shared by documents. Archive is reversible. The examples open as independent copies.

The AI assistant belongs to the active file. Its width stays separate from the measure of the text, and its messages scroll independently. Narrow screens use a single overlay with a dismissible backdrop. An attachment captures text at the moment it is added. The composer shows the quoted text and word count together. A new selection offers an explicit way to switch passages. Suggestions remain editable until sent.

## Rules for the next component

- **Color carries state.** The light palette uses white for paper and raised controls, #F5F4F3 for grouped tools, #171719 for ink, #67676C for secondary labels, #E6E5E4 for rules and #0663DD for action. Separate page themes from the colors the writer applies to text. Pair color changes with shape, position, weight or a check.
- **Use type by purpose.** DM Sans carries controls and default prose. Lora supplies a book voice, IBM Plex Mono handles code and measurements, and Kalam is for handwriting. Control labels are typically 13–14 px. Default text is 18 px with 1.7 line spacing. The writer controls page type and local formatting independently.
- **Nest consistently.** A 12 px corner fits a small control, 17 px a toolbar and 24 px a large sheet. Favor a visible inset over another border. A soft shadow separates a floating control from the page. Keep the writing surface flat.
- **Motion follows intent.** Frequent actions need immediate feedback. Use a short press response and roughly 160–190 ms for controls appearing or moving. Reserve longer strokes and rotations for deliberate exploration. Honor reduced motion. Never animate the caret, typed text or scroll position for decoration.
- **Use the smallest surface that fits.** Selection tools belong to the passage. A sidebar is for information used alongside the draft. A blocking sheet is for a decision that needs a pause. Test every surface with Escape, keyboard navigation, immediate typing after dismissal and a short viewport.
- **Keep authorship with the writer.** A proposed revision could live next to its source with a clear scope, a preview and an explicit way to apply or discard it. Applying it should be one undoable edit. Closing the panel should restore the passage. The editor should remain complete with assistance closed. This is a design direction only.

## Where to work

`src/editor/design.css` defines shared tokens and the toolbar. Theme overrides live in `src/editor/appearance.css`. The blank page uses `Starters.tsx` and `starters.css`. The outline and search live in `writing.css`, diagram tools in `drawing.css`, recovery in `history.css`, the library and assistant in `workspace.css`, and the editor and selection styles in `styles.css`. Use `src/app/design/Playground.tsx` to exercise a new interface against real example documents. Keep reference screenshots and third-party implementation code out of the distributed app.
