// Netlify Function: ステップ1の入力情報（業種・企業名・住所・事業の特徴）をもとに、
// 書籍『ビコーズ・フレームワーク』準拠の「5つの切り口（洞察×理想顧客×約束する成果×ビコーズ）」を
// 本物のLLMでオーダーメイド生成する

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

const DEFAULT_ROLES = [
  "公式サイトTOP一番上・メイン看板・パンフレット表紙・代表メッセージ",
  "Google検索広告・専用ランディングページ（LP）・主力プラン",
  "季節限定キャンペーン・特定ニーズ向け企画・リピーター向け配信",
  "AI検索（ChatGPT/Perplexity）用公式FAQ・公式ブログ深掘り記事",
  "公式サイトのこだわり詳細ページ・口コミ返信・現場スタッフのおもてなし"
];

export async function generateSlotsWithLlm({ industryFamily = "", companyName = "", companyAddress = "", business = "" }) {
  const cleanBusiness = String(business || "").trim();
  const cleanName = String(companyName || "").trim();
  if (!cleanBusiness && !cleanName) {
    throw new Error("企業名または事業の特徴が入力されていません。");
  }

  const systemPrompt = `あなたは書籍『顧客を買う気にさせる ビコーズ・フレームワーク』の専門マーケティングコンサルタントです。
提供された「企業・店舗の情報」と「商品・サービス・事業の特徴」のみを根拠として、顧客の悩み（洞察）ごとに異なる5つの切り口を作成してください。

【絶対厳守ルール】
1. 入力された事業内容・業種に100%即した5つの切り口を作ること。
2. 入力情報に存在しない架空の設備・サービス・プラン（例：書いていないのに記念日プラン、個室、年齢制限、特殊設備など）を絶対に捏造しないこと。
3. 5つの切り口はそれぞれ異なる顧客の悩み（friction）と理想顧客（target）になるよう差別化すること。
4. 各切り口の outcome は「〜できる。」「〜を得られる。」「〜を過ごせる。」で終わり、evidence は「〜ているから。」「〜があるから。」で終わる自然な日本語にすること。
5. 必ず以下のJSON形式のみを出力すること（コードブロック不要）：
{
  "slots": [
    {
      "title": "切り口テーマ名（10〜20文字・末尾に『軸』）",
      "friction": "顧客の普段の悩み・避けたい不安（40〜80文字）",
      "desired": "顧客が本当に望む理想状態（40〜80文字）",
      "target": "だから選ぶべき理想の顧客像（誰に）（35〜75文字）",
      "outcome": "この顧客に約束できる具体的な成果（45〜90文字）",
      "evidence": "顧客がその成果を信じるための根拠・なぜなら（45〜95文字）"
    }
  ]
}
※ slots配列は必ずちょうど5個出力すること。`;

  const userPrompt = `【業種】${industryFamily || "未指定"}
【企業・店舗名】${cleanName || "未指定"}
【所在地・住所】${companyAddress || "未指定"}
【商品・サービス・事業の特徴】
${cleanBusiness || "（業種と名称から一般的な強みを想定）"}

上記の事業内容に合わせて、5つの切り口をJSONで生成してください。`;

  const messages = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt }
  ];

  let parsed = null;

  // 1. OpenAI API Key がある場合
  if (process.env.OPENAI_API_KEY) {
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
        temperature: 0.6
      })
    });
    if (res.ok) {
      const data = await res.json();
      const content = data.choices?.[0]?.message?.content;
      if (content) parsed = JSON.parse(content);
    }
  }

  // 2. キー不要のOpenAI互換LLMエンドポイント
  if (!parsed) {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 22000);
    const res = await fetch("https://text.pollinations.ai/openai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: ctrl.signal,
      body: JSON.stringify({
        model: "openai-fast",
        max_tokens: 3000,
        reasoning_effort: "low",
        messages
      })
    });
    clearTimeout(tid);
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
    const data = await res.json();
    let raw = data.choices?.[0]?.message?.content || "";
    raw = raw.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/\s*```$/, "").trim();
    parsed = JSON.parse(raw);
  }

  if (!parsed || !Array.isArray(parsed.slots) || parsed.slots.length < 5) {
    throw new Error("5つの切り口の生成形式が不正でした。");
  }

  const slots = parsed.slots.slice(0, 5).map((s, idx) => ({
    id: `slot_${idx + 1}`,
    priority: idx + 1,
    title: String(s.title || `切り口${idx + 1}`).trim(),
    marketingRole: DEFAULT_ROLES[idx] || "専用LP・セグメント別プロモーション",
    friction: String(s.friction || "").trim(),
    desired: String(s.desired || "").trim(),
    target: String(s.target || "").trim(),
    outcome: String(s.outcome || "").trim(),
    evidence: String(s.evidence || "").trim()
  }));

  return { slots };
}

export default async function handler(request) {
  if (request.method !== "POST") {
    return jsonResponse({ error: "POSTリクエストのみ対応しています。" }, 405);
  }
  try {
    const payload = await request.json();
    const result = await generateSlotsWithLlm(payload || {});
    return jsonResponse(result, 200);
  } catch (err) {
    return jsonResponse({ error: err.message || "5つの切り口生成エラー" }, 500);
  }
}
