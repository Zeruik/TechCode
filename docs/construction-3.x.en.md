# TechCode 3.x development and test plan

[简体中文](construction-3.x.md) · [Version history](releases/3.x.en.md) · [Downloads](https://github.com/Zeruik/TechCode/releases/latest)

Use the tasks below to check an installation. We track code checks, emulators, desktop applications and physical devices separately. For any handoff, the executing computer should be able to answer three questions.

- What is allowed, who authorized it, and when does that authorization expire?
- What has finished, and where can I inspect the result?
- What still needs verification after a stop, disconnection or handoff?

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
| Stop and continue | Run A, queue B and C, take B back, stop A and send D | The draft includes B, C remains paused and D starts in the same conversation |

TechCode chooses tools within the approved scope. All phones with access can see that conversation. Only share it with your own devices. Keep other projects separate or revoke access. Model usage charges from a selected provider may apply.

### Get a scheduled reply

1. Ask for the Shanghai weather in this chat every morning at 8. Check the time zone, destination, model and permissions on the proposal. There is no schedule until you confirm.
2. Tap the clock at the top right. Pause, reschedule, resume or run it once while the computer is free. Editing a paused schedule leaves it paused.
3. Keep the computer awake with TechCode running and online. A weather schedule uses its approved weather source. Open the notification to return to the chat. Current conditions and the daily forecast appear separately. A sleeping host or busy conversation skips that occurrence.

### Continue on the desktop

- On Windows, click **Skymouse** at the bottom left and name an application and control. Try two different windows on different displays. If two controls match, narrow the target. Esc cancels further input. If an action needs checking, look at the target window. A missing response will not trigger another click.
- Dictation fills the composer. Start a **voice call** to take turns automatically and interrupt spoken replies. Stopping playback, muting the mic, ending the call and stopping desktop control are separate actions.
- Use **Intent Lock** to pick a picture on one slide. Compare positions, save only the selected change to a copy and check the title and other slides. If the file changed or the target is ambiguous, identify it again before applying a change.

### Keep a manual edit while moving one picture

On slide 2, move picture 7 from 40 to 45 mm on the X axis. Pause with “I'll take over” and change its vertical position and the title in the original. Save, close the editor, then refresh the comparison. Review the new preview before saving a separate copy.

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

After pairing, allow system notifications on Android if you want alerts. Use More to control replies, scheduled tasks, decisions, progress, updates and the background connection individually. The alert includes a short status. When you open it, the app checks the connection, computer and conversation again before showing any content.

| Situation | What to expect | What you can do |
|---|---|---|
| Paired Android app in the background | Replies in authorized conversations, scheduled results, decisions and progress | Tap to return or stop the connection from the notification |
| Network changes | Reconnection and event recovery within the active lease | If access expired or was revoked, pair again |
| An update becomes available | During a system-scheduled check, you may see an update notice | Check the version in the app, download on your preferred network and approve the system installer |
| Battery restrictions, offline or force-stopped | Alerts can arrive late. A force-stop requires reopening the app | Check the app's notification and battery settings |
| Android Live Updates | The progress chip appeared in the Android 16.1 emulator | Check the notification shade if your phone does not show a chip |
| Xiaomi displays | Device eligibility and rear screen presentation are unverified | Use the Android notification shade |
| Dynamic Island | Local Live Activity code is present. Signing and testing on an iPhone are pending | No public iOS build is available |

Allow system notifications when prompted. Background relay and alerts start enabled. You can switch off individual categories. There is no cloud inbox to take over when the host quits, a pairing expires or the phone app is force-stopped.

## Evidence and limits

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

## Further reading in Chinese

[Task map](task-map-3.0.md) · [Handoffs](handoff-3.1.md) · [Mobile queue](phone-queue.md) · [Voice calls](voice-call.md) · [Pairing](connection-3.0.md) · [Source search](source-search-3.0.md) · [Linked documents](linked-cells-3.0.md)
