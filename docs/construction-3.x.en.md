# TechCode 3.x development and test plan

[简体中文](construction-3.x.md) · [Version history](releases/3.x.en.md) · [Downloads](https://github.com/Zeruik/TechCode/releases/latest)

Use the tasks below to check an installation. We track code checks, emulators, desktop applications and physical devices separately. For any handoff, the executing computer should be able to answer three questions.

- What is allowed, who authorized it, and when does that authorization expire?
- What has finished, and where can I inspect the result?
- What still needs verification after a stop, disconnection or handoff?

## 3.2.5 · Steer, queue or recall

Recall one queued message without opening a list. Your current draft stays first. In a call, Stop task interrupts the selected turn without hanging up.

On Android, tap **插入本轮** to steer the current task or **排队** to send later. Stop and start a new message in the same conversation. To revise the latest queued message, tap **取回** beside its full short preview. Synthetic Android emulator session. The reply comes from a test fixture.

After a disconnection, check the original task first. Switching projects or models does not turn an expired receipt into proof of completion. If the app cannot read your saved settings, it stops the update before launching the installer.

The same Windows Electron fixture at 1170×700 and 860×700 exercised recall, editing with Ctrl/Cmd+Enter, Escape and reopening. Single-message recall took two clicks before and one after. The VoiceRoom component took two clicks before and one after on each simulated OS setting. The mocked host recorded one request with the visible turn ID. No microphone or real task was used.

The scheduler matrix covers 1,536 combinations of three actions and nine flags. A changed turn or message cannot consume a newer item, and promotion cannot resolve a pending approval. The oracle is a bounded test inspired by [Rattle](https://github.com/anthropics/rattle), not a formal proof. No dependency was added.

<img src="previews/3.2.5/phone.png" width="290" alt="Android draft after recall">

### What happens when you upgrade?

On an Android 15 emulator, version 3.2.0 downloaded the [public 3.2.5 APK](https://github.com/Zeruik/TechCode/releases/tag/mobile-v3.2.5) in the app. With no Wi-Fi connection, the download waited. We allowed simulated mobile data for this download only.

| After a forced stop | After resuming | After installation |
| --- | --- | --- |
| <img src="previews/3.2.5/update-paused.png" width="210" alt="Download paused at 12.1 MiB, 22 percent"> | <img src="previews/3.2.5/update-resumed.png" width="210" alt="Download at 34.0 MiB, 62 percent"> | <img src="previews/3.2.5/update-complete.png" width="210" alt="Up to date with version 3.2.5"> |
| Paused at 22% on reopening | Reached 62% after resuming | Reported 3.2.5 as current |

Cancelling the Android installer kept 3.2.0 and its original APK hash. After accepting the update, the installed APK matched the public SHA-256. A separate pairing test with Windows and the emulator preserved the conversation, draft and two queued messages across the upgrade. The phone could send again after stopping a task. Revoking the device on desktop still blocked access after a phone app restart.

Windows 3.2.4 found and verified [3.2.5](https://github.com/Zeruik/TechCode/releases/tag/v3.2.5) in Help & copyright. After choosing Later and restarting, the download was ready to use. In a separate directory, the installer rollback logic restored all 37 previous program files after a forced failure following replacement. Eight synthetic data files stayed unchanged. The next upgrade opened the original active and archived chats. A separate miniature installer failed to launch and is excluded from the passes.

Both tags identify [the same release commit](https://github.com/Zeruik/TechCode/commit/1694feb9b3e8ffb7627bca1d20e7442be8900ca9). All 17 public downloads matched their expected SHA-256 values. [Native build and document checks](https://github.com/Zeruik/TechCode/actions/runs/53168280044) covered both macOS architectures and Ubuntu. UOS and Kylin checks used compatibility simulations. Physical phones, system-wide Windows upgrades, full graphical upgrades on each desktop platform and screen readers remain untested.

## 3.2.4 · Offline review checks

1. Open synthetic history in the reader. Switch from a chat with two calls to an archived chat and check that the work map follows the selection.
2. Expand the receipt. Expect one verified file and one unresolved result. Invalid records must not claim verification. Model names come from history.
3. Reopen and compare messages, operation IDs and transcript bytes. The reader must refuse refresh, resubmission, approval and writes.
4. Close the reader and launch normally to check progress. Attachment previews, branch expansion and live checks are outside the reader.

## 3.2 · One ongoing conversation

### Start on a phone

Pair your phone and open the app to send a message. Authorized phones sharing the same scope on one computer continue in a single mobile conversation by default. Earlier separate records remain available. You can switch models in place. Check the selected model before sending. Its keys stay on the computer.

| Try this | On the phone | Expected result |
|---|---|---|
| Say hello | What can you do? | A direct explanation of capabilities, without an unrelated web search |
| Ask for current information | Will it rain in Shanghai today? | A dated forecast with its source, or an explicit failure |
| Use a file | List the text files in this shared project | Only files within the existing scope |
| Return to a message | Copy, edit or retry from the message | Current draft preserved when editing and no reused tool approvals |
| Switch phones or models | Use another authorized phone or configured model | Same conversation with permissions checked for the current device |
| Stop and continue | While A is running, queue B and C. Stop A and send D. | D starts in the same conversation. B and C stay paused. |
| Recover a queued message | Type a sentence, open the paused queue and take back its second message. | The draft includes both texts. The other message stays in the queue. |

Use the insert action to add a new instruction to the task in progress. To add a message you already queued, choose it in the queue. If the task stops before picking it up, look for it at the front of the paused queue. Taking a message back places it in your draft so you can edit it before sending.

TechCode chooses tools within the approved scope. All phones with access can see that conversation. Only share it with your own devices. Keep other projects separate or revoke access. Model usage charges from a selected provider may apply.

### Watch a clip without sharing the original with a model

Attach a video in the mobile conversation on the computer. Open its name in the side pane, check the frame, then choose **发给当前手机** (Share with this phone). Your phone first shows the filename and size. Tap **看缩略图** for a still before you spend data on the video.

| Goal | What to tap | Check |
|---|---|---|
| Watch on your phone | 接收并播放 → 全屏 | Scrub the timeline and use Back to leave full screen. |
| Keep a copy | 保存到文件 → choose a folder | Wait for confirmation that the file was saved and verified. Check the file in that folder. |
| Free temporary space | 收起视频 → 清除视频缓存 | The copy you exported stays in its folder. |
| Revoke access | 停止共享 in the desktop preview | The phone cannot fetch the video again. Copies already exported stay with their owner. |
| Send a file back | ＋ → 文件 → choose a clip → 发送 | Open the attachment on the computer in the same conversation. Check its duration and picture. |

Send one file at a time. The limits are 24 MB for video, 64 MB for PDFs, 16 MB for Office documents, and 1 MB for text or photos. For a larger video, export a shorter clip locally. Playback depends on the device's codecs. Watching the video does not send it to a model. To ask about a frame, choose **将当前画面加入草稿** on the computer and review the draft before sending.

**Did the original arrive?** The test clip has a timecode in the upper left. At 18 seconds it matches the player. We saved the clip on an Android 15 emulator, cleared the cache and sent the saved file back to the computer. The source, export and returned file had the same size and SHA-256 digest.

If the computer revokes sharing while you choose a destination, Android may still show the system save dialog. On the Android 15 emulator, tapping Save at that point left an empty file (0 bytes). Copies exported before revocation remain on your device.

<img src="releases/3.2.0/video-seek.png" width="224" alt="Android playback at 18 seconds of a 30-second test clip">

### Get a scheduled reply

1. Ask for the Shanghai weather in this chat every morning at 8. Check the time zone, destination, model and permissions on the proposal. There is no schedule until you confirm.
2. Tap the clock at the top right. Pause, reschedule, resume or run it once while the computer is free. Editing a paused schedule leaves it paused.
3. Keep the computer awake with TechCode running and online. A weather schedule uses its approved weather source. Open the notification to return to the chat. Current conditions and the daily forecast appear separately. A sleeping host or busy conversation skips that occurrence.

### Continue on the desktop

- On Windows, click **Skymouse** at the bottom left and name an application and control. Try two different windows on different displays. If two controls match, narrow the target. Esc cancels further input. If an action needs checking, look at the target window. A missing response will not trigger another click.
- Dictation fills the composer. Start a **voice call** to take turns automatically and interrupt spoken replies. Stopping playback, muting the mic, ending the call and stopping desktop control are separate actions.
- Use **Intent Lock** to pick a picture on one slide. Compare positions, save only the selected change to a copy and check the title and other slides. If the file changed or the target is ambiguous, identify it again before applying a change.

### Keep a manual edit while moving one picture

On slide 2, move picture 7 from 40 to 45 mm on the X axis. Pause with “I'll take over” and change its vertical position and the title in the original. Save, close the editor, then refresh the comparison. Check the position and destination in the preview. The copy stays beside the original and gets a short task ID in its filename. You can rename it in the folder after verification.

| Keep Y at 117 mm | Preview X at 45 mm | Reopen the saved copy |
| --- | --- | --- |
| ![Two coordinates compared](releases/3.2.0/position.png) | ![Slide 2 with only the left picture selected](releases/3.2.0/preview.png) | ![Readback and the copy's checksum](releases/3.2.0/saved.png) |

The Windows desktop test used a synthetic deck. The copy kept the new title and Y position. The only difference from the current source was one X coordinate. All 17 other package parts matched. An edit to the same axis, a new object ID or a replaced image requires a fresh selection. This checks file structure. Check visual layout in your office application.

### Same number, different slides

Three slides display 73. In Intent Lock, link slide 1 to B1 and slide 2 to C1. Leave slide 3 unlinked. Change the font used by C1 and check the sources. Only slide 2 has a formatting change. If C1 becomes a formula, TechCode asks you to check the calculation before replacing any text.

| Font change | Formula change | Preview on slide 2 |
| --- | --- | --- |
| ![Only C1 changed format](releases/3.2.0/cell-style.png) | ![Slide 2 needs a calculation check](releases/3.2.0/cell-formula.png) | ![Change 73 to 91 on slide 2](releases/3.2.0/cell-fresh.png) |

In this Windows test we set both cells to 91 and approved only slide 2. The saved copy read **73, 91, 73** in presentation order. The other 16 package parts matched. If someone saves the spreadsheet again during review, check the source and create a fresh preview.

## What your phone can notify you about

Android waits until you close the release notes before asking for notification permission. An existing grant lets the paired phone reconnect in the background. If you decline, you can still read and send messages in the app. Go to **More → Notifications** to control replies, scheduled tasks, decisions, progress, updates and the background connection individually. The alert includes a short status. When you open it, the app checks the connection, computer and conversation again before showing any content.

| Situation | What to expect | What you can do |
|---|---|---|
| Paired Android app in the background | Replies in authorized conversations, scheduled results, decisions and progress | Tap to return or stop the connection from the notification |
| Network changes | Reconnection and event recovery within the active lease | If access expired or was revoked, pair again |
| An update becomes available | During a system-scheduled check, you may see an update notice | Check the version in the app, download on your preferred network and approve the system installer |
| Battery restrictions, offline or force-stopped | Alerts can arrive late. A force-stop requires reopening the app | Check the app's notification and battery settings |
| Android Live Updates | The progress chip appeared in the Android 16.1 emulator | Check the notification shade if your phone does not show a chip |
| Xiaomi displays | Device eligibility and rear screen presentation are unverified | Use the Android notification shade |
| Dynamic Island | Local Live Activity code is present. Signing and testing on an iPhone are pending | No public iOS build is available |

### Get a morning forecast without alerts for every reply

Go to **More → Notifications**. Allow notifications if the system asks. Keep background relay and scheduled results on, then turn off conversation replies and errors. A failed scheduled run still uses the scheduled results channel. You can stop background relay from the notification shade.

- Keep TechCode running on an online, awake computer. To change the schedule, open the clock in the original conversation.
- The system chooses whether to promote a running task to the status bar. If you see no chip, check the notification shade or the task in TechCode.
- To hear about new releases, enable both version alerts and automatic checks. Android chooses the check window. Your download settings still apply, and installation requires system confirmation.
- A disconnected phone cannot confirm new results. When you return, TechCode checks the device, authorization and latest state. Pair again if the lease has expired or been revoked. Reopen the app manually after a force stop.

See the platform notes on [Android Live Updates](https://developer.android.com/develop/ui/views/notifications/live-update), [Xiaomi service eligibility](https://dev.mi.com/xiaomihyperos/documentation/detail?pId=2132) and [rear displays](https://dev.mi.com/xiaomihyperos/documentation/detail?pId=2144). TechCode 3.2.0 for Android uses system notifications. Vendor-specific services and [Apple Live Activities](https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities) require separate verification.

| After updating | Choose your alerts | Task in progress |
|:---:|:---:|:---:|
| ![Version highlights](releases/3.2.0/welcome.png) | ![Individual notification switches](releases/3.2.0/notifications.png) | ![Task progress in the Android status bar](releases/3.2.0/progress.png) |

Signed Android app in a 16.1 emulator. Only the second switch was turned off. It stayed off after a cold start. The third screenshot shows the progress chip next to the clock.

## Evidence and limits

[Windows timing and memory](releases/3.2.0/performance.md) · [Measurements (CSV)](releases/3.2.0/performance.csv)

| Area | Checked | Verify separately |
|---|---|---|
| Mobile messaging | Android 15 and 16.1 emulators, encrypted relay and desktop. A model fixture verified sends, a deliberate retry, and returning from an alert | Physical phones from multiple vendors and cellular roaming |
| System alerts | Android 16.1 showed an ongoing activity chip, then a reply. Across separate emulator restarts, enabled release checks persisted and disabled checks stayed off | Lock screens, rear displays and manufacturer power settings |
| Schedules | Local Qwen 3.5 4B and Android emulator. Mobile proposal, confirmation, editing while paused, resume, timed weather request and return from a notification | Multi-day vendor battery management |
| Isolation | Two test connections in parallel, separate tests of expiry, revocation, provider changes and queue operations | iOS distribution, OEM notifications and real rear displays |
| Windows | Two displays, two test applications and a local model. Moved controls were located again, ambiguous ones were left alone, and stopping blocked the second click | Other GPUs, physical emergency key and arbitrary third-party apps |
| Voice | Isolated audio input and software receipts for transcription, interruptions and hangup | Speakers, Bluetooth, sustained noise and overlapping speakers |
| Documents | Separate examples for page-specific reads, section drafts, changing one slide, linked data and scope checks | Keep the original. Samples do not cover every Office layout |

Report platform and app versions, expected and observed results, and a redacted screenshot when useful. Omit pairing codes, model keys, project files and private conversations.

### Two objects with one label

| Original scene | Saved copy |
|---|---|
| ![Red object on the left, blue on the right](releases/3.2.0/shift-before.png) | ![Only the red object moved to the right](releases/3.2.0/shift-after.png) |

Both objects share a display name. The [offline experiment](../tools/blender-lab/shift.py) rejects an ambiguous selection. We selected the red object by ID and moved it along X from −1.5 to −1.0. A fresh Blender 5.3.1 process reopened both files and checked the object, material, camera and neighboring object. The original digest stayed the same. These renders show the synthetic test scene. Control of arbitrary Blender projects remains unverified.

### Knowing when to report no match

With 100,000 synthetic records, hybrid search yielded matches for 16 of the 40 questions with no answer. Checking numbers and dates against the source reduced that count to zero in this sample. The top ten still missed 24 of 160 questions with a known answer. Keep the source reference and allow an empty result. This remains an offline experiment. [Measurements across three sizes and four methods](releases/3.2.0/lookup-metrics.csv) · [Reproduction steps](../tools/lookup-lab/README.md)

### Does a preference affect other documents?

An internal report needs fixed headings. A client letter should omit them. We ran the same 16 synthetic questions three ways with local Qwen 3.5 4B. Five answers met both the content and formatting requirements with the question alone. Ten passed after retrieval from approved records. All 16 passed with a user-approved formatting rule as well. Both groups with retrieval got the facts right. The difference was the headings on six internal reports. Both controls were unaffected.

This [offline comparison](../tools/lookup-lab/README.md) covers a small sample. Revoking the rule leaves previous work intact. The experiment used synthetic inputs and kept the model weights unchanged.

### When the connection drops, the report may already exist

**Development work after 3.2.2.** Version 3.2.2 pauses when a plugin outcome is uncertain. The following controls are on the development branch. They apply to selected, approved local desktop plugins that support [MCP Tasks](https://tasks.extensions.modelcontextprotocol.io/specification/2026-07-28/tasks).

We asked local Qwen 3.5 4B to make a test report with Atlas and return its reference. Atlas was a local test plugin with a single tool. The status connection dropped after the first batch. The plugin continued working. After we restarted the host and checked the task, Qwen returned the reference matching the file. The plugin wrote one Word file. An independent check of the document XML confirmed all 600 synthetic paragraphs in order.

Suppose a report loses its connection at batch eight. Reopen the original chat, check the tool name and short operation ID, then choose **Check progress** and confirm reconnection to the original plugin. The check queries the existing task, even in a fresh process.

| What you see | What to do |
|---|---|
| In progress at last check | Select **Wait for result** to check for up to five minutes with one confirmation. Switching chats, closing the client or stopping the wait ends the checks. The plugin may continue. |
| Plugin awaiting a reply | Select **View question**. You can answer a single yes/no field, decline or return later. |
| Cancellation requested | Check the final status. A file written before cancellation may still exist. |
| Plugin result retrieved | Say “Continue and verify that result” in the original chat. Open the file to check its contents before delivery. |
| No task ID in this chat | Choose **Check local records**. This does not connect to the plugin. If the ID is found, choose **Check progress** and confirm reconnection. Declining preserves the record for a later check, even after restart. |
| No local ID, expired record or changed service | Check the original plugin for the output. TechCode leaves uncertain actions alone. |

Restarting does not restore execution permission. The isolated HTTP and stdio tests track calls and file writes separately. Run `node --test --test-concurrency=1 tests/mcp-recovery.test.mjs` to reproduce them. Verify persistence separately for each third-party plugin.

### What if the plugin also restarts?

Choose **Check progress** in the original conversation. The plugin needs to recognize the original task and retain its progress. TechCode cannot reconstruct lost plugin state. Keep any existing output and check again when the original service is available. A matching filename alone cannot establish completion.

In an isolated test, the plugin exited after 17 of 60 batches. Its replacement read those 17 batches and finished the remaining 43. In a separate run it exited after writing the file but before delivery of the receipt. Each run recorded one submission and one write. A missing record or a recycled ID with a different creation time left the outcome unconfirmed.

### After requesting cancellation (development build)

Stopping a wait only stops polling. Requesting cancellation asks the original plugin to stop. Reopen the conversation and check progress to see if it confirmed cancellation. Check existing output first, as partial files or even a completed result may remain.

If the plugin reports failure or completion, the card shows the earlier cancellation request alongside the result. After expiry the request remains visible but further polling is disabled. Choose **New chat** to compose a separate request without replaying the original action.

### Checking an interrupted Windows upgrade

Starting with 3.2.3, the installer backs up program files that will change. On a handled installation failure it attempts to restore the old files and verify their hashes. The upgrade still failed. If recovery is incomplete, close the app and repair the same directory with the previous installer. Keep your data and projects.

An isolated test removed a required input after the new resources were written. Before the fix, 35 of 37 files matched the old release. After the fix, all 37 matched. The test excluded system registration, shortcuts and automatic restart. Power loss, forced termination and conflicting edits by other programs remain outside this recovery guarantee.

## Further reading in Chinese

[Task map](task-map-3.0.md) · [Handoffs](handoff-3.1.md) · [Mobile queue](phone-queue.md) · [Voice calls](voice-call.md) · [Pairing](connection-3.0.md) · [Source search](source-search-3.0.md) · [Linked documents](linked-cells-3.0.md)
