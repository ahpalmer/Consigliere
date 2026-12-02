// Speech for voice coding (M25, docs/voice.md): the browser's own engines, behind a small interface so a hosted one
// (Azure AI Speech) could replace them later. Listening needs HTTPS and the microphone permission; both engines go
// quiet when the page is in the background, so the Voice page keeps the screen on.

// SpeechRecognition isn't in TypeScript's DOM types yet (Safari and Chrome still prefix it), so just what's used.
interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEvent {
  resultIndex: number;
  results: { length: number; [i: number]: RecognitionResult };
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

function recognizer(): RecognitionCtor | undefined {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export function speechSupport() {
  return {
    listen: typeof window !== "undefined" && !!recognizer(),
    speak: typeof window !== "undefined" && "speechSynthesis" in window,
    secure: typeof window !== "undefined" && window.isSecureContext,
  };
}

const errors: Record<string, string> = {
  "not-allowed": "The microphone is blocked: allow it for this site in the browser's settings.",
  "service-not-allowed": "The microphone is blocked: allow it for this site in the browser's settings.",
  "audio-capture": "No microphone found.",
  network: "Speech recognition needs the internet, and couldn't reach it.",
  "no-speech": "",
  aborted: "",
};

export interface Listening {
  /** What was heard, once it stops: "" when nothing was. */
  result: Promise<string>;
  /** Stop now and keep what's been heard so far. */
  stop: () => void;
  /** Stop and throw it away. */
  cancel: () => void;
}

/** Listens until the speaker pauses (or stop()), showing words as they come with onPartial. */
export function listen(opts: { lang?: string; onPartial?: (text: string) => void } = {}): Listening {
  const Ctor = recognizer();
  if (!Ctor) {
    return { result: Promise.reject(new Error("This browser can't listen. Try Safari on iPhone or Chrome.")), stop: () => {}, cancel: () => {} };
  }
  const r = new Ctor();
  r.lang = opts.lang ?? navigator.language ?? "en-US";
  r.interimResults = true;
  r.continuous = false; // ends on its own when the speaker pauses
  r.maxAlternatives = 1;
  let finalText = "";
  let partial = "";
  let cancelled = false;
  const result = new Promise<string>((resolve, reject) => {
    let failure = "";
    r.onresult = (e) => {
      partial = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]!;
        if (res.isFinal) finalText += res[0].transcript;
        else partial += res[0].transcript;
      }
      opts.onPartial?.((finalText + partial).trim());
    };
    r.onerror = (e) => {
      failure = errors[e.error] ?? `Couldn't listen (${e.error}).`;
    };
    r.onend = () => {
      if (cancelled) resolve("");
      else if (failure) reject(new Error(failure));
      else resolve((finalText + partial).trim());
    };
  });
  try {
    r.start();
  } catch (e) {
    return { result: Promise.reject(e instanceof Error ? e : new Error(String(e))), stop: () => {}, cancel: () => {} };
  }
  return {
    result,
    stop: () => r.stop(),
    cancel: () => {
      cancelled = true;
      r.abort();
    },
  };
}

export interface Speaking {
  done: Promise<void>;
  cancel: () => void;
}

/** Says the text in the phone's own voice; a long text is spoken a sentence or two at a time (some browsers stop
 * partway through long ones). */
export function speak(text: string, opts: { rate?: number; voice?: SpeechSynthesisVoice | null } = {}): Speaking {
  if (!("speechSynthesis" in window)) return { done: Promise.resolve(), cancel: () => {} };
  const synth = window.speechSynthesis;
  synth.cancel();
  const chunks = chunk(text);
  let cancelled = false;
  const done = (async () => {
    for (const c of chunks) {
      if (cancelled) return;
      await new Promise<void>((resolve) => {
        const u = new SpeechSynthesisUtterance(c);
        u.rate = opts.rate ?? 1.05;
        if (opts.voice) u.voice = opts.voice;
        u.onend = () => resolve();
        u.onerror = () => resolve();
        synth.speak(u);
      });
    }
  })();
  return {
    done,
    cancel: () => {
      cancelled = true;
      synth.cancel();
    },
  };
}

