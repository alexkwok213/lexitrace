import { useEffect, useRef, useState } from "react";
import { AudioLines, Repeat, SlidersHorizontal, Square, X } from "lucide-react";
import { readableIndex, speechLanguage, speechParts, voiceFor } from "@/lib/reader-speech";

const languages = ["zh-CN", "en-US"] as const;
const QUICK_RATES = [0.7, 0.85, 1, 1.25, 1.5] as const;
const defaults = { "zh-CN": "", "en-US": "", rate: 1 };
const key = "lexitrace.readerVoice";

// Paint over existing word and annotation spans without changing selection offsets.
function followSentence(index: number, start: number, length: number) {
  const paragraph = document.getElementById("para-" + index);
  if (!paragraph) return;
  const text = paragraph.querySelector("p, h2");
  CSS.highlights?.delete("reader-speech");
  if (!text || !CSS.highlights || start < 0) {
    paragraph.scrollIntoView({ block: "nearest" });
    return;
  }
  const nodes = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let offset = 0;
  const end = start + length;
  for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
    const next = offset + (node.textContent?.length || 0);
    if (offset <= start && start < next) range.setStart(node, start - offset);
    if (end <= next) {
      range.setEnd(node, end - offset);
      CSS.highlights.set("reader-speech", new Highlight(range));
      const pane = paragraph.closest("article")?.parentElement;
      if (!pane) return;
      const bounds = pane.getBoundingClientRect();
      const line = range.getBoundingClientRect();
      if (line.top < bounds.top || line.bottom > bounds.bottom) {
        pane.scrollBy({ top: line.top - bounds.top - bounds.height * 0.25, behavior: "smooth" });
      }
      return;
    }
    offset = next;
  }
}

