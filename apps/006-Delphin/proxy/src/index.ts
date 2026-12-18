export interface Env {
  DICTIONARY_CACHE: KVNamespace;
  UPSTREAM_DICT_BASE_URL?: string;
  UPSTREAM_API_KEY?: string;
  UPSTREAM_TIMEOUT_MS?: string;
  CACHE_TTL_SECONDS?: string;
  TRANSLATION_API_URL?: string;
  TRANSLATION_API_KEY?: string;
}

export interface DictionaryDefinitionPayload {
  partOfSpeech: string;
  meaning: string;
}

export interface BilingualExamplePayload {
  english: string;
  traditionalChinese: string;
}

export interface CloudDictionaryEnrichmentPayload {
  kkPhonetic: string | null;
  definitions: DictionaryDefinitionPayload[];
  examples: BilingualExamplePayload[];
  audioURL: string | null;
}

interface UpstreamPhonetic {
  text?: string;
  audio?: string;
}

interface UpstreamDefinition {
  definition?: string;
  meaning?: string;
  example?: string;
  traditionalChinese?: string;
}

interface UpstreamMeaning {
  partOfSpeech?: string;
  definitions?: UpstreamDefinition[];
}

interface UpstreamEntry {
  word?: string;
  phonetic?: string;
  kkPhonetic?: string;
  phonetics?: UpstreamPhonetic[];
  meanings?: UpstreamMeaning[];
  definitions?: Array<{ partOfSpeech?: string; meaning?: string }>;
  examples?: Array<{ english?: string; traditionalChinese?: string }>;
  audioURL?: string | null;
}

const DEFAULT_UPSTREAM_BASE_URL = "https://api.dictionaryapi.dev/api/v2/entries/en";
const DEFAULT_CACHE_TTL_SECONDS = 604800;
const DEFAULT_UPSTREAM_TIMEOUT_MS = 2500;

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const POS_ABBREVIATIONS: Record<string, string> = {
  noun: "n.",
  verb: "v.",
  adjective: "adj.",
  adverb: "adv.",
  pronoun: "pron.",
  preposition: "prep.",
  conjunction: "conj.",
  interjection: "interj.",
};

function normalizePartOfSpeech(raw?: string): string {
  if (!raw) return "n.";
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return "n.";
  return POS_ABBREVIATIONS[trimmed] ?? raw.trim();
}

function selectPreferredAudioURL(entry: UpstreamEntry): string | null {
  if (typeof entry.audioURL === "string" && entry.audioURL.trim().length > 0) {
    return entry.audioURL.trim();
  }
  const phonetics = entry.phonetics ?? [];
  const validAudios = phonetics
    .map((p) => p.audio?.trim() ?? "")
    .filter((url) => url.length > 0 && /^https?:\/\//i.test(url));

  if (validAudios.length === 0) return null;

  const usAudio = validAudios.find((url) => /[-_]us(\.|[-_])/i.test(url));
  return usAudio ?? validAudios[0];
}

const MIN_BILINGUAL_EXAMPLES = 3;

function buildFallbackExamples(lemma: string, primaryPos: string): BilingualExamplePayload[] {
  if (primaryPos === "v.") {
    return [
      {
        english: `You will often see people ${lemma} in everyday conversation.`,
        traditionalChinese: `在日常對話中，你經常會看到「${lemma}」這個動詞用法。`,
      },
      {
        english: `She practiced how to ${lemma} clearly during the workshop.`,
        traditionalChinese: `她在工作坊中練習如何清楚地運用「${lemma}」。`,
      },
      {
        english: `Reading articles in context makes it easier to remember how to ${lemma}.`,
        traditionalChinese: `透過文章語境閱讀，能更容易記住「${lemma}」的用法。`,
      },
    ];
  }
  if (primaryPos === "adj.") {
    return [
      {
        english: `The reviewer described the design as remarkably ${lemma}.`,
        traditionalChinese: `評論者形容這個設計相當具有「${lemma}」的特質。`,
      },
      {
        english: `Her explanation felt ${lemma} to everyone in the room.`,
        traditionalChinese: `她的解釋讓在場每個人都感受到「${lemma}」的語氣。`,
      },
      {
        english: `Noticing how "${lemma}" shapes the sentence helps deepen comprehension.`,
        traditionalChinese: `觀察「${lemma}」在句中修飾的語意，有助於加深理解。`,
      },
    ];
  }
  return [
    {
      english: `The article opened with a clear example of ${lemma} in daily life.`,
      traditionalChinese: `這篇文章以日常生活中「${lemma}」的具體案例揭開序幕。`,
    },
    {
      english: `Understanding ${lemma} in context makes reading much smoother.`,
      traditionalChinese: `在語境中理解「${lemma}」能讓閱讀變得更加流暢。`,
    },
    {
      english: `She saved "${lemma}" to her review deck after finishing the chapter.`,
      traditionalChinese: `讀完這一章後，她將「${lemma}」收錄進自己的複習牌組。`,
    },
  ];
}

export async function translateToTraditionalChinese(
  english: string,
  env: Env,
  timeoutMs: number
): Promise<string> {
  const endpoint = env.TRANSLATION_API_URL?.trim();
  if (!endpoint) {
    return "";
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (env.TRANSLATION_API_KEY && env.TRANSLATION_API_KEY.trim().length > 0) {
    headers["Authorization"] = `Bearer ${env.TRANSLATION_API_KEY.trim()}`;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ text: english, source: "en", target: "zh-TW" }),
      signal: controller.signal,
    });
    if (!response.ok) {
      return "";
    }
    const data = (await response.json()) as {
      translatedText?: unknown;
      translation?: unknown;
      text?: unknown;
    };
    const candidate =
      typeof data.translatedText === "string"
        ? data.translatedText
        : typeof data.translation === "string"
          ? data.translation
          : typeof data.text === "string"
            ? data.text
            : "";
    return candidate.trim();
  } catch {
    return "";
  } finally {
    clearTimeout(timeoutId);
  }
}

