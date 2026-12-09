// Netlify Function: 企業・店舗名、住所、公式HP、SNS、GoogleマップURLからWeb上の公開情報を横断調査し、
// 「商品・サービス・事業の特徴」および「大手競合には真似できないこの店舗固有の強み（ビコーズの種）」を構造化抽出する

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

// GoogleマップURL（短縮URL maps.app.goo.gl 含む）から店舗名・場所名を抽出
async function resolveGoogleMapsPlaceName(mapsUrl) {
  if (!mapsUrl || !mapsUrl.startsWith("http")) return "";
  let targetUrl = mapsUrl.trim();
  try {
    if (/maps\.app\.goo\.gl|goo\.gl\/maps/i.test(targetUrl)) {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch(targetUrl, {
        method: "GET",
        redirect: "follow",
        signal: ctrl.signal,
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" }
      });
      clearTimeout(tid);
      if (res && res.url) targetUrl = res.url;
    }
    const m = targetUrl.match(/\/maps\/place\/([^/@?]+)/i) || targetUrl.match(/[?&]q=([^&]+)/i);
    if (m && m[1]) {
      return decodeURIComponent(m[1].replace(/\+/g, " ")).trim();
    }
  } catch (_) {}
  return "";
}

// 1. Bing RSS 検索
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

// 2. Yahoo! JAPAN 検索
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

// 3. 個別ページから概要テキストを安全に取得
async function fetchPageExcerpt(targetUrl) {
  if (!targetUrl || !targetUrl.startsWith("https://")) return "";
  if (/instagram\.com|facebook\.com|x\.com|twitter\.com|google\.com\/maps|maps\.app\.goo\.gl/i.test(targetUrl)) {
    return "";
  }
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
    ).slice(0, 1100);

    return [metaDesc, bodyText].filter(Boolean).join(" ").slice(0, 1200);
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
  return /jalan\.net|travel\.rakuten|ikyu\.com|tripadvisor|tabelog|hotpepper|retty|google\.com|yahoo\.co\.jp|wikipedia|navitime|mapion|ekiten|yelp|booking\.com|agoda|expedia|jtb\.co\.jp|rurubu|4travel|goguynet\.jp|prtimes\.jp|note\.com|ameblo\.jp|login\.gov|\.gov\/|\.gov$|accounts\.|\/login|\/signin|weblio\.jp|kotobank\.jp|amazon\.co\.jp|rakuten\.co\.jp|zhidao\.baidu|bing\.com|microsoft\.com/.test(lower);
}

function isBlockedNoiseUrl(urlStr) {
  const lower = (urlStr || "").toLowerCase();
  return /login\.gov|accounts\.google|\/accounts\/login|\/login\/?(\?|$)|\/signin|yearwiz\.com|dictionary\.|weblio\.jp|kotobank\.jp|bing\.com\/search/i.test(lower);
}

const VALID_INDUSTRIES = [
  "宿泊・観光・温泉旅館",
  "飲食・カフェ・レストラン",
  "小売・EC・D2C・専門店",
  "美容・健康・サロン・治療院",
  "BtoB・IT・SaaS・受託開発",
  "教育・スクール・コンサルティング",
  "製造業・メーカー・卸売",
  "建設・不動産・リフォーム・士業",
  "医療・介護・福祉",
  "その他サービス業"
];

