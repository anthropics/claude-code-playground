# Blast Radius

A Claude Code mod that holds a risky shell command and shows you what it would change before it runs. We're sharing it as a small, complete example of a mod that pauses a tool call and asks you to decide.

## What this shows

When Claude calls Bash with one of the commands below, Blast Radius stops the call, works out what the command would touch, and opens a pane with two buttons: **Proceed** runs the command, **Cancel** refuses it. Claude sees the refusal and the reason.

| Command | What the pane shows |
|---|---|
| `rm -r`, `rm -f`, `rm -rf` | The files it would delete, with the count and total size. Globs and `~` are expanded. |
| `git reset --hard` | The files with uncommitted changes, from `git status --porcelain`, and `git diff --shortstat`. |
| `git checkout -- .`, `git restore .` | The files with unstaged changes. |
| `git clean` | The untracked paths it would remove, from `git clean -n` with the same flags. |
| `git push --force` (also `-f`, `--force-with-lease`, `+ref`) | The commits on the remote branch that your HEAD doesn't have, which the push would drop. |
| `manage.py migrate`, `db:migrate`, `alembic upgrade`, `prisma migrate` | The pending migrations, from the tool's own status command. |
| any other `migrate` | A note that it can't list the pending migrations for that tool. |

Every other command runs as normal. If the command line moves first, with `cd dir &&`, `pushd`/`popd` or `git -C dir`, Blast Radius measures in that folder. A `cd` inside `( ... )` only applies inside the parentheses, as in the shell.

### Optional: skip the pane for temporary files

Claude often cleans up after itself, for example with `rm -rf` on its own scratchpad folder, and a pane for each of those gets in the way. The `autoSkip` option, off by default, lets those run without the pane:

| `autoSkip` | What runs without the pane |
|---|---|
| `off` (default) | Nothing. Every `rm -r` and `rm -f` is held, as above. |
| `rules` | An `rm` whose paths are all inside this session's scratchpad (`/tmp/claude-<uid>/<project>/<session id>/`), or don't exist. |
| `rules+model` | Also any other `rm` that a decision model rates as disposable, with at least the `caution` threshold. |

The rules only skip when every `rm` on the line passes. Each path must be plain text after `$VAR` and `~` expansion, with no `$(...)` or braces; a variable set from `$(mktemp)` counts as a new path. Symlinks are resolved first, and before the `rm` the line may only run commands that read or write plain files (`cd`, `mkdir`, `grep`, `jq`, `curl`, `split`, `pkill` and the like, and shell keywords such as `for` and `done`). One exception: a path that doesn't exist before the line runs is output of the line itself, whatever else the line runs, as long as nothing before the `rm` could move, link or mount an existing file there (`mv`, `ln`, `mount`, `git stash`, `sh -c`, `sudo` and the like, matched anywhere in the line). A heredoc body is read as text and set aside, unless it goes to a shell or mentions a deletion; then the heredoc keeps the rules out.

With `rules+model`, a command that the rules don't settle goes to an [OpenRouter Decisions](https://openrouter.ai/docs/guides/community/multimodal-decisions) model (`~perplexity/pplx-decider-latest` by default). The request holds facts, not the command text: for each path its size, file count, up to five file names inside it, whether git tracks or ignores it, whether it was created after the session started (by birth time), for a folder that is itself a git checkout whether it has a remote and any uncommitted, unpushed or stashed work, whether earlier tool calls in the session named it, and whether the same command line used it before deleting it. A short legend tells the model what each fact means. Comments and the rest of the line are not sent. Some deletions are never sent to the model and always get the pane:

- top-level folders, such as `/usr`, `~`, `~/code` and `~/code/project`;
- `.git`, `.env`, `.ssh`, secrets, backups, `.sql` dumps and migrations;
- anything git tracks;
- more than 100 MB or 5,000 files;
- paths written with `..` or braces that can't be resolved without the shell.

An `rm` on another machine (inside `ssh '...'`, `docker exec` or `kubectl exec`) goes through the same steps. The paths there can't be checked from here, so the rules never skip it and only the path checks above apply before the model is asked.