async function normalizeUpstreamResponse(
  raw: unknown,
  lemma: string,
  env: Env,
  timeoutMs: number
): Promise<CloudDictionaryEnrichmentPayload> {
  const entry: UpstreamEntry | undefined = Array.isArray(raw)
    ? (raw[0] as UpstreamEntry | undefined)
    : (raw as UpstreamEntry | undefined);

  if (!entry || typeof entry !== "object") {
    return {
      kkPhonetic: null,
      definitions: [],
      examples: buildFallbackExamples(lemma, "n."),
      audioURL: null,
    };
  }

  const kkPhonetic =
    entry.kkPhonetic?.trim() ||
    entry.phonetic?.trim() ||
    entry.phonetics?.find((p) => p.text && p.text.trim().length > 0)?.text?.trim() ||
    null;

  const definitions: DictionaryDefinitionPayload[] = [];
  const examples: BilingualExamplePayload[] = [];
  const seenEnglish = new Set<string>();

  const pushExample = async (englishRaw?: string, zhRaw?: string) => {
    const english = englishRaw?.trim();
    if (!english) return;
    const key = english.toLowerCase();
    if (seenEnglish.has(key)) return;
    seenEnglish.add(key);
    const trimmedZh = zhRaw?.trim() ?? "";
    const traditionalChinese =
      trimmedZh.length > 0
        ? trimmedZh
        : await translateToTraditionalChinese(english, env, timeoutMs);
    examples.push({ english, traditionalChinese });
  };

  if (Array.isArray(entry.definitions)) {
    for (const def of entry.definitions) {
      const meaning = def.meaning?.trim();
      if (meaning) {
        definitions.push({
          partOfSpeech: normalizePartOfSpeech(def.partOfSpeech),
          meaning,
        });
      }
    }
  }

  if (Array.isArray(entry.examples)) {
    for (const ex of entry.examples) {
      await pushExample(ex.english, ex.traditionalChinese);
    }
  }

  for (const meaningGroup of entry.meanings ?? []) {
    const pos = normalizePartOfSpeech(meaningGroup.partOfSpeech);
    for (const def of meaningGroup.definitions ?? []) {
      const text = (def.meaning ?? def.definition)?.trim();
      if (text) {
        definitions.push({ partOfSpeech: pos, meaning: text });
      }
      await pushExample(def.example, def.traditionalChinese);
    }
  }

  const primaryPos = definitions[0]?.partOfSpeech ?? "n.";
  if (examples.length < MIN_BILINGUAL_EXAMPLES) {
    for (const fallback of buildFallbackExamples(lemma, primaryPos)) {
      if (examples.length >= MIN_BILINGUAL_EXAMPLES) break;
      await pushExample(fallback.english, fallback.traditionalChinese);
    }
  }

  return {
    kkPhonetic,
    definitions,
    examples,
    audioURL: selectPreferredAudioURL(entry),
  };
}

