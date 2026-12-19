# Checks by hand

What the tests can't see: how it looks and reacts in a real terminal. Run these before a release, in a session started with `claude --plugin-dir .`.

| # | Do this | See this | Where |
|---|---|---|---|
| 1 | Ask for a short code block and click its copy icon | A frame with the language on top; the icon turns into a check mark; only the code is copied | all |
| 2 | Run `/preview README.md`, then save a change to the file | The page opens beside the chat and shows the change within a second or two, at the same place | all |
| 3 | Scroll to the tables in that preview | No table is wider than the pane | all |
| 4 | Press `c`, `p`, then `Esc` | The path is copied, shown, and the preview closes | all |
| 5 | While Claude works, open a preview and press `Esc` | The preview closes and Claude keeps working | all |
| 6 | Ask Claude to show a PNG, then an SVG | Each picture is in the reply, its text readable; a click shows it as wide as the reply, its name opens it beside the chat | macOS, Linux (an SVG with only a viewBox needs rsvg-convert) |
| 7 | Open a PDF and press `]` | The second page shows | macOS, Linux |
| 8 | Open an audio file and press `space` twice | It plays, then stops | macOS, Linux |
| 9 | Paste three pictures | Three thumbnails in the order you pasted them | macOS |
| 10 | Scroll up and down fast in a long session | The reply you were reading stays where it was | all |
| 11 | Click a link to a picture, then press `o` | It opens in its own app | Windows, WSL |
| 12 | Ask for a small mermaid flowchart and a pie, then one too wide for the window; run `/preview` on a `.mmd` file | The first two are drawn in box lines, the last shows its source, the file opens as one diagram; copy gives the source | all |
| 13 | Run `/tree`, move with `j` and `k`, press `enter` on a `.md`, a picture and a `.ts` file | The files show left of the preview; the cursor row is highlighted; each file opens on the right, the `.ts` as highlighted source with line numbers | all |
| 14 | Press `/`, type part of a file name, press `enter`; then `Esc` and `q` | Matching files with their folder; the first opens; `Esc` leaves the search, `q` closes the tree and the file stays | all |
| 15 | In a git repository, change a file and add one | `M` and `U` beside them within a few seconds | all |
| 16 | With the tree open, ask Claude to read one file and edit another, then scroll the chat fast while they glow | The first glows purple, the second orange; the chat scrolls as it does without the tree | all |
| 17 | With the tree open and a folder closed, ask Claude to read a file inside it; move the cursor onto that folder | The folder glows and stays closed; under the tree, the folder's name and the files Claude touched in it, newest first, `read` or `changed` | all |
| 18 | Press `1`, or click a row of that list | The file opens on the right; the tree opens down to it with the cursor on it, and the list goes | all |
| 19 | With **Edit with** set to your editor, open a code file from the tree, scroll it, press `o` | The editor opens the file at the first line the preview showed | all |