function detectIndustry(fullText) {
  // 地名誤爆（「新宿」「原宿」「宿毛」「宿場」等）を除去してからスコアリング
  const txt = String(fullText || "")
    .replace(/新宿|原宿|宿毛|宿場|下宿|宿題|宿命|合宿/g, " ");

  const rules = [
    {
      industry: "宿泊・観光・温泉旅館",
      patterns: [/温泉旅館/g, /旅館/g, /ホテル/g, /民宿/g, /ペンション/g, /露天風呂/g, /宿泊プラン/g, /客室/g, /チェックイン/g, /湯治/g]
    },
    {
      industry: "小売・EC・D2C・専門店",
      patterns: [/直売所/g, /農産物/g, /道の駅/g, /八百屋/g, /精肉/g, /鮮魚/g, /お菓子/g, /スイーツ/g, /パン屋/g, /ベーカリー/g, /雑貨店/g, /専門店/g, /ネットショップ/g, /オンラインショップ/g, /通販/g, /物産/g, /土産/g, /販売/g]
    },
    {
      industry: "飲食・カフェ・レストラン",
      patterns: [/レストラン/g, /カフェ/g, /喫茶/g, /居酒屋/g, /ラーメン/g, /寿司/g, /鮨/g, /焼肉/g, /イタリアン/g, /フレンチ/g, /飲食店/g, /ランチ/g, /ディナー/g, /定食/g, /蕎麦/g, /うどん/g, /食堂/g]
    },
    {
      industry: "美容・健康・サロン・治療院",
      patterns: [/エステサロン/g, /エステ/g, /整体院/g, /整体/g, /整骨院/g, /接骨院/g, /美容室/g, /美容院/g, /ヘアサロン/g, /ネイルサロン/g, /まつエク/g, /リラクゼーション/g, /マッサージ/g, /治療院/g, /鍼灸/g, /パーソナルジム/g]
    },
    {
      industry: "医療・介護・福祉",
      patterns: [/クリニック/g, /歯科/g, /歯医者/g, /医院/g, /病院/g, /内科/g, /外科/g, /整形外科/g, /介護/g, /デイサービス/g, /訪問看護/g, /福祉/g, /薬局/g]
    },
    {
      industry: "BtoB・IT・SaaS・受託開発",
      patterns: [/SaaS/gi, /クラウドサービス/g, /受託開発/g, /システム開発/g, /ITコンサル/gi, /DX支援/gi, /ソフトウェア開発/g, /アプリ開発/g, /Web制作/gi, /ホームページ制作/g, /マーケティング支援/g]
    },
    {
      industry: "教育・スクール・コンサルティング",
      patterns: [/学習塾/g, /進学塾/g, /スクール/g, /英会話/g, /ピアノ教室/g, /料理教室/g, /教室/g, /講座/g, /研修/g, /コンサルティング/g, /コーチング/g]
    },
    {
      industry: "建設・不動産・リフォーム・士業",
      patterns: [/工務店/g, /リフォーム/g, /不動産/g, /建設会社/g, /建築設計/g, /注文住宅/g, /外壁塗装/g, /税理士/g, /行政書士/g, /司法書士/g, /弁護士/g, /社労士/g]
    },
    {
      industry: "製造業・メーカー・卸売",
      patterns: [/製造業/g, /工場/g, /メーカー/g, /金属加工/g, /精密加工/g, /部品製造/g, /卸売/g, /問屋/g, /酒造/g, /醸造/g]
    }
  ];

  let bestIndustry = "その他サービス業";
  let bestScore = 0;
  for (const rule of rules) {
    let score = 0;
    for (const pat of rule.patterns) {
      const matches = txt.match(pat);
      if (matches) score += matches.length;
    }
    if (score > bestScore) {
      bestScore = score;
      bestIndustry = rule.industry;
    }
  }
  return bestIndustry;
}

