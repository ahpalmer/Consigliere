import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import { ErrorNote, Panel } from "../components";
import { forListening, keepScreenOn, listen, speak, speechSupport, type Listening, type Speaking } from "../speech";

// Voice coding (M25, docs/voice.md): the voice check, to try listening and speaking on this phone before using them
// with a session, and the voice settings (kept in this browser only).

export interface VoiceSettings {
  voice: string;
  rate: number;
  /** Wait for a tap before sending, instead of the countdown. */
  confirm: boolean;
}

const defaults: VoiceSettings = { voice: "", rate: 1.05, confirm: false };

const settingsKey = "consigliere.voice";

export function loadVoiceSettings(): VoiceSettings {
  try {
    const raw = localStorage.getItem(settingsKey);
    if (raw) return { ...defaults, ...(JSON.parse(raw) as Partial<VoiceSettings>) };
  } catch {
    // private mode, or blocked storage: the defaults
  }
  return defaults;
}

export function saveVoiceSettings(s: VoiceSettings) {
  try {
    localStorage.setItem(settingsKey, JSON.stringify(s));
  } catch {
    // not kept; fine
  }
}

/** The phone's voices for its language, loaded lazily (some browsers fill the list a moment later). */
export function useVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const lang = (navigator.language || "en").slice(0, 2);
    const update = () => setVoices(window.speechSynthesis.getVoices().filter((v) => v.lang.startsWith(lang)));
    update();
    window.speechSynthesis.addEventListener("voiceschanged", update);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", update);
  }, []);
  return voices;
}

export function pickVoice(voices: SpeechSynthesisVoice[], name: string) {
  return voices.find((v) => v.name === name) ?? null;
}

const sampleReply = `I fixed the failing test in \`internal/web/server.go:42\`. The handler wasn't checking for a paused bot.

\`\`\`go
if s.State.Paused() { ... }
\`\`\`

- Tests pass
- Pushed to **feature/m26-voice** and opened [PR #18](https://github.com/x/y/pull/18)

Want me to merge it?`;

