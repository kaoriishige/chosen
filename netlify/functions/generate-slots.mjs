// Netlify Function: ステップ1の調査結果（事業の特徴・発掘された固有の強み・口コミ・大手競合）をもとに、
// 全業種対応で「その店舗・企業だけの強みを活かし、大手競合ではなくあえて選ばれる5つの切り口（ビコーズ）」を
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
  "公式サイトTOP一番上・メイン看板・SNSプロフィール・代表メッセージ",
  "Google検索広告・専用ランディングページ（LP）・主力商品/プラン訴求",
  "季節限定企画・SNS投稿シリーズ・リピーター向けLINE配信",
  "AI検索（ChatGPT/Perplexity）用公式FAQ・Googleマップ紹介文",
  "店頭POP・こだわり詳細ページ・口コミ返信・紹介/ギフト訴求"
];

export async function generateSlotsWithLlm({
  industryFamily = "",
  companyName = "",
  companyAddress = "",
  business = "",
  storyPast = "",
  currentPain = "",
  futureVision = "",
  majorCompetitor = "",
  uniqueStrengths = [],
  customerVoices = []
}) {
  const cleanBusiness = String(business || "").trim();
  const cleanName = String(companyName || "").trim();
  if (!cleanBusiness && !cleanName) {
    throw new Error("企業名または事業の特徴が入力されていません。");
  }

  const strengthsList = Array.isArray(uniqueStrengths) && uniqueStrengths.length > 0
    ? uniqueStrengths.map((s, i) => `${i + 1}. ${s}`).join("\n")
    : "（事業の特徴の文章から、他社・大手にはない固有の強みを5つ抽出して活用すること）";

  const voicesList = Array.isArray(customerVoices) && customerVoices.length > 0
    ? customerVoices.map((v, i) => `・${v}`).join("\n")
    : "（なし）";

  const systemPrompt = `あなたは書籍『顧客を買う気にさせる ビコーズ・フレームワーク』の専門マーケティング戦略家です。
提供された「企業・店舗の調査データ（事業の特徴・固有の強み・口コミ）」を徹底的に読み込み、**全業種において「大手競合ではなく、あえてこの店舗・企業を選びたくなる5つの切り口」**をオーダーメイドで設計してください。

【最重要ルール（これを外すとビコーズにならない）】
1. **固有の強みから逆算し、5つの切り口を完全に別々の視点に排他割り当てすること（重複厳禁）**：
   - 5つの切り口（1〜5）は必ず「①作り手・人の思い」「②素材・鮮度・製法の本物の違い」「③大手には並ばない希少品・独自メニュー」「④空間・体験・居場所としての楽しさ」「⑤直接対話・プロ直伝の楽しみ方・誇れるギフト/紹介」の**5つの互いに被らない独立した軸**に1対1で振り分け、同じ主役・同じ悩み・同じ言い回しの繰り返しを完全禁止すること。
   - 他の店にそのまま使い回せる当たり障りのない一般論（「安さ」「品揃え」「便利さ」「安心と信頼」「丁寧なサポート」だけ）は**絶対禁止**。
2. **【最重要・論理破綻の絶対禁止】大手競合との対比で現実的な洞察（friction）を描くこと**：
   - 大手競合（スーパー・量販店・チェーン店・大型ホテル等）は「品揃えの多さ」「1か所で何でも揃う利便性」「安さ」「営業時間」では圧倒的に強い。この現実を無視して「スーパーでは野菜と米・味噌が別々で揃わない」のような**現実と真逆の嘘の不満は絶対禁止**。
   - 必ず**「便利さや品揃えでは大手の方が上だが、大量流通・効率化ゆえに大手が構造的に絶対に満たせない不満（誰が作ったか分からない、鮮度や本来の風味が落ちている、少量生産の逸品が並ばない、無機質で人の温もりや対話がない等）」**だけを \`friction\` にすること。
   - 「それなら大手に行けばいいじゃん」と思われてしまう洞察は絶対に書かないこと。
3. **実在する事実・実際の業種のみを使うこと（捏造・他業種混入厳禁）**：
   - 調査データに書かれていない架空の設備・サービス・プランを勝手に作らないこと。
   - もし【業種】ラベルと【企業・店舗名】【事業の特徴】【発掘された強み】の実態にズレがある場合は、必ず**【企業・店舗名】【事業の特徴】【発掘された強み】の実際の業種・事業内容だけを最優先**し、無関係な業種（宿泊でないのに温泉・旅館・ペット同伴・チェックイン、ITでないのにSaaS・システム導入など）の話を絶対に1ミリも混ぜないこと。
4. **自然な日本語フォーマット**：
   - \`outcome\` は「〜できる。」「〜を得られる。」「〜を味わえる。」などで終わること。
   - \`evidence\` は「なぜなら、〇〇だからです。」にそのまま入るよう、必ず「〜ているから。」「〜があるから。」で終わり、この店舗固有の具体的な強みを根拠として明記すること。
5. 必ず以下のJSON形式のみを出力すること（コードブロック不要）：
{
  "slots": [
    {
      "title": "この店舗固有の強みを活かした切り口テーマ名（10〜22文字・末尾に『軸』）",
      "friction": "大手競合を利用していて感じるモヤモヤ・満たされない不満（45〜85文字）",
      "desired": "だからこそ手に入れたい、この店舗・企業ならではの理想状態（45〜85文字）",
      "target": "大手競合ではなく、あえてこの店舗を選びたくなる理想の顧客像（40〜80文字）",
      "outcome": "この店舗を選ぶことで手に入る具体的な嬉しい変化・成果（50〜95文字）",
      "evidence": "大手競合には真似できない、この店舗固有の具体的な根拠・なぜなら（50〜100文字）"
    }
  ]
}
※ slots配列は必ずちょうど5個出力すること。`;

  const userPrompt = `【業種】${industryFamily || "未指定"}
【企業・店舗名】${cleanName || "未指定"}
【所在地・住所】${companyAddress || "未指定"}
【想定される最大の大手競合・代替手段】${majorCompetitor || "この業種の大手チェーン・量販店・大手競合"}

【調査で得られた商品・サービス・事業の特徴】
${cleanBusiness || "（名称と業種から、大手競合にはない固有の強みを想定）"}

【オーナーの本音・ストーリー（入力がある場合、最優先で切り口・優先順位・ビコーズに反映すること）】
・過去（始めたきっかけ・創業の思い・これまでの歩み）：${String(storyPast || "").trim() || "（未入力）"}
・現状の困りごと（今の課題・競合との悩み）：${String(currentPain || "").trim() || "（未入力）"}
・未来（こうなりたい姿・来てほしい理想のお客様）：${String(futureVision || "").trim() || "（未入力）"}

【調査で発掘されたこの店舗固有の強み（ビコーズの種）】
${strengthsList}

【口コミ・紹介記事での評価ポイント】
${voicesList}

上記の具体的な強み・事実を1つずつ活かし、大手競合では絶対に真似できない「${cleanName || "この店舗"}が選ばれる5つの切り口」をJSONで生成してください。`;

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
