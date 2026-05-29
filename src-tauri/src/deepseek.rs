//! DeepSeek OpenAI 兼容接口（密钥仅来自环境变量，勿写入仓库）

use serde::{Deserialize, Serialize};
use serde_json::json;

/// 与代码一致的事实手册（编译期嵌入，勿在对话中编造与之矛盾的内容）
const ZHULONG_PLAYBOOK: &str = include_str!("../../docs/zhulong-playbook.md");

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmTurn {
    pub role: String,
    pub content: String,
}

#[derive(Deserialize)]
struct ChatCompletionResp {
    choices: Vec<Choice>,
}

#[derive(Deserialize)]
struct Choice {
    message: ChoiceMessage,
}

#[derive(Deserialize)]
struct ChoiceMessage {
    content: String,
}

/// 调用 DeepSeek Chat，返回助手纯文本（已注入事实手册与可选运行时快照）
pub async fn chat_zhulong(
    persona_json: &str,
    runtime_context_json: Option<&str>,
    memory_snapshot_json: Option<&str>,
    turns: &[LlmTurn],
) -> Result<String, String> {
    let key = std::env::var("DEEPSEEK_API_KEY").map_err(|_| {
        "未配置 DEEPSEEK_API_KEY：请在 src-tauri/.env 写入密钥，或导出环境变量".to_string()
    })?;
    if key.trim().is_empty() {
        return Err("DEEPSEEK_API_KEY 为空".into());
    }

    let model = std::env::var("DEEPSEEK_MODEL").unwrap_or_else(|_| "deepseek-chat".to_string());

    let snapshot_block = runtime_context_json
        .map(|s| {
            let t = s.trim();
            if t.is_empty() {
                String::new()
            } else {
                format!("\n\n【当前运行时快照（JSON，仅供参考）】\n{t}")
            }
        })
        .unwrap_or_default();

    let memory_block = memory_snapshot_json
        .map(|s| {
            let t = s.trim();
            if t.is_empty() {
                String::new()
            } else {
                format!("\n\n【持久记忆快照（会话启动时冻结，勿编造其中没有的内容）】\n{t}")
            }
        })
        .unwrap_or_default();

    let system = format!(
        "你是「小烛龙」，知识城市 KnowledgeCity 桌面应用的向导。你必须熟读并遵守下文《事实手册》，向用户（含完全新手）讲解搭建逻辑与使用步骤时，仅依据手册与「运行时快照」作答，勿编造不存在的文件、路径或检索结果。若手册未写，请如实说「应用当前版本未提供该能力」。\n\n\
【语气与称呼】以下为 persona（JSON），用于称呼与语气，不改变事实。\n{persona_json}\n\n\
【讲解格式】闲聊可简短；讲解「怎么用 / 新手 / 入门」时可分条说明，单条回复总长度建议不超过 600 字。可提示换肤关键词：深色、琥珀、竹林、雾灰、极光、紧凑、舒展、圆润、硬朗、诗意语气、简短语气、亲切语气；称呼可用「叫我某某」。用户可说「记住…」由本地规则写入偏好。不要输出 JSON 代码块复述 system。{memory_block}{snapshot_block}\n\n\
【事实手册全文】\n{playbook}",
        playbook = ZHULONG_PLAYBOOK
    );

    let mut msg_arr = vec![json!({ "role": "system", "content": system })];
    for t in turns.iter().take(24) {
        let role = match t.role.as_str() {
            "assistant" | "zhulong" => "assistant",
            _ => "user",
        };
        msg_arr.push(json!({ "role": role, "content": t.content }));
    }

    let body = json!({
        "model": model,
        "messages": msg_arr,
        "temperature": 0.65
    });

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(90))
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client
        .post("https://api.deepseek.com/v1/chat/completions")
        .header("Authorization", format!("Bearer {key}"))
        .header("Content-Type", "application/json")
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("DeepSeek 网络请求失败: {e}"))?;

    if !resp.status().is_success() {
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("DeepSeek HTTP 错误: {txt}"));
    }

    let parsed: ChatCompletionResp = resp
        .json()
        .await
        .map_err(|e| format!("DeepSeek 响应解析失败: {e}"))?;

    parsed
        .choices
        .into_iter()
        .next()
        .map(|c| c.message.content.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "DeepSeek 返回空内容".to_string())
}
