<h1 align="center">glimpse</h1>

<p align="center"><em>See the code, pictures and files Claude talks about, right beside the chat.</em></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-89b4fa?style=flat-square" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/Claude%20Code-2.1.353-89b4fa?style=flat-square" alt="Tested on Claude Code 2.1.353">
  <img src="https://img.shields.io/badge/macOS%20%C2%B7%20Linux%20%C2%B7%20Windows%20%C2%B7%20WSL-89b4fa?style=flat-square" alt="macOS, Linux, Windows and WSL">
</p>

<p align="center">
  <a href="#install"><strong>Install</strong></a> ·
  <a href="#what-you-get">What you get</a> ·
  <a href="#where-it-works">Where it works</a> ·
  <a href="#what-it-reads-and-runs">Privacy</a> ·
  <a href="#troubleshooting">Troubleshooting</a>
</p>

Claude makes a chart and hands you `/private/tmp/claude-…/scratchpad/sales.png`. A diagram arrives as mermaid source, and the screenshot you just pasted is `[Image #1]`. When you read the chat on your phone, the picture is a card that never loads.

glimpse puts those in front of you. The chart is drawn in the reply, the diagram in box lines, and your pasted pictures above the prompt. Click a file Claude links and it opens beside the chat. Under Remote Control, every file Claude shows reaches your phone too.

![A short tour: a Markdown plan and a PDF open beside the chat, a chart is drawn in the reply, a code block is copied, and three pasted pictures show above the prompt](docs/tour.gif)

## Install

In a Claude Code terminal session:

```
/plugin install glimpse --marketplace Rembr4ndtt/glimpse
```

Answer `y` to add the marketplace, then pick a scope. On macOS, two previews need a Homebrew package:

```bash
brew install poppler   # PDF
brew install ffmpeg    # video and audio
```

Skip them if you don't need those files; everything else works without them.

On Linux, pictures need ffmpeg too. On Ubuntu and Debian:

```bash
sudo apt install ffmpeg          # pictures, video and audio
sudo apt install poppler-utils   # PDF
sudo apt install wl-clipboard    # Shift+C on Wayland; xclip on X11
sudo apt install librsvg2-bin    # SVG pictures (rsvg-convert), optional
```

Without ffmpeg, pictures and those files stay links. Without rsvg-convert, ffmpeg draws an SVG that states its width and height; any other SVG stays a link.

## What you get

**The same reply, before and after.**

![The same reply in plain Claude Code and with glimpse: the chart is drawn and the code blocks are framed](docs/compare.png)

### Pictures right in the reply

A picture shows in place when Claude's reply holds `![alt](/full/path.png)` on a line of its own. PNG, JPEG, WebP, GIF, HEIC, TIFF, BMP and SVG all work; an SVG is drawn as large as its place, whatever size it says. A picture is framed and large enough to read the text in a screenshot: up to 80 columns by 40 rows, never taller than the screen. Pictures that fit stand side by side. Click one to show it as wide as the reply, up to its full size, and click again to shrink it. A picture that can't be drawn shows as its link. Video shows a still frame, audio a waveform with a play button. The file name under each is a link: click it to open the file beside the chat.

When Claude read the picture earlier in the same answer, Claude Code may already show it under the Read row. Then the reply holds a link to it instead of a second copy.

![Claude answers with a chart drawn in the reply; its file name opens it beside the chat](docs/inline.gif)

You don't have to ask for it. glimpse adds a short note to Claude's instructions: show pictures in the reply, and link other files instead of leaving a bare path. Claude follows it nearly every time, not always. The note applies to new sessions, and your `CLAUDE.md` is never touched. To turn it off, run `/config` and switch off **Tell Claude how to show files**.

### Code blocks you can copy

Each block gets a frame, its language on top and a copy icon beside the first line. One click copies the code and nothing else.

![Clicking the copy icon of a code block; it turns into a check mark](docs/code.gif)

### Mermaid as diagrams