If the model doesn't answer within 8 seconds, or rates the paths below the threshold, the pane opens as usual, with the model's rating in its note. With `autoSkip` on, each rm decision also leaves a dim line in the transcript, which the model doesn't read: `ran without the pane, <reason>` or `held for the pane, <reason>`, followed by the command. A toast also appears when the pane is skipped.

Set the options in `/config`, or in `settings.json` under `pluginConfigs`:

| Option | Values | Default |
|---|---|---|
| `holdMinutes` | how long a held command waits for Proceed or Cancel, 1 to 1440 | `10` |
| `autoSkip` | `off`, `rules`, `rules+model` | `off` |
| `caution` | `low` (0.8), `medium` (0.9), `high` (0.97), or a number from 0 to 1 | `medium` |
| `deciderModel` | an OpenRouter Decisions model | `~perplexity/pplx-decider-latest` |
| `openrouterApiKey` | your OpenRouter key, kept in secure storage. If unset, `OPENROUTER_API_KEY` from the environment Claude Code started with | none |

To set the key from a shell: `echo '{"openrouterApiKey":"sk-or-..."}' | claude plugin configure blast-radius --values-stdin`.

The patterns it demonstrates:

- Holding a `tool.call` until the user answers, and returning `{ deny }` with a reason Claude can act on.
- Drawing the same report in a `Pane`, or in the `AbovePrompt` band when the terminal is too narrow for a pane.
- Measuring with `$.process.run`, passing paths as arguments so nothing in them runs as shell.

## Demo

`rm -rf build` held, with the files it would delete:

![Blast Radius holding rm -rf build in a pane](screenshots/blast-radius-pane.png)

After Cancel, Claude reports that nothing was deleted:

![Claude reports the command was cancelled](screenshots/blast-radius-cancelled.png)

The second try, after Proceed:

![Claude reports the folder was deleted after Proceed](screenshots/blast-radius-proceeded.png)

`git reset --hard` in a 120-column terminal, where the report is drawn in the band above the prompt:

![Blast Radius showing git reset --hard in the band above the prompt](screenshots/blast-radius-band.png)

## How it was built

- **Model:** built with Claude in Claude Code. The test runs and screenshots used Claude Sonnet 5. The mod calls a model only with `autoSkip` set to `rules+model`: an OpenRouter Decisions model, `~perplexity/pplx-decider-latest` by default.
- **Prompt(s):** the mod started as one of ten ideas Claude wrote for mods. This is the idea as written:

  > **Blast Radius.** _See what a command will touch, before it runs._ When Claude runs a risky shell command, like `rm`, `git reset`, or a migration, the mod opens a pane. The pane lists the files and branches the command would change. The developer presses Proceed, or Cancel. It uses `tool.call` to hold the call, and `ui.render` on `Pane`, with `Button` elements. It adds a safety check, and it doesn't remove any, so it's safe to show. _A bigger project,_ because each command needs its own dry run.

  The build prompt, which picked this idea and two others by number:

  > implement 1,2,7. give me zips for them. test them in claude code and get me screenshots of what they look like when used.