function jsonResponse(body: unknown, status: number, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname !== "/v1/enrich") {
      return jsonResponse({ error: "not_found" }, 404);
    }

    if (request.method !== "GET") {
      return jsonResponse({ error: "method_not_allowed" }, 405, { Allow: "GET" });
    }

    const rawWord = url.searchParams.get("word")?.trim() ?? "";
    const rawLemma = url.searchParams.get("lemma")?.trim() ?? "";
    const normalizedLemma = (rawLemma || rawWord).toLowerCase();

    if (!normalizedLemma) {
      return jsonResponse({ error: "missing_word_parameter" }, 400);
    }

    const cacheKey = `enrich:v1:${normalizedLemma}`;
    const cached = await env.DICTIONARY_CACHE.get<CloudDictionaryEnrichmentPayload>(cacheKey, "json");
    if (cached) {
      return jsonResponse(cached, 200, {
        "X-Cache": "HIT",
        "Cache-Control": "public, max-age=86400",
      });
    }

    const baseURL = (env.UPSTREAM_DICT_BASE_URL || DEFAULT_UPSTREAM_BASE_URL).replace(/\/+$/, "");
    const upstreamURL = `${baseURL}/${encodeURIComponent(normalizedLemma)}`;

    const upstreamHeaders: Record<string, string> = {
      Accept: "application/json",
    };
    if (env.UPSTREAM_API_KEY && env.UPSTREAM_API_KEY.trim().length > 0) {
      upstreamHeaders["Authorization"] = `Bearer ${env.UPSTREAM_API_KEY.trim()}`;
    }

    const timeoutMs = parsePositiveInt(env.UPSTREAM_TIMEOUT_MS, DEFAULT_UPSTREAM_TIMEOUT_MS);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    let upstreamResponse: Response;
    try {
      upstreamResponse = await fetch(upstreamURL, {
        method: "GET",
        headers: upstreamHeaders,
        signal: controller.signal,
      });
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === "AbortError";
      if (isTimeout) {
        return jsonResponse({ error: "upstream_timeout", degraded: true }, 504, {
          "X-Cache": "BYPASS",
          "X-Degraded": "true",
        });
      }
      return jsonResponse({ error: "upstream_unavailable", degraded: true }, 502, {
        "X-Cache": "BYPASS",
        "X-Degraded": "true",
      });
    } finally {
      clearTimeout(timeoutId);
    }

    if (upstreamResponse.status === 429) {
      const retryAfter = upstreamResponse.headers.get("Retry-After");
      const headers: Record<string, string> = {
        "X-Cache": "BYPASS",
        "X-Degraded": "true",
      };
      if (retryAfter) {
        headers["Retry-After"] = retryAfter;
      }
      return jsonResponse({ error: "upstream_rate_limited", degraded: true }, 429, headers);
    }

    if (upstreamResponse.status === 404) {
      return jsonResponse({ error: "word_not_found" }, 404, {
        "X-Cache": "MISS",
      });
    }

    if (!upstreamResponse.ok) {
      return jsonResponse({ error: "upstream_unavailable", degraded: true }, 502, {
        "X-Cache": "BYPASS",
        "X-Degraded": "true",
      });
    }

    let upstreamJSON: unknown;
    try {
      upstreamJSON = await upstreamResponse.json();
    } catch {
      return jsonResponse({ error: "upstream_invalid_payload", degraded: true }, 502, {
        "X-Cache": "BYPASS",
        "X-Degraded": "true",
      });
    }

    const payload = await normalizeUpstreamResponse(upstreamJSON, normalizedLemma, env, timeoutMs);

    const ttlSeconds = parsePositiveInt(env.CACHE_TTL_SECONDS, DEFAULT_CACHE_TTL_SECONDS);
    await env.DICTIONARY_CACHE.put(cacheKey, JSON.stringify(payload), {
      expirationTtl: ttlSeconds,
    });

    return jsonResponse(payload, 200, {
      "X-Cache": "MISS",
      "Cache-Control": "public, max-age=86400",
    });
  },
};