/** Splits text into pieces of at most ~220 characters at sentence (or, failing that, word) boundaries. */
export function chunk(text: string, max = 220): string[] {
  const sentences = text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [];
  const out: string[] = [];
  let cur = "";
  const push = () => {
    if (cur.trim()) out.push(cur.trim());
    cur = "";
  };
  for (const s of sentences) {
    if ((cur + s).length <= max) {
      cur += s;
      continue;
    }
    push();
    if (s.length <= max) {
      cur = s;
      continue;
    }
    for (const word of s.split(/\s+/)) {
      if ((cur + " " + word).length > max) push();
      cur += (cur ? " " : "") + word;
    }
  }
  push();
  return out;
}

/**
 * Turns a Claude reply (markdown) into something to listen to: code blocks become "(code)", tables "(a table)", links
 * their text or "a link", paths their file name, markdown symbols go, and it stops after about `max` characters at a
 * sentence with "The rest is in the app."
 */
export function forListening(markdown: string, max = 1500): string {
  let t = markdown.replace(/\r/g, "");
  t = t.replace(/```[\s\S]*?(```|$)/g, "\n(code)\n");
  // Tables: a run of lines starting with |.
  t = t.replace(/(^\|.*\n?)+/gm, "(a table)\n");
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, "");
  t = t.replace(/\[([^\]]+)\]\((?:[^)]*)\)/g, "$1");
  t = t.replace(/https?:\/\/\S+/g, "a link");
  // Paths, in backticks or not: keep the file name, drop folders and :line numbers.
  t = t.replace(/`([^`\n]+)`/g, (_, code: string) => shortenPath(code));
  t = t.replace(/(?:[\w.-]+\/)+([\w.-]+\.\w+)(?::\d+(?:-\d+)?)?/g, "$1");
  t = t.replace(/^#{1,6}\s+/gm, "");
  t = t.replace(/^\s*>\s?/gm, "");
  t = t.replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, "");
  t = t.replace(/(\*\*|__|~~)(.+?)\1/g, "$2");
  t = t.replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,!?:;]|$)/g, "$1$2");
  t = t.replace(/[→←↑↓✓✗•]/g, " ");
  // Lines become sentences.
  const lines = t
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => (/[.!?:;)]$/.test(l) ? l : `${l}.`));
  let out = lines.join(" ").replace(/\s+/g, " ").replace(/\.\s*\./g, ".").trim();
  if (out.length > max) {
    const cut = out.slice(0, max);
    const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
    out = `${(end > max / 2 ? cut.slice(0, end + 1) : cut).trim()} The rest is in the app.`;
  }
  return out;
}

function shortenPath(code: string): string {
  const m = code.match(/^(?:[\w.-]+\/)+([\w.-]+\.\w+)(?::\d+(?:-\d+)?)?$/);
  return m ? m[1]! : code;
}

/** Keeps the screen on while voice is in use (the Screen Wake Lock API); returns how to let it sleep again. */
export async function keepScreenOn(): Promise<() => void> {
  const nav = navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<{ release(): Promise<void> }> } };
  if (!nav.wakeLock) return () => {};
  let lock: { release(): Promise<void> } | null = null;
  let released = false;
  const acquire = async () => {
    try {
      lock = await nav.wakeLock!.request("screen");
    } catch {
      lock = null; // low battery mode, or the page isn't visible
    }
  };
  // The lock drops whenever the page is hidden; take it again when it's back.
  const onVisible = () => {
    if (!released && document.visibilityState === "visible") void acquire();
  };
  document.addEventListener("visibilitychange", onVisible);
  await acquire();
  return () => {
    released = true;
    document.removeEventListener("visibilitychange", onVisible);
    void lock?.release();
  };
}