A `mermaid` block is drawn as a diagram in box lines. Flowcharts, sequence, state, class, ER and xy charts come from beautiful-mermaid; pie, gantt, timeline, mindmap, gitGraph, journey, quadrantChart, kanban, packet, requirementDiagram, block, architecture, C4, sankey, radar and treemap are drawn by glimpse itself, in the simplest text form that keeps every label and value. Where a diagram would not fit, or has a line glimpse can't read whole, you see its source instead, and so does zenuml. Copy still copies the source. A `.mmd` or `.mermaid` file opens in the preview as one diagram.

### Thumbnails of the pictures you paste

Paste or drop several pictures and check them before you send. Click one to see it large; `Shift+C` copies it.

Claude Code 2.1.346 and later shows its own thumbnail in fullscreen in Ghostty and kitty, tmux inside them included. glimpse leaves the thumbnails to it there, and shows them everywhere else, such as in iTerm2 or outside fullscreen. Set `CLAUDE_CODE_IMAGE_THUMBNAILS` to `0` (under `"env"` in `settings.json`) and glimpse draws every picture itself, pasted and in replies; the "Image in clipboard" hint stays, since it is Claude Code's and has no switch (measured on 2.1.353).

![Three pasted pictures show as thumbnails; one is opened large and copied](docs/thumbnails.gif)

### Files that reach your phone

With Remote Control on, you may read the chat in the Claude app or on claude.ai, where a file on your computer doesn't open. glimpse has Claude send every file it shows with SendUserFile, so the picture or document arrives on the phone. In the terminal each sent file shows once: the picture, then its name, which opens it beside the chat, and its size.

### Markdown, rendered

Click a link to a Markdown file, a picture, a PDF, a video or an audio file in a reply, or run `/preview <path>`. The preview follows the file: save it and the new version shows. Pictures and PDFs do the same.

A link to any other file, such as code, is left to Claude Code. In fullscreen, in a git repository and a window at least 110 columns wide, it shows the file beside the chat with line numbers.

Tables are fitted to the pane, check lists get real boxes, code gets the same frame and copy icon as in a reply, and links to files beside it open in a new tab.

![A Markdown plan opens beside the chat, updates when the file changes, and scrolls down to a table fitted to the pane](docs/markdown.gif)

### PDF, page by page

`]` and `[` turn the pages.

![A PDF opens beside the chat and turns to its second page](docs/pdf.gif)

### Video

A video shows its size, its length and a still frame. `o` plays it in your own player. Works with mp4, mov, m4v, mkv, webm and avi.

![A .mov file opens as a still frame, then plays in QuickTime Player](docs/video.gif)

### Audio

Audio shows its waveform, and `space` plays or stops it. Works with mp3, m4a, wav, aac, flac, opus, aiff and caf.

![An audio file opens as a waveform and plays with the space bar](docs/audio.gif)

<sub><a href="docs/audio.mp4">The same clip with sound</a></sub>

### Esc closes the preview, not Claude's work

While Claude is working, the first `Esc` closes the preview and Claude carries on. The next one interrupts as usual.

![Esc closes the preview while a command keeps running](docs/esc.gif)

### Keys in the preview

| Key | What it does |
|---|---|
| `Esc` | Close the preview |
| `c` | Copy the path |
| `p` | Show or hide the path |
| `Shift+C` | Copy the picture itself (macOS, Linux) |
| `space` | Play or stop audio (macOS, Linux) |
| `o` | Open the file in its own app |
| `[` `]` | Previous and next PDF page |
| `1` to `9` | Switch tabs |
| `+` or `=`, `-` | Zoom a picture in and out, 50% to 400% of the size that fits; `[−]` and `[+]` beside its size do the same with the mouse |
| `0` | Fit the picture to the preview again |
| `h` `l`, `←` `→` | Move a zoomed picture left and right; `j` `k`, the arrows up and down and the wheel move it up and down |

If the prompt has text in it, click the preview once before using a key other than `Esc`.

### File tree

Run `/tree` to see the files of the folder you started Claude in, left of the preview. Click a file, or move to it and press `enter`, and it opens on the right: Markdown, mermaid files, pictures, SVG, PDF, video and audio as above, and any other text file as source with line numbers. A link to a code file in a reply still opens in Claude Code's own view.

