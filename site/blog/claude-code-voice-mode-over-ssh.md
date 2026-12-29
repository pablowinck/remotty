---
title: "Claude Code Voice Mode Over SSH: What Works Instead"
description: "Claude Code voice mode needs a local microphone, so /voice fails over SSH. Three ways around it: local dictation, a forwarded microphone, or voice notes."
url: https://remotty.tech/blog/claude-code-voice-mode-over-ssh
datePublished: 2026-12-29
dateModified: 2026-12-29
---

# Claude Code Voice Mode Over SSH: What Works Instead

Claude Code voice mode does not work over SSH by itself: `/voice` records on the machine where Claude Code runs, and a server has no microphone. Three things do work: dictate on the device in your hands, forward your microphone through SSH from a Linux laptop, or send a voice note that the server turns into text.

## Why Claude Code voice mode fails over SSH

The docs [require a local microphone](https://code.claude.com/docs/en/voice-dictation#requirements) and rule out SSH sessions. The error is less clear. On a fresh Debian 13 server, Claude Code 2.1.358 told us this:

```
Voice mode needs SoX to record. Install it with: sudo apt-get install sox
```

Installing SoX only changed the message:

```
Voice mode needs a microphone, and SoX couldn't open one.
Remote servers usually have no microphone. Run Claude Code on a computer with a microphone.
```

Pick one of these instead:

Three ways to talk to Claude Code on a remote machine

| Way | You need | Speech becomes text | Works with an API key |
| --- | --- | --- | --- |
| Dictate on your device | The dictation it already has | On the device or at its vendor | Yes |
| Forward the microphone | A Linux laptop with PipeWire, a server you trust | At Anthropic | No |
| Send a voice note | A speech-to-text tool on the server | On the server | Yes |

![Diagram of three paths from your voice to Claude Code on a server. One: your device turns speech into text and SSH carries typed text. Two: SSH carries the sound to /voice, which sends it to Anthropic. Three: an audio file reaches the server, where Whisper turns it into text.](https://remotty.tech/media/blog/claude-code-voice-mode-over-ssh-paths.webp)
What crosses the connection: text, live sound, or a file.

## 1. Dictate on the device you are holding

Start here. Your terminal window is local even when the shell is not, so dictated text reaches the server as if you had typed it. We did not test these; this is what each vendor documents:

- **Mac:** Dictation enters text [anywhere you can type it](https://support.apple.com/guide/mac-help/use-dictation-mh40584/mac).
- **Windows:** [Windows key + H](https://support.microsoft.com/en-us/windows/use-voice-typing-to-talk-instead-of-type-on-your-pc-fec94565-c4bd-329d-e59a-af033fa5689f) starts voice typing, which needs an internet connection.
- **iPhone:** the keyboard's Dictation also works [anywhere you can type](https://support.apple.com/guide/iphone/dictate-text-iph2c0651d2/ios).
- **VS Code:** its own experimental dictation can [write at a terminal prompt](https://code.visualstudio.com/docs/configure/accessibility/voice#_dictate-in-a-terminal), [remote workspaces included](https://code.visualstudio.com/docs/configure/accessibility/voice#_use-built-in-dictation).

Read the text before you press Enter. You lose `/voice`'s [tuning for coding words](https://code.claude.com/docs/en/voice-dictation#enable-voice-dictation), which also uses your project and branch names as hints.

## 2. Forward your microphone through SSH

This gives you the real `/voice`. We tested it in tap mode, from a Debian container with PipeWire (as the laptop) to a Debian 13 virtual machine. A stand-in replaced Anthropic's speech service, so we know the sound arrives, not how well it is transcribed.

**Know what you are sharing.** Any program running as your user on the server, agents included, can record your microphone and whatever your speakers play. So can root. Do this only with a server you trust.

By default it is worse: those programs can also [load modules](https://docs.pipewire.org/page_module_protocol_pulse.html) into your laptop's sound server. In our test, one module kept the microphone open to the network after SSH had ended. So first, on the laptop, turn module loading off. This is permanent and covers every app that uses the PulseAudio interface:

```
mkdir -p ~/.config/pipewire/pipewire-pulse.conf.d
echo 'pulse.properties = { pulse.allow-module-loading = false }' \
  > ~/.config/pipewire/pipewire-pulse.conf.d/no-modules.conf
systemctl --user restart pipewire-pulse
```

Once, on the server (use `~/.zshrc` if your shell is zsh):

```
sudo apt-get install sox libsox-fmt-pulse pulseaudio-utils
echo 'export PULSE_SERVER=unix:$HOME/.mic.sock' >> ~/.bashrc
```

Then connect from the laptop, one connection at a time. Change `you`, `box` and the path of your home folder on the server:

```
ssh you@box rm -f .mic.sock
ssh -t -R /home/you/.mic.sock:$XDG_RUNTIME_DIR/pulse/native \
  you@box tmux new -A -s main
```

The `rm` matters: the old socket file stays after you disconnect, and [sshd won't replace it by default](https://man.openbsd.org/sshd_config#StreamLocalBindUnlink). Now open a new tmux window, so the shell reads the new setting, and test the lock:

```
pactl info | grep "Server Name"
pactl load-module module-null-sink
```

The first line must mention PipeWire, the second must say “Access denied”. If it prints a number, the lock is off: disconnect, check the laptop file and restart `pipewire-pulse`. If both are right, start `claude`, run `/voice tap`, tap Space, speak, and tap Space again. It sends [three words or more](https://code.claude.com/docs/en/voice-dictation#tap-to-record-and-send).

Skip guides that forward TCP port 4713: in our test, another user on the server could record through it.

## 3. Send a voice note and transcribe it on the server

This suits a phone: record, copy the file to the server, and give Claude Code its path. Its Read tool [handles images, PDFs and notebooks](https://code.claude.com/docs/en/tools-reference#read-tool-behavior); audio is not on that list, so add a transcriber. With [uv](https://docs.astral.sh/uv/getting-started/installation/) installed:

```
uv tool install --python 3.12 whisper-ctranslate2
uv tool update-shell
mkdir -m 700 ~/voice-notes
```

[whisper-ctranslate2](https://github.com/Softcatala/whisper-ctranslate2) runs OpenAI's Whisper models on your own machine; the folder keeps the transcripts private. Open a new shell, then add this to the project's `CLAUDE.md`:

```
When my prompt is only the path of an audio file, run
`whisper-ctranslate2 --model small --device cpu --output_dir ~/voice-notes PATH`
and treat the text it prints as my prompt.
```

In our test, Claude Code got only a path, ran the command and started on the spoken task. Both `.webm` and `.m4a` worked without ffmpeg. The first run downloads a model of about 460 MB; after that, a 4-second note took about 5 seconds on a desktop CPU.

Claude acts on what Whisper heard, mistakes included. Type anything risky.

[remotty](https://remotty.tech/), our own tool, shows your tmux windows in a browser tab. Its 🎤 button saves a recording on the host and types the path at the prompt. It does not transcribe, so keep the setup above. You need Linux, WSL2 or macOS with tmux 3.2+, Go 1.24+ and Tailscale, plus Tailscale on the phone.

```
go install github.com/pablowinck/remotty/cmd/remotty@latest
tailscale serve --bg 7681
remotty serve
remotty pair
```

Run `remotty pair` in a second shell and scan its QR code. [Quick start in the README](https://github.com/pablowinck/remotty#quick-start)

## Which one to pick

Dictate locally by default. Forward the microphone only if you need `/voice` itself. Use voice notes from a phone, or when the recording should stay on your own machines; the text still goes to Claude as your prompt. For the rest of the setup, see [how to run Claude Code from your phone](https://remotty.tech/blog/run-claude-code-from-phone).

## FAQ

### Does voice mode work in VS Code Remote SSH?

Not the Claude Code extension's: [the docs rule out](https://code.claude.com/docs/en/voice-dictation#requirements) SSH, Dev Containers and Codespaces, because the extension runs on the remote host. VS Code's own dictation, which runs on your computer, is the alternative.

### Can I use /voice with an API key?

No. It needs [a Claude.ai account](https://code.claude.com/docs/en/voice-dictation#requirements), and it is not available with an Anthropic API key, Amazon Bedrock, Google Cloud's Agent Platform or Microsoft Foundry. Your device's own dictation and transcribed voice notes don't depend on it.

### Does /voice count toward my usage limits?

The transcription does not: [the docs say](https://code.claude.com/docs/en/voice-dictation#requirements) it uses no Claude messages or tokens.

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
