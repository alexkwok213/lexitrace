import { isNonTextParagraph } from "./media-blocks";

export function readableIndex(paragraphs: string[], start: number, step: 1 | -1) {
  for (let i = start; i >= 0 && i < paragraphs.length; i += step) {
    if (!isNonTextParagraph(paragraphs[i]) && paragraphs[i].trim()) return i;
  }
  return -1;
}

export function speechLanguage(text: string) {
  const chinese = text.match(/\p{Script=Han}/gu)?.length ?? 0;
  const english = text.match(/[a-z]+/gi)?.length ?? 0;
  return chinese > 0 && chinese >= english ? "zh-CN" : "en-US";
}

export function voiceFor(voices: SpeechSynthesisVoice[], lang: string, preferred: string) {
  const options = voices.filter(v => v.lang.toLowerCase().startsWith(lang.slice(0, 2)));
  const local = options.filter(v => v.localService && v.lang.replace("_", "-") === lang);
  return options.find(v => v.voiceURI === preferred) ||
    local.find(v => /premium|enhanced|natural|增强|优质/i.test(v.name)) ||
    local.find(v => /Samantha|Tingting|婷婷/i.test(v.name)) ||
    local.find(v => v.default) || local[0];
}

// Short utterances keep long imported paragraphs playable in Chromium.
export function speechParts(text: string) {
  const clean = text.replace(/^(?:#{1,6}|>|•)\s+/, "").trim();
  const parts: string[] = [];
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: "sentence" }).segment(clean)) {
    let rest = segment.trim();
    while (rest.length > 180) {
      const split = rest.slice(0, 180).search(/[，,、；;\s][^，,、；;\s]*$/);
      const end = split > 60 ? split + 1 : /[\uD800-\uDBFF]/.test(rest[179]) ? 179 : 180;
      parts.push(rest.slice(0, end));
      rest = rest.slice(end);
    }
    if (rest) parts.push(rest);
  }
  return parts;
}
