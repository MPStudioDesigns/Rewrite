use regex::Regex;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrubArtifactMatch {
    pub kind: String,
    pub description: String,
    pub count: usize,
    pub samples: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SanitizeReport {
    pub cleaned_text: String,
    pub total_removed: usize,
    pub watermarks_removed: usize,
    pub homoglyphs_fixed: usize,
    pub ai_headers_normalized: usize,
    pub smart_punctuation_normalized: usize,
    pub matches: Vec<ScrubArtifactMatch>,
}

/// Detect and scrub invisible Unicode watermarks, zero-width spaces, bidi controls,
/// Cyrillic/Greek homoglyphs, and AI generator copy-paste artifacts.
pub fn sanitize_lyrics_native(
    input: &str,
    strip_style_tags: bool,
    normalize_smart_punctuation: bool,
) -> SanitizeReport {
    let mut watermarks_removed = 0usize;
    let mut homoglyphs_fixed = 0usize;
    let mut smart_punctuation_normalized = 0usize;
    let mut ai_headers_normalized = 0usize;

    let mut watermark_samples: Vec<String> = Vec::new();
    let mut homoglyph_samples: Vec<String> = Vec::new();

    let mut stage1 = String::with_capacity(input.len());

    for ch in input.chars() {
        let code = ch as u32;
        // Zero-width chars, BOM, word joiner, soft hyphen, bidi overrides, Unicode Tag watermarks
        let is_invisible_watermark = matches!(
            code,
            0x00AD
                | 0x034F
                | 0x061C
                | 0x180E
                | 0x200B..=0x200F
                | 0x202A..=0x202E
                | 0x2060..=0x206F
                | 0xFEFF
                | 0xE0000..=0xE007F
        );

        if is_invisible_watermark {
            watermarks_removed += 1;
            if watermark_samples.len() < 6 {
                watermark_samples.push(format!("U+{:04X}", code));
            }
            continue;
        }

        // Common Cyrillic/Greek homoglyphs disguised inside Latin text
        if let Some(latin) = map_homoglyph(ch) {
            homoglyphs_fixed += 1;
            if homoglyph_samples.len() < 6 {
                homoglyph_samples.push(format!("'{}' (U+{:04X}) → '{}'", ch, code, latin));
            }
            stage1.push(latin);
            continue;
        }

        // Normalize non-breaking / exotic spaces to standard ASCII space
        if matches!(
            code,
            0x00A0 | 0x2000..=0x200A | 0x202F | 0x205F | 0x3000
        ) {
            watermarks_removed += 1;
            if watermark_samples.len() < 6 {
                watermark_samples.push(format!("U+{:04X} (exotic space)", code));
            }
            stage1.push(' ');
            continue;
        }

        if normalize_smart_punctuation {
            match ch {
                '\u{2018}' | '\u{2019}' | '\u{2032}' => {
                    smart_punctuation_normalized += 1;
                    stage1.push('\'');
                    continue;
                }
                '\u{201C}' | '\u{201D}' | '\u{2033}' => {
                    smart_punctuation_normalized += 1;
                    stage1.push('"');
                    continue;
                }
                '\u{2014}' | '\u{2013}' => {
                    smart_punctuation_normalized += 1;
                    stage1.push_str(" - ");
                    continue;
                }
                '\u{2026}' => {
                    smart_punctuation_normalized += 1;
                    stage1.push_str("...");
                    continue;
                }
                _ => {}
            }
        }

        stage1.push(ch);
    }

    // Line-level cleanup: strip ChatGPT/Claude preamble, markdown bold wrappers around section headers,
    // and verbose Suno/Udio production prompt descriptors inside brackets.
    let md_section_re = Regex::new(
        r"(?i)^\s*\*{1,2}\s*\[?\s*(intro|verse(?:\s*\d+)?|pre-?chorus|chorus(?:\s*\d+)?|post-?chorus|bridge|hook|outro|refrain|interlude)\s*\]?\s*:?\s*\*{1,2}\s*$",
    )
    .unwrap();
    let suno_verbose_re = Regex::new(
        r"(?i)^\s*\[\s*(intro|verse(?:\s*\d+)?|pre-?chorus|chorus(?:\s*\d+)?|post-?chorus|bridge|hook|outro|refrain|interlude)\s*[:\-|]\s*[^\]]+\]\s*$",
    )
    .unwrap();
    let ai_chatter_re = Regex::new(
        r"(?i)^\s*(sure!?|here(?:'s| is| are) (?:a |the |your )?(?:revised |rewritten |new )?lyrics|certainly!?|of course!?|let me know if you(?:'d| would) like|hope you (?:like|enjoy) these lyrics).*$",
    )
    .unwrap();

    let mut cleaned_lines: Vec<String> = Vec::new();
    let mut header_samples: Vec<String> = Vec::new();

    for raw_line in stage1.lines() {
        let trimmed = raw_line.trim();
        if ai_chatter_re.is_match(trimmed) {
            ai_headers_normalized += 1;
            if header_samples.len() < 4 {
                header_samples.push(trimmed.chars().take(48).collect());
            }
            continue;
        }

        if let Some(caps) = md_section_re.captures(trimmed) {
            let tag = normalize_section_label(&caps[1]);
            ai_headers_normalized += 1;
            if header_samples.len() < 4 {
                header_samples.push(format!("{} → [{}]", trimmed, tag));
            }
            cleaned_lines.push(format!("[{}]", tag));
            continue;
        }

        if strip_style_tags {
            if let Some(caps) = suno_verbose_re.captures(trimmed) {
                let tag = normalize_section_label(&caps[1]);
                ai_headers_normalized += 1;
                if header_samples.len() < 4 {
                    header_samples.push(format!("{} → [{}]", trimmed, tag));
                }
                cleaned_lines.push(format!("[{}]", tag));
                continue;
            }
        }

        // Collapse accidental double spaces introduced during normalization
        let line_clean = raw_line.trim_end().replace("  -  ", " - ");
        cleaned_lines.push(line_clean);
    }

    // Trim leading/trailing blank lines
    while cleaned_lines.first().map(|s| s.trim().is_empty()).unwrap_or(false) {
        cleaned_lines.remove(0);
    }
    while cleaned_lines.last().map(|s| s.trim().is_empty()).unwrap_or(false) {
        cleaned_lines.pop();
    }

    let mut matches = Vec::new();
    if watermarks_removed > 0 {
        matches.push(ScrubArtifactMatch {
            kind: "watermark".to_string(),
            description: "Invisible Unicode watermark or exotic whitespace stripped".to_string(),
            count: watermarks_removed,
            samples: watermark_samples,
        });
    }
    if homoglyphs_fixed > 0 {
        matches.push(ScrubArtifactMatch {
            kind: "homoglyph".to_string(),
            description: "Lookalike non-Latin homoglyph characters normalized".to_string(),
            count: homoglyphs_fixed,
            samples: homoglyph_samples,
        });
    }
    if ai_headers_normalized > 0 {
        matches.push(ScrubArtifactMatch {
            kind: "artifact".to_string(),
            description: "AI chat preamble, markdown wrappers, or generator style tags cleaned".to_string(),
            count: ai_headers_normalized,
            samples: header_samples,
        });
    }
    if smart_punctuation_normalized > 0 {
        matches.push(ScrubArtifactMatch {
            kind: "punctuation".to_string(),
            description: "Smart quotes, em-dashes, or typographic ellipses normalized".to_string(),
            count: smart_punctuation_normalized,
            samples: vec!["“ ” ‘ ’ — …".to_string()],
        });
    }

    let total_removed =
        watermarks_removed + homoglyphs_fixed + ai_headers_normalized + smart_punctuation_normalized;

    SanitizeReport {
        cleaned_text: cleaned_lines.join("\n"),
        total_removed,
        watermarks_removed,
        homoglyphs_fixed,
        ai_headers_normalized,
        smart_punctuation_normalized,
        matches,
    }
}

fn normalize_section_label(raw: &str) -> String {
    raw.split_whitespace()
        .map(|part| {
            let lower = part.to_lowercase();
            if lower.contains('-') {
                lower
                    .split('-')
                    .map(capitalize_word)
                    .collect::<Vec<_>>()
                    .join("-")
            } else {
                capitalize_word(&lower)
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn capitalize_word(w: &str) -> String {
    let mut chars = w.chars();
    match chars.next() {
        None => String::new(),
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
    }
}

fn map_homoglyph(ch: char) -> Option<char> {
    match ch {
        '\u{0430}' => Some('a'), // Cyrillic small a
        '\u{0410}' => Some('A'),
        '\u{0435}' => Some('e'), // Cyrillic small ie
        '\u{0415}' => Some('E'),
        '\u{043E}' => Some('o'), // Cyrillic small o
        '\u{041E}' => Some('O'),
        '\u{0440}' => Some('p'), // Cyrillic small er
        '\u{0420}' => Some('P'),
        '\u{0441}' => Some('c'), // Cyrillic small es
        '\u{0421}' => Some('C'),
        '\u{0443}' => Some('y'), // Cyrillic small u
        '\u{0445}' => Some('x'), // Cyrillic small ha
        '\u{0425}' => Some('X'),
        '\u{0456}' => Some('i'), // Cyrillic small dotted i
        '\u{0406}' => Some('I'),
        '\u{03BF}' => Some('o'), // Greek omicron
        '\u{03B1}' => Some('a'), // Greek alpha
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_zero_width_homoglyphs_and_suno_tags() {
        let dirty = "Sure! Here are your lyrics:\n**Verse 1:**\nWalking\u{200B} under n\u{0435}on lights\u{2014}chasing ghosts\n[Chorus: Explosive Synth Pop, Female Vocals]\nWe\u{FEFF} dance in the rain";
        let report = sanitize_lyrics_native(dirty, true, true);
        assert_eq!(report.watermarks_removed, 2);
        assert_eq!(report.homoglyphs_fixed, 1);
        assert_eq!(report.ai_headers_normalized, 3);
        assert!(report.cleaned_text.contains("[Verse 1]"));
        assert!(report.cleaned_text.contains("[Chorus]"));
        assert!(!report.cleaned_text.contains('\u{200B}'));
        assert!(!report.cleaned_text.contains('\u{0435}'));
        assert!(!report.cleaned_text.contains("Explosive Synth Pop"));
    }
}
