// Netlify Function: ステップ1の入力情報（業種・企業名・住所・事業の特徴）をもとに、
// 書籍『ビコーズ・フレームワーク』準拠の「大手競合（スーパー・チェーン店等）には絶対に真似できない5つの切り口」を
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
  "公式サイトTOP一番上・メイン看板・Instagramプロフィール・代表メッセージ",
  "Google検索広告・専用ランディングページ（LP）・主力商品/プラン訴求",
  "季節限定企画・SNS投稿シリーズ・リピーター向けLINE配信",
  "AI検索（ChatGPT/Perplexity）用公式FAQ・作り手の想い紹介記事",
  "店頭POP・こだわり詳細ページ・口コミ返信・大切な人へのギフト訴求"
];

export async function generateSlotsWithLlm({ industryFamily = "", companyName = "", companyAddress = "", business = "" }) {
  const cleanBusiness = String(business || "").trim();
  const cleanName = String(companyName || "").trim();
  if (!cleanBusiness && !cleanName) {
    throw new Error("企業名または事業の特徴が入力されていません。");
  }

  const systemPrompt = `あなたは書籍『顧客を買う気にさせる ビコーズ・フレームワーク』の専門マーケティング戦略家です。
提供された企業・店舗の情報をもとに、**「大手競合（スーパー、量販店、大手チェーン、大手通販など）ではなく、あえてこのお店・会社を選びたくなる5つの切り口」**を作成してください。

【最重要思考ルール（ここを絶対に外さないこと）】
1. まずこの店舗・企業にとっての「最大の大手競合（例：食品・直売・専門店なら大手スーパーや量販店、飲食店なら大手チェーン、宿なら大型ホテル）」を頭の中で明確に想定すること。
2. **【絶対禁止】** 「安さ」「品揃え」「便利さ」「安心と信頼」「丁寧なサポート」など、大手スーパーや量販店でも言えてしまう当たり障りのない一般論は絶対に書かないこと（それだとお客様は大手に行ってしまう）。
3. **【必須】** 大手競合では構造的に絶対に真似できない、このお店・作り手ならではの以下の5つの視点から切り口を組み立てること：
   - 切り口1：作り手・生産者の「思い・哲学・顔が見える関係」軸（誰がどう作ったか分からない大量流通品へのモヤモヤを解消）
   - 切り口2：大手では採算が合わず省かれる「商品づくり・製法・素材・手間ひま」軸（効率化・大量生産の画一的な品質への不満を解消）
   - 切り口3：大手には並ばない「旬・鮮度・希少性・ここだけの体験/発見」軸（いつも同じ棚・同じ品揃えのマンネリを打破）
   - 切り口4：作り手・店主との「直接対話・一番美味しい食べ方/活かし方の提案」軸（無機質なセルフ購入では得られない納得感と発見）
   - 切り口5：買うこと自体が嬉しい「共感・応援・大切な人へ語りたくなるギフト/ストーリー」軸（ただ消費するだけの買い物から、誇りを持って選び贈る体験へ）
4. 入力された事業内容に書かれている具体的な要素（商品名、地域、こだわり等）を最大限に活かし、書かれていない架空の設備・サービスを捏造しないこと。
5. 各切り口の outcome は「〜できる。」「〜を得られる。」「〜を味わえる。」で終わり、evidence は「〜ているから。」「〜があるから。」で終わる自然な日本語にすること。
6. 必ず以下のJSON形式のみを出力すること（コードブロック不要）：
{
  "slots": [
    {
      "title": "大手競合にはない切り口テーマ名（10〜22文字・末尾に『軸』）",
      "friction": "大手スーパー・チェーン店等を利用していて感じるモヤモヤや不満（45〜85文字）",
      "desired": "だからこそ手に入れたい、この店ならではの理想体験（45〜85文字）",
      "target": "大手ではなく、あえてこのお店を選びたくなる理想の顧客像（40〜80文字）",
      "outcome": "このお店を選ぶことで手に入る具体的な嬉しい変化・成果（50〜95文字）",
      "evidence": "大手には真似できない、その成果を信じられる根拠・なぜなら（50〜100文字）"
    }
  ]
}
※ slots配列は必ずちょうど5個出力すること。`;

  const userPrompt = `【業種】${industryFamily || "未指定"}
【企業・店舗名】${cleanName || "未指定"}
【所在地・住所】${companyAddress || "未指定"}
【商品・サービス・事業の特徴】
${cleanBusiness || "（業種と名称から、大手競合にはない個人店・作り手ならではの強みを想定）"}

大手競合（スーパー・チェーン店・量販店等）には絶対に出せない、「あえて${cleanName || "このお店"}を選びたくなる5つの切り口」をJSONで生成してください。`;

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
    const tid = setTimeout(() => ctrl.abort(), 24000);
    const res = await fetch("https://text.pollinations.ai/openai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: ctrl.signal,
      body: JSON.stringify({
        model: "openai-fast",
        max_tokens: 3200,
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
