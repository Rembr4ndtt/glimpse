<p align="center"><img src="docs/glimpse.svg" width="112" alt="Glimpse logo: a crocodile eye"></p>

<h1 align="center">Glimpse</h1>

<p align="center"><em>See the code, pictures and files Claude talks about, right beside the chat.</em></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-89b4fa?style=flat-square" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/Claude%20Code-2.1.353%20on%20macOS-89b4fa?style=flat-square" alt="Tested on Claude Code 2.1.353 on macOS">
  <img src="https://img.shields.io/badge/macOS%20%C2%B7%20Linux%20%C2%B7%20Windows%20%C2%B7%20WSL-89b4fa?style=flat-square" alt="macOS, Linux, Windows and WSL">
</p>

<p align="center">
  <a href="#install"><strong>Install</strong></a> ·
  <a href="#what-you-get">What you get</a> ·
  <a href="#where-it-works">Where it works</a> ·
  <a href="#what-it-reads-and-runs">Privacy</a> ·
  <a href="#troubleshooting">Troubleshooting</a>
</p>

In Claude Code, everything that isn't text arrives as text. The chart Claude made is a path to a PNG, a mermaid diagram is its source, and the screenshot you just pasted is `[Image #1]`.

Glimpse puts those in front of you. The chart is drawn in the reply, the diagram in box lines, and your pasted pictures above the prompt. Click a file Claude links and it opens beside the chat. Under Remote Control, the Claude app and claude.ai stay as they are: every file Claude shows arrives there as a real file, never as a picture that fails to load.

![A short tour: a chart in a reply opens beside the chat and zooms in; a framed video still opens beside the chat and o plays it in QuickTime Player; an audio card plays with space, its button turns to Stop, and space stops it; a Markdown plan beside the chat updates when it is saved; a code file is searched with /; a mermaid flowchart is drawn in box lines; and three dropped pictures show as thumbnails above the prompt](docs/tour.gif)

## Install