export function useReaderSpeech(
  paragraphs: string[],
  notice: (msg: string) => void,
  options?: { onStartPlayback?: () => void }
) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [prefs, setPrefs] = useState(defaults);
  const [status, setStatus] = useState<"idle" | "playing" | "paused">("idle");
  const [playingParaIdx, setIndex] = useState(0);
  const [loopParagraph, setLoopParagraph] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const statusRef = useRef<"idle" | "playing" | "paused">("idle");
  const loopRef = useRef(false);
  const current = useRef<SpeechSynthesisUtterance | null>(null);
  const currentCheckpoint = useRef<{ paragraphIndex: number; offset: number } | null>(null);
  const resumeCheckpoint = useRef<{ paragraphIndex: number; offset: number } | null>(null);
  const settings = useRef<HTMLDialogElement>(null);

  statusRef.current = status;
  loopRef.current = loopParagraph;

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "{}");
      if (saved.rate >= 0.5 && saved.rate <= 2) setPrefs({ ...defaults, ...saved });
    } catch {}
    const synth = window.speechSynthesis;
    if (!synth) return;
    const load = () => setVoices(synth.getVoices());
    load();
    synth.addEventListener("voiceschanged", load);
    return () => synth.removeEventListener("voiceschanged", load);
  }, []);

  function stopAudio() {
    current.current = null;
    currentCheckpoint.current = null;
    resumeCheckpoint.current = null;
    CSS.highlights?.delete("reader-speech");
    setStatus("idle");
    window.speechSynthesis?.cancel();
  }

  /** Pause article speech cleanly or cancel an active speakOnce preview when Oxford MP3 plays. */
  function pauseForClip() {
    if (statusRef.current === "playing") {
      window.speechSynthesis?.pause();
      setStatus("paused");
    } else if (window.speechSynthesis?.speaking) {
      current.current = null;
      window.speechSynthesis.cancel();
    }
  }

  function update(next: typeof prefs) {
    stopAudio();
    setPrefs(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch {}
  }

  function play(start: number, offset = 0, sample?: string, single = false) {
    const synth = window.speechSynthesis;
    if (!synth) {
      if (settings.current?.open) setDialogError("当前浏览器不支持朗读");
      else notice("当前浏览器不支持朗读");
      return;
    }

    // Standalone clip (word / sentence preview): preserve ongoing article speech checkpoint
    // because window.speechSynthesis shares a single global queue.
    if (sample !== undefined) {
      const wasActive = statusRef.current === "playing" || statusRef.current === "paused";
      if (wasActive && !resumeCheckpoint.current) {
        resumeCheckpoint.current = currentCheckpoint.current || {
          paragraphIndex: playingParaIdx,
          offset: 0,
        };
      }
      current.current = null;
      synth.cancel();
      synth.resume();
      if (wasActive) {
        setStatus("paused");
      }
      const parts = speechParts(sample);
      const speakPart = (i: number) => {
        if (i >= parts.length) return;
        const utter = new SpeechSynthesisUtterance(parts[i]);
        const lang = speechLanguage(parts[i]);
        const voice = voiceFor(synth.getVoices(), lang, prefs[lang]);
        if (voice) utter.voice = voice;
        utter.lang = voice?.lang || lang;
        utter.rate = prefs.rate;
        current.current = utter;
        utter.onend = () => {
          if (current.current === utter) speakPart(i + 1);
        };
        utter.onerror = (e) => {
          if (current.current !== utter) return;
          current.current = null;
          if (!["interrupted", "canceled"].includes(e.error)) {
            if (settings.current?.open) setDialogError("朗读失败，请在下方换一个声音");
            else notice("朗读失败，请在朗读设置里换一个声音");
          }
        };
        synth.speak(utter);
      };
      speakPart(0);
      return;
    }

    options?.onStartPlayback?.();
    stopAudio();
    synth.resume();

    function advance(index: number) {
      index = readableIndex(paragraphs, index, 1);
      if (index < 0) return stopAudio();
      setIndex(index);
      setStatus("playing");
      let cursor = index === start ? offset : 0;
      const parts = speechParts(paragraphs[index].slice(cursor));
      function read(i: number) {
        if (i === parts.length) {
          if (loopRef.current) return advance(index);
          if (single) return stopAudio();
          return advance(index + 1);
        }
        const utter = new SpeechSynthesisUtterance(parts[i]);
        const lang = speechLanguage(parts[i]);
        const voice = voiceFor(synth.getVoices(), lang, prefs[lang]);
        if (voice) utter.voice = voice;
        utter.lang = voice?.lang || lang;
        utter.rate = prefs.rate;
        current.current = utter;
        const startAt = paragraphs[index].indexOf(parts[i], cursor);
        const safeStart = startAt >= 0 ? startAt : cursor;
        cursor = safeStart + parts[i].length;
        utter.onstart = () => {
          if (current.current !== utter) return;
          currentCheckpoint.current = { paragraphIndex: index, offset: safeStart };
          const rawPara = paragraphs[index];
          const prefixLen = rawPara.match(/^(?:#{1,3}\s+|>\s+)/)?.[0].length || 0;
          followSentence(index, Math.max(0, safeStart - prefixLen), parts[i].length);
        };
        utter.onend = () => {
          if (current.current === utter) read(i + 1);
        };
        utter.onerror = (e) => {
          if (current.current !== utter) return;
          stopAudio();
          if (!["interrupted", "canceled"].includes(e.error)) {
            notice("朗读失败，请在朗读设置里换一个声音");
          }
        };
        synth.speak(utter);
      }
      read(0);
    }
    advance(start);
  }

  function toggleAudioPlay(index: number) {
    if (status === "idle") return play(index);
    if (status === "playing") {
      window.speechSynthesis.pause();
      setStatus("paused");
      return;
    }
    // Resuming from paused
    options?.onStartPlayback?.();
    if (resumeCheckpoint.current) {
      const cp = resumeCheckpoint.current;
      resumeCheckpoint.current = null;
      return play(cp.paragraphIndex, cp.offset);
    }
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      setStatus("playing");
    } else if (currentCheckpoint.current) {
      const cp = currentCheckpoint.current;
      return play(cp.paragraphIndex, cp.offset);
    } else {
      return play(index);
    }
  }

  const speakOnce = (text: string) => play(0, 0, text);
  const cycleRate = () => {
    const idx = QUICK_RATES.findIndex((r) => Math.abs(r - prefs.rate) < 0.04);
    const nextRate = QUICK_RATES[(idx + 1) % QUICK_RATES.length];
    const nextPrefs = { ...prefs, rate: nextRate };
    setPrefs(nextPrefs);
    try { localStorage.setItem(key, JSON.stringify(nextPrefs)); } catch {}
    notice(`朗读语速：${nextRate}×`);
  };
  const controls = (
    <>
      {status !== "idle" && (
        <button
          type="button"
          onClick={stopAudio}
          aria-label="停止朗读"
          title="停止朗读"
          className="size-8 grid place-items-center rounded-full hover:bg-current/[0.07]"
        >
          <Square size={12} fill="currentColor" />
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          setLoopParagraph((prev) => {
            const next = !prev;
            notice(next ? "已开启单段循环跟读" : "已关闭单段循环");
            return next;
          });
        }}
        aria-pressed={loopParagraph}
        aria-label={loopParagraph ? "关闭单段循环" : "开启单段循环跟读"}
        title={loopParagraph ? "单段循环跟读：开（点击关闭）" : "单段循环跟读（适合精听影子跟读）"}
        className={`size-8 grid place-items-center rounded-full transition-colors ${
          loopParagraph
            ? "bg-[#0071E3]/15 text-[#0071E3]"
            : "hover:bg-current/[0.07]"
        }`}
      >
        <Repeat size={15} />
      </button>
      <button
        type="button"
        onClick={cycleRate}
        title="一键切换语速（0.7× / 0.85× / 1× / 1.25× / 1.5×）"
        aria-label={`当前语速 ${prefs.rate} 倍，点击切换`}
        className="hidden @[360px]:inline-flex items-center justify-center rounded-full px-2 h-8 text-xs font-medium tabular-nums hover:bg-current/[0.07]"
      >
        {prefs.rate}×
      </button>
      <button
        type="button"
        onClick={() => {
          setDialogError("");
          settings.current?.showModal();
        }}
        title="朗读声音与高级设置"
        aria-label="朗读设置"
        className="flex items-center justify-center gap-1.5 rounded-full min-w-8 px-2 h-8 text-xs tabular-nums hover:bg-current/[0.07]"
      >
        <SlidersHorizontal size={16} />
      </button>
      <dialog
        ref={settings}
        onClose={() => {
          setDialogError("");
          if (status === "idle") stopAudio();
        }}
        className="m-auto w-[min(380px,92vw)] rounded-2xl bg-inherit text-inherit p-5 shadow-2xl border border-current/10 backdrop:bg-black/30 backdrop:backdrop-blur-[2px]"
      >
        <div className="flex items-center justify-between mb-4 text-[15px] font-semibold tracking-[-0.01em]">
          朗读设置
          <button
            type="button"
            onClick={() => settings.current?.close()}
            aria-label="关闭朗读设置"
            className="apple-icon-btn !w-7 !h-7"
          >
            <X size={16} />
          </button>
        </div>
        {dialogError && (
          <p role="alert" className="mb-3 rounded-xl border border-current/10 border-l-2 border-l-[#FF3B30] bg-current/[0.03] text-[#D70015] px-3 py-2 text-xs">
            {dialogError}
          </p>
        )}
        {languages.map((lang) => {
          const zh = lang === "zh-CN";
          const label = zh ? "中文" : "英文";
          const available = voices.filter((v) => v.lang.startsWith(lang.slice(0, 2)));
          const auto = voiceFor(voices, lang, "");
          return (
            <div key={lang} className="mb-4 text-sm">
              <div className="flex items-center justify-between mb-1.5">
                {label}声音
                <button
                  type="button"
                  className="flex items-center gap-1 text-[#0071E3] text-xs"
                  aria-label={"试听" + label}
                  onClick={() => {
                    setDialogError("");
                    speakOnce(
                      zh ? "翻开书，听一听这一段的声音。" : "A good book opens a new world."
                    );
                  }}
                >
                  <AudioLines size={15} />
                  试听
                </button>
              </div>
              <select
                className="apple-select w-full rounded-lg border border-current/15 bg-transparent py-2 !pl-3 !pr-8 text-sm"
                aria-label={label + "声音"}
                value={prefs[lang]}
                onChange={(e) => update({ ...prefs, [lang]: e.target.value })}
              >
                <option className="bg-white text-zinc-900" value="">
                  自动 · {auto?.name || "系统默认"}
                </option>
                {available.map((v) => (
                  <option className="bg-white text-zinc-900" key={v.voiceURI} value={v.voiceURI}>
                    {v.name} · {v.lang}
                    {v.localService ? "" : " · 在线"}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
        <label className="block text-sm tabular-nums">
          语速 · {prefs.rate}×
          <input
            type="range"
            className="mt-2 w-full accent-[#0071E3]"
            min="0.5"
            max="2"
            step="0.05"
            value={prefs.rate}
            onChange={(e) => update({ ...prefs, rate: Number(e.target.value) })}
          />
        </label>
        <p className="mt-2 text-xs opacity-65">
          按句识别中英文。在线声音可能将朗读文本发送给语音服务商。
        </p>
      </dialog>
    </>
  );
  return {
    controls,
    playingParaIdx,
    status,
    stopAudio,
    pauseForClip,
    speakOnce,
    play,
    toggleAudioPlay,
  };
}
