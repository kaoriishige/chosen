// Netlify Function: 企業・店舗名と住所からWeb上の公開情報を横断調査し、
// 「商品・サービス・事業の特徴」および公式サイト/SNS候補・業種を自動抽出する

const SEARCH_TIMEOUT_MS = 8_000;
const PAGE_TIMEOUT_MS = 7_000;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function decodeXmlEntities(str) {
  return String(str || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// 1. Bing RSS 検索（日本語・地域指定）
async function searchBingRss(query) {
  const url = `https://www.bing.com/search?format=rss&mkt=ja-JP&setlang=ja&q=${encodeURIComponent(query)}`;
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), SEARCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept-Language": "ja,en-US;q=0.9,en;q=0.8"
      }
    });
    clearTimeout(tid);
    if (!res.ok) return [];
    const xml = await res.text();
    const items = [];
    for (const match of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
      const block = match[1];
      const title = decodeXmlEntities((block.match(/<title>([\s\S]*?)<\/title>/i) || [])[1]);
      const link = decodeXmlEntities((block.match(/<link>([\s\S]*?)<\/link>/i) || [])[1]);
      const snippet = decodeXmlEntities((block.match(/<description>([\s\S]*?)<\/description>/i) || [])[1]);
      if (title && link) {
        items.push({ title, url: link, snippet, engine: "bing" });
      }
    }
    return items;
  } catch (_) {
    clearTimeout(tid);
    return [];
  }
}

// 2. Yahoo! JAPAN 検索（HTMLスニペット抽出）
async function searchYahooJapan(query) {
  const url = `https://search.yahoo.co.jp/search?p=${encodeURIComponent(query)}&ei=UTF-8`;
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), SEARCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept-Language": "ja-JP,ja;q=0.9"
      }
    });
    clearTimeout(tid);
    if (!res.ok) return [];
    const html = await res.text();
    const items = [];
    // Yahoo検索の主要結果ブロック（sw-CardBase）からタイトル・URL・説明を抽出
    const blocks = html.split(/class="sw-CardBase/i).slice(1, 12);
    for (const b of blocks) {
      const hrefMatch = b.match(/href="(https?:\/\/[^"]+)"/i);
      const titleMatch = b.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i);
      const descMatch = b.match(/class="[^"]*sw-Card__summary[^"]*"[^>]*>([\s\S]*?)<\/p>/i)
        || b.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
      const link = hrefMatch ? decodeXmlEntities(hrefMatch[1]) : "";
      const title = titleMatch ? decodeXmlEntities(titleMatch[1]) : "";
      const snippet = descMatch ? decodeXmlEntities(descMatch[1]) : "";
      if (title && link && !link.includes("yahoo.co.jp/search") && !link.includes("r.yh.jp")) {
        items.push({ title, url: link, snippet, engine: "yahoo" });
      }
    }
    return items;
  } catch (_) {
    clearTimeout(tid);
    return [];
  }
}

// 3. 個別ページから概要テキストを安全に取得（公式サイト・紹介記事向け）
async function fetchPageExcerpt(targetUrl) {
  if (!targetUrl || !targetUrl.startsWith("https://")) return "";
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), PAGE_TIMEOUT_MS);
  try {
    const res = await fetch(targetUrl, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept-Language": "ja,en;q=0.8"
      }
    });
    clearTimeout(tid);
    if (!res.ok) return "";
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (!contentType.includes("text/html") && !contentType.includes("text/plain")) return "";
    const html = (await res.text()).slice(0, 250_000);

    const metaDesc = (() => {
      const m = html.match(/<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]+content=["']([^"']+)["']/i)
        || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["'](?:description|og:description)["']/i);
      return m ? decodeXmlEntities(m[1]) : "";
    })();

    const bodyText = decodeXmlEntities(
      html
        .replace(/<(script|style|noscript|nav|header|footer|svg|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
        .replace(/<[^>]+>/g, " ")
    ).slice(0, 1000);

    return [metaDesc, bodyText].filter(Boolean).join(" ").slice(0, 1100);
  } catch (_) {
    clearTimeout(tid);
    return "";
  }
}

function isSnsUrl(urlStr) {
  const lower = (urlStr || "").toLowerCase();
  return /instagram\.com|x\.com|twitter\.com|facebook\.com|youtube\.com|youtu\.be|tiktok\.com|note\.com|threads\.net|line\.me/.test(lower);
}

function isPortalSite(urlStr) {
  const lower = (urlStr || "").toLowerCase();
  return /jalan\.net|travel\.rakuten|ikyu\.com|tripadvisor|tabelog|hotpepper|retty|google\.com|yahoo\.co\.jp|wikipedia|navitime|mapion|ekiten|yelp|booking\.com|agoda|expedia|jtb\.co\.jp|rurubu|4travel|yelp/.test(lower);
}