// 収集したWeb情報から「事業の特徴」＋「大手競合には真似できない固有の強み（ビコーズの種）」を構造化抽出
async function summarizeWithLlm({ companyName, address, industryFamily, sources, pageExcerpts }) {
  const sourceText = sources
    .slice(0, 12)
    .map((s, i) => `[${i + 1}] ${s.title} (${s.url})\n概要: ${s.snippet}`)
    .join("\n\n");

  const excerptText = pageExcerpts
    .filter(e => e.text)
    .map(e => `【ページ本文抜粋: ${e.url}】\n${e.text}`)
    .join("\n\n");

  const systemPrompt = `あなたは書籍『ビコーズ・フレームワーク』専門の企業・店舗リサーチアナリストです。
提供されたWeb検索結果・公式サイト・SNS・口コミ抜粋情報「のみ」を根拠として、対象企業・店舗が「大手競合ではなく、あえて選ばれる理由（ビコーズの種）」を発掘してください。

【厳守ルール】
1. 提供されたWeb情報に書かれている事実のみを使うこと。書かれていない架空の設備・プラン・実績は絶対に捏造しないこと。
2. 単なる会社概要ではなく、「商品づくり・製法・素材・生産者や店主の思い・立地環境・接客・口コミで褒められている点」など、大手競合（スーパー、チェーン店、大型ホテル、大手ハウスメーカー等）には真似できない固有の強みを徹底的に拾い上げること。
3. 必ず以下のJSON形式のみを出力すること（コードブロック不要）：
{
  "industryFamily": "次の中から最も実態に合う1つをそのまま選ぶ: 宿泊・観光・温泉旅館 / 飲食・カフェ・レストラン / 小売・EC・D2C・専門店 / 美容・健康・サロン・治療院 / BtoB・IT・SaaS・受託開発 / 教育・スクール・コンサルティング / 製造業・メーカー・卸売 / 建設・不動産・リフォーム・士業 / 医療・介護・福祉 / その他サービス業",
  "businessSummary": "立地・商品サービス・こだわり・口コミで評価されている強みを網羅した分かりやすい紹介文（220〜450文字）",
  "majorCompetitor": "この店舗・企業にとっての最大の大手競合や代替手段（例：大手スーパー・量販店、大手チェーン飲食店、大型観光ホテル等）",
  "uniqueStrengths": [
    "大手競合には真似できない、この店舗固有の強み・ビコーズの種1（具体的に）",
    "強み・ビコーズの種2",
    "強み・ビコーズの種3",
    "強み・ビコーズの種4",
    "強み・ビコーズの種5"
  ],
  "customerVoices": [
    "口コミや紹介記事で実際に評価・注目されている点1",
    "評価・注目されている点2"
  ]
}`;

  const userPrompt = `【調査対象】
企業・店舗名：${companyName}
住所・地域：${address || "指定なし"}
業種ヒント：${industryFamily || "自動判定"}

【Web検索・口コミ・SNS等から収集した情報】
${sourceText || "（検索結果なし）"}

${excerptText ? `【公式サイト等の本文抜粋】\n${excerptText}` : ""}

上記の実在データのみをもとに、この企業・店舗の「事業の特徴」と「大手競合には真似できない固有の強み（ビコーズの種）」をJSONで出力してください。`;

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
  const tid = setTimeout(() => ctrl.abort(), 18000);
  try {
    const res = await fetch("https://text.pollinations.ai/openai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: ctrl.signal,
      body: JSON.stringify({
        model: "openai-fast",
        max_tokens: 2500,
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

export async function researchCompany({
  companyName = "",
  address = "",
  industryFamily = "",
  websiteUrl = "",
  snsUrls = "",
  googleMapsUrl = ""
}) {
  let cleanName = String(companyName || "").trim();
  const cleanAddr = String(address || "").trim();
  const cleanMapsUrl = String(googleMapsUrl || "").trim();

  // GoogleマップのURLが入力されていれば、そこから正確な店舗名・場所名も抽出
  let mapsPlaceName = "";
  if (cleanMapsUrl) {
    mapsPlaceName = await resolveGoogleMapsPlaceName(cleanMapsUrl);
    if (!cleanName && mapsPlaceName) {
      cleanName = mapsPlaceName.split(/\s+/)[0];
    }
  }

  // SNS URLからアカウントIDを抽出して検索補助に活用
  const snsHandles = String(snsUrls || "")
    .split(/[\n,\s、]+/)
    .map(u => {
      try {
        const parsed = new URL(u.startsWith("http") ? u : "https://" + u);
        const seg = parsed.pathname.split("/").filter(Boolean)[0] || "";
        return seg.replace(/^@/, "");
      } catch (_) {
        return "";
      }
    })
    .filter(h => h && !/^(p|reel|reels|stories|explore|accounts|login|signin|signup|watch|channel|home|search|maps|place)$/i.test(h));

  if (!cleanName && snsHandles.length > 0) {
    cleanName = snsHandles[0];
  }
  if (!cleanName && websiteUrl) {
    try {
      cleanName = new URL(websiteUrl).hostname.replace(/^www\./, "");
    } catch (_) {}
  }
  if (!cleanName) {
    throw new Error("企業・店舗名、または公式HP・SNS・GoogleマップのURLを入力してください。");
  }

  const baseQuery = cleanAddr ? `${cleanName} ${cleanAddr}` : cleanName;
  const reviewQuery = cleanAddr
    ? `${cleanName} ${cleanAddr} 口コミ こだわり 特徴`
    : `${cleanName} 口コミ こだわり 特徴`;
  const snsQuery = snsHandles.length > 0
    ? `${cleanName} ${snsHandles[0]}`
    : `${cleanName} Instagram OR 公式サイト`;

  // 複数の検索エンジン＆クエリ（基本＋口コミ・こだわり＋SNS/公式）で並列横断調査
  const [yahoo1, bing1, bingReview, bingSns] = await Promise.all([
    searchYahooJapan(baseQuery),
    searchBingRss(baseQuery),
    searchBingRss(reviewQuery),
    searchBingRss(snsQuery)
  ]);

  const seenUrls = new Set();
  const merged = [];
  const nameToken = cleanName.replace(/株式会社|有限会社|合同会社|\s+/g, "").slice(0, 6);

  for (const item of [...yahoo1, ...bing1, ...bingReview, ...bingSns]) {
    if (!item.url || seenUrls.has(item.url) || isBlockedNoiseUrl(item.url)) continue;
    const combined = `${item.title} ${item.snippet}`;
    const isRelevant = (nameToken && combined.includes(nameToken))
      || (snsHandles.length > 0 && combined.toLowerCase().includes(snsHandles[0].toLowerCase()))
      || (cleanAddr && cleanAddr.length >= 3 && combined.includes(cleanAddr.slice(0, 3)) && nameToken && combined.includes(nameToken.slice(0, 2)));
    if (isRelevant) {
      seenUrls.add(item.url);
      merged.push(item);
    }
  }

  const detectedSns = [];
  let detectedWebsiteUrl = websiteUrl || "";

  for (const item of merged) {
    if (isSnsUrl(item.url)) {
      if (!detectedSns.includes(item.url) && detectedSns.length < 3) {
        detectedSns.push(item.url);
      }
    } else if (!detectedWebsiteUrl && !isPortalSite(item.url)) {
      // 公式サイト候補は、タイトルまたはスニペットに企業名の一部が確実に含まれる場合のみ採用
      const combined = `${item.title} ${item.snippet}`;
      const matchesName = nameToken && combined.includes(nameToken);
      if (matchesName) {
        detectedWebsiteUrl = item.url;
      }
    }
  }

  // 公式HPおよび上位紹介ページの本文を直接取得
  const urlsToFetch = [];
  if (detectedWebsiteUrl) urlsToFetch.push(detectedWebsiteUrl);
  for (const item of merged) {
    if (urlsToFetch.length >= 3) break;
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

  let detectedIndustry = detectIndustry(allRawText);

  let businessSummary = "";
  let majorCompetitor = "";
  let uniqueStrengths = [];
  let customerVoices = [];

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
      majorCompetitor = llmResult.majorCompetitor || "";
      uniqueStrengths = Array.isArray(llmResult.uniqueStrengths) ? llmResult.uniqueStrengths.filter(Boolean) : [];
      customerVoices = Array.isArray(llmResult.customerVoices) ? llmResult.customerVoices.filter(Boolean) : [];
      if (llmResult.industryFamily && VALID_INDUSTRIES.includes(String(llmResult.industryFamily).trim())) {
        detectedIndustry = String(llmResult.industryFamily).trim();
      } else {
        detectedIndustry = detectIndustry(`${cleanName} ${businessSummary} ${uniqueStrengths.join(" ")}`);
      }
    }
  }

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
    mapsPlaceName,
    industryFamily: detectedIndustry,
    detectedWebsiteUrl,
    detectedSnsUrls: detectedSns,
    businessSummary,
    majorCompetitor,
    uniqueStrengths,
    customerVoices,
    sources: merged.slice(0, 8).map(m => ({ title: m.title, url: m.url })),
    rawCombinedText: allRawText.slice(0, 2200)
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