Pictures, PDF pages, video and audio are drawn in Ghostty and kitty, on macOS and Linux. On Windows and WSL, and in other terminals such as Terminal.app, they show as links, and everything else works ([where it works](#where-it-works)).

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

### Glimpse draws every picture

Claude Code 2.1.346 and later can draw its own small thumbnails, in fullscreen Ghostty and kitty, where a small screenshot stays too small to read. Glimpse turns those off for its sessions and draws every picture itself, pasted and in replies. To keep Claude Code's, switch off **Draw every picture** in `/config` (or set `CLAUDE_CODE_IMAGE_THUMBNAILS` to `1`); Glimpse then steps aside where Claude Code draws them, so nothing shows twice. Claude Code's "Image in clipboard" hint stays either way: it has no switch (measured on 2.1.353).

## What you get

**The same reply, before and after.**

![The same reply in plain Claude Code and with Glimpse: plain Claude Code shows the chart as its path; Glimpse draws it in a frame with its file name under it, and frames each code block with its language and a copy icon](docs/compare.png)

### Pictures right in the reply

A picture shows in place when Claude's reply holds `![alt](/full/path.png)` on a line of its own. PNG, JPEG, WebP, GIF, HEIC, TIFF, BMP and SVG all work. An SVG is drawn at the size it states (its width and height, else its viewBox), as a picture that size would be; macOS draws it with its own `sips`, Linux with `rsvg-convert` or ffmpeg. A picture is framed and large enough to read the text in a screenshot: up to 80 columns by 40 rows, never taller than the screen. A small one is enlarged to about 40 columns, at most three times its own size (an SVG 1.5 times), so its text reads and an icon stays small. Pictures that fit stand side by side. Click one to open it beside the chat. There a click zooms in where you click, `+` and `-` zoom around the middle of what you see, and a drag moves a zoomed picture, so a corner or a line of text at the bottom is easy to reach. A picture that can't be drawn shows as its link. Video shows a still frame, audio a waveform with a play button. The file name under each is a link: click it to open the file beside the chat.

Where Claude Code draws its own thumbnails ([see above](#glimpse-draws-every-picture)), a picture Claude read earlier in the same answer already shows under the Read row, so the reply holds a link to it instead of a second copy.

![A chart drawn in Claude's reply, framed, with its file name under it; a click on it opens it beside the chat, where + zooms it to 150% and 200%](docs/inline.gif)

You don't have to ask for it. Glimpse adds a short note to Claude's instructions: show pictures in the reply, and link other files instead of leaving a bare path. Claude follows it nearly every time, not always. The note applies to new sessions, and your `CLAUDE.md` is never touched. To turn it off, run `/config` and switch off **Tell Claude how to show files**.

### Code blocks you can copy

Each block gets a frame, its language on top and a copy icon beside the first line. One click copies the code and nothing else.

![Clicking the copy icon of a framed code block; it turns into a check mark](docs/code.gif)

### Mermaid as diagrams

A `mermaid` block is drawn as a diagram in box lines. Flowcharts, sequence, state, class, ER and xy charts come from beautiful-mermaid; pie, gantt, timeline, mindmap, gitGraph, journey, quadrantChart, kanban, packet, requirementDiagram, block, architecture, C4, sankey, radar and treemap are drawn by Glimpse itself, in the simplest text form that keeps every label and value. Where a diagram would not fit, or has a line Glimpse can't read whole, you see its source instead, and so does zenuml. Copy still copies the source. A `.mmd` or `.mermaid` file opens in the preview as one diagram. A very large flowchart (over 80 edges or 4 KB) shows its source too. Known limit: in a flowchart, an edge that runs back against the flow (`C -->|no| A` in an `LR` chart) can be drawn with its label on a box's border and no line of its own; the source says what it means.

### Thumbnails of the pictures you paste

Paste or drop several pictures and check them before you send. Click one to open it beside the chat; `Shift+C` copies it.

If you [kept Claude Code's thumbnails](#glimpse-draws-every-picture), Glimpse leaves pasted pictures to them where Claude Code draws them (fullscreen Ghostty and kitty, tmux inside them included).

![Three dropped pictures show as numbered thumbnails above the prompt; a click on the second opens it beside the chat](docs/thumbnails.gif)

### Files that reach your phone

With Remote Control on, you may read the chat in the Claude app or on claude.ai, where a file on your computer doesn't open. Glimpse has Claude send every file it shows with SendUserFile, so the picture or document arrives on the phone. In the terminal each sent file shows once: the picture, then its name, which opens it beside the chat, and its size.

### Markdown, rendered

Click a link to a Markdown file in a reply, or run `/preview <path>`. Where Glimpse draws pictures, links to pictures, PDFs, videos and audio open the same way. The preview follows the file: save it and the new version shows.

Tables are fitted to the pane, check lists get real boxes, code gets the same frame and copy icon as in a reply, and links to files beside it open in a new tab.

![A Markdown plan opens beside the chat, shows two more tasks done when the file is saved, and scrolls down to a wide table fitted to the pane](docs/markdown.gif)

### Code and text files, searchable

`/preview <path>` opens code and other text files, such as `.py`, `.html`, `.json` or a `Makefile`, as plain text with line numbers. A link to one in a reply stays Claude Code's: in fullscreen, in a git repository and a window at least 110 columns wide, Claude Code shows it beside the chat itself (measured on 2.1.353).

In these files and in Markdown, `/` searches: type a word and press Enter for the first match, Enter again or `n` for the next one, `N` for the one before. Matches are marked whatever their case, and the count shows beside the field. While you search, Markdown shows its source.

`e` opens the file in your terminal editor, at the current match where the editor allows it. The preview shows your changes when you quit.

![/preview opens a Python file with line numbers; / finds avg, with its four matches marked and counted, n and N step between them, and e opens nano at the match; the line saved there shows in the preview](docs/search.gif)

### PDF, page by page

`]` and `[` turn the pages. A page zooms like a picture: click it, `+` `-`, drag, `0`, all the same. A zoomed page is made again from the PDF at that size, so small print stays sharp. A new page opens fitted.

![A PDF opens beside the chat on its first page and turns to the second with \]](docs/pdf.gif)

### Video

A video shows its size, its length and a still frame. `o` plays it in your own player. Works with mp4, mov, m4v, mkv, webm and avi.

![A .mov file shows as a framed still frame in the reply; a click opens it beside the chat with its size and length, and o plays it in QuickTime Player](docs/video.gif)

### Audio

Audio shows its waveform, and `space` plays or stops it. Works with mp3, m4a, wav, aac, flac, ogg, opus, aiff, aif and caf.

![An audio file shows in the reply as a waveform with a play button; opened beside the chat, the space bar plays it and stops it](docs/audio.gif)

<sub><a href="docs/audio.mp4">The same clip with sound</a></sub>

### Esc closes the preview, not Claude's work

While Claude is working, the first `Esc` closes the preview and Claude carries on. The next one interrupts as usual.

![While Claude runs a command, a Markdown preview is open beside the chat; Esc closes it and the command keeps running](docs/esc.gif)

### Keys in the preview

| Key | What it does |
|---|---|
| `Esc` | Close the preview; in the search field, leave the field first |
| `c` | Copy the path |
| `p` | Show or hide the path |
| `Shift+C` | Copy the picture itself (macOS, Linux) |
| `space` | Play or stop audio (macOS, Linux) |
| `o` | Open the file in its own app; a program (an app, a script, an executable) is shown in Finder on macOS instead of started, and not opened on Linux |
| `[` `]` | Previous and next PDF page; the new page opens fitted |
| `1` to `9` | Switch tabs |
| `+` or `=`, `-` | Zoom a picture or PDF page in and out, 50% to 400% of the size that fits, keeping what is in the middle of the view in the middle; `[−]` and `[+]` beside its size do the same with the mouse. Claude Code draws a picture at most 255 columns wide, so in a wide preview zoom stops sooner, at 300% or 200% |
| Click on the picture | Zoom in one step, with the point you clicked in the middle |
| Drag the picture | Move a zoomed picture, both ways |
| `0` | Fit the picture to the preview again |
| `h` `l`, `←` `→` | Move a zoomed picture left and right; `j` `k`, the arrows up and down and the wheel (three rows a tick) move it up and down |
| `/` | Search a text or Markdown file |
| `n` `N` | Next and previous match |
| `e` | Edit the file in `$VISUAL`, else `$EDITOR`, else `nano` (not on Windows) |

If the prompt has text in it when you open the preview, `Esc`, `+`, `=`, `-`, `0`, `[`, `]` and the arrows still act on the preview until you type on. The other keys go into your text: click the preview once before using them.

## Where it works

| | macOS | Linux | Windows, WSL |
|---|---|---|---|
| Framed code blocks, copy | yes | yes | yes |
| Local links, Markdown preview | yes | yes | yes |
| Code and text files, search | yes | yes | yes |
| Edit with `e` | yes | yes | no |
| Pictures, PDF pages, video, audio | yes | yes, with ffmpeg (PDF also needs poppler) | `/preview <path>`, then `o` opens the file in its own app |
| Thumbnails of pasted pictures | yes | yes, not yet tried by hand | no |

Claude Code draws no pictures in Windows Terminal, so the features that need them are off there. Linux is tested on Ubuntu 26.04 under X11.

<details>
<summary><strong>How it looks in Windows Terminal</strong></summary>

![Glimpse in Windows Terminal](docs/windows.png)

</details>

Pictures need a terminal that can draw them:

| Terminal | Pictures |
|---|---|
| Ghostty | yes, and they stay in view while you scroll |
| kitty | yes; tested on Linux |
| tmux inside Ghostty or kitty | yes; in a fast scroll only their frames show until you stop ([two settings](#troubleshooting)) |
| iTerm2 3.5 or later | should work; not tested |
| Others, such as Terminal.app | no; you see the picture's name |

**Known limit:** in a session where almost every reply holds a picture, a fast scroll can jump now and then.

Glimpse is tested on **Claude Code 2.1.353** on macOS, on 2.1.352 on Windows and WSL, and on 2.1.351 on Linux; on Linux, Windows and WSL, search and `e` are covered by the tests but not yet tried by hand. Older versions of Claude Code may lack the plugin API it uses.

## Colors

Run `/config` and set Glimpse's **Palette**:

- `theme` (the default) follows your Claude Code theme, light or dark.
- `catppuccin` gives pink bold text and green inline code, tuned for dark terminals.

## What it reads and runs

- **Nothing is sent over the network.**
- **Claude's instructions:** one short note on how to show files, about 100 words, in sessions that run in a terminal. Under Remote Control, one more line when it turns on and one when it turns off. The reply may then be read in the Claude app or on claude.ai, where files on your computer don't open, even when you typed the message at the terminal. So Claude sends every file with SendUserFile, which the terminal shows too. You can read them in [`register.tsx`](hooks/register.tsx) (`showing`, `REMOTE_ON`, `REMOTE_OFF`) and turn them off in `/config`.
- **Files in replies:** when a reply shows a picture, video or audio file as `![alt](/path)`, or Claude sends a file with SendUserFile, Glimpse reads that file to draw it, without a click. When you resume a session on macOS or Linux, it reads that session's messages to size the pictures in them.
- **Files you open:** a linked file is read when you click it, or when you run `/preview`.
- **Your editor:** `e` runs `$VISUAL`, else `$EDITOR`, else `nano`, on the file the preview shows, and nothing else. It never runs until you press it.
- **Claude Code's settings file:** once per session, unless `CLAUDE_CODE_IMAGE_THUMBNAILS` is `0`, `grep` reads one line of `~/.claude.json` (or `$CLAUDE_CONFIG_DIR/.claude.json`): the feature flag that says whether Claude Code draws its own picture thumbnails, so Glimpse doesn't draw the same picture twice. Nothing else from that file reaches Glimpse.
- **Pasted pictures:** when a new `[Image #n]` appears, Glimpse looks for the copy Claude Code keeps of it in its own temp folder (`sh` runs that lookup). Only when there is none, on macOS, the clipboard is read once, never in between. If you dropped the picture, the drag-and-drop pasteboard is read instead; to tell a drop from a paste, `osascript` asks how many seconds ago the mouse last dragged and a key was last pressed. This is macOS only.
- **One variable it sets:** when a session starts, `CLAUDE_CODE_IMAGE_THUMBNAILS=0` in Claude Code's own process, so Glimpse draws every picture; the commands Claude Code starts inherit it. Not set where it is `1` or **Draw every picture** is off.
- **Environment:** `printenv` reads `HOME`, `TERM`, `TERM_PROGRAM`, `TMUX`, `SSH_CONNECTION`, `CLAUDE_CONFIG_DIR`, `VISUAL` and `EDITOR`, to know the terminal, the temp folder and your editor.
- **Temporary pictures:** resized copies and pasted pictures are kept in a folder only your account can open, inside your own temp folder on macOS and in `/tmp` on Linux. They are deleted when the session ends. If Claude Code crashes, the next start removes what it left; on Linux they stay until `/tmp` is cleared, usually at the next boot.
- **Programs on macOS:** `sips` and, if installed, `ffmpeg`, `ffprobe`, `pdftoppm` and `pdfinfo` read and resize; `osascript` uses the clipboard; `afplay` and `pkill` play and stop audio; `open` opens a file. `sh`, `printenv`, `getconf`, `ls`, `ps`, `mkdir`, `cp`, `rm` and `find` handle the temp folder. Inside tmux, `tmux` says which terminal is attached.
- **Programs on Linux:** `ffmpeg` and `ffprobe` read and resize, `rsvg-convert`, if installed, draws SVG files, `pdftoppm` and `pdfinfo` read PDFs, `ffplay` and `pkill` play and stop audio, `wl-copy` or `xclip` copies a picture, and `xdg-open` opens a file. `printenv`, `sh`, `mktemp`, `ln`, `cp` and `rm` do the small jobs, and inside tmux `tmux` says which terminal is attached.
- **Programs on Windows and WSL:** `cmd` or `printenv` finds your home folder; `powershell.exe` (with `wslpath` on WSL) runs only when you press `o`.

## Troubleshooting

- **Pictures show as text inside tmux:** add `set -g allow-passthrough on` and `set -g focus-events on` to `~/.tmux.conf`, then restart tmux.
- **A picture stays empty or shows only its name:** the file may have moved, or your terminal can't draw pictures. Run `/preview <path>`, then press `o` to open it in its own app.
- **"poppler is missing":** run `brew install poppler`, or `sudo apt install poppler-utils` on Linux.
- **The copy icon is an empty box:** your terminal font has no icons. Ghostty and kitty include them; elsewhere, use a [Nerd Font](https://www.nerdfonts.com).
- **A thumbnail shows the wrong picture:** Glimpse shows the copy Claude Code keeps of each pasted picture. Where it finds none, on macOS it reads the clipboard instead, and pasting from a menu with the mouse can fool that. Claude still gets the right picture.
- **A long file is cut:** the preview stops at 90,000 characters. Press `o` to open the whole file.
- **`space` plays nothing on Linux:** your ffmpeg came without `ffplay`. Install your distribution's full ffmpeg package.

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

If you installed it for one project, add `--scope project` (or `--scope local`) to `uninstall`.

Coming from pretty-chat, Glimpse's old name? Remove it first with `claude plugin uninstall pretty-chat` and `claude plugin marketplace remove pretty-chat`, then install Glimpse.

## Contributing

Bug fixes are welcome as pull requests. For a feature, open an issue first. Glimpse only makes what is already in the chat easier to see or open, and it never uses the network. If you used AI, say which.

To try a change, start `claude --plugin-dir .` in your copy of this repository. `claude plugin test` runs the tests, and [docs/smoke.md](docs/smoke.md) lists what to check by hand.

## Credits

Ideas and direction by [Rembr4ndtt](https://github.com/Rembr4ndtt). Code by [Claude](https://claude.com/claude-code), in Claude Code.

Mermaid diagrams are drawn by the text renderer of [beautiful-mermaid](https://github.com/lukilabs/beautiful-mermaid) (MIT, Craft Docs), kept in `hooks/vendor/mermaid-ascii.js`.

## License

[MIT](LICENSE)