A file Claude reads glows purple for a moment and one it changes glows orange; inside a closed folder, the folder glows instead (orange when anything in it changed). Put the cursor on such a folder and the foot of the tree lists the files Claude changed in it this session and those it read in the last 15 minutes, newest first: press a row's number, or click it, to open the file and the tree down to it. Letters from `git status` mark changed (`M`), new (`U`), added (`A`), deleted (`D`), renamed (`R`) and conflicted (`!`) files, and ignored ones are dim. The tree follows the disk within about a second.

| Key | What it does |
|---|---|
| `↑` `↓` or `j` `k` | Move |
| `enter` | Open a file, or open and close a folder |
| `l` or `→` | Open a folder, or the file |
| `h` or `←` | Close a folder, or go up to it |
| `o` | Open the file in your editor at the line the preview shows (`code -g` unless you change **Edit with** in `/config`); pictures, PDFs and other files in their own app |
| `1`–`5` | Open a file from the list under the tree |
| `/` | Search file names; `enter` opens the first, `Esc` leaves the search |
| `q` | Close the tree; the file stays open |
| `t` | In a narrow pane, go back to the tree |

The keys work while the pane has the focus. In a terminal narrower than about 145 columns the tree and the file take the pane in turn.

## Where it works

| | macOS | Linux | Windows, WSL |
|---|---|---|---|
| Framed code blocks, copy | yes | yes | yes |
| Local links, Markdown preview | yes | yes | yes |
| Pictures, PDF pages, video, audio | yes | yes, with ffmpeg | a link; `o` opens the file in its own app |
| Thumbnails of pasted pictures | yes | no | no |

Claude Code draws no pictures in Windows Terminal, so the features that need them are off there. Linux is tested on Ubuntu 26.04 under X11.

<details>
<summary><strong>How it looks in Windows Terminal</strong></summary>

![glimpse in Windows Terminal](docs/windows.png)

</details>

Pictures need a terminal that can draw them:

