# Voice coding

Talk to a running Claude Code session from the dashboard's Code page, hands-free, and hear its replies: so a repo can
be worked on from the car. The Claude app reads replies aloud in chat, but not in a coding session; this builds that
for the sessions on the [dev box](dev-box.md). Milestones M24-M27 in the [roadmap](roadmap.md).

## How it fits together

```mermaid
sequenceDiagram
    participant P as Phone: Code page, Voice
    participant B as Bot (dashboard API)
    participant A as Dev box agent
    participant C as Claude Code, in tmux
    P->>P: listen, speech → text (the browser's own recognizer)
    P->>B: POST /api/code/sessions/{name}/say {text}
    B->>A: POST /sessions/{name}/input
    A->>C: tmux send-keys: the text, then Enter
    C-->>A: hooks write the session's latest turn: prompt received, waiting on you, finished (with the reply)
    P->>B: GET /api/code/sessions/{name}/turn (every 2 seconds while waiting)
    B->>A: GET /sessions/{name}/turn
    A-->>P: {seq, kind, text}
    P->>P: text → speech (the browser's own voice)
```

- **Into the session:** the agent types into the session's tmux pane with `tmux send-keys`, exactly as if typed at
  the keyboard, then presses Enter. Only into sessions it opened (`<repo>-<n>`). The session keeps running in tmux and
  in Remote Control the whole time, so it can be picked up in the Claude app or over SSH afterward.
- **Out of the session:** Claude Code [hooks](https://code.claude.com/docs/en/hooks), passed with `claude --settings`
  by `dev-session`, so they apply only to sessions the Code page opens. Each runs `dev-voice-hook`, which looks up its
  tmux session from `$TMUX_PANE` and writes one small file per session in `~/.local/state/dev-voice/`:
  - `UserPromptSubmit`: the prompt arrived ("Got it").
  - `Notification`: Claude is waiting on you, usually to approve something.
  - `Stop`: the turn is over. Claude Code hands the hook the final reply (`last_assistant_message`), so nothing has
    to be scraped from the terminal.

  Each write bumps a counter (`seq`), so the page knows when there's something new. Checked on the dev box with
  Claude Code 2.1.331: hooks from `--settings` run, `Stop` carries `last_assistant_message`, and a hook sees its tmux
  pane. End to end (M27): an interactive session in tmux, a prompt typed in with the agent's `send_input`, and the
  agent's `latest_turn` reported "prompt" within a second and Claude's reply, word for word, a second later.

## Decisions

**A turn, hands-free.** One big button: tap, speak, and it stops listening when you stop talking. What it heard is
shown and **sent after a 3-second countdown** unless you tap Cancel, so a bad transcription can be dropped without
having to read it closely. "Confirm before sending" turns the countdown off. A wake word ("hey Claude") would need
an always-on microphone, which browsers don't allow in the background, so it's left out.

**What's read aloud.** The reply, made for listening: code blocks become "(code)", links become "a link", markdown
symbols and tables are dropped, file paths are shortened to their file name, and it stops after about 1,500
characters with "the rest is in the app". Tool output and diffs are never read; they aren't in the reply. While Claude
works, the page says "Got it" once and then stays quiet until the reply.

**Approvals.** When Claude needs permission for something, the page says "Claude is waiting for your approval: check
the app" and shows the question. It can't approve by voice: approving means picking an option in Claude Code's own
menu, and a misheard "yes" shouldn't run a command. For drives, open the session in a permission mode that asks less
(the session's own settings), or approve at the next stop.

**The phone's screen.** A web page loses the microphone and stops speaking when the screen locks or the browser goes
to the background. The Voice page asks the browser to keep the screen on (the Screen Wake Lock API) while it's open,
and says so on the page. In the car: phone in its mount, page open. If the page does go to the background, nothing
is lost: the reply waits in the session, and the page reads the latest one when it comes back.

**Speech engines (M25).** The browser's own: `SpeechRecognition` to listen and `speechSynthesis` to speak. They're
free, need no keys or servers, and run in Safari on iPhone and Chrome on Android, over the dashboard's HTTPS (the
microphone needs it). Their limits: recognition goes through Apple's or Google's servers (audio leaves the phone,
but nothing is kept by this app), accuracy with code words is uneven, and voices vary by phone. If that's not good
enough, the next step is Azure AI Speech (the bots are already on Azure: about $1 per hour of audio listened to, and
neural voices to speak), behind the same small interface (`web/src/speech.ts`), with its key on the bot and the page
streaming to it. Not built until the free engines fall short.

**Cost.** Nothing new to run: no new servers, keys or services. Each turn is an ordinary Claude Code turn.

**Safety.** The bot could already open sessions; now it can also type into them. The dev box stays the boundary:
it has no Azure rights and no bot secrets ([dev-box.md](dev-box.md)), the agent still answers only the bot's tailnet
machine, and only types into the sessions it opened. Text sent this way is limited to 2,000 characters on one line
(newlines become spaces, so nothing can be submitted partway or slip keys in).

## Milestones

- **M24:** this plan.
- **M25:** the speech engines above, behind `web/src/speech.ts`, with a page to try them (listen, show the text, say
  it back) before anything touches a session.
- **M26:** speaking into a session: the agent's `POST /sessions/<name>/input`, the bot's
  `POST /api/code/sessions/{name}/say`, and the Voice page's listen → countdown → send.
- **M27:** hearing the reply: `dev-voice-hook` and its `--settings` file, the agent's `GET /sessions/<name>/turn`, the
  bot's `GET /api/code/sessions/{name}/turn`, and the page speaking it, with the screen kept on.

M26 and M27 change the dev box, so they need `bash deploy/dev.sh setup` after they merge, like M19 and M20.
