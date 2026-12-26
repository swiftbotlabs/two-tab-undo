# AI usage

Tool: Claude Code (Anthropic). It wrote the design, the code, the tests and these texts, inside goals and quality rules set by Swift Bot Labs. No part of the code was written by hand.

What the work showed, and what changed because of it:

- **A gap in our own plan.** The first undo rule restored a field only if it still carried the undone command's stamp. While writing the core we saw that a later undo in the other tab could bring the undone value back. The covering command is now re-pointed, and a test proves that the old rule fails.
- **Enter pressed twice.** Saving a title with Enter moved the focus to the title button, and the same key press then opened the field again. The keyboard test in two real tabs found it.
- **A lost rename.** Starting a rename on another row moved the focus to that row's checkbox, which closed the text field before anything was typed. The page's own check reported "1 of 4 checks failed".
- **Retry, then an undo nobody wanted.** After a failed save, "Retry" was replaced by "Undo" in the same place, so a double click saved the change and took it back. A browser test that failed now and then led to it. The message after a retry has no button now, and a test clicks twice.
- **A tab that died right after a save.** The message to the other tabs was sent after the commit. The crash tests killed a tab between the two, and the other tab kept showing the old rows until they were changed again. The message now goes out as the last step inside the transaction. Nothing was ever half saved, before or after.

Checked by running: the type checker, Vitest with fast-check, Playwright with two real pages, and axe.
