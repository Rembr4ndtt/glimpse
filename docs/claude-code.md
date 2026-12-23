# What an update of Claude Code can break

Glimpse runs inside Claude Code and leans on how it behaves. When something breaks after an update, find what you see here first. Last checked with Claude Code 2.1.353.

## Start here

Every day, and by hand from the Actions tab, the `Test` workflow runs these checks against the newest Claude Code on Linux, macOS and Windows; its summary names the version. A red run is the cue to read this page.

1. `claude --version`, then `claude plugin validate .` and `claude plugin test`. They catch a changed plugin API.
2. `claude --plugin-dir . --debug-file debug.txt`, do what fails, then search `debug.txt` for `glimpse`. A hook that was skipped or refused says why.
3. Try the same without the plugin. If it still happens, it isn't ours.

## Not promised anywhere

Found by measuring. An update can change these without a word, and the tests don't see it.

| What you see | What we rely on | Where |
|---|---|---|
| No thumbnails, or a wrong one | A pasted picture becomes `[Image #n]` in the prompt, and Claude Code keeps it as `<tmp>/claude-<uid>/<project>/<session>/images/<n>.png` (its tmp `CLAUDE_CODE_TMPDIR`, else `/tmp`); only where that file is missing is the clipboard read, on macOS | `keptPaste`, `nextPicture` |
| Claude Code's thumbnails show as well as Glimpse's pictures | Claude Code reads `CLAUDE_CODE_IMAGE_THUMBNAILS` each time it draws, so setting it to `0` when the session starts turns its thumbnails off at once (2.1.353). If it is ever read only at launch, they show again until a restart | `turnOffThumbnails` |
| Scrolling jumps in a long session | A hook that redraws every reply makes scrolling jump, so ours pass any other row straight through and only redraw replies with a picture or a local link. Pictures are swapped in once the rows stop moving | `PICTURES`, `LINKS`, `swapIn`, `STILL` |
| Pictures, sizes or lengths missing now and then | A program started while something is drawn is stopped when that drawing is done, so the work goes through a queue that `session.start` opens | `ask`, `serve`, `findFfmpeg` |
| The preview is blank for a big Markdown file | One drawing holds 100,000 characters and 20,000 elements; over that it is refused whole | `MD_CHARS`, `MANY`, `page` |
| A reply with pictures is blank | One drawing holds 2 MiB of picture data | `WHOLE`, `drawReply`, `MAX_TILES` |
| Scrolling past pictures stutters inside tmux | Claude Code writes every cell of a picture again at each step of a scroll (2.1.357), so in a fast one we fold the pictures to no height inside a place that keeps its size | `FAST`, `isFolded`, `track` |
| Scrolling past pictures stutters in Ghostty or kitty outside tmux | A picture put in with `$.ui.blit` stays when its reply is drawn again with the same place, so it is sent once while the reply is on screen; each send makes the terminal decode the file again (2.1.357) | `swapIn`, `swapped` |
| Pictures slow or blurry in Ghostty or kitty | These terminals open a file by its name, so only the name is sent | `opensFiles`, `isDirect` |
| Pictures empty inside tmux | tmux only gets picture data, never a name, and gets it again when its tab gets the focus | `learnTerminal`, `lightFrom` |
| Tables wider than the preview | Claude Code's Markdown sizes a table to the whole terminal, so we draw tables ourselves | `hooks/markdown.ts` |
| `Shift+C` copies the path | A key must be answered within 50 ms, and the copy runs after the answer | `ui.key` on the pane |
| `Esc` stops Claude while the preview is open | We get `Esc` before Claude Code does | `ui.key` with `escape` |
| The preview opens narrow | The widest a pane beside the chat can be is 45% of the terminal | `openPreview` |
| Pictures the wrong size | The size of a character comes from `engine.cellPixels` | `CELL` |
| A language label shown twice, or a colored language drawn plain | The list of languages Claude Code colors (`HIGHLIGHTED`) was measured on 2.1.352 and is not told to plugins; measure it again when Claude Code changes its highlighter | `HIGHLIGHTED` |
| A picture shows twice, or none where Claude Code draws its own | Claude Code's internal flag `tengu_curried_ember` in `~/.claude.json`, and the versions that brought its thumbnails: pasted 2.1.346, after Read 2.1.347. CI checks the flag is still in the newest Claude Code | `THUMBNAIL_FLAG`, `PASTED_SINCE`, `READ_SINCE`, `drawsThumbnails` |
| A picture Claude read shows twice | Where Claude Code draws thumbnails, a picture already shown under the Read row is linked, not drawn again | `showing` |
| Sent files show as Claude Code's list, or twice | The shape of SendUserFile's result: `output.attachments` with each path and size | `ToolResult` hook for SendUserFile |
| `e` does nothing | `$.process.run` with `terminal: true` hands the terminal to the editor, and is refused on Windows and under remote input | `editorArgv`, `edit` |

## Promised by the plugin API

A change here usually shows up in validate, the types or the tests.

| What you see | What we rely on |
|---|---|
| `/preview` does nothing | `$.command.register`, `command.run` |
| Code has no frame | `ui.render` on `CodeBlock` |
| The preview doesn't open or close | `$.ui.open`, `ui.render` on `Pane`, `ui.close` |
| Claude stops showing pictures by itself | `prompt.compose`, where our short note is added |
| Under Remote Control, a file shows as a broken card in the app, or twice in the terminal | `prompt.submit` adds one `context` line when `SendUserFile` appears in `$.tool.list` (only under Remote Control) and one when it goes; the session note can't switch, as it is fixed at its first render |
| Nothing is copied | `$.ui.copy` |
| A setting in `/config` is gone | `userConfig` in `.claude-plugin/plugin.json` |
| Pictures never show on one system | `$.session.info().platform` |

When you fix one of these, change its row in the same pull request.