function detectIndustry(fullText, currentIndustry) {
  const txt = fullText || "";
  if (/温泉|旅館|ホテル|民宿|ペンション|宿|露天風呂|宿泊/.test(txt)) return "宿泊・観光・温泉旅館";
  if (/レストラン|カフェ|居酒屋|ラーメン|寿司|鮨|焼肉|イタリアン|フレンチ|パン屋|ベーカリー|飲食|ランチ|ディナー/.test(txt)) return "飲食・カフェ・レストラン";
  if (/サロン|エステ|整体|整骨|接骨|美容室|ヘアサロン|ネイル|クリニック|歯科|医院|治療院/.test(txt)) return "美容・健康・サロン・治療院";
  if (/SaaS|クラウド|受託開発|システム開発|ITコンサル|DX支援|ソフトウェア/.test(txt)) return "BtoB・IT・SaaS・受託開発";
  if (/学習塾|スクール|教室|英会話|研修|コンサルティング|コーチング/.test(txt)) return "教育・スクール・コンサルティング";
  if (/通販|EC|オンラインショップ|専門店|小売|アパレル|雑貨/.test(txt)) return "小売・EC・D2C・専門店";
  if (/工務店|リフォーム|不動産|建設|建築|住宅/.test(txt)) return "建設・不動産・リフォーム・士業";
  if (/製造|工場|メーカー|加工|部品|金属/.test(txt)) return "製造業・メーカー・卸売";
  return currentIndustry || "宿泊・観光・温泉旅館";
}

