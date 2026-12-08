# Rightly

Rightly adds intelligent Hebrew and Arabic right-to-left rendering to the official GPT Work / Codex and Claude Desktop applications on Windows.

For ChatGPT in Chrome, select **ChatGPT in Chrome** in the installer or **Repair RTL**. The Manifest V3 extension in [`src/chrome`](src/chrome/README.he.md) fixes Hebrew paragraphs, centers display math, and repairs Hebrew text inside formulas, boxes, and arrow labels. It runs only on ChatGPT and requires no desktop launcher, administrator rights, or Node.js.

For long conversations, **Reading mode** opens a separate reading tab. It displays one question and answer at a time, loads long answers in sections, and keeps imported pairs and reading positions in a local Chrome cache.

It detects RTL letters anywhere in a line, including lines that begin with an English word. Mixed-language messages, lists, tables, task titles, and interactive question panels are displayed in the correct reading direction, while inline code and English-only interface elements remain left-to-right. In GPT/Codex code blocks, each line containing a Hebrew letter is aligned right-to-left independently.

## Requirements

- Windows 10 or Windows 11.
- The official GPT Work / Codex application, Claude Desktop, and/or Google Chrome, depending on the selected integration.
- [Node.js LTS](https://nodejs.org/) for the desktop integrations only.
- An internet connection during installation and repair.
- Administrator approval for the Claude integration. GPT installation itself does not require access to `WindowsApps`.

Save active work before installation or repair. Claude must be restarted while its files are patched. GPT may be restarted once if it is already open without a verified Rightly session.

## Installation

Open PowerShell and run:

```powershell
irm https://raw.githubusercontent.com/NoamHermos/rightly/main/installer/install-online.ps1 | iex
```

Choose one target:

1. `GPT Work / Codex`
2. `Claude Desktop / Code`
3. `Both`
4. `ChatGPT in Chrome - install / update extension`

The installer downloads the current `main` revision, removes known obsolete Rightly installations, and installs only the selected integration.

It creates these shortcuts when applicable:

| Shortcut | Purpose | Normal use |
| --- | --- | --- |
| **Rightly GPT** | Opens the official GPT application and verifies the RTL payload in its live renderer | Use this instead of the normal GPT shortcut |
| **Repair RTL** | Downloads the latest Rightly revision and repairs the desktop integrations or installs/updates the Chrome extension | Use after an application or Rightly update |

The native **Rightly GPT** shortcut is also added to the Start menu. Existing taskbar pins that already target the managed launcher are refreshed during repair.

Claude continues to use its normal official shortcut after installation. Rightly never creates a copied GPT or Claude application.

### ChatGPT in Chrome

The Chrome option reads the current user's Chrome profiles to find an existing unpacked **Rightly for ChatGPT** extension. It verifies the extension's manifest and updates the same directory, preserving the loaded path and extension ID. Multiple registered copies are updated once per directory. Replaced files are backed up and the copied files are verified by SHA-256. Chrome preferences and enterprise policies are never modified.

For a new installation, the extension is prepared at `%LOCALAPPDATA%\Programs\Rightly\Chrome`. Chrome then opens its extension management page:

- **First installation:** enable Developer mode, click **Load unpacked**, and choose the folder printed by the installer.
- **Existing installation:** click **Reload** on **Rightly for ChatGPT**.
- Refresh existing ChatGPT tabs to activate the updated content scripts.

The installer updates the files automatically; browser activation remains a Chrome step. These are Chrome's [documented unpacked-extension loading and reload steps](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#reload). The installer reports this pending step explicitly. To prepare/update the files without opening Chrome, run `installer/install.ps1 -Target ChromeExtension -NoLaunch`.

Remove the extension through `chrome://extensions` when it is no longer needed. The desktop uninstall menu continues to cover GPT and Claude.

## GPT and Claude integrations

Both integrations use the same direction rules, but the official applications require different delivery methods.

| Behavior | GPT Work / Codex | Claude Desktop / Code |
| --- | --- | --- |
| Official package | Protected Microsoft Store package | Official desktop installation whose application files can currently be patched |
| Rightly delivery | Native progress window, current PowerShell controller, and a short-lived loopback injector | Verified in-place patch with backup and rollback support |
| Does Rightly replace `app.asar`? | No | Claude's verified patch engine updates the required application resources |
| Normal way to open | **Rightly GPT** | The normal Claude shortcut |
| Work performed at startup | The launcher injects and verifies each newly created GPT renderer | No Rightly startup process is required after patching |
| If the last window is closed to the notification area | **Rightly GPT** asks the existing corrected process to create a new window, then verifies that renderer | Claude follows its normal behavior |
| After an official update | Run **Repair RTL**, select GPT, then keep using **Rightly GPT** | Run **Repair RTL** and select Claude |
| Administrator approval | Not normally required | Required for the installed application files |
| Permanent background service | None | None |

GPT's Store `app.asar` is intentionally left untouched. Current Windows builds deny write access to that file even from an elevated process, and changing a protected package is less reliable than a version-independent launcher.

## Everyday GPT behavior

**Rightly GPT** is a managed shortcut to the native `Rightly GPT.exe` progress window. The EXE contains no injection logic: it starts the installed `launch-gpt.ps1` controller and displays the controller's current progress states until GPT is live and verified. This restores the original branded window on systems where Smart App Control is disabled or otherwise permits the local executable.

Its behavior depends on GPT's current state:

| GPT state | Rightly action |
| --- | --- |
| Not running | Locates the newest installed `OpenAI.Codex` package, opens it with a private loopback debugging endpoint, injects the payload, and verifies its marker |
| Open and already corrected | Verifies the live marker, preserves the process, and focuses its window |
| Minimized to the taskbar | Restores and focuses the corrected window |
| Running only in the notification area | Preserves the corrected process, creates a new official window, applies Rightly to the new renderer, and verifies it |
| Open without a verified correction | Closes that uncorrected process tree once and reopens the official app through Rightly |
| Launcher clicked twice | A Windows single-instance lock keeps the first launch active; the second click reports that GPT is already starting |
| Windows started GPT suspended | Resumes the frozen process so it can finish starting and open its debugging endpoint |
| A window opens after startup | The watcher corrects the new renderer as soon as it appears |

On failure, the controller displays a clear message and a path to the diagnostic log.

The obsolete **ChatGPT (Fix)** shortcut is backed up and removed during repair when it points to Rightly's own helper. Future installations create only the managed **Rightly GPT** launcher and the shared **Repair RTL** shortcut.

## How it works

### Direction engine

Rightly installs a renderer payload tailored to each application. The payload follows these rules:

- A text line containing a Hebrew or Arabic letter is rendered RTL, regardless of its first word.
- A line without RTL letters remains LTR.
- Inline code and technical controls remain LTR.
- The GPT/Codex application shell remains LTR even when a Hebrew Windows locale makes Codex set `<html dir="rtl">`; only detected content is switched to RTL.
- In GPT/Codex code blocks, each line containing at least one Hebrew letter is aligned RTL and to the right; all other lines remain LTR and aligned left.
- The Codex document panel is located by its stable `right-panel` app-shell label,
  regardless of whether that release renders it as an `<aside>` or a `<div>`. It
  holds file previews and diffs, so it is corrected like any other content. Only
  the navigation sidebar, and genuine toolbars inside the panel, stay untouched.
- Markdown files opened in the Codex side panel follow the same per-line rule. That
  panel is a CodeMirror editor, which is otherwise treated as code and left alone;
  a document is recognised by the `data-language="markdown"` CodeMirror marks, so
  editors holding real code keep their original direction.
- Interactive question panels are built from generic `div` and `span` elements rather
  than prose tags. They are matched as a control cluster, and only the elements that
  directly own text are directioned, so buttons keep their order.
- Bullets and numbered-list markers stay on the correct side.
- Tables containing RTL text are centered within the message width, use the correct column direction, and align RTL cells correctly.
- Task titles containing any Hebrew letter are RTL and right-aligned in the sidebar; English-only titles remain LTR and left-aligned. The styling is applied through CSS without rewriting React-owned title or marquee content.
- Claude interactive question and answer panels receive the same direction rules as normal messages.
- Long conversations are processed in small idle-time batches instead of synchronous full-page scans.

DOM mutations are queued and processed incrementally. Newly streamed messages and newly opened chats are handled without repeatedly scanning the complete conversation.

### GPT Work / Codex

The GPT integration never writes to the Microsoft Store installation:

1. The **Rightly GPT** shortcut starts the native progress window, which invokes the installed controller through Windows PowerShell.
2. The controller discovers the newest installed `OpenAI.Codex` package instead of storing a version-specific executable path.
3. It reserves a random local port bound to `127.0.0.1` and activates the official package with Chromium's loopback DevTools endpoint.
4. A short-lived Node.js injector connects only to page-specific local WebSockets.
5. It evaluates the Rightly renderer payload and checks `globalThis.__RT_AI_CODEX_RTL_PATCH__` in the live renderer.
6. Startup succeeds only after the marker returns `true`.
7. After the bounded startup window the injector stops injecting and switches to
   watching. It subscribes to GPT's browser-level target stream, so a window opened
   later - from a completion toast, for example - is corrected as soon as it appears.
   The watcher is event-driven rather than polling, and it exits when GPT closes.

If GPT is already running, the launcher first checks its command line and live marker. A verified process is preserved. An unverified process is restarted once because Chromium debugging flags cannot be added to an existing Electron process.

### Claude Desktop / Code

Rightly downloads a pinned revision of the upstream Claude patch engine, verifies its expected SHA-256 digest, replaces its direction payload with Rightly's current implementation, and runs the verified engine with backup and rollback support.

The verified engine applies it directly to Claude. Rightly does not create a copied Claude application.

The integration removes known legacy automatic patchers and copied-app shortcuts. After installation, Claude can be opened normally until an official update replaces the modified resources.

## What happens after an official update?

An official GPT update installs a new versioned Store directory. It does not overwrite Rightly's controller or managed shortcut, which are stored separately under the current user profile. The controller discovers the new package on its next run, so an update does not make its shortcut point to an obsolete GPT path.

However, a major GPT update can change renderer structure or security behavior. Run **Repair RTL** after an update so the launcher, injector, and payload are refreshed from the latest Rightly revision. The launcher's live marker verification prevents a silent success when the updated renderer is no longer compatible.

Claude updates can replace the resources modified by its in-place integration, so Claude must also be repaired after an official update. Repair checks the registered package and the actual renderer/main-process payload after closing Claude and again after launch. If a pending Store update replaces the package during repair, it retries the current version (up to three attempts) instead of reporting success for the obsolete version. Failed verification is reported as a failure, not a successful repair. These checks run only during user-triggered repair/launch; there is no background updater.

No scheduled task or automatic repair service is installed, and nothing runs while GPT
is closed. Repair is intentionally user-triggered. The only background process is the
injector that watches the GPT session it started, and it exits with GPT.

## Installed files

The GPT launcher, payload, injector, state, and logs are stored under:

```text
%LOCALAPPDATA%\Programs\Rightly\GPT
```

The repair command is stored under:

```text
%LOCALAPPDATA%\Programs\Rightly\Repair
```

Rightly does not store a GPT ASAR backup because the GPT package is not modified.

## Uninstallation

Open PowerShell and run:

```powershell
irm https://raw.githubusercontent.com/NoamHermos/rightly/main/installer/uninstall-online.ps1 | iex
```

Choose GPT, Claude, or both.

- GPT removal deletes the managed launcher, payload, state, logs, and shortcuts. It does not touch the official Store package.
- Claude removal uses the verified rollback mechanism of its patch engine.
- Selecting both also removes the shared repair bundle and **Repair RTL** shortcut.

## Privacy and security

Rightly does not send conversation content to a Rightly server. The GPT debugging
endpoint accepts loopback connections only. The injector keeps that loopback
connection for as long as GPT is open, so windows opened later are corrected too, and
it exits with GPT.

## Native launcher

Rightly builds a small local .NET Framework `Rightly GPT.exe` during installation.
It provides the branded startup window, single-instance behavior, progress stages,
and failure display. The current PowerShell controller remains the source of truth
for every GPT-state decision and live RTL verification. The executable is not code-
signed; Windows configurations that block unsigned locally built applications must
allow it or use a future signed release.

## Verification

The Windows CI runs the desktop checks, repair-package verification, and Chrome installer tests, including update/rollback and preservation of Chrome preferences. Chrome layout tests use real KaTeX and a separate headless browser with no user profile:

```powershell
./tests/verify-static.ps1
./tests/verify-package.ps1
./tests/verify-codex.ps1 -SkipInstalledBuild
./tests/verify-claude.ps1 -SkipInstalledBuild
./tests/chrome-install.test.ps1
npm ci --prefix tests --ignore-scripts
npm run --prefix tests test:chrome
npm run --prefix tests test:reader
```

The browser tests use installed Chrome on Windows. If Chrome is unavailable, install the test browser with `npm exec --prefix tests -- playwright install chromium`, or set `RIGHTLY_TEST_CHROME` to a Chrome/Chromium executable. Test outputs are saved under the ignored `out/chrome-rtl` directory.

Rightly is an independent, unofficial project and is not affiliated with OpenAI or Anthropic. Application updates can affect compatibility, and the project is used at your own risk.

The project is distributed under the [MIT License](LICENSE). Third-party licenses and attribution are listed in [THIRD_PARTY_NOTICES.md](docs/THIRD_PARTY_NOTICES.md), and security information is available in the [security policy](.github/SECURITY.md).
