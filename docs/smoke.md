# Checks by hand

What the tests can't see: how it looks and reacts in a real terminal. Run these before a release, in a session started with `claude --plugin-dir .`.

| # | Do this | See this | Where |
|---|---|---|---|
| 1 | Ask for a short code block and click its copy icon | A frame with the language on top; the icon turns into a check mark; only the code is copied | all |
| 2 | Run `/preview README.md`, then save a change to the file | The page opens beside the chat and shows the change within a second or two, at the same place | all |
| 3 | Scroll to the tables in that preview | No table is wider than the pane | all |
| 4 | Press `c`, `p`, then `Esc` | The path is copied, shown, and the preview closes | all |
| 5 | While Claude works, open a preview and press `Esc` | The preview closes and Claude keeps working | all |
| 6 | Ask Claude to show a PNG, then an SVG | Each picture is in the reply, its text readable; a click on it or its name opens it beside the chat | macOS, Linux (an SVG with only a viewBox needs rsvg-convert) |
| 7 | Open a PDF and press `]` | The second page shows | macOS, Linux |
| 8 | Open an audio file and press `space` twice | It plays, then stops | macOS, Linux |
| 9 | Paste three pictures | Three thumbnails in the order you pasted them | macOS |
| 10 | Scroll up and down fast in a long session | The reply you were reading stays where it was | all |
| 11 | Run `/preview` on a picture, then press `o` | It opens in its own app | Windows, WSL |
| 12 | Ask for a small mermaid flowchart and a pie, then one too wide for the window; run `/preview` on a `.mmd` file | The first two are drawn in box lines, the last shows its source, the file opens as one diagram; copy gives the source | all |
| 13 | Run `/preview` on a `.py` file, press `/`, type a word that occurs several times, Enter, then `n` and `N` | Line numbers; the count shows, the matches are marked, the pane scrolls to each | all |
| 14 | Press `e`, change a line, save and quit | The editor opens at the match's line; the preview shows the change | macOS, Linux |
| 15 | Open a picture in the preview, press `+` twice, `l`, then `0`. Close it, type a word in the prompt, click a picture in a reply, press `+`, then type `a-b` | It grows to 150% and 200% around its middle, moves right, then fits again. With the word there, `+` zooms and `a-b` is typed after the word | macOS, Linux |
| 16 | Under Remote Control, ask from the Claude app for a picture and a Markdown file | Both arrive in the app; the terminal shows the picture once, with each name and size | macOS |
| 17 | Open a picture with text near its bottom in the preview, click on that text, drag the picture, turn the wheel over it | The click zooms to 150% with the text in view; it follows the drag both ways and stops at its edges; the wheel moves it up and down; the hint row names click, drag and h j k l | macOS, Linux; in tmux too |
| 18 | Open a PDF of several pages with small print near the bottom of a page, click on that print, drag the page, then press `]` | The click zooms to 150% with the print in view and sharp; the page follows the drag; `]` opens the next page fitted, at 100% | macOS, Linux; in tmux too |
| 19 | In tmux, scroll fast up and down past several replies with large pictures, then a row at a time | Fast, the frames pass smoothly and the pictures are back a moment after you stop, at the same place; slow, they stay in view | macOS, Linux; in tmux |
