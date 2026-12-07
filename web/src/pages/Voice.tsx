import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ErrorNote, Panel } from "../components";
import { forListening, keepScreenOn, listen, speak, speechSupport, type Listening, type Speaking } from "../speech";

// Voice coding (M25, docs/voice.md): the voice check, to try listening and speaking on this phone before using them
// with a session, and the voice settings (kept in this browser only).

export interface VoiceSettings {
  voice: string;
  rate: number;
}

const settingsKey = "consigliere.voice";

export function loadVoiceSettings(): VoiceSettings {
  try {
    const raw = localStorage.getItem(settingsKey);
    if (raw) return { voice: "", rate: 1.05, ...(JSON.parse(raw) as Partial<VoiceSettings>) };
  } catch {
    // private mode, or blocked storage: the defaults
  }
  return { voice: "", rate: 1.05 };
}

function saveVoiceSettings(s: VoiceSettings) {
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