// 収集したWeb情報からLLMで「商品・サービス・事業の特徴」をまとめる
async function summarizeWithLlm({ companyName, address, industryFamily, sources, pageExcerpts }) {
  const sourceText = sources
    .slice(0, 10)
    .map((s, i) => `[${i + 1}] ${s.title} (${s.url})\n概要: ${s.snippet}`)
    .join("\n\n");

  const excerptText = pageExcerpts
    .filter(e => e.text)
    .map(e => `【ページ本文抜粋: ${e.url}】\n${e.text}`)
    .join("\n\n");

  const systemPrompt = `あなたは企業・店舗リサーチの専門アナリストです。
提供されたWeb検索結果や公式サイトの抜粋情報「のみ」を根拠として、対象企業・店舗の「商品・サービス・事業の特徴」を日本語で具体的かつ正確にまとめてください。

【厳守ルール】
1. 提供されたWeb情報に書かれている事実のみを使うこと。書かれていない架空の設備・プラン・実績は絶対に捏造しないこと。
2. 立地・特徴的な商品やサービス・こだわり・強み・口コミで評価されている点・雰囲気などを網羅し、200〜420文字程度の読みやすい自然な日本語段落にまとめること。
3. 以下のJSON形式のみを出力すること（コードブロック不要）：
{"businessSummary":"商品・サービス・事業の特徴のまとめ文章","highlights":["特徴1","特徴2","特徴3"]}`;

  const userPrompt = `【調査対象】
企業・店舗名：${companyName}
住所・地域：${address || "指定なし"}
業種ヒント：${industryFamily || "自動判定"}

【Web検索で収集した情報】
${sourceText || "（検索結果なし）"}

${excerptText ? `【公式サイト等の本文抜粋】\n${excerptText}` : ""}

上記の実在データをもとに、この企業・店舗の「商品・サービス・事業の特徴」をJSONで出力してください。`;

  const messages = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt }
  ];

  // 1. OpenAI API Key がある場合
  if (process.env.OPENAI_API_KEY) {
    try {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          response_format: { type: "json_object" },
          messages,
          temperature: 0.4
        })
      });
      if (res.ok) {
        const data = await res.json();
        const content = data.choices?.[0]?.message?.content;
        if (content) return JSON.parse(content);
      }
    } catch (_) {}
  }

  // 2. キー不要のOpenAI互換LLMエンドポイント
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), 16000);
  try {
    const res = await fetch("https://text.pollinations.ai/openai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: ctrl.signal,
      body: JSON.stringify({
        model: "openai-fast",
        max_tokens: 2048,
        reasoning_effort: "low",
        messages
      })
    });
    clearTimeout(tid);
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
    const data = await res.json();
    let raw = data.choices?.[0]?.message?.content || "";
    raw = raw.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/\s*```$/, "").trim();
    return JSON.parse(raw);
  } catch (_) {
    clearTimeout(tid);
    return null;
  }
}

export async function researchCompany({ companyName, address = "", industryFamily = "", websiteUrl = "", snsUrls = "" }) {
  const cleanName = String(companyName || "").trim();
  const cleanAddr = String(address || "").trim();
  if (!cleanName) {
    throw new Error("企業・店舗名を入力してください。");
  }

  const baseQuery = cleanAddr ? `${cleanName} ${cleanAddr}` : cleanName;
  const detailQuery = cleanAddr ? `${cleanName} ${cleanAddr} 特徴 口コミ` : `${cleanName} 特徴 サービス 口コミ`;

  // 複数の検索エンジン＆クエリで並列調査
  const [bing1, bing2, yahoo1] = await Promise.all([
    searchBingRss(baseQuery),
    searchBingRss(detailQuery),
    searchYahooJapan(baseQuery)
  ]);

  // URL単位で重複排除しながら関連度の高い結果を統合
  const seenUrls = new Set();
  const merged = [];
  const nameToken = cleanName.replace(/株式会社|有限会社|合同会社|\s+/g, "").slice(0, 6);

  for (const item of [...yahoo1, ...bing1, ...bing2]) {
    if (!item.url || seenUrls.has(item.url)) continue;
    const combined = `${item.title} ${item.snippet}`;
    // 企業名の一部が含まれている結果を優先
    const isRelevant = !nameToken || combined.includes(nameToken) || (cleanAddr && combined.includes(cleanAddr.slice(0, 3)));
    if (isRelevant) {
      seenUrls.add(item.url);
      merged.push(item);
    }
  }

  // 関連フィルタで少なすぎた場合はフィルタなしの上位を補完
  if (merged.length < 3) {
    for (const item of [...yahoo1, ...bing1]) {
      if (!item.url || seenUrls.has(item.url)) continue;
      seenUrls.add(item.url);
      merged.push(item);
      if (merged.length >= 6) break;
    }
  }

  // 公式サイトURLとSNS URLを自動検出
  const detectedSns = [];
  let detectedWebsiteUrl = websiteUrl || "";

  for (const item of merged) {
    if (isSnsUrl(item.url)) {
      if (!detectedSns.includes(item.url) && detectedSns.length < 3) {
        detectedSns.push(item.url);
      }
    } else if (!detectedWebsiteUrl && !isPortalSite(item.url)) {
      detectedWebsiteUrl = item.url;
    }
  }

  // 公式サイト（または上位2ページ）の本文も直接取得して情報密度を高める
  const urlsToFetch = [];
  if (detectedWebsiteUrl) urlsToFetch.push(detectedWebsiteUrl);
  for (const item of merged) {
    if (urlsToFetch.length >= 2) break;
    if (!isSnsUrl(item.url) && !urlsToFetch.includes(item.url)) {
      urlsToFetch.push(item.url);
    }
  }

  const pageExcerpts = await Promise.all(
    urlsToFetch.map(async (u) => ({ url: u, text: await fetchPageExcerpt(u) }))
  );

  const allRawText = [
    ...merged.map(m => `${m.title} ${m.snippet}`),
    ...pageExcerpts.map(p => p.text)
  ].join(" ");

  const detectedIndustry = detectIndustry(allRawText, industryFamily);

  // LLMで「商品・サービス・事業の特徴」を自然な日本語で要約
  let businessSummary = "";
  let highlights = [];

  if (merged.length > 0 || pageExcerpts.some(p => p.text)) {
    const llmResult = await summarizeWithLlm({
      companyName: cleanName,
      address: cleanAddr,
      industryFamily: detectedIndustry,
      sources: merged,
      pageExcerpts
    });
    if (llmResult && llmResult.businessSummary) {
      businessSummary = llmResult.businessSummary;
      highlights = Array.isArray(llmResult.highlights) ? llmResult.highlights : [];
    }
  }

  // LLMが使えなかった場合のフォールバック（収集した実スニペットから綺麗に整形）
  if (!businessSummary) {
    const snippets = merged
      .map(m => m.snippet)
      .filter(s => s && s.length >= 20)
      .slice(0, 3);
    if (snippets.length > 0) {
      businessSummary = `${cleanAddr ? cleanAddr + "にある" : ""}${cleanName}。` + snippets.join(" ").slice(0, 380);
    } else if (pageExcerpts[0]?.text) {
      businessSummary = pageExcerpts[0].text.slice(0, 380);
    }
  }

  return {
    companyName: cleanName,
    address: cleanAddr,
    industryFamily: detectedIndustry,
    detectedWebsiteUrl,
    detectedSnsUrls: detectedSns,
    businessSummary,
    highlights,
    sources: merged.slice(0, 6).map(m => ({ title: m.title, url: m.url })),
    rawCombinedText: allRawText.slice(0, 2000)
  };
}

export default async function handler(request) {
  if (request.method !== "POST") {
    return jsonResponse({ error: "POSTリクエストのみ対応しています。" }, 405);
  }
  try {
    const payload = await request.json();
    const result = await researchCompany(payload || {});
    return jsonResponse(result, 200);
  } catch (err) {
    return jsonResponse({ error: err.message || "Web調査中にエラーが発生しました。" }, 400);
  }
}
