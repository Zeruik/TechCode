# TechCode

[简体中文](README.md) · [Website](https://zeruik.top/) · [3.x roadmap and verification](docs/construction-3.x.en.md) · [Stable desktop release](https://github.com/Zeruik/TechCode/releases/latest) · [Changelog](CHANGELOG.md) · [Phone link guide](docs/companion-2.9.md#english-quick-start)

TechCode is a desktop AI coding workspace for Windows, macOS and Linux. Edit project files in Monaco, let a lead agent delegate work and check its outputs, and browse reference material inside the app. Connect local Ollama, cloud models or a compatible relay. Tool use and vision depend on the model you choose, and skills do not grant extra permissions over files or browser actions. See the [model and speech guide](docs/models.md) and [browser privacy guide](docs/browser.md#english).

**New to TechCode?** The [first project walkthrough](docs/quick-start.md#english-walkthrough) takes you from an empty folder to an approved file you can open and verify.

| What you want to do | Where to start |
| --- | --- |
| Install TechCode and connect a model | [Choose a package](#install) · [Local models and cloud APIs](docs/models.md) |
| Read one PDF page or resume a Word draft | [Document exercises](docs/quick-start.md#document-exercises) · [Chapter plans](docs/210-word-verification.md#quick-start) |
| Update or connect a phone | [Android updates](docs/companion-2.9.md#android-in-app-updates) · [Scan or pair by name](docs/companion-2.9.md#english-quick-start) · [Troubleshooting](docs/companion-2.9.md#pairing-troubleshooting) |
| Manage projects, permissions and updates | [Chats and projects](#chats-and-projects) · [Permissions and private data](#permissions-and-private-data) · [Updates](#updates) |

## Release history

[3.x](docs/releases/3.x.en.md) · [2.x](docs/releases/2.x.en.md) · [1.x](docs/releases/1.x.en.md) · [All 3.x changes online](https://zeruik.top/releases-3.en.html)

### 3.2.5 · Steer, queue or recall

Recall one queued message without opening a list. Your current draft stays first. In a call, Stop task interrupts the selected turn without hanging up.

![Queue controls in the Windows test build](docs/previews/3.2.5/desktop.png)

On Android, tap **插入本轮** to steer the current task or **排队** to send later. Stop and start a new message in the same conversation. To revise the latest queued message, tap **取回** beside its full short preview.

<img src="docs/previews/3.2.5/phone.png" width="265" alt="Android draft after recall">

Synthetic Android emulator session. The reply comes from a test fixture.

**Updating from an older version?** On desktop, open Help & copyright and check for updates. On Android, check for updates in the app and install over the existing version. You can resume an interrupted download. [See the upgrade tests and screenshots](docs/construction-3.x.en.md)

### 3.2.4 · Review history offline and check file evidence

Quit TechCode completely. Open **TechCode - 离线历史审阅** from the Windows Start menu if you chose Start menu shortcuts, or launch with `--offline-history`. Select a local conversation and expand the work map and receipt. Close the reader and start normally to continue work.

![Synthetic report with one verified file and one unresolved result](docs/releases/3.2.4/offline.png)

- The reader does not connect to local or cloud models, run scheduled tasks or resend messages. Status reflects the saved snapshot.
- Tool replies and file verification have separate counts. Missing or conflicting evidence stays unresolved. A late result remains reviewable after cancellation.
- If a retrieved message would overflow the draft, it stays queued. Send or save any retrieved draft before quitting.

### 3.2.3 · Resume a disconnected plugin task

Open the original chat to check progress on a supported local MCP task. If its ID is missing, check local records before reconnecting. The Windows installer now attempts to restore replaced program files on a handled failure.

DeepSeek Flash requested a synthetic report in 60 batches. The first poll disconnected. After the client restarted, it retrieved the original receipt. All 600 paragraphs matched, with one tool call and one write. The plugin service stayed online.

```mermaid
flowchart LR
  A["Submit once"] --> B["Poll interrupted"] --> C["Reopen and check"] --> D["Recover receipt"]
```

### 3.2.2 · Keep the latest receipt in a long task

Local models trim their tool list as space runs low, preserving fresh text results. If a plugin disconnects mid-action, check its outcome before resuming the queue to avoid duplicate work. Android remains on 3.2.0.

[TechCode 3.2.2](https://github.com/Zeruik/TechCode/releases/tag/v3.2.2)

### 3.2.1 · From slides to a narrated portrait video

Try “Make six slides and a 20-second portrait video about how rain gardens collect water.” Open both files in the conversation. After making a video from a deck, ask to change the title of slide 3. TechCode checks the source and saves a revised deck separately. The previous video stays unchanged.

Windows can locate named controls across displays and return to the first window for another explicit click. Android remains on 3.2.0.

![TechCode 3.2.1 · Qwen 3.5 4B](docs/releases/3.2.1/portrait.png)

[TechCode 3.2.1](https://github.com/Zeruik/TechCode/releases/tag/v3.2.1) · [PPT + MP4](docs/studio-quick-start.md)

### 3.2.0 · Pick up the conversation

“每天早上 8 点，在本对话发当天上海天气” asks for a daily Shanghai forecast at 8 am. Send it from your phone. The local Qwen model on your computer proposes the schedule. Review it once, then get each report in the same conversation.

| ① Check the city and time | ② Pause, edit and run | ③ Read the report and source |
| --- | --- | --- |
| [![Schedule approval on Android](docs/releases/3.2.0/approval.png)](docs/releases/3.2.0/approval.png) | [![Editable schedule](docs/releases/3.2.0/plan.png)](docs/releases/3.2.0/plan.png) | [![Weather report in the original conversation](docs/releases/3.2.0/weather.png)](docs/releases/3.2.0/weather.png) |

Recorded on an Android emulator with Qwen 3.5 4B running on Windows. We moved the test to 17:28 that day to check pause, edit, resume and delivery. Keep TechCode open on a connected computer. [Scheduling guide](docs/scheduled-weather.md)

- **Keep one conversation across phones and models.** Phones sharing the same computer and access scope return to the same thread. Send without an extra prompt, copy a reply, edit a past message or try again. Ask a question, look up a public fact or work on an authorized file in the same composer.
- **Stay up to date.** Allow Android notifications for replies, schedules, approvals and new versions. Lock screen alerts omit message text. Power management and connectivity can delay delivery.
- **Talk while you work.** See the transcript, interrupt spoken answers and choose what goes into memory. Skymouse can find a window across displays and checks the target again before clicking.

[Reproduce the walkthroughs](docs/construction-3.x.en.md) · [Mobile queue](docs/phone-queue.md) · [Voice](docs/voice-call.md)

**3.1.7** · Dictate a draft as you speak, continue your mobile conversation and keep a Windows click on its intended target.

| Try this | What to check |
| --- | --- |
| Ask Skymouse to find an app and click a button. Move the window. | A uniquely identified control can be found again. A replacement or a duplicate stops the action. [OpenMouse source and demo](https://github.com/Zeruik/OpenMouse) |
| Click the mic by the Windows composer. Speak several sentences. | Check the live text and stop to keep the last phrase. Only send after reviewing it. |
| Reopen a paired phone after updating both devices. | Expand earlier chats within this project. You can also grant the trusted phone a stop button for this session. [Guide](docs/handoff-3.1.md#english) |

**3.1.6** · Click Skymouse to find windows across displays on Windows. Dictate a draft or try interrupting read-aloud with headphones.

**3.1.5** · On Windows, name apps and buttons across displays. **3.1.4** · Confirm scheduled forecasts on Android. **3.1.3** · Edit and pause schedules from the phone.

**Keep a change you made by hand.** Edit the title and vertical position on slide two. Ask TechCode to keep both edits and move one picture to the right. [Follow the three actual previews](docs/construction-3.x.en.md#keep-a-manual-edit-while-moving-one-picture).

### Try a cross-device review

[Desktop builds and checksums](https://github.com/Zeruik/TechCode/releases/tag/v3.2.0) · [Android preview](https://github.com/Zeruik/TechCode/releases/tag/mobile-v3.2.0) · [Try it on two devices](docs/handoff-3.1.md#english) · [Interactive demo](https://zeruik.top/en.html#demo) · [Watch the 45-second walkthrough](https://zeruik.top/media/handoff-2b618e62ef.mp4)

Pick one picture on slide 2 from your computer. Compare two positions on your phone, confirm one and open the new copy. Keep the original for comparison. If the computer stops sharing or the source changes, the phone explains why the review ended and removes the old approval controls.

| Try | What to check |
| --- | --- |
| [Review a picture](docs/review-3.0.md) | Compare [the original at X = 40 mm](https://zeruik.top/samples/Atlas.pptx), [A at 45 mm](https://zeruik.top/samples/Atlas-reviewed.pptx) and [B at 35 mm](https://zeruik.top/samples/Atlas-left.pptx). Check the title and the other two slides. |
| [Use automatic lookup](docs/phone-queue.md) | Ask what the assistant can do and then ask for the weather in Shanghai today. Only the second question needs fresh data. |
| [Switch computers](docs/connection-3.0.md) | Check device IDs before stopping a task in Work. Other computers keep running. Check receipts after reconnecting. |
| [Transfer a video](docs/transfer-3.0.md) | Receive on request and export the clip separately. Clearing temporary files preserves your exported copy. The per-video limit is 24 MiB. |

**Switching connections?** Automatic project summaries stay with the model connection that produced them. Project notes you wrote still apply across connections. Check the conversation and any material you choose to hand off separately.

On desktop, review placement rules across slides, recheck linked spreadsheet cells and preview selected conclusions from a conversation branch. See [private networking](docs/private-link.md) and [memory controls](docs/memory-3.0.md).

## 3.0.1 · Automatic lookup in mobile Chat

[Desktop release notes](https://github.com/Zeruik/TechCode/releases/tag/v3.0.1) · [Android preview](https://github.com/Zeruik/TechCode/releases/tag/mobile-v3.0.1) · [Download by platform](https://zeruik.top/en.html#download)

Send three messages in a row from the same phone conversation. Ask what the assistant can do, ask for today's temperature in Shanghai, then ask who the assistant is. Only the weather request needs a live lookup. The answer includes the location, local update time and source.

Ask the assistant not to search for one turn, or disable automatic lookup in More → Settings. Messages still go to the configured model provider when you use a cloud model. [Phone scope and queue rules](docs/phone-queue.md)

In a desktop work chat, identify a PowerPoint file, slide, picture and move distance. Check the preview before saving a new copy. On Android, Wi-Fi-only updates recheck the connection after a brief interruption and respect manual pauses and cancellations.

We tested a Windows upgrade from 3.0.0 and verified pairing and an unsent draft after an Android 15 emulator update. Physical Android devices, including Xiaomi phones, and native UOS and Kylin desktops are untested.

## 3.0.0 · One change across two devices

[Desktop release notes](https://github.com/Zeruik/TechCode/releases/tag/v3.0.0) · [Android preview](https://github.com/Zeruik/TechCode/releases/tag/mobile-v3.0.0) · [Choose a download](https://zeruik.top/#download)

**“Move the landscape on slide 2 five millimetres to the right. Keep the title.”** Select the picture on the desktop. Review the change from 40 to 45 mm on Android. The desktop saves a copy after approval and reopens it for verification. If someone changes the original, review the new version first.

| Choose slide 2 | Review on Android | Reopen the desktop copy |
| --- | --- | --- |
| ![Two pictures with the same name on a slide](docs/desktop-select.webp) | ![Android shows the proposed move for object 257/7](docs/android-diff.webp) | ![The reopened copy has X at 45 mm](docs/desktop-reopen.webp) |

Try it with the [sample deck](https://zeruik.top/samples/Atlas.pptx). Update both apps and open the same authorized project chat. On desktop, open the deck, choose the picture on slide 2 in Intent Lock and request a phone review. Check the change on your phone before approving a separate copy. Compare your result with the [reviewed copy](https://zeruik.top/samples/Atlas-reviewed.pptx) and [change list](https://zeruik.top/samples/comparison.json).

The screenshots use synthetic data. We verified an in-place upgrade from 2.11.2 on Windows and checked pairing retention on an Android 15 emulator. Physical Android devices, including Xiaomi phones, are untested. The experimental UOS and Kylin packages still need testing on their native desktops.

[Send a video from Android or share one from your computer](docs/transfer-3.0.md#english). To keep a turn in your chat history while excluding it from automatic summaries, [skip memory before you send](docs/memory-3.0.md).

[Try object review](docs/review-3.0.md#english-walkthrough) · [Read the task map](docs/task-map-3.0.md) · [Pair a device](docs/connection-3.0.md) · [Check a slide against Excel](docs/linked-cells-3.0.md) · [Manage memory](docs/memory-3.0.md) · [Quick apps for Windows](docs/quick-apps-3.0.md#first-run-on-windows)

<a id="2101--pick-up-a-task-on-your-phone"></a>
## 2.11.2 · Phone handoff and scheduled forecasts

Stop a run and send another message in the same conversation. Previous queued messages stay paused. Retrieve a message into your draft, promote it into the current run, or explicitly resume the queue.

With a local model, try “每天早上 8 点，在本对话发当天上海天气”. Confirm the plan on your paired phone or computer to schedule a daily Shanghai forecast for 08:00 computer time. Runs are skipped while the computer is asleep, TechCode is closed or the conversation is busy.

## Send large PDFs from Android

[Stable desktop release](https://github.com/Zeruik/TechCode/releases/latest) · [Android downloads](https://zeruik.top/#download) · [Pairing and permissions](docs/companion-2.9.md#english-quick-start) · [Desktop license scope](LICENSE.scope.md)

Update **both apps to 2.11.1 or later** to send large files. Android 2.10.2 or later can check for updates in the app. Returning to the app checks the current connection first. More now expands in place. The dedicated 手机端 conversation keeps its history and optional local notes on the computer.

> **First install or upgrading from [Android 2.10.1](https://github.com/Zeruik/TechCode/releases/tag/mobile-v2.10.1)?** On your phone, [download the Android APK from the website](https://zeruik.top/#download). Check its SHA-256 against the release page and follow the Android prompts. Install over the existing app without uninstalling it. The 2.10.1 APK lacks the camera permission declaration. Update both apps before pairing.

**Future Android updates**　On a paired phone, open **更多** (More) and scroll to **更新与帮助** (Updates and help). Tap **检查更新** (Check for updates) beside the version. The same button appears at the top of the app settings. In-app updates are available from 2.10.2. Download directly in the app over unmetered Wi-Fi by default. Pause, resume, cancel or retry there. Once verification passes, tap **安装更新** (Install update) and confirm in Android. You can do this without visiting GitHub. [Update and permission guide](docs/companion-2.9.md#android-in-app-updates)

1. Click the phone icon in the desktop sidebar and keep **Automatic**. Review the scope before pairing. It includes existing projects, independent chats and archives by default. You can narrow it to one project. New projects stay out of scope. Access starts read-only. Select a model connection to allow tasks.
2. Choose this connection only, three days or seven days and generate an invitation. Within two minutes, tap **扫码连接电脑** on the phone, allow camera access when prompted and scan the code. Alternatively, tap **用配对名连接**, enter the pairing name and request a connection. **Show pairing code** appears on your computer once it receives the request. Verify that you sent it, then enter the eight-digit code on the phone. With either method, compare the six digits on both screens before confirming on the computer. The phone still has no access. Enter the new **four digits** shown on the computer within five minutes. Five incorrect entries cancel the request. No website login is required. There is no public iPhone download yet.
3. Pair to open **手机端**, the shared phone conversation. Send again while a reply is in progress to queue the next message. Chat decides whether a question needs a public lookup. Include “don’t search” to skip it for one message. Follow the desktop’s current model, or check which recent text will be shared when you change providers. Attach one photo, text file, DOC, DOCX, XLS, XLSX, PPTX or PDF. PDFs can be up to 64 MiB with up to 50 selected pages, Office files up to 16 MiB and photos or plain text up to 1 MiB. Only eligible project text changes can be approved remotely. Credentials stay on the computer. Cloud providers receive necessary context and may charge for use.

**Unsent text can appear on the other device.** When you grant permission to send tasks, shared text drafts sync both ways by default. Open **Drafts** in the desktop sidebar to find them. Attachments transfer only on send. Keep credentials and personal details out of drafts.

**Reconnecting requires a running, unlocked computer.** After a brief time in the background, the phone checks an uncertain link with the same computer first. System restrictions can still drop the connection. Check the receipt and avoid resubmitting any task with an unknown outcome. With a three- or seven-day grant, reopen the app to try reconnecting before expiry. Locking or sleeping pauses the link and interrupts phone tasks. An eligible in-app desktop update can restore the connection if the expected version starts within 15 minutes. Pair again after manually disconnecting, quitting the desktop app, revoking access or reaching expiry.

## Choose PDF pages and resume Word chapters

- **PDF**　Select pages on each attachment, such as `2,4-6`, or choose the entire document. Review the extracted text on the desktop and apply the selection. Prompt text can suggest a range. It cannot grant access. The scope covers this attachment. Other copies and tools retain their own permissions. [Instructions and tests](docs/210-pdf-and-phone-verification.md#english-quick-guide)
- **Word**　In a write-enabled desktop chat, type `/word` and select the chapter template. Use a local Ollama model with structured generation support for Chinese prose. To reuse verified batches, submit the identical list in the original project and conversation with the same model. For existing chapters, use `/合并Word`. Review the final merge separately and save to a new file. [Examples and limits](docs/210-word-verification.md#quick-start)

## Quick start

The browser supports sign-in pop-ups and can open the original site in your default browser for Google sign-in. Click the star or press Ctrl + D to bookmark a page. Use Ctrl + H to search and manage history. See [sign-in and privacy](docs/browser.md#english).

In Help → Quick fixes → Code repair, ask a downloaded Ollama model to fix chat search, IDE file or command search, CSV delimiters or code block language detection. Review the diff and tests before approving a change. Roll back any patch in one click. Upgrading disables local patches. See [instructions and limits](docs/repairs.md#english).

Click image thumbnails to enlarge them in your chat history. An installed vision-capable local model can read attached pixels. The editor releases idle language services, and the exit dialog lists affected work before closing. Use the chat recycle bin to recover private notes or attachments. Open Help to preview or undo a local display fix. See [Account setup](docs/accounts.md) to connect GitHub or Google for limited read-only tools.

## Install

Choose a package from [GitHub Releases](https://github.com/Zeruik/TechCode/releases/latest) and check its hash against `SHA256SUMS.txt` from the same release.

| Platform | Filename suffix | Installation |
| --- | --- | --- |
| Windows x64 | `x64-Setup.exe` | The Simplified Chinese setup wizard lets you review the agreement, pick a location and choose desktop and Start menu shortcuts. |
| macOS, Apple silicon | `macOS-arm64.dmg` | Open the disk image and double-click TechCode.pkg to install in Applications. |
| macOS, Intel | `macOS-x64.dmg` | Follow the same steps using the Intel build. |
| UOS Desktop V20 x64 | `UOS-desktop-x64.deb` | Install or upgrade with the system package manager. |
| Kylin Desktop V10 SP1 x64 | `Kylin-desktop-x64.deb` | Install or upgrade with the system package manager. |
| Linux x64, Debian or Ubuntu | `linux-x64.deb` | Install the local DEB with your system package manager. |

Use `Get-FileHash` on Windows, `shasum -a 256` on macOS or `sha256sum` on Linux. Each package also has a detached Ed25519 signature for the in-app updater. Windows releases lack an Authenticode signature. macOS builds are ad-hoc signed and have neither a Developer ID signature nor Apple notarization. Your OS may warn that the publisher is unverified. Stop if the filename, hash or signature does not match.

## First steps

1. Open **设置 → 常规 → 界面语言** and choose English. The app includes Simplified Chinese, English, Japanese, Korean, German, French, Spanish, Brazilian Portuguese, Russian and Italian. The UI switches offline. Restart to change menus in an already loaded Monaco editor. Chats, files and drafts keep their original text. Third-party interfaces and some diagnostics may remain in their original language.
2. Connect a model. For a cloud account, enter your own key. Choose session-only use or encrypted storage under your OS account. Linux requires a working system keyring to save keys. TechCode refreshes the account catalog weekly by default. You can refresh it manually. Model IDs and features depend on the account and provider. Refreshing the catalog keeps your selection.
3. For local inference, start Ollama or a server compatible with OpenAI Chat Completions. Presets include LM Studio, llama.cpp and vLLM. Detect or enter a loopback endpoint, select a model and set its context limit. Choose chat-only mode on compatible servers without tools. Verify that your server does not forward requests to the cloud.
4. Open a folder or start an independent chat. Choose a model, reasoning effort and permission mode. Describe the desired outcome and how to verify it. **F1** opens a searchable guide with shortcuts and links to settings.

Closing the window keeps tasks running by default when the system tray is available. Click the tray icon to reopen or right-click to quit. The optional cat companion shows status and elapsed time. Cycle through tasks, click the bubble to reply, and either steer the active turn or queue a follow-up. Task titles and reply previews are hidden by default. Click the shadow to unfold the toolbar. Try Shift-clicking the cat.

![Task bubble and companion toolbar](docs/pet-work.png)

## Chats and projects

- Type `/` to open the command menu. Use `/goal` to set a goal, `/team` to request delegation and `/capture` to bring clipboard text into your draft. After a task, press Tab to fill in a suggested next step. Review it before sending.
- In chat mode, use **Ctrl + N** for an independent chat or the pencil beside a project for a chat inside it. Right-click a chat to join, move to or leave a project. Existing files stay where they are. Pause linked schedules and edit them after a move. Confirming deletion moves the chat, private memory and attachments to the local TechCode recycle bin. You can restore them anytime or confirm a separate move to the system trash. Only new, verified, untouched empty standalone workspaces with no other references are removed. Undo recreates the empty directory. Legacy folders, projects, shared memory and user files stay in place.
- Pin a project with its chats, or pin an independent chat. Collapse groups or hide navigation labels. Recent activity determines the default order. Drag within a group or press **Alt + ↑ / ↓** to persist a manual order. Mark chats unread, archive and restore them, or branch from a finished reply.
- Automatic titles use the first message after the first successful turn. A manually named chat or project keeps its name. Naming may use an extra model request and can be disabled. Changing the displayed name preserves the folder path.
- Chats keep their own history, model and agent settings. Switching providers, local servers or relay addresses starts a separate chat. A relay sees your requests and the key you send it. Choose a trusted service and a dedicated key.
- Use **＋** to add a file, reference a project file or quote another chat. Click an attachment to preview it before sending. Images require a vision model. Extracted Office text may be incomplete. Quotes include only the selected questions and replies.
- The optional nickname and background in your profile go to the selected model in every chat from the next turn. Use chat or project memory for more limited sharing. You can name the desktop companion and choose its avatar separately.
- Project settings can link up to eight extra folders. Commands start in the primary folder. Each lead-agent file write in a linked folder requires approval. Sub-agents have read-only file access there. Review shell commands separately.
- Click the model name in the composer to switch models. Open the effort control and drag the slider, use the arrow keys or reset to the model's default. Available levels depend on the model. Higher levels may use more tokens.

### Chats in the editor

The Agent panel on the right shows the current folder and chat title. When you open another folder, previous chats and files stay where they are. Use the history icon to reopen a chat in the current folder or **＋** to start one there. In code mode, Ctrl + N creates a file.

**Path on** is enabled by default. For example, if you open `src/app.js` and ask “Why does this file throw an error?”, the model receives the file's relative path and save status. It can then read the file on disk within its permissions. **Unsaved edits are never included automatically.** Save first if you want those edits reviewed. Turning the switch off leaves the working directory visible to the model and file permissions unchanged.

### New in 1.9

- **Appearance**　The red Xiaohong mascot is the default. Existing custom names and avatars are preserved, and the original orange cat remains available. Choose from built-in illustrations and gradient backgrounds or a local image. Adjust wallpaper, card and sidebar opacity independently. Drag a dialog title to move it or double-click to center it.
- **Tools and permissions**　Enable trusted skills on demand across chats. The lead model can see the full text of skills it loads. Commands and plugins still require their own permissions. Set default permissions for new chats and respond to approval requests from the companion.
- **Editor and browser**　Open recent VS Code folders and inspect runtimes, commands and terminals before running a project. Translate public web pages with local Ollama and switch back without losing page state.
- **Updates**　Daily checks use signed release metadata. Opt into automatic downloads and, on Windows, in-place installation and relaunch after five idle minutes. Active tasks, unsaved work and open terminals block automatic installation.

### Appearance and wallpapers

Choose light, dark or system appearance and red or gold accents. Agents can use your palette for visual work when the project or prompt specifies no colors.

**Settings → Workspace wallpaper** offers 16 offline illustrations with optional daily rotation. Wallpaper is off by default. Import a JPEG, PNG or WebP up to 20 MB. TechCode strips metadata and saves a private copy. Replacing or removing it leaves your original intact. A single image spans the window. Use the four sliders to adjust the image, cards and each sidebar. The editor keeps its theme. To move a dialog by keyboard, focus its title, then use the arrow keys or press Home to center it.

![Chat wallpaper gallery and opacity preview](docs/wallpapers.png)

## Goals, collaboration and schedules

![Agent collaboration settings](docs/team.png)

Use `/plan` for a read-only planning turn. The follow-up action prepares a draft for you to send. In goal mode, set acceptance criteria and choose 0–10 automatic continuations or continuous work. Continuous work pauses on uncertainty, blockers, repeated actions, stalls or review. It can keep using paid API credit. Resume manually after quitting. Changed files need a fresh review. The lead records progress, blockers and evidence. It pauses when interrupted or when the limit is reached. **You decide whether to accept the result.** Tool calls are counted separately, and repeated requests may incur charges.

- Choose a name and avatar for the lead. Each turn can have up to 10 distinct sub-agents with unique avatars. The lead can delegate repeatedly and cannot assign the same file to two writers in one batch.
- When an eligible model is available, the lead can delegate on the same platform by default. To use a different platform for workers, select and save it in Agent settings. It will receive the task, project path and relevant data and may charge separately. The lead cannot change your selection.
- Workers cannot use disabled, minimum or low reasoning. Local workers use the selected local model and keep thinking enabled when only an on/off control is available.
- The right panel lists active and past assignments, tools, results and elapsed time. Stop an individual worker or return to the lead chat for approvals. The queue defaults to 50 shared slots, adjustable from 1 to 100. Independent jobs with overlapping writable folders wait their turn. Throughput depends on provider limits and local hardware.
- A schedule can start a chat or continue a compatible one with a chosen project, model, effort and permissions. It can run once, hourly, daily, on weekdays or weekly. The lead can propose schedules for your approval. Triggers use local time and skip missed, busy or overlapping runs. The app must remain running. You can run a missed task manually.

## Memory, usage and reusable skills

Click the context percentage to check the model window, estimated next input, actual reported usage and compaction threshold. Manage private chat notes separately from shared project notes. Compaction locally excerpts older messages and shortens past tool results as needed. Inspect the excerpt, compare estimates or restore the full history. Original records and billed usage are retained.

Daily usage separates lead and worker input, output and cache counts by date and provider. Voice and requests without reported token counts are excluded.

1. Check a finished task and mark the reply as accepted.
2. Write a skill or improve an existing personal skill. Optional AI drafting shows the sanitized request before you confirm. It uses that turn's provider and model without tools, other chats or tool results. Automatic filtering can miss personal data. Check the preview or write the skill by hand.
3. Edit the draft, review the diff and save it. The skill workshop tracks uses, acceptances and up to 128 revisions. Restore an earlier revision as a new one. External edits block a conflicting save.

Suggestions use local keywords and usage history. You must explicitly attach a recommended skill. This workflow changes your saved instructions only. It does not train models, rewrite the app or run code.

## Editor and tools

![Editor and project chat](docs/code.png)

| Feature | Behavior |
| --- | --- |
| Monaco workspace | Edit in tabs, search, compare changes and keep unsaved buffers when switching modes. External file changes block blind overwrites. F5 and Ctrl + Shift + B preview commands before running in the integrated terminal. Install the necessary toolchains separately. |
| File timeline | Keeps snapshots of editor saves and agent file writes, up to 500 records or 96 MB per project. External editors, commands and plugins may bypass the timeline. |
| Extensions | Reuse local VS Code font, indent and wrap preferences. Microsoft Marketplace extensions install and run in VS Code. TechCode can import supported Open VSX color themes as data without executing extension code. |
| Offline preview | View DOCX, legacy DOC text, XLSX, CSV, TSV, PPTX text, PDF, Markdown and common images. Zoom, switch tabs and extract selections. Layout is simplified. Limits are 28 MB and 500 rows by 100 columns for tables. Macros, formulas and external resources do not run. |
| Browser | Open up to 16 tabs in the right panel. Switch search engines, expand the panel or fit the page to its width. Open HTTPS sites and local HTTP development servers. Tabs remain open when hidden. |
| Plugins and skills | Scan standard or user-selected folders without starting plugins. Attach supported local MCP tools or SKILL.md instructions. Optional model review sends the skill text or a summary of the plugin launch configuration. It cannot inspect binaries or dependencies and never grants permission to execute. Automatic review is off by default. |
| Voice | Choose a platform and reuse its key. Start and stop recording to transcribe into the draft. Cancelling recording discards it. Speech playback starts on click. A local Chinese voice is an option when installed. |

## Permissions and private data

### Browser and app windows

- **Temporary tabs** clear session data at exit. Each lead-agent action needs confirmation by default. In full access, **Allow this site for this turn** permits reading, clicking, filling and submitting on the current tab's HTTPS origin, even with the panel hidden. Switching tabs, leaving the origin or finishing the turn revokes access. You can also revoke it manually. Page scripts can still send requests to other sites.
- **Personal tabs** keep site data locally and block the AI browser tool. Open one in browser settings. You can save one encrypted login per HTTPS origin. Click to fill it only on the matching host and port in a supported form. Complete login and verification yourself. Clearing the personal session and deleting passwords are separate actions.
- **Windows app control** works with standard privileges. Select **＋ → Connect app window** and check which windows you are sharing. Version 3.0 starts in **Guide only**, which reads control labels without taking screenshots or sending input. With **Allow control**, a vision model can request screenshots. Hide private details first. Stop from the status strip or with **Ctrl + Alt + F8**. Esc is available when shown. Third-party plugins have separate access rules. [Windows controls](docs/windows-controls.md#english-quick-start)

### Task permissions

Fresh installations automatically approve ordinary text writes in the current workspace. Existing installations keep their prior choice. You can change approval settings for each chat. For planning questions, you can wait for a reply, adopt the recommendation after three minutes or skip questions. A timeout cannot approve a pending tool request.

Choose **Write my own answer** to pause the timer and enter up to 2,000 characters. Click **Send answer** or press Ctrl / ⌘ + Enter. **Back to choices** keeps the draft and resumes the timer where it left off. Leave out API keys and other credentials. Answering a question grants no tool permissions.

**Approve for me** uses local rules with no extra model requests. In an interactive turn, the lead can automatically create or make small edits to plain `.md` or `.txt` notes in the primary folder up to eight times. Review the changes in the tool history. Denying an action stops automatic note approvals for the rest of the turn. The rules exclude code, commands, linked folders, workers and schedules. This mode keeps its own exact grants and ignores those from other modes.

You can remember an exact command or identical file change for this chat, primary folder, platform and model. Review and revoke grants in project permissions. The same command can have different effects as files or the environment change.

Project write access covers ordinary files. Full access permits the lead to write primary-folder files, run commands and search DuckDuckGo or GitHub with public keywords for this chat. Workers and schedules do not inherit full access. Plugins, skill creation, memory, scheduling and linked-folder writes require separate approval.

To import a skill or MCP configuration from GitHub, specify the full commit hash. Approve fetching the file for model review, then check the contents and digest before approving the save. Importing does not launch plugins.

**Commands and plugins are unsandboxed.** They run with your OS account privileges and can affect files outside the workspace. Stopping a task does not undo changes. On Windows the agent's command tool requires Git Bash.

Cloud requests include active context, relevant memories and tool outputs. Cloud voice can send audio or text even when the chat model runs locally. Workers, schedules, titles, reviews, AI drafts and voice can incur charges. Never include keys, chat records or workspaces in a public issue or release.

Windows stores work data in the chosen installation directory, suggesting `E:\TechCode` or the user's Programs directory if drive E is unavailable. Choose a writable directory only your account can modify. macOS defaults to `~/Library/Application Support/TechCode` and Linux to `${XDG_CONFIG_HOME:-~/.config}/TechCode`. Check the actual location in general settings.

| Folder | Contents |
| --- | --- |
| `Project` | Default location for new projects and independent chats. Each independent chat gets its own dated folder without joining a project. |
| `Chats` | Existing independent chat workspaces from earlier versions |
| `Skills` | Personal skills, each with a SKILL.md |
| `Data` | Preferences, encrypted credentials, chats, tool logs, schedules, snapshots and usage |

Chats, attachment copies, memory and file snapshots remain readable locally. Leave private records, keys and `Data` out of bug reports.

Pairing works independently of optional account sign-in. Phone messages are end-to-end encrypted. The relay can still process pairing names, IP addresses, connection times and traffic volumes. The desktop encrypts synchronized drafts when secure system storage is available. Otherwise it keeps them in memory. Disconnecting does not erase synchronized content. Saving optional account details requires separate consent. [Phone and account privacy](docs/companion-2.9.md#data-and-privacy)

Windows attempts migration from earlier data locations. Setup can find a previous installation with retained data. **Uninstall keeps your records by default**, including on silent uninstall. Interactive uninstall offers to delete the listed personal records permanently. Back them up first. Projects, chat workspaces, skills and legacy profiles remain intact. If the publisher signing key is present, the entire `Data` folder is retained.

## Updates

By default, the app checks signed release metadata on the first launch of the day and notifies you of newer stable releases. Manual checks and the automatic check switch are in Help. TechCode checks version, platform, architecture, Ed25519 signature and SHA-256. It downloads to `Data/updates` and rechecks the package before use.

- **Windows** installs in place and relaunches after confirmation or when idle installation is enabled. Save files, close terminals and finish tasks first. No uninstall is required.
- **macOS and Linux** install from About after download and verification. macOS opens the system Installer and Linux uses PackageKit and system authorization. UOS and Kylin select their own DEBs. After a successful install TechCode reopens, or waits for you to save work started during installation.
- **Coming from 2.2.1**　Use Download, then Show package once. Open TechCode.pkg inside the downloaded DMG or double-click the downloaded DEB. Subsequent releases can be installed from the app.

## Development

Use Node.js 24. Run `npm ci`, `npm test` and `npm run package` from the project root. Windows setup requires Inno Setup 7 with the Simplified Chinese language file. Run `ISCC.exe tools\desktop.iss` after packaging. For macOS and Linux, see the native [build and smoke test workflow](.github/workflows/desktop.yml). Use Apple command line tools or a Linux node-pty build toolchain and dpkg-deb.

The Windows tests `node tests/sidebar-desktop.mjs --bundle` and `node tests/language-desktop.mjs --bundle` use temporary profiles and simulated services. [The Chinese README](README.md) lists additional tests, including optional local model integration tests. UI translations belong in `src/strings.json` in the language order defined by `src/i18n.mjs`. Keep all user content and identifiers intact. The official release signing key is kept outside this repository and CI.

## Credits and rights

Copyright © 2026 [TechABJ (@Zeruik)](https://github.com/Zeruik). From v2.9.1 the original desktop core is available under [MPL-2.0](LICENSE). See the [scope and exclusions](LICENSE.scope.md) for branding, the native mobile app and hosted services.

TechCode uses [Monaco Editor](https://github.com/microsoft/monaco-editor) (MIT), [Codicons](https://github.com/microsoft/vscode-codicons) (icons under CC BY 4.0), xterm.js and node-pty. Interface references include [VS Code](https://code.visualstudio.com/docs/getstarted/userinterface), [Codex](https://developers.openai.com/codex/app/automations) and [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). Third-party models, extensions, services and trademarks belong to their respective owners. See the bundled NOTICE.txt, LICENSE and LICENSES.chromium.html.