- **Transcript:** not shared. The build ran in an internal workspace.
- **Iterations:**
  - A hook has a 10-second budget for its own code, which is far too short to wait for a person. Time spent inside a `$` call doesn't count, so the hold is a loop that waits on `$.process.run(["sleep", "0.25"])` until a button's `onPress` sets the decision.
  - A pane needs room. In a narrow terminal Claude Code doesn't place it, so the mod checks `isPlaced` and draws the report in the `AbovePrompt` band instead. The desktop app can show the pane even when `isPlaced` says it didn't, so once the pane is drawn the band is dropped, and the pane is closed either way.
  - Cancel has the focus when the pane opens, so pressing Enter refuses the command rather than running it.
  - An independent review before release found two problems in the measuring step, both fixed. A file named like a `find` action (for example `-delete`) that a glob matched could be read as an action while measuring, so relative paths now go to `find` with `./` in front. And a `cd` earlier on the command line was ignored, so the wrong folder was measured; the mod now follows `cd` and `git -C`. The same review led to smaller fixes: overlapping holds are queued, and the buttons always answer the command shown; an error while holding refuses the command; `git clean -e`, `src:dst` and `HEAD` force pushes are measured correctly; and sizes use `du -k`, which works on macOS as well as Linux.
  - Auto-skip came later, after a few days of use: most held commands were Claude removing its own scratch files. Its tests first ran 63 cases in a file tree with tracked, ignored, old and new files: 18 modelled on real sessions, 30 built to get past simple rules, and 15 held out. The prompt was not tuned on the held-out cases.
  - The first live run looked bad: the model rated `/`, `~/code` and `.env` as disposable. The cause was the test, not the model. Paths that the floor checks stop were sent with no facts at all, so the model was rating an empty list. After that fix, the prompt went through six versions against `~perplexity/pplx-decider-latest` (Decider v1.2). Run-to-run noise was small: ±0.006 on average, ±0.05 at most. Two changes helped most. The first added facts: the file names inside a folder, and whether the same command used the path before deleting it. The second was a legend that says what each fact means. Adding true/false criteria made the model worse on the known cases and was dropped.
  - With the final prompt, the model on its own rated no dangerous case above 0.35 on the known cases, or above 0.04 on the held-out ones. The one exception is a link the same line creates, which doesn't exist yet when the model is asked; a rule catches that case first. At `medium` it rated 18 of 21 known and 6 of 8 held-out temporary cases as disposable. Answers took 0.6 to 4 seconds. Paths on another machine and paths the shell would have to work out get lower ratings, so they get the pane more often.
  - After a few more days of use, two kinds of command still got the pane needlessly. A git clone the session made in the project's `tmp/` was rated 0.83 to 0.88: its files look like source code, which the question rules out. A new fact says whether a folder that is a git checkout could be cloned again. A first rewording of the question, saying source code is lost only when work isn't committed and pushed, made the model softer on every dangerous case (tracked files, migrations and config rose from about 0 to 0.5 to 0.7), so it was dropped for one narrow exception for clean checkouts. With it, the session's own clone rates 0.98, a clone with an unpushed commit 0.10 and one with an uncommitted fix 0.74, and no dangerous case the model is asked about rates above 0.74. The other kind was timing loops that write `2> tmp/t.txt` and delete it at the end, now settled by the redirect rule above. A loop fed with `done < f` was still held until reading with `<` counted as a read whatever the loop runs. Case count is now 72.
  - A replay of every `rm` from ten days of real sessions found the rest of the needless holds: files a line writes with `curl -o`, `split` or `mktemp` and deletes at the end, a folder made with `mkdir -p` for a heredoc script, and scratchpad paths after a `pkill`. The redirect rule became the made-here rule above, and heredoc bodies that are only text are set aside. On the same 150 commands the rules now hold 23 instead of 44 (some of the difference is files that no longer exist, so the replay can't see what was there). Case count is now 81.
  - Tested in Claude Code, before those fixes: `rm -rf build` was held for more than 30 seconds, Cancel kept the files and Proceed deleted them; `git reset --hard` listed the two changed files and Cancel kept them; `git clean -fdx` was held. Force pushes and migrations were checked against the command classifier only, not run. The fixes are covered by tests of the classifier, the measuring step and the hold queue, run with Node against a stand-in for Claude Code; they haven't been re-run in a live session.

## Run it

**Requirements:**

- Claude Code 2.1.287 or later, where mods load by default. The mod was built and tested on 2.1.280, and `claude plugin validate` passes on 2.1.285.
- `bash`, `git`, `find` and `du` on your `PATH`. For migrations, the project's own tool (for example `python3 manage.py showmigrations`).
- For the side pane, a terminal about 144 columns wide or more. Narrower terminals get the band above the prompt.

No configuration is needed; the options are described above. The optional auto-skip (see above) is off by default. Its `rules+model` mode needs an [OpenRouter](https://openrouter.ai) API key and sends requests to OpenRouter, which cost a small amount per request.

**Tests:** from this folder, `node --test tests/autoskip.test.mjs` runs the offline tests (Node 20 or later, no network). `DECIDER_LIVE=1 OPENROUTER_API_KEY=... node --test tests/decider.live.test.mjs` sends each test case to the model once and prints its ratings. That run costs well under a cent.

**Steps:**

1. Clone this repository and go to this folder's parent:

   ```bash
   git clone https://github.com/anthropics/claude-code-playground.git
   cd claude-code-playground/claude-code/mods
   ```

2. Check the plugin:

   ```bash
   claude plugin validate ./blast-radius
   ```

3. Try it for one session:

   ```bash
   claude --plugin-dir ./blast-radius
   ```

   Or install it, with the other mods here, from the local marketplace in this folder (see the [mods README](../README.md)):

   ```bash
   claude plugin marketplace add ./
   claude plugin install blast-radius@claude-code-playground-mods --scope user
   ```

   Remove it with `claude plugin uninstall blast-radius@claude-code-playground-mods --scope user`.

4. Ask Claude to run something risky in a throwaway repo, for example "delete the build folder with rm -rf build".

**Using the pane:**

- Press `1` for Proceed or `2` for Cancel. You can also click a button, or Tab to it and press Enter.
- In the band above the prompt, `1` or `2` works while the input is empty.
- If nobody answers within 10 minutes, the command is refused. Set `holdMinutes` to wait longer (up to 24 hours).
- If you interrupt the turn (Esc), the command is refused.

## Notes / limitations

- It reads the command text. It doesn't parse shell fully: `$(...)`, aliases, `eval`, `bash -c "..."`, `xargs rm`, `find -delete`, scripts that call `rm`, and wrappers such as `timeout 5 rm`, `doas rm`, `time -p rm` or `env -i rm` aren't caught.
- Only the first risky part of a command line is measured, and the pane shows the command on one line, cut off if it's long. Proceed runs the whole line as written.
- It follows `cd`, `pushd`, `popd` and `git -C` on the same line. `cd -`, and a folder that doesn't exist, can't be measured; the pane says so and still holds the command. Otherwise it starts from the session's working folder.
- In a narrow terminal the report is drawn in the band above the prompt, which only one mod can use at a time. If another mod that draws there (such as Replay Theater or Token Weather in this folder) takes the band, the Proceed and Cancel buttons may not show, and the command is refused after `holdMinutes` (10 minutes by default). Use a wider terminal, or turn the other mod off, when you rely on Blast Radius.
- One command is held at a time. A second risky call, from a subagent for example, waits until the first is answered.
- It only watches the Bash tool. File edits and other tools aren't held.
- The `rm` count is approximate: a path matched twice is counted twice, and a file name with a line break is not counted. The list shows the first 10 files. Counts come from `find` and sizes from `du -k`, so a size is the space on disk, to the nearest kilobyte. A very large tree can take a few seconds to measure.
- The force-push list uses your last fetch of the remote branch. Without one, it can't list the dropped commits, and it says so. When the push names no remote, it assumes `origin`.
- To list pending migrations, it runs the tool's own status command (for example `python3 manage.py showmigrations`), which loads your project's code before you choose Proceed or Cancel. If that fails, the pane says it couldn't list them.
- A few harmless commands are held too, such as a commit whose message contains `; rm -rf`.
- It checks one command at a time. It holds a call, but it doesn't sandbox it: after you press Proceed, the command runs as written.
- This is a safety net, not a permission system. Use [permission rules](https://code.claude.com/docs/en/settings) for a hard block.
- Auto-skip makes the net looser, by design. The rules can't follow a path that a script, `cp`, `mv`, `ln` or `tar` changes earlier on the same line, so those lines go to the model or the pane. The model sees only facts about the paths, and it can be wrong. Use `rules`, or a higher `caution`, if that matters more than fewer panes.
- If the mod is reloaded while a command is held (for example after a plugin update), the hold ends with an error and the command is refused. The refusal now says why.

## Dependencies

| Name | Version | License (SPDX) | Source |
| --- | --- | --- | --- |
| None | | | |

The mod has no packages to install. It calls tools that are already on the machine (listed under Requirements).

## Third-party notices

Git is a trademark of Software Freedom Conservancy. Python is a registered trademark of the Python Software Foundation. npm is a trademark of npm, Inc. Django is a registered trademark of the Django Software Foundation. Rails and Ruby on Rails are trademarks of David Heinemeier Hansson. Prisma is a trademark of Prisma Data, Inc. Alembic is an open-source project of the SQLAlchemy authors. Use of these names here is descriptive and implies no endorsement.

---

Shared as-is as part of claude-code-playground. Not an official Anthropic product; no support or maintenance is implied. See the root README and LICENSE.
