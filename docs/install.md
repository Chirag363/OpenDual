# Install OpenDual on Windows

OpenDual runs on your own computer. The installer sets up the desktop app; the first time it opens, it walks you through choosing a model and trying a first task. You don't need a terminal.

## Install

1. Download `OpenDual-Setup-<version>-x64.exe` from [GitHub Releases](https://github.com/Gatt101/OpenDual/releases). Each release lists the file's SHA-256 checksum, so you can check the download wasn't corrupted. The checksum isn't proof of who built the file; a code signature will be, once the installer is signed.
2. Run it. It installs for your Windows account only, so it needs no administrator rights. You can choose the folder.
3. If Windows SmartScreen says it protected your PC, the installer isn't code-signed yet. Choose **More info**, check that the publisher and file name match the release, then choose **Run anyway**.
4. Open **OpenDual** from the Start menu.

## First run

There is no account and no sign-up. Setup has four steps, and each is saved as you go. The two circles are you and your Dual: they come together as setup goes on. If you close the app partway through, it picks up where you stopped.

1. **You:** your name and time zone.
2. **Model:** where OpenDual's answers come from.
   - **ChatGPT subscription** uses the plan you already have. Choose **Connect ChatGPT**, sign in on OpenAI's page in your browser, and come back once it says connected. This sign-in is OpenDual's own, even if you already use Codex in a terminal. It needs OpenAI's Codex app; if that is missing, setup links to it. Apps you connected in ChatGPT are not used; connect them in **Settings → Apps**.
   - **An API key** from Anthropic, OpenAI, Google and others. Pick the provider, paste the key and choose **Connect**.
   - **A model on this computer** uses Ollama or LM Studio and needs no key.
   - If you can't connect yet, choose **Do this later** and finish in **Settings**.
3. **Project folder:** the folder OpenDual's file tools work in, such as a code project or a folder of documents. You can skip this and change it later in **Settings → Project folder**.
4. **First task:** pick one to send, or create a counterpart such as a Senior Developer. OpenDual asks before it saves or changes anything; choose **Approve** on the card that appears.

You can pair your phone and connect Gmail or Google Calendar any time from **Settings**.

## Where your data is

Everything is in `%APPDATA%\OpenDual`:

| | |
|---|---|
| `host-data\` | Conversations, memory, notes, reminders, routines, settings and run logs |
| `*-key.bin` | API keys, encrypted with Windows' data protection for your account |
| `phone-access.json`, `companion-data\` | Phone pairing |

To see if something is wrong, open **Settings → Status**. It shows whether the local host is running, and it checks the model, connected apps and phone access. You can also restart the host or open the data folder from there.

## Update

Download the newer installer and run it. It replaces the app and leaves `%APPDATA%\OpenDual` as it is. The new version upgrades your data the first time it starts. Close OpenDual before you update.

## Uninstall

Open **Settings → Apps → Installed apps** in Windows, find **OpenDual** and choose **Uninstall**. This removes the app but keeps your data, so a later reinstall finds it.

To remove your data as well, delete `%APPDATA%\OpenDual` after uninstalling. This permanently deletes your conversations, memory and saved keys. Connected apps stay authorized with Composio until you disconnect them there.

## Report a problem

Open **Settings → Status** and choose **Copy diagnostics**. Paste the report into a [GitHub issue](https://github.com/Gatt101/OpenDual/issues). The report lists versions and the state of each setting. It leaves out keys, messages, notes, memory and account names.
