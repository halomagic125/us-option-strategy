// Supabase Edge Function: trigger-update
// 供已登入使用者從前端一鍵觸發 GitHub Actions (daily_update.yml) 即時抓取選擇權策略
//
// 部署前請於 Supabase Dashboard -> Edge Functions -> Secrets 設定：
// - GITHUB_PAT: GitHub Fine-grained Personal Access Token（僅需授權此 repo 的 Actions: Read and write）
// （選填）GITHUB_REPO: 預設為 halomagic125/us-option-strategy
// （選填）GITHUB_WORKFLOW_ID: 預設為 daily_update.yml
// （選填）GITHUB_REF: 預設為 main

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: '僅支援 POST 請求' }, 405);
  }

  try {
    // 1. 驗證呼叫者必須為已登入的 Supabase 使用者
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: '未提供登入驗證憑證，請重新登入後再試。' }, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return jsonResponse({ error: '登入驗證已失效，請重新登入後再試。' }, 401);
    }

    // 2. 檢查後端 GitHub PAT 設定
    const githubPat = (Deno.env.get('GITHUB_PAT') ?? '').trim();
    if (!githubPat) {
      return jsonResponse(
        {
          error:
            'Supabase Edge Function 尚未設定 GITHUB_PAT Secret，請先至 Supabase 後台新增後再試。',
        },
        500
      );
    }

    const githubRepo = (Deno.env.get('GITHUB_REPO') ?? 'halomagic125/us-option-strategy').trim();
    const workflowId = (Deno.env.get('GITHUB_WORKFLOW_ID') ?? 'daily_update.yml').trim();
    const githubRef = (Deno.env.get('GITHUB_REF') ?? 'main').trim();

    // 3. 解析並嚴格驗證美股代號清單
    const payload = await req.json().catch(() => ({}));
    const rawTickers = typeof payload?.tickers === 'string' ? payload.tickers : '';
    const tickerList = Array.from(
      new Set(
        rawTickers
          .split(',')
          .map((t: string) => t.trim().toUpperCase())
          .filter(Boolean)
      )
    );

    if (tickerList.length > 20) {
      return jsonResponse({ error: '單次即時抓取最多支援 20 檔標的。' }, 400);
    }

    for (const ticker of tickerList) {
      if (!/^[A-Z0-9.\-^]{1,12}$/.test(ticker)) {
        return jsonResponse({ error: `美股代號格式不正確：${ticker}` }, 400);
      }
    }

    const normalizedTickers = tickerList.join(',');

    // 4. 觸發 GitHub Actions workflow_dispatch
    const dispatchUrl = `https://api.github.com/repos/${githubRepo}/actions/workflows/${workflowId}/dispatches`;
    const ghResp = await fetch(dispatchUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${githubPat}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
        'User-Agent': 'us-option-strategy-supabase-edge',
      },
      body: JSON.stringify({
        ref: githubRef,
        inputs: {
          tickers: normalizedTickers,
        },
      }),
    });

    if (!ghResp.ok) {
      const errText = await ghResp.text().catch(() => '');
      return jsonResponse(
        {
          error: `觸發 GitHub Actions 失敗（HTTP ${ghResp.status}），請確認 GITHUB_PAT 具備 Actions: Read and write 權限。`,
          details: errText.slice(0, 300),
        },
        502
      );
    }

    return jsonResponse({
      ok: true,
      tickers: normalizedTickers,
      message: normalizedTickers
        ? `已觸發 ${normalizedTickers} 即時抓取，背景計算約需 30～60 秒。`
        : '已觸發全體觀察清單即時抓取，背景計算約需 30～60 秒。',
    });
  } catch (err) {
    return jsonResponse(
      { error: `觸發即時抓取時發生未預期錯誤：${err instanceof Error ? err.message : String(err)}` },
      500
    );
  }
});
