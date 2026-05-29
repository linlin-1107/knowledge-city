//! 地部分区：扩展名 + 文件名/正文片段关键词 —— 零网络、零 AI（与前端 ruleClassifier 对齐）

/// 建筑体量 1–5（小屋 → 摩天楼）
pub fn building_level(file_size_bytes: u64) -> i64 {
    if file_size_bytes < 10_000 {
        1
    } else if file_size_bytes < 100_000 {
        2
    } else if file_size_bytes < 1_000_000 {
        3
    } else if file_size_bytes < 10_000_000 {
        4
    } else {
        5
    }
}

fn ext_lower_with_dot(filename: &str) -> String {
    let lower = filename.to_lowercase();
    let ext = lower.rsplit_once('.').map(|(_, e)| e).unwrap_or("");
    if ext.is_empty() {
        String::new()
    } else {
        format!(".{ext}")
    }
}

/// 扩展名命中则返回分区 id；未命中返回 None
fn district_by_extension(ext_dot: &str) -> Option<&'static str> {
    Some(match ext_dot {
        ".py" | ".js" | ".ts" | ".go" | ".rs" | ".java" | ".cpp" | ".c" | ".tsx" | ".jsx"
        | ".kt" | ".swift" | ".cs" | ".rb" | ".php" | ".h" | ".docx" | ".pptx" | ".xlsx" => {
            "office"
        }
        ".pdf" | ".epub" | ".mobi" | ".md" | ".txt" => "library",
        ".mp3" | ".wav" | ".flac" | ".mid" | ".midi" | ".musicxml" | ".png" | ".jpg" | ".jpeg"
        | ".svg" | ".psd" | ".ai" | ".webp" | ".gif" | ".heic" => "artgallery",
        ".csv" | ".tsv" | ".json" | ".xml" => "datariver",
        ".url" | ".webloc" | ".html" | ".htm" => "observatory",
        _ => return None,
    })
}

fn keyword_district(filename: &str, content_snippet: &str) -> &'static str {
    let head: String = content_snippet.chars().take(500).collect();
    let text = format!("{filename} {head}");
    const RULES: &[(&str, &[&str])] = &[
        (
            "residential",
            &["日记", "感悟", "心情", "旅行", "照片", "生活", "recipe"],
        ),
        (
            "office",
            &[
                "代码", "算法", "接口", "部署", "需求", "合同", "报价", "会议纪要", "bug",
            ],
        ),
        (
            "artgallery",
            &["乐谱", "曲谱", "和声", "配色", "设计稿", "画", "排练"],
        ),
        (
            "library",
            &["论文", "摘要", "参考文献", "教材", "课件", "讲义", "定理"],
        ),
        ("datariver", &["数据集", "统计", "报表", "指标", "KPI"]),
        (
            "observatory",
            &["收藏", "书签", "稍后看", "inspiration"],
        ),
    ];
    let mut best = "residential";
    let mut best_score = 0usize;
    for (id, keywords) in RULES {
        let score = keywords.iter().filter(|kw| text.contains(**kw)).count();
        if score > best_score {
            best_score = score;
            best = id;
        }
    }
    best
}

fn district_display(id: &str) -> &'static str {
    match id {
        "residential" => "住宅区",
        "office" => "工作塔楼",
        "artgallery" => "艺术馆",
        "library" => "图书馆",
        "datariver" => "数据河流",
        "observatory" => "观星台",
        _ => "住宅区",
    }
}

fn material_for(district_id: &str, ext_dot: &str) -> &'static str {
    match district_id {
        "residential" => "warm_home",
        "office" => "metal_glass",
        "library" => "stone_library",
        "datariver" => "flow_wave",
        "observatory" => "steel_watch",
        "artgallery" => {
            if matches!(
                ext_dot,
                ".mp3" | ".wav" | ".flac" | ".mid" | ".midi" | ".musicxml"
            ) {
                "music_staff"
            } else {
                "canvas_wall"
            }
        }
        _ => "warm_home",
    }
}

/// 文件名 + 正文片段（建议 UTF-8 文本前 500 字；二进制可为空）→ 分区与材质
pub fn classify_file(filename: &str, content_snippet: &str) -> (&'static str, &'static str, &'static str) {
    let ext_dot = ext_lower_with_dot(filename);
    let district_id = if let Some(d) = district_by_extension(ext_dot.as_str()) {
        d
    } else {
        keyword_district(filename, content_snippet)
    };
    let district_name = district_display(district_id);
    let material_id = material_for(district_id, ext_dot.as_str());
    (district_id, district_name, material_id)
}

/// 六大分区 + 旧版 id 兼容（老存档仍可能为 tower / gallery / river / outpost）
pub fn district_anchor(district_id: &str) -> (f32, f32) {
    match district_id {
        "residential" => (-32.0, 14.0),
        "office" | "tower" => (22.0, 8.0),
        "artgallery" | "gallery" => (12.0, -26.0),
        "library" => (-18.0, -22.0),
        "datariver" | "river" => (-6.0, 34.0),
        "observatory" | "outpost" => (36.0, -32.0),
        _ => (0.0, 0.0),
    }
}

/// 槽位 → 网格坐标偏移（每格约 5 米）
pub fn slot_offset(slot: i64) -> (f32, f32) {
    let w = 7_i64;
    let gx = (slot % w) as f32;
    let gz = (slot / w) as f32;
    (gx * 5.2, gz * 5.2)
}
