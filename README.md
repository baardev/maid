# Maid

Maid is a live-preview Markdown editor with themes, PDF export, and optional AI editing. The editor itself is a plain Vite frontend; the desktop shell is a Tauri host that owns menus, dialogs, and file I/O.

## Requirements

* Node.js and npm
* Rust toolchain (`rustc` / `cargo`)
* System libraries needed by Tauri / WebKitGTK (see [Tauri Linux prerequisites](https://v2.tauri.app/start/prerequisites/))
* Optional: `pandoc` and `weasyprint` for PDF export
* Optional: an OpenRouter API key for AI menu commands

## Run

Start Maid with the launcher. It runs the release (production) version:

```bash
./maid.sh                       # start Maid
./maid.sh /path/to/notes.md     # open a file
```

The first run builds the release version, which takes a few minutes. After that, Maid starts at once. The release version is optimized, includes the interface inside the program, and needs no Vite server.

Release builds do not pick up code changes. If the source is newer than the release build, `maid.sh` prints a notice. Update the build with:

```bash
./maid.sh --rebuild
```

Launcher options, given before any file:

| Option      | What it does                                                                                                           |
| ----------- | ---------------------------------------------------------------------------------------------------------------------- |
| `--dev`     | Runs the development version (`npm run tauri dev`) with hot reload. It starts the Vite server on port 5173 if needed.  |
| `--rebuild` | Builds the release version again from the current source, then starts it.                                              |
| `--new`     | Opens another window even if Maid is already running.                                                                  |

Development version, for working on Maid's code:

```bash
npm install
./maid.sh --dev
# or
npm run tauri dev
# or
./START_DEV
```

Development builds are large. The `src-tauri/target` folder can reach several gigabytes. Run `cargo clean` in `src-tauri` to remove it.

You can also run the release binary yourself:

```bash
npm run tauri build
./src-tauri/target/release/maid [path/to/file.md]
```

`maid.sh` opens a named file in an already-running window. Launching Maid with no file, choosing **File → New Window** (`Ctrl+Shift+N`), or running `./maid.sh --new file.md` starts a new window instead.

### Desktop launcher

`maid.desktop` registers Maid as a handler for Markdown files. To install it for your user:

```bash
cp maid.desktop ~/.local/share/applications/
update-desktop-database ~/.local/share/applications
```

You can then use **Open With → Maid** in your file manager, or set Maid as the default application for `.md` files.

## Configuration

### The config folder

Maid keeps its settings in one folder: `config.yaml`, the `.env` file with your API key, the AI log `ai_log.csv`, and the recent-files list `recent.json`.

- **Started with `maid.sh`:** the folder is `config/` inside the project. Copy the project to another machine and the settings go with it.
- **Started any other way:** the folder is `~/.config/Maid`, and the recent-files list is in `~/.local/share/Maid`.
- **Another folder:** set `MAID_CONFIG_DIR` to its path before you start Maid, for example `MAID_CONFIG_DIR=~/maid-settings ./maid.sh`.

On first launch, Maid writes a default `config.yaml` in that folder. `config/config.example.yaml` in the project is a copy of that default, so you can see the settings without running Maid. Restart Maid after editing `config.yaml`. **File → Edit config.yaml…** opens the file inside Maid and can save and restart in one step.

Git ignores everything in `config/` except `config.example.yaml`, and it ignores every file named `.env` anywhere in the project, so your key and your AI log are never committed. Do not remove those rules from `.gitignore`.

### OpenRouter key

Put the OpenRouter API key in a file named `.env` in the [config folder](#the-config-folder), beside `config.yaml`. With `maid.sh` that is `config/.env`. Maid loads this file at startup; restart Maid after adding or changing the key.

```text
OPENROUTER_API_KEY=your-key
```

Quotes around the key are allowed, and a line may start with `export`. If the process that launched Maid already sets the variable, Maid uses that value. The `openrouter.api_key_env` setting in `config.yaml` gives the variable's name, which defaults to `OPENROUTER_API_KEY`.

| Key                                  | Purpose                                                                                                           |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `theme_dir`                          | Folder of extra `.css` themes. Empty by default, which loads only the bundled themes. A file here with the same name as a bundled theme is the one Maid loads |
| `default_theme`                      | Theme file name (or stem) applied at startup, such as `night.css`                                                 |
| `editor.margin_left`                 | Space between the left edge of the window and the text. Default `30px`                                          |
| `editor.margin_right`                | Space between the text and the right edge of the window. Default `30px`                                         |
| `editor.max_width`                   | Cap on the page width, such as `40rem`. Leave it empty and the page grows with the window                         |
| `pandoc` / `weasyprint`              | Programs substituted into the export commands as `{pandoc}` and `{weasyprint}`                                    |
| `pdf.page_size` / `pdf.margin`       | Written into a temporary `@page` stylesheet as `{page_size}` and `{margin}`                                       |
| `export.html`                        | Command that converts the document to HTML                                                                        |
| `export.pdf`                         | Command that converts that HTML to PDF                                                                            |
| `openrouter.api_key_env`             | Name of the variable in the `.env` file that holds the OpenRouter API key; defaults to `OPENROUTER_API_KEY` |
| `openrouter.default_primary_model`   | Model used by any AI command that does not set its own                                                            |
| `openrouter.default_secondary_model` | Model tried when the primary model call fails                                                                     |
| `ai_commands`                        | Menu commands. Each command's `model:` overrides `default_primary_model`. See [AI commands](#ai-commands)         |
| `ai_log`                             | CSV file that records every AI call. Default `ai_log.csv`, kept in the config folder; a name with no folder is kept there, and an empty value turns the log off. See [AI log](#ai-log) |

Recent files are stored in `recent.json` in the config folder (`~/.local/share/Maid/recent.json` when `MAID_CONFIG_DIR` is not set).

## Features

* Live Markdown editing (CommonMark + GFM), math, HTML blocks, inline marks (`==highlight==`, `^sup^`, `~sub~`, and `<u>underline</u>`). The page fills the window between `editor.margin_left` and `editor.margin_right`, 30px each by default. Extra blank lines are drawn as empty paragraphs: blank lines before the first block add one empty paragraph for every two, and blank lines between blocks add one for every two after the first. Each empty paragraph takes the height of a paragraph in the theme. They are display only, and the saved text is unchanged
* Local spell check (Hunspell/`nspell`, with English and Spanish dictionaries in `public/dicts/`)
* Comments: yellow notes stored in the file. **Paragraph → Comment** (`Ctrl+Alt+X`) inserts one, `Ctrl+Alt+Z` deletes the comment the cursor is in, and **View → Comments** (`Ctrl+Alt+C`) shows or hides them
* Source mode toggle (`Ctrl+/`). The source uses the full window width between the side margins, including when a theme is selected. The source is a CodeMirror 6 editor with line numbers, a highlighted current line, wrapped long lines, and its own undo history (`Ctrl+Z`, `Ctrl+Shift+Z`). It colors and sizes each kind of text: `#` through `######` headings each have their own color, `#` is the largest and `##` is smaller, and `###` through `######` share one size; HTML tags are gray, code (fenced blocks and inline) and list markers are teal, block quotes and rules are gray-blue. A theme sets the colors with the variables `--sh-h1` to `--sh-h6`, `--sh-tag`, `--sh-code`, `--sh-list`, `--sh-quote`, and `--sh-rule`, and the heading sizes with `--sh-size-h1`, `--sh-size-h2`, and `--sh-size-h3` (the size for `###` through `######`); `night.css` and `parchment.css` each carry a palette for their page. Zoom (`Ctrl+Alt+=` and `Ctrl+Alt+-`) changes the size of the source text. Source mode shows the file's own text, and Save writes that text back unchanged until you type in the visual editor. The visual editor rewrites a document when it saves it, so editing there adds blank lines around HTML blocks and turns `&nbsp;` into a bare character. Make edits to files with raw HTML, such as the book chapters, in source mode
* Find and replace (`Ctrl+F`)
* Theme CSS, loaded in the order described under [Themes](#themes)
* AI rewriting of the selection or the whole document (via OpenRouter)
* Export to HTML or PDF; both commands are templates in `config.yaml`
* A file opened while Maid is running loads into the current window; launching Maid with no file opens a new window

## Themes

The window opens with a white background and black text. Stylesheets load in this order. A later file replaces the same property from an earlier one.

1. `/home/jw/src/Maid/src/styles/base.css` is Maid's frame: the status bar, the source editor, the side margins, and the export spinner.
2. `/home/jw/src/Maid/src/styles/setup-style.css` is the base text layout: a 14px root, the heading sizes, and the space around paragraphs, headings, lists, pictures, and code. It also maps the font names `Tahoma`, `Verdana`, and `Segoe` to Liberation Sans (or Arial) at every weight. Book stylesheets name those fonts, and without the mapping the desktop window draws weights 100 and 200 in Noto Sans Thin, which is thinner than the stylesheets intend.
3. The selected theme. **Theme** lists every `.css` file in the project's `themes/` folder (`night.css` and `parchment.css` ship there, and you can add your own), then every `.css` file in the `theme_dir` folder. The shipped `theme_dir` is empty, so the `themes/` folder alone supplies the list until you set it. When both folders contain the same file name, Maid loads the copy in `theme_dir`. The theme sets the type, the heading face, and the picture size. The page still follows `editor.max_width` and the side margins, so a print stylesheet's column width does not lock the window. Source mode uses the full window between those margins.
4. `/home/jw/src/Maid/src/styles/post-style.css` restyles tables: hairline borders, cell padding, a gray header, and faint row striping. It stays in effect on top of the theme.

| Theme | Background | Text |
| ----- | ---------- | ---- |
| `/home/jw/src/Maid/themes/night.css` | Dark blue | Light yellow, with the `editor.margin_left` and `editor.margin_right` margins |
| `/home/jw/src/Maid/themes/parchment.css` | Warm cream | Dark brown, with the `editor.margin_left` and `editor.margin_right` margins |

Choosing a theme replaces the one already applied. With no theme selected, the side margins are Maid's own. Set `default_theme: night.css` to open on the blue theme. Restart Maid after adding or changing a theme file.

## Menus and shortcuts

| Menu          | Highlights                                                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **File**      | New, New Window, Open, Open Recent, Save, Save As, Export to HTML, Export to PDF, Edit config.yaml…, View AI Log…, View Vite Log…, Exit |
| **Edit**      | Undo/Redo, clipboard, Select All, Find and Replace, Markdown Source                                                                  |
| **Paragraph** | Headings, lists, quote, comment, code/math blocks, table, indent                                                                     |
| **Format**    | Bold, italic, underline, strike, highlight, super/subscript, inline code/LaTeX, link                                                 |
| **View**      | Zoom In / Zoom Out, Spell Check, Comments                                                                                            |
| **Theme**     | Bundled color themes, then any CSS themes from `theme_dir`                                                                           |
| **AI**        | **Custom…** (type your own prompt), the rewrite commands, then **Include .maid file**. Each command's label shows its model name and a cost mark of one to four dollar signs |
| **Help**      | Documentation, Restart, About                                                                                                        |

### Shortcuts

These shortcuts are built into Maid. On macOS, Command replaces Ctrl.

| Action                | Shortcut            |
| --------------------- | ------------------- |
| New                   | `Ctrl+N`            |
| New Window            | `Ctrl+Shift+N`      |
| Open                  | `Ctrl+O`            |
| Save                  | `Ctrl+S`            |
| Save As               | `Ctrl+Shift+S`      |
| Undo                  | `Ctrl+Z`            |
| Redo                  | `Ctrl+Shift+Z`      |
| Cut                   | `Ctrl+X`            |
| Copy                  | `Ctrl+C`            |
| Paste                 | `Ctrl+V`            |
| Select All            | `Ctrl+A`            |
| Find and Replace      | `Ctrl+F`            |
| Markdown Source       | `Ctrl+/`            |
| Heading 1 … Heading 6 | `Ctrl+1` … `Ctrl+6` |
| Normal Paragraph      | `Ctrl+0`            |
| Bold                  | `Ctrl+B`            |
| Italic                | `Ctrl+I`            |
| Underline             | `Ctrl+U`            |
| Hyperlink             | `Ctrl+K`            |
| Comment               | `Ctrl+Alt+X`        |
| Delete Comment        | `Ctrl+Alt+Z`        |
| Show or hide comments | `Ctrl+Alt+C`        |
| Zoom In               | `Ctrl+Alt+=`        |
| Zoom Out              | `Ctrl+Alt+-`        |
| Documentation         | `F1`                |

**File → Open** has a type list: Markdown, HTML, or all files.

Three **File** commands open a window over the editor, without leaving the document. `Esc` closes each of them.

* **Edit config.yaml…** shows your settings file as text, with its full path at the top right. **Save** checks the YAML first. If it is not valid, the window shows the reason in red and leaves the file as it was. **Save and Restart** saves and then restarts Maid so the change takes effect, asking first if the document has unsaved changes. `Ctrl+S` saves. **Close** asks before it discards edits you did not save. Maid reads `config.yaml` only at startup, so a saved change applies after a restart.
* **View AI Log…** shows the [AI log](#ai-log) as a table, newest call first. A line above the table gives the number of calls, how many failed, and the total cost. Times appear in your time zone. The query and error columns are cut to three lines, and a click on a row shows all of its text. If `ai_log` is set to `""`, a message says the log is off. An empty log shows a message instead of a table.
* **View Vite Log…** shows the end of `.maid-vite.log`, the file where `./maid.sh --dev` records the Vite dev server's output. It shows at most the last 256 KB and starts at the newest line. Maid finds the file only when it was started with `maid.sh`, because the script tells Maid where the project folder is. A normal (release) start does not write this log, so the window says it is empty.

The status bar along the bottom shows whether the file is saved, the word and character counts, the window width and height in inches, and the zoom percentage. Counts use the Markdown text in both the visual editor and source mode, and both use the same word rule, so the two editors report the same number for the same file: whitespace and ASCII punctuation (except `-`, `.`, and `/`) separate words, an apostrophe keeps a contraction as one word, each CJK character or hexagram symbol is one word, and HTML tags in the text count as words. The character count is the length of the Markdown text. An inch here is 96 pixels, so the default 30px margin is 0.3125 in. The size updates when the window is resized. Zoom starts at 100%.

### AI commands

Maid has two default models in `config.yaml`:

- `default_primary_model` is the model used by a command that does not have an active `model:` line.
- `default_secondary_model` is the model Maid tries when that first call fails.

Under each command, a commented `#model:` line is the model recommended for that particular task. The comment keeps the recommendation next to the command, and the command still uses the primary model. Remove the `#` to send that command to its recommended model instead.

Spell, Clarity, Concise, Academic, Spanish, and Convert Table to HTML ship with the default config. Translate to English and Convert to Markdown are extra commands in the current config. Prices are in USD per million tokens, listed as input / output.

A name listed under `localmodels` runs on the local Ollama server at `http://127.0.0.1:11434`. When a command's active `model` is one of those names, Maid sends that command to Ollama. Every other model goes through OpenRouter. Ollama is expected to be running. The local spell command is an example: its `model` line is active and names `qwen3:latest`.

| Command               | Recommended model             | Price        | Why this model                                                                                                 |
| --------------------- | ----------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------- |
| Spell and Grammar     | `anthropic/claude-haiku-5.5`  | 0.10 / 0.50  | Best for short, local corrections: it keeps each sentence and fixes only spelling, grammar, and punctuation.   |
| Improve Clarity       | `anthropic/claude-sonnet-5.5` | 2.00 / 10.00 | Suited to everyday prose: it rewrites for readability while staying close to the original voice.               |
| Make Concise          | `openai/gpt-6.2-sol`          | 2.00 / 10.00 | Trims wording while keeping the facts; it follows a strict instruction to return only the shorter text.        |
| Academic Rewrite      | `anthropic/claude-opus-5.5`   | 4.00 / 20.00 | The strongest formal prose in this list.                                                                       |
| Translate to Spanish  | `anthropic/claude-sonnet-5.5` | 2.00 / 10.00 | The most natural Spanish output in this list for a direct translation.                                         |
| Translate to English  | `anthropic/claude-opus-5.5`   | 4.00 / 20.00 | The most natural English output in this list.                                                                  |
| Convert to Markdown   | `openai/gpt-6.2-sol`          | 2.00 / 10.00 | A structural task: it returns Markdown while preserving the document's content.                                |
| Convert Table to HTML | `openai/gpt-6.2-sol`          | 2.00 / 10.00 | A structural task: it turns the Markdown table under the cursor into a single HTML table and keeps every cell. |

**AI → Custom…** sits at the top of the AI menu. It opens a window where you type your own prompt. Press `Ctrl+Enter` or **Run** to send it, and `Esc` or **Cancel** to close the window. Maid sends the prompt, followed by the line "Return only the resulting text, with no preamble or commentary.", together with the selected text, or the whole document when nothing is selected. The command uses `default_primary_model` and falls back to `default_secondary_model`, and **Include .maid file** applies to it like any other command. The result opens in the same review window as the other commands, where **Accept**, **Copy**, **Retry**, and **Reject** work as usual. The window remembers your last prompt until Maid closes, and it is not saved to `config.yaml`. A permanent prompt belongs in `ai_commands`.

**Waiting for the model.** An AI command can take a minute or more. While it runs, the review window shows a spinner in the Generated column with the time waited, for example "Asking the model… 0:12". The rest of Maid stays responsive. **Accept**, **Copy**, and **Retry** are disabled until the reply arrives, so you cannot start a second request by accident. If you click **Reject** while the model is still working, the window closes and the reply is dropped. The call still finishes and is written to the AI log.

**Convert Table to HTML** sends the Markdown table containing the cursor and replaces it with the generated HTML table. Place the cursor inside the table before choosing the command.

The table lists the recommended model for each task. In `config.yaml` that id is the commented `#model:` line under the command.

In the **AI** menu, each command's label shows the model it will actually call, without the provider, followed by a cost mark based on the output price per million tokens. One dollar sign means under 1, two means under 8, three means under 16, and four means 16 and above. A command with its `#model:` line still commented shows the primary model. Restart Maid after editing `config.yaml`.

### AI log

Maid appends one row to a CSV file each time it calls a model. The file is `ai_log.csv` in the [config folder](#the-config-folder) unless `ai_log` in `config.yaml` names another path, and `ai_log: ""` turns the log off. Maid creates the file and its folder on the first call and writes the header row first. A write error is printed to the terminal and does not stop the AI command. **File → View AI Log…** shows the file as a table.

A command that falls back to `default_secondary_model` writes two rows, one for each model it called. A call that fails writes a row too, with `status` set to `error`.

| Column              | Content                                                                                                  |
| ------------------- | -------------------------------------------------------------------------------------------------------- |
| `timestamp_utc`     | Time of the call, for example `2026-11-29T14:46:12Z`                                                      |
| `command`           | Label of the AI command, or `Custom` for **AI → Custom…**                                                |
| `model`             | Model that handled the call                                                                              |
| `query`             | The prompt sent with the text. For **Custom…** it is the prompt you typed                                |
| `status`            | `ok` or `error`                                                                                          |
| `error`             | The error message when `status` is `error`                                                               |
| `input_chars`       | Length of the document text sent, in characters. The text itself is not logged                           |
| `prompt_tokens`     | Input tokens the service reports for the call                                                            |
| `completion_tokens` | Output tokens the service reports for the call                                                           |
| `cost_usd`          | Cost of the call in USD, as OpenRouter reports it. A call to a `localmodels` model costs `0`. The field is empty when the call failed or the service gave no cost |

Open the file in any spreadsheet and sum `cost_usd` to see the total. The log holds your prompts, so keep it private if they are.

### Project file

A plain-text file named `.maid` sets the tone, audience, and purpose for every AI command applied to Markdown files in its directory and all directories below it. Maid walks upward from the open file and uses the closest `.maid` it finds, so a file beside the document overrides one in a parent directory. An untitled document has no project file.

```text
Write science fiction in the voice of Isaac Asimov.
The audience is adults. Prefer clear sentences and concrete ideas.
```

Place that file at `books/tholonia/.maid`, and every Markdown file under `books/tholonia` will pick it up. The command still performs its own task, such as spelling or translation; the project file shapes how the result sounds. Editing `.maid` requires no restart.

**AI → Include .maid file** sits at the bottom of the AI menu and is off when Maid starts. Turn it on to include the project file in a command.

### Export

**File → Export to HTML** and **File → Export to PDF** open a save dialog for the folder and file name. HTML export runs `export.html` and embeds the theme selected in the **Theme** menu (or `default_theme` if no theme is selected). PDF export runs that HTML step into a temporary file, then runs `export.pdf`. While the file is being written, a spinner stays on the page and the editor keeps responding. A message then names the saved file. If the export fails, the message shows the error. Canceling the dialog leaves the document unchanged.

The built-in commands are:

```text
{pandoc} -f markdown+tex_math_dollars+footnotes+task_lists+pipe_tables+strikeout -t html5 --standalone --embed-resources --mathml --css {page_css} {theme_css_arg} -o {output} {input}
{weasyprint} {html} {output}
```

To use different tools, replace either line in `config.yaml` and restart Maid. Quote any paths that contain spaces.

| Token                       | Replaced with                                                           |
| --------------------------- | ----------------------------------------------------------------------- |
| `{pandoc}` / `{weasyprint}` | Program names from the config                                           |
| `{input}`                   | Temporary Markdown file                                                 |
| `{output}`                  | Destination of the current command                                      |
| `{html}`                    | HTML file (the export path, or the temporary file when producing a PDF) |
| `{page_css}`                | Temporary CSS with the page size and margin                             |
| `{theme_css}`               | Path to the active theme, or empty                                      |
| `{theme_css_arg}`           | `--css <theme>` when a theme is active, otherwise nothing               |
| `{page_size}` / `{margin}`  | Values from `pdf.page_size` and `pdf.margin`                            |

### Spell check

In the visual editor, misspellings are underlined. Right-click a marked word for suggestions or to **Add to dictionary**; the personal word list is stored in the browser's `localStorage`. Code, math, and HTML blocks are skipped. Toggle the feature with **View → Spell Check**.

Dictionaries live under `public/dicts/` as Hunspell `.aff`/`.dic` pairs (`en_US` and `es_ES` by default). Add more languages the same way and pass them to `createSpellEngine` in `src/editor/createEditor.ts`.

## Project layout

```
Maid/
├── config/              # Your settings, API key, AI log (private; only the example is in Git)
├── dist/                # Built interface (generated)
├── node_modules/        # JavaScript dependencies (generated)
├── public/              # Files copied into the app as they are
├── src/                 # The editor and interface (TypeScript)
├── src-tauri/           # The desktop program (Rust) and its build files
├── themes/              # night.css, parchment.css, and any CSS themes of your own
├── maid.sh              # Desktop / CLI launcher
├── maid.desktop         # FreeDesktop application entry
├── START_DEV            # Runs the development version
└── README.md
```

| Folder | What it contains |
| ------ | ---------------- |
| `config/` | Your settings: `config.yaml`, the `.env` file with the API key, `ai_log.csv`, and `recent.json`. Git ignores all of it except `config.example.yaml`, a copy of the default settings. See [The config folder](#the-config-folder). |
| `dist/` | The interface after `npm run build`: one bundled script, the style sheet, the fonts, and a copy of `public/`. `npm run tauri build` puts this folder inside the release program, so the release version needs no Vite server. Git ignores it, and Maid rebuilds it each time you build the release version. You can delete it. |
| `node_modules/` | The JavaScript packages that `npm install` downloads from `package.json`: Milkdown, CodeMirror, KaTeX, Vite, TypeScript, and the Tauri command-line tool. Git ignores it. Run `npm install` to restore it. |
| `public/` | Files that Vite copies into the app unchanged. It holds `dicts/`, the Hunspell `.aff` and `.dic` dictionaries for spell check (`en_US` and `es_ES`). |
| `src/` | The editor and the interface. `main.ts` starts the app. See the list below. |
| `src-tauri/` | The desktop program: Rust code for the menus, files, export, AI calls, and the AI log, plus the Tauri settings. See the list below. |
| `themes/` | `night.css` and `parchment.css`, the themes that ship with Maid, plus any other `.css` file you put there. Every `.css` file appears in the **Theme** menu, next to the files from `theme_dir`. Git tracks only the two shipped themes, so your own stylesheets and templates here stay on your computer. |

Inside `src/`:

| Folder | What it contains |
| ------ | ---------------- |
| `app/` | The parts of the interface around the editor: the controller that handles menu commands, the AI review and Custom… prompt windows, the config editor and the AI log and Vite log windows, find and replace, the status bar, and zoom. |
| `bridge/` | The only code that talks to the desktop program. `tauriBridge.ts` calls Rust, and `testBridge.ts` stands in for it when the editor runs in an ordinary browser. |
| `editor/` | The Milkdown editor, the CodeMirror source view, comments, inline marks, blank-line handling, HTML rendering, and the spell checker. |
| `styles/` | `base.css`, `setup-style.css`, and `post-style.css`. See [Themes](#themes) for how they load. |
| `test/` | Helpers for checking the editor in a browser, including a large-document generator. |

Inside `src-tauri/`:

| Item | What it contains |
| ---- | ---------------- |
| `src/` | The Rust code: `commands.rs` (files, export, AI calls), `menu.rs` (menus), `config.rs` (reading `config.yaml`), `ai_log.rs` (the AI log), `clipboard.rs`, `launch.rs` (file arguments), `state.rs`, and `lib.rs` / `main.rs` (startup). |
| `capabilities/` and `permissions/` | Which commands the window is allowed to call. |
| `icons/` | The application icons. |
| `tauri.conf.json` | The window size, the app identifier, and where the interface comes from. |
| `Cargo.toml` and `Cargo.lock` | The Rust dependencies and the release build settings. |
| `gen/` | Files that Tauri generates. Git ignores it. |
| `target/` | Build output. It is large, so delete it with `cargo clean` when you want the space. Git ignores it. |

Editor code never imports Tauri directly; all host access goes through `src/bridge/`. A test bridge lets the editor run in an ordinary browser with `npm run dev`.

## Help from the app

**Help → Documentation** opens this README in your default viewer.
