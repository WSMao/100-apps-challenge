import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "../src/index";

class InMemoryKVNamespace {
  readonly store = new Map<string, { value: string; options?: KVNamespacePutOptions }>();

  async get(key: string, type?: "text" | "json"): Promise<unknown> {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (type === "json") {
      return JSON.parse(entry.value);
    }
    return entry.value;
  }

  async put(key: string, value: string, options?: KVNamespacePutOptions): Promise<void> {
    this.store.set(key, { value, options });
  }
}

function createEnv(overrides: Partial<Env> = {}): { env: Env; kv: InMemoryKVNamespace } {
  const kv = new InMemoryKVNamespace();
  const env: Env = {
    DICTIONARY_CACHE: kv as unknown as KVNamespace,
    UPSTREAM_DICT_BASE_URL: "https://upstream.example.test/api/v2/entries/en",
    UPSTREAM_API_KEY: "secret-backend-token",
    UPSTREAM_TIMEOUT_MS: "2500",
    CACHE_TTL_SECONDS: "604800",
    ...overrides,
  };
  return { env, kv };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Delphin Cloudflare Worker Proxy — /v1/enrich", () => {
  it("normalizes upstream enrichment payload with audioURL and at least 3 bilingual examples on cache MISS", async () => {
    const upstreamPayload = [
      {
        word: "dolphin",
        phonetic: "[ˋdɑlfɪn]",
        phonetics: [
          { text: "/ˈdɒlfɪn/", audio: "https://cdn.upstream.test/audio/dolphin-uk.mp3" },
          { text: "/ˈdɑːlfɪn/", audio: "https://cdn.upstream.test/audio/dolphin-us.mp3" },
        ],
        meanings: [
          {
            partOfSpeech: "noun",
            definitions: [
              {
                definition: "海豚；聰明的海洋哺乳動物",
                example: "A dolphin swam alongside our boat at sunrise.",
                traditionalChinese: "日出時，一隻海豚在我們的船邊游過。",
              },
              {
                definition: "海豚屬動物",
                example: "Dolphins communicate with clicks and whistles.",
                traditionalChinese: "海豚會用咔噠聲和哨聲溝通。",
              },
              {
                definition: "海洋中的群居動物",
                example: "We watched a pod of dolphins leap out of the waves.",
                traditionalChinese: "我們看著一群海豚躍出浪花。",
              },
            ],
          },
        ],
      },
    ];

    const fetchStub = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      return new Response(JSON.stringify(upstreamPayload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchStub);

    const { env } = createEnv();
    const request = new Request("https://proxy.delphin.app/v1/enrich?word=dolphin&lemma=dolphin");

    const response = await worker.fetch(request, env);

    expect(response.status).toBe(200);
    expect(response.headers.get("X-Cache")).toBe("MISS");
    expect(response.headers.get("Content-Type")).toContain("application/json");

    const body = (await response.json()) as {
      kkPhonetic: string | null;
      definitions: Array<{ partOfSpeech: string; meaning: string }>;
      examples: Array<{ english: string; traditionalChinese: string }>;
      audioURL: string | null;
    };

    expect(body.kkPhonetic).toBe("[ˋdɑlfɪn]");
    expect(body.audioURL).toBe("https://cdn.upstream.test/audio/dolphin-us.mp3");
    expect(body.definitions.length).toBeGreaterThanOrEqual(1);
    expect(body.definitions[0].partOfSpeech).toBe("n.");
    expect(body.examples.length).toBeGreaterThanOrEqual(3);
    for (const ex of body.examples) {
      expect(ex.english.trim().length).toBeGreaterThan(0);
      expect(ex.traditionalChinese.trim().length).toBeGreaterThan(0);
    }

    // Verify upstream API key was forwarded server-side and never leaked to client response
    expect(fetchStub).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchStub.mock.calls[0];
    expect(String(calledUrl)).toBe("https://upstream.example.test/api/v2/entries/en/dolphin");
    const headers = new Headers(calledInit?.headers);
    expect(headers.get("Authorization")).toBe("Bearer secret-backend-token");
    expect(JSON.stringify(body)).not.toContain("secret-backend-token");
  });

  it("validates HTTP method, route path, and required word query parameter", async () => {
    const { env } = createEnv();

    const badMethod = await worker.fetch(
      new Request("https://proxy.delphin.app/v1/enrich?word=dolphin", { method: "POST" }),
      env
    );
    expect(badMethod.status).toBe(405);

    const unknownPath = await worker.fetch(
      new Request("https://proxy.delphin.app/v1/unknown"),
      env
    );
    expect(unknownPath.status).toBe(404);

    const missingWord = await worker.fetch(
      new Request("https://proxy.delphin.app/v1/enrich"),
      env
    );
    expect(missingWord.status).toBe(400);
  });

  it("caches normalized payload in KV by normalized lemma and serves repeat lookups as HIT without calling upstream", async () => {
    const upstreamPayload = {
      kkPhonetic: "[ˋælgə͵rɪðəm]",
      definitions: [{ partOfSpeech: "n.", meaning: "演算法" }],
      examples: [
        {
          english: "This sorting algorithm runs in linearithmic time.",
          traditionalChinese: "這個排序演算法在線性對數時間內執行完成。",
        },
        {
          english: "Engineers refined the recommendation algorithm last quarter.",
          traditionalChinese: "工程師在上季改進了推薦演算法。",
        },
        {
          english: "Every search engine relies on a ranking algorithm.",
          traditionalChinese: "每個搜尋引擎都仰賴排序演算法。",
        },
      ],
      audioURL: "https://cdn.upstream.test/audio/algorithm-us.mp3",
    };

    const fetchStub = vi.fn(async () => {
      return new Response(JSON.stringify(upstreamPayload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchStub);

    const { env, kv } = createEnv({ CACHE_TTL_SECONDS: "86400" });

    // First lookup: MISS
    const first = await worker.fetch(
      new Request("https://proxy.delphin.app/v1/enrich?word=Algorithms&lemma=%20Algorithm%20"),
      env
    );
    expect(first.status).toBe(200);
    expect(first.headers.get("X-Cache")).toBe("MISS");
    const firstBody = await first.json();
    expect(fetchStub).toHaveBeenCalledTimes(1);

    // KV should store normalized payload with configured TTL
    const cachedEntry = kv.store.get("enrich:v1:algorithm");
    expect(cachedEntry).toBeDefined();
    expect(cachedEntry?.options?.expirationTtl).toBe(86400);

    // Second lookup (different surface form, same lemma): HIT, upstream bypassed
    const second = await worker.fetch(
      new Request("https://proxy.delphin.app/v1/enrich?word=algorithm"),
      env
    );
    expect(second.status).toBe(200);
    expect(second.headers.get("X-Cache")).toBe("HIT");
    expect(await second.json()).toEqual(firstBody);
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("avoids fabricated zh-TW placeholder copy when upstream examples lack translations and no TRANSLATION_API_URL is set", async () => {
    const sparseUpstream = [
      {
        word: "serendipity",
        phonetics: [{ text: "/ˌsɛɹənˈdɪpɪti/", audio: "" }],
        meanings: [
          {
            partOfSpeech: "noun",
            definitions: [
              {
                definition: "The occurrence of finding valuable things not sought for.",
                example: "Finding that bookshop was pure serendipity.",
              },
            ],
          },
        ],
      },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify(sparseUpstream), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
    );

    const { env } = createEnv();
    const response = await worker.fetch(
      new Request("https://proxy.delphin.app/v1/enrich?word=serendipity&lemma=serendipity"),
      env
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      kkPhonetic: string | null;
      definitions: Array<{ partOfSpeech: string; meaning: string }>;
      examples: Array<{ english: string; traditionalChinese: string }>;
      audioURL: string | null;
    };

    expect(body.audioURL).toBeNull();
    expect(body.examples.length).toBeGreaterThanOrEqual(3);
    expect(body.examples[0].english).toBe("Finding that bookshop was pure serendipity.");
    expect(body.examples[0].traditionalChinese).toBe("");
    for (const ex of body.examples) {
      expect(ex.english.trim().length).toBeGreaterThan(0);
      expect(ex.traditionalChinese).not.toContain("例句語境參考");
    }
  });

  it("translates untranslated upstream examples via optional TRANSLATION_API_URL and falls back to empty string on error", async () => {
    const upstreamPayload = [
      {
        word: "serendipity",
        phonetics: [{ text: "/ˌsɛɹənˈdɪpɪti/", audio: "" }],
        meanings: [
          {
            partOfSpeech: "noun",
            definitions: [
              {
                definition: "The occurrence of finding valuable things not sought for.",
                example: "Finding that bookshop was pure serendipity.",
              },
            ],
          },
        ],
      },
    ];

    const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
      const target = String(input);
      if (target.startsWith("https://translate.example.test/v1/translate")) {
        return new Response(
          JSON.stringify({ translatedText: "發現那家書店純屬意外的驚喜。" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify(upstreamPayload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchStub);

    const { env } = createEnv({
      TRANSLATION_API_URL: "https://translate.example.test/v1/translate",
      TRANSLATION_API_KEY: "translate-secret",
    });

    const response = await worker.fetch(
      new Request("https://proxy.delphin.app/v1/enrich?word=serendipity&lemma=serendipity"),
      env
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      examples: Array<{ english: string; traditionalChinese: string }>;
    };
    expect(body.examples[0]).toEqual({
      english: "Finding that bookshop was pure serendipity.",
      traditionalChinese: "發現那家書店純屬意外的驚喜。",
    });

    // When translation endpoint errors, gracefully fall back to empty string ""
    const failingFetchStub = vi.fn(async (input: RequestInfo | URL) => {
      const target = String(input);
      if (target.startsWith("https://translate.example.test/v1/translate")) {
        return new Response("Unavailable", { status: 503 });
      }
      return new Response(JSON.stringify(upstreamPayload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", failingFetchStub);

    const { env: fallbackEnv } = createEnv({
      TRANSLATION_API_URL: "https://translate.example.test/v1/translate",
    });
    const fallbackResponse = await worker.fetch(
      new Request("https://proxy.delphin.app/v1/enrich?word=serendipity&lemma=serendipity"),
      fallbackEnv
    );
    expect(fallbackResponse.status).toBe(200);
    const fallbackBody = (await fallbackResponse.json()) as {
      examples: Array<{ english: string; traditionalChinese: string }>;
    };
    expect(fallbackBody.examples[0]).toEqual({
      english: "Finding that bookshop was pure serendipity.",
      traditionalChinese: "",
    });
  });

  it("degrades gracefully on upstream 429 rate limit without caching", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response("Too Many Requests", {
          status: 429,
          headers: { "Retry-After": "30" },
        })
      )
    );

    const { env, kv } = createEnv();
    const response = await worker.fetch(
      new Request("https://proxy.delphin.app/v1/enrich?word=dolphin"),
      env
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("X-Cache")).toBe("BYPASS");
    expect(response.headers.get("X-Degraded")).toBe("true");
    expect(response.headers.get("Retry-After")).toBe("30");
    expect(await response.json()).toEqual({
      error: "upstream_rate_limited",
      degraded: true,
    });
    expect(kv.store.size).toBe(0);
  });

  it("degrades gracefully on upstream timeout without caching", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        });
      })
    );

    const { env, kv } = createEnv({ UPSTREAM_TIMEOUT_MS: "25" });
    const response = await worker.fetch(
      new Request("https://proxy.delphin.app/v1/enrich?word=dolphin"),
      env
    );

    expect(response.status).toBe(504);
    expect(response.headers.get("X-Cache")).toBe("BYPASS");
    expect(response.headers.get("X-Degraded")).toBe("true");
    expect(await response.json()).toEqual({
      error: "upstream_timeout",
      degraded: true,
    });
    expect(kv.store.size).toBe(0);
  });

  it("degrades gracefully on upstream network failure, 5xx, and 404 without caching", async () => {
    // Network failure
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      })
    );
    const { env: netEnv, kv: netKv } = createEnv();
    const netRes = await worker.fetch(
      new Request("https://proxy.delphin.app/v1/enrich?word=dolphin"),
      netEnv
    );
    expect(netRes.status).toBe(502);
    expect(netRes.headers.get("X-Cache")).toBe("BYPASS");
    expect(netRes.headers.get("X-Degraded")).toBe("true");
    expect(await netRes.json()).toEqual({
      error: "upstream_unavailable",
      degraded: true,
    });
    expect(netKv.store.size).toBe(0);

    // 500 Internal Server Error
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Internal Error", { status: 500 }))
    );
    const { env: errEnv, kv: errKv } = createEnv();
    const errRes = await worker.fetch(
      new Request("https://proxy.delphin.app/v1/enrich?word=dolphin"),
      errEnv
    );
    expect(errRes.status).toBe(502);
    expect(errRes.headers.get("X-Cache")).toBe("BYPASS");
    expect(errRes.headers.get("X-Degraded")).toBe("true");
    expect(errKv.store.size).toBe(0);

    // 404 Not Found
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ title: "No Definitions Found" }), { status: 404 }))
    );
    const { env: notFoundEnv, kv: notFoundKv } = createEnv();
    const notFoundRes = await worker.fetch(
      new Request("https://proxy.delphin.app/v1/enrich?word=zzzzxxxxqqqq"),
      notFoundEnv
    );
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers.get("X-Cache")).toBe("MISS");
    expect(await notFoundRes.json()).toEqual({ error: "word_not_found" });
    expect(notFoundKv.store.size).toBe(0);
  });
});