export function VoiceCheck() {
  const support = speechSupport();
  const voices = useVoices();
  const [settings, setSettings] = useState(loadVoiceSettings);
  const [heard, setHeard] = useState("");
  const [error, setError] = useState("");
  const [state, setState] = useState<"idle" | "listening" | "speaking">("idle");
  const listening = useRef<Listening | null>(null);
  const speaking = useRef<Speaking | null>(null);
  const [screenOn, setScreenOn] = useState(false);

  useEffect(() => {
    let release = () => {};
    void keepScreenOn().then((r) => {
      release = r;
      setScreenOn("wakeLock" in navigator);
    });
    return () => {
      release();
      listening.current?.cancel();
      speaking.current?.cancel();
    };
  }, []);

  const update = (s: Partial<VoiceSettings>) => {
    const next = { ...settings, ...s };
    setSettings(next);
    saveVoiceSettings(next);
  };

  const say = async (text: string) => {
    speaking.current?.cancel();
    setState("speaking");
    speaking.current = speak(text, { rate: settings.rate, voice: pickVoice(voices, settings.voice) });
    await speaking.current.done;
    setState("idle");
  };

  const hear = async () => {
    setError("");
    setHeard("");
    setState("listening");
    listening.current = listen({ onPartial: setHeard });
    try {
      setHeard(await listening.current.result);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setState("idle");
    }
  };

  return (
    <>
      <Link to="/code" className="back">
        ← Code
      </Link>
      <div className="page-head">
        <div>
          <h1>Voice check</h1>
          <p className="muted">Try listening and speaking on this phone before talking to a session.</p>
        </div>
      </div>
      <Panel title="This browser">
        <ul className="checklist">
          <li>{support.secure ? "✓ Secure page (the microphone needs it)" : "✗ Not a secure page: open the dashboard over https"}</li>
          <li>{support.listen ? "✓ Can listen" : "✗ Can't listen: use Safari on iPhone, or Chrome"}</li>
          <li>{support.speak ? `✓ Can speak (${voices.length} voice${voices.length === 1 ? "" : "s"})` : "✗ Can't speak"}</li>
          <li>{screenOn ? "✓ Keeps the screen on while this page is open" : "Can't keep the screen on: turn off auto-lock while driving"}</li>
        </ul>
      </Panel>
      <Panel title="Listen">
        <div className="voice-stage">
          <button
            className={`voice-btn${state === "listening" ? " live" : ""}`}
            disabled={!support.listen || state === "speaking"}
            onClick={() => (state === "listening" ? listening.current?.stop() : void hear())}
          >
            {state === "listening" ? "Listening… tap to stop" : "🎙 Tap and talk"}
          </button>
          <p className="voice-heard">{heard || <span className="muted">What it hears shows here.</span>}</p>
          {heard && state === "idle" && (
            <button className="btn small" onClick={() => void say(heard)}>
              Say it back
            </button>
          )}
          <ErrorNote message={error} />
        </div>
      </Panel>
      <Panel title="Speak">
        <div className="form-grid">
          <label className="field wide">
            Voice
            <select value={settings.voice} onChange={(e) => update({ voice: e.target.value })}>
              <option value="">The phone's default</option>
              {voices.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field wide">
            Speed: {settings.rate.toFixed(2)}×
            <input type="range" min="0.8" max="1.6" step="0.05" value={settings.rate} onChange={(e) => update({ rate: Number(e.target.value) })} />
          </label>
        </div>
        <p className="muted small">A sample reply, the way a session's would be read:</p>
        <p className="voice-heard">{forListening(sampleReply)}</p>
        <div className="row">
          {state === "speaking" ? (
            <button className="btn small" onClick={() => speaking.current?.cancel()}>
              Stop
            </button>
          ) : (
            <button className="btn small primary" disabled={!support.speak} onClick={() => void say(forListening(sampleReply))}>
              Read the sample
            </button>
          )}
        </div>
      </Panel>
    </>
  );
}

// --- talking to a session (M26) ---

/** Seconds between hearing something and sending it, to cancel a bad transcription. */
export const countdownSeconds = 3;

type Phase = "idle" | "listening" | "pending" | "sending" | "sent";

/** The Voice page for one session: tap, talk, and it's typed into the session after a short countdown. */
export function VoiceSession() {
  const name = useParams().name ?? "";
  const support = speechSupport();
  const voices = useVoices();
  const [settings, setSettings] = useState(loadVoiceSettings);
  const [phase, setPhase] = useState<Phase>("idle");
  const [heard, setHeard] = useState("");
  const [typed, setTyped] = useState("");
  const [left, setLeft] = useState(countdownSeconds);
  const [error, setError] = useState("");
  const [log, setLog] = useState<{ who: "you" | "claude" | "note"; text: string }[]>([]);
  const listening = useRef<Listening | null>(null);
  const speaking = useRef<Speaking | null>(null);
  // M27: the session's turns. seq is the last one seen (null until the first check, which only sets the baseline).
  const seq = useRef<number | null>(null);
  const lastSent = useRef("");
  const queued = useRef<string | null>(null);
  const [working, setWorking] = useState(false);
  const [lastReply, setLastReply] = useState("");
  const [talking, setTalking] = useState(false);
  // Read through refs so the 2-second check always uses the current phase, voice and speed.
  const phaseRef = useRef<Phase>("idle");
  phaseRef.current = phase;
  const voiceRef = useRef({ voices, settings });
  voiceRef.current = { voices, settings };

  useEffect(() => {
    let release = () => {};
    void keepScreenOn().then((r) => (release = r));
    return () => {
      release();
      listening.current?.cancel();
      speaking.current?.cancel();
    };
  }, []);

  const say = (text: string) => {
    speaking.current?.cancel();
    setTalking(true);
    const { voices: vs, settings: st } = voiceRef.current;
    const s = speak(text, { rate: st.rate, voice: pickVoice(vs, st.voice) });
    speaking.current = s;
    void s.done.then(() => {
      if (speaking.current === s) setTalking(false);
    });
    return s.done;
  };

  /** Says it now, or after the owner's done talking. */
  const announce = (text: string) => {
    if (phaseRef.current === "listening" || phaseRef.current === "pending") queued.current = text;
    else void say(text);
  };

  useEffect(() => {
    if ((phase === "idle" || phase === "sent") && queued.current) {
      const text = queued.current;
      queued.current = null;
      void say(text);
    }
  }, [phase]); // say reads everything else through refs

  // Check the session's latest turn every 2 seconds while the page is open and visible.
  useEffect(() => {
    let stopped = false;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const t = await api.codeSessionTurn(name);
        if (stopped) return;
        if (seq.current === null) {
          seq.current = t.seq; // what happened before the page opened isn't news
          return;
        }
        if (t.seq === seq.current) return;
        seq.current = t.seq;
        if (t.kind === "prompt") {
          setWorking(true);
          if (t.text.trim() !== lastSent.current.trim()) setLog((l) => [...l, { who: "note", text: `From the app: ${t.text}` }]);
        } else if (t.kind === "waiting") {
          setLog((l) => [...l, { who: "note", text: t.text || "Claude is waiting for you." }]);
          announce(`Claude is waiting for you. ${t.text} Check the app.`);
        } else if (t.kind === "reply") {
          setWorking(false);
          setLastReply(t.text);
          setLog((l) => [...l, { who: "claude", text: t.text }]);
          announce(forListening(t.text) || "Done.");
        }
        setError("");
      } catch (e) {
        if (!stopped) setError(e instanceof Error ? e.message : String(e));
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 2000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [name]); // announce reads the phase, voice and speed through refs

  const send = async (text: string) => {
    setPhase("sending");
    setError("");
    try {
      const out = await api.sayToCodeSession(name, text);
      lastSent.current = out.sent;
      setWorking(true);
      setLog((l) => [...l, { who: "you", text: out.sent }]);
      setHeard("");
      setTyped("");
      setPhase("sent");
      void say("Sent.");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      setPhase("idle");
      void say("Couldn't send that. " + msg);
    }
  };

  // The countdown: send when it reaches zero, unless cancelled (phase changes) first.
  useEffect(() => {
    if (phase !== "pending") return;
    if (!Number.isFinite(left)) return;
    if (left <= 0) {
      void send(heard);
      return;
    }
    const t = window.setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => window.clearTimeout(t);
  }, [phase, left]); // send and heard are read as of when the countdown ends

  const hear = async () => {
    speaking.current?.cancel();
    setError("");
    setHeard("");
    setPhase("listening");
    listening.current = listen({ onPartial: setHeard });
    try {
      const text = await listening.current.result;
      setHeard(text);
      if (!text) {
        setPhase("idle");
        return;
      }
      // With "wait for me", the countdown never runs out: only Send now sends.
      setLeft(settings.confirm ? Number.POSITIVE_INFINITY : countdownSeconds);
      setPhase("pending");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPhase("idle");
    }
  };

  const big =
    phase === "listening"
      ? "Listening… tap to stop"
      : phase === "pending"
        ? Number.isFinite(left)
          ? `Sending in ${left}… tap to cancel`
          : "Tap to cancel"
        : phase === "sending"
          ? "Sending…"
          : "🎙 Tap and talk";

  return (
    <>
      <Link to="/code" className="back">
        ← Code
      </Link>
      <div className="page-head">
        <div>
          <h1>{name}</h1>
          <p className="muted">Talk to this session. It keeps running in the Claude app too.</p>
        </div>
      </div>
      {!support.listen && <p className="banner warn">This browser can't listen: use Safari on iPhone or Chrome, or type below.</p>}
      <section className="panel voice-stage">
        <button
          className={`voice-btn${phase === "listening" || phase === "pending" ? " live" : ""}`}
          disabled={!support.listen || phase === "sending"}
          onClick={() => {
            if (phase === "listening") listening.current?.stop();
            else if (phase === "pending") {
              setPhase("idle");
              setHeard("");
            } else void hear();
          }}
        >
          {big}
        </button>
        <p className="voice-heard">
          {heard || <span className="muted">{working ? "Claude is working on it…" : "What it hears shows here, then it's sent."}</span>}
        </p>
        <div className="row wrap">
          {talking && (
            <button className="btn small" onClick={() => (speaking.current?.cancel(), setTalking(false))}>
              Stop talking
            </button>
          )}
          {!talking && lastReply && (
            <button className="btn small ghost" onClick={() => void say(forListening(lastReply))}>
              Read it again
            </button>
          )}
        </div>
        {phase === "pending" && (
          <button className="btn small primary" onClick={() => void send(heard)}>
            Send now
          </button>
        )}
        <label className="inline-field small">
          <input
            type="checkbox"
            checked={settings.confirm}
            onChange={(e) => {
              const next = { ...settings, confirm: e.target.checked };
              setSettings(next);
              saveVoiceSettings(next);
            }}
          />{" "}
          Wait for me to tap Send (no countdown)
        </label>
        <ErrorNote message={error} />
      </section>
      <form
        className="add-todo"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed.trim()) void send(typed);
        }}
      >
        <input value={typed} placeholder="Or type to the session" aria-label="Type to the session" onChange={(e) => setTyped(e.target.value)} />
        <button className="btn small" disabled={!typed.trim() || phase === "sending"}>
          Send
        </button>
      </form>
      {log.length > 0 && (
        <ul className="voice-log">
          {log.map((m, i) => (
            <li key={i} className={m.who}>
              <span className="muted small">{m.who === "you" ? "You" : m.who === "claude" ? "Claude" : ""}</span>
              <p className="prewrap">{m.text}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