| Terminal | Pictures |
|---|---|
| Ghostty | yes, and they stay in view while you scroll |
| kitty | yes; tested on Linux |
| tmux inside Ghostty or kitty | yes, once you stop scrolling ([two settings](#troubleshooting)) |
| iTerm2 3.5 or later | should work; not tested |
| Others, such as Terminal.app | no; you see the picture's name |

**Known limit:** in a session where almost every reply holds a picture, a fast scroll can jump now and then.

glimpse is tested on **Claude Code 2.1.353** on macOS, on 2.1.352 on Windows and WSL, and on 2.1.351 on Linux. Older versions may lack the plugin API it uses.

## Colors

Run `/config` and set glimpse's **Palette**:

- `theme` (the default) follows your Claude Code theme, light or dark.
- `catppuccin` gives pink bold text and green inline code, tuned for dark terminals.

## What it reads and runs

- **Nothing is sent over the network.**
- **Claude's instructions:** one short note on how to show files, about 100 words, in sessions that run in a terminal. While Remote Control is on, one more line when it turns on and one when it turns off: the reply may be read in the Claude app or on claude.ai, where files on your computer don't open, even when you typed the message at the terminal, so Claude sends every file with SendUserFile, which the terminal shows too. You can read them in [`register.tsx`](hooks/register.tsx) (`showing`, `REMOTE_ON`, `REMOTE_OFF`) and turn them off in `/config`.
- **Files in replies:** when a reply shows a picture, video or audio file as `![alt](/path)`, glimpse reads that file to draw it, without a click. On macOS and Linux it also reads the size of every such file when you resume a session.
- **Files you open:** a linked file is read when you click it, or when you run `/preview`.
- **The file tree:** only while `/tree` is open. It lists the folders it shows, walks the folder once for a search, runs `git status` on this computer every few seconds, and reads the newest rows of the session's transcript once a second to see which files Claude read or changed. With the tree closed it reads nothing, and it never waits on Claude's tool calls.
- **Claude Code's settings file:** once per session, unless `CLAUDE_CODE_IMAGE_THUMBNAILS` is `0`, `grep` reads one line of `~/.claude.json` (or `$CLAUDE_CONFIG_DIR/.claude.json`): the feature flag that says whether Claude Code draws its own picture thumbnails, so glimpse doesn't draw the same picture twice. Nothing else from that file reaches glimpse.
- **Clipboard:** read once when a new `[Image #n]` appears, never in between, and only where glimpse shows the thumbnails. If you dropped the picture, the drag-and-drop pasteboard is read instead. This is macOS only.
- **Temporary pictures:** resized copies and pasted pictures are kept in a folder only your account can open, inside your own temp folder on macOS and in `/tmp` on Linux. They are deleted when the session ends. If Claude Code crashes, the next start removes what it left; on Linux they stay until `/tmp` is cleared, usually at the next boot.
- **Programs on macOS:** `sips` and, if installed, `ffmpeg`, `ffprobe`, `pdftoppm` and `pdfinfo` read and resize; `osascript` uses the clipboard; `afplay` and `pkill` play and stop audio; `open` opens a file. `sh`, `printenv`, `getconf`, `ls`, `ps`, `mkdir`, `cp`, `rm` and `find` handle the temp folder. Inside tmux, `tmux` says which terminal is attached. With the file tree open, `git` reads the status of your files.
- **Programs on Linux:** `ffmpeg` and `ffprobe` read and resize, `rsvg-convert`, if installed, draws SVG files, `pdftoppm` and `pdfinfo` read PDFs, `ffplay` and `pkill` play and stop audio, `wl-copy` or `xclip` copies a picture, and `xdg-open` opens a file. `printenv`, `sh`, `mktemp`, `ln`, `cp` and `rm` do the small jobs, and inside tmux `tmux` says which terminal is attached. With the file tree open, `git` reads the status of your files.
- **Programs on Windows and WSL:** `cmd` or `printenv` finds your home folder; `powershell.exe` (with `wslpath` on WSL) runs only when you press `o`; with the file tree open, `git` reads the status of your files.
- **Your editor:** `o` in the file tree runs the command set in **Edit with** (`code` unless you change it), with the file's path and a line number as arguments, and no shell in between.

## Troubleshooting

- **Pictures show as text inside tmux:** add `set -g allow-passthrough on` and `set -g focus-events on` to `~/.tmux.conf`, then restart tmux.
- **A picture stays empty or shows only its name:** the file may have moved, or your terminal can't draw pictures. Run `/preview <path>`, then press `o` to open it in its own app.
- **"poppler is missing":** run `brew install poppler`, or `sudo apt install poppler-utils` on Linux.
- **The copy icon is an empty box:** your terminal font has no icons. Ghostty and kitty include them; elsewhere, use a [Nerd Font](https://www.nerdfonts.com).
- **A thumbnail shows the wrong picture:** Claude Code doesn't tell plugins which file was pasted, so glimpse looks it up. Pasting from a menu with the mouse can fool it. Claude still gets the right picture.
- **A long Markdown file is cut:** the preview stops at 90,000 characters. Press `o` to open the whole file.

## Update or uninstall

Run these in your shell, then restart Claude Code:

```bash
# update
claude plugin marketplace update glimpse
claude plugin update glimpse@glimpse

# uninstall
claude plugin uninstall glimpse
claude plugin marketplace remove glimpse
```

Coming from pretty-chat, glimpse's old name? Remove it first with `claude plugin uninstall pretty-chat` and `claude plugin marketplace remove pretty-chat`, then install glimpse.

## Contributing

Bug fixes are welcome as pull requests. For a feature, open an issue first. glimpse only makes what is already in the chat easier to see or open, and it never uses the network. If you used AI, say which.

To try a change, start `claude --plugin-dir .` in your copy of this repository. `claude plugin test` runs the tests, and [docs/smoke.md](docs/smoke.md) lists what to check by hand.

## Credits

Ideas and direction by [Rembr4ndtt](https://github.com/Rembr4ndtt). Code by [Claude](https://claude.com/claude-code), in Claude Code.

Mermaid diagrams are drawn by the text renderer of [beautiful-mermaid](https://github.com/lukilabs/beautiful-mermaid) (MIT, Craft Docs), kept in `hooks/vendor/mermaid-ascii.js`.

The file tree is adapted from [FileTree](https://github.com/data-goblin/claude-code-filetree) by Kurt Buhler, under its [MIT license](third-party/filetree/LICENSE).

## License

[MIT](LICENSE)
