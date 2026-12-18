# What an update of Claude Code can break

jendela runs inside Claude Code and leans on how it behaves. When something breaks after an update, find what you see here first. Last checked with Claude Code 2.1.348.

## Start here

Every day, and by hand from the Actions tab, the `Test` workflow runs these checks against the newest Claude Code on Linux, macOS and Windows; its summary names the version. A red run is the cue to read this page.

1. `claude --version`, then `claude plugin validate .` and `claude plugin test`. They catch a changed plugin API.
2. `claude --plugin-dir . --debug-file debug.txt`, do what fails, then search `debug.txt` for `jendela`. A hook that was skipped or refused says why.
3. Try the same without the plugin. If it still happens, it isn't ours.

## Not promised anywhere

Found by measuring. An update can change these without a word, and the tests don't see it.

| What you see | What we rely on | Where |
|---|---|---|
| No thumbnails, or a wrong one | A pasted picture becomes `[Image #n]` in the prompt, and nothing says which file it was, so the clipboard is read | `syncPasted`, `nextPicture` |
| Scrolling jumps in a long session | A hook on every reply makes scrolling jump, so ours only match replies with a picture or a local link. Pictures are swapped in once the rows stop moving | `PICTURES`, `LINKS`, `swapIn`, `STILL` |
| Pictures, sizes or lengths missing now and then | A program started while something is drawn is stopped when that drawing is done, so the work goes through a queue that `session.start` opens | `ask`, `serve`, `findFfmpeg` |
| The preview is blank for a big Markdown file | One drawing holds 100,000 characters and 20,000 elements; over that it is refused whole | `MD_CHARS`, `MANY`, `page` |
| A reply with pictures is blank | One drawing holds 2 MiB of picture data | `WHOLE`, `drawReply`, `MAX_TILES` |
| Pictures slow or blurry in Ghostty or kitty | These terminals open a file by its name, so only the name is sent | `opensFiles`, `isDirect` |
| Pictures empty inside tmux | tmux only gets picture data, never a name, and gets it again when its tab gets the focus | `learnTerminal`, `lightFrom` |
| Tables wider than the preview | Claude Code's Markdown sizes a table to the whole terminal, so we draw tables ourselves | `hooks/markdown.ts` |
| `Shift+C` copies the path | A key must be answered within 50 ms, and the copy runs after the answer | `ui.key` on the pane |
| `Esc` stops Claude while the preview is open | We get `Esc` before Claude Code does | `ui.key` with `escape` |
| The preview opens narrow | The widest a pane beside the chat can be is 45% of the terminal | `openPreview` |
| Pictures the wrong size | The size of a character comes from `engine.cellPixels` | `CELL` |
| A language label shown twice, or a colored language drawn plain | The list of languages Claude Code colors (`HIGHLIGHTED`) was measured on 2.1.352 and is not told to plugins; measure it again when Claude Code changes its highlighter | `HIGHLIGHTED` |

## Promised by the plugin API

A change here usually shows up in validate, the types or the tests.

| What you see | What we rely on |
|---|---|
| `/preview` does nothing | `$.command.register`, `command.run` |
| Code has no frame | `ui.render` on `CodeBlock` |
| The preview doesn't open or close | `$.ui.open`, `ui.render` on `Pane`, `ui.close` |
| Claude stops showing pictures by itself | `prompt.compose`, where our short note is added |
| Under Remote Control, Claude shows a file both ways, or the wrong way for where you are | `prompt.submit`'s `e.origin.kind` (`bridge` from the app or claude.ai, `composer` from the terminal) adds one `context` line when it changes, while `SendUserFile` is offered (only under Remote Control). The session note can't switch: it is fixed at its first render |
| Nothing is copied | `$.ui.copy` |
| A setting in `/config` is gone | `userConfig` in `.claude-plugin/plugin.json` |
| Pictures never show on one system | `$.session.info().platform` |

When you fix one of these, change its row in the same pull request.
