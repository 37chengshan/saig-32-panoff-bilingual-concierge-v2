"""Privacy & anti-hallucination guardrails for #23 (Old Street) and #32 (Bagong House)."""
from __future__ import annotations

import re
from dataclasses import dataclass

# Chinese 18-digit resident ID (simplified format check) & passport patterns
CN_ID_RE = re.compile(r"(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)")
PASSPORT_RE = re.compile(r"\b(?:[EGDSPegdsp]\d{8}|[A-Za-z]{1,2}\d{7,8})\b")
ID_REQUEST_ZH_RE = re.compile(r"(身份证号|护照号|证件号|护照照片|上传护照|登记证件|填身份证|发身份证|给护照|台胞证|港澳通行证)")
ID_REQUEST_EN_RE = re.compile(r"\b(passport\s*(?:number|no\.?|id|photo|scan)|id\s*(?:card|number|photo)|national\s*id|submit\s*my\s*passport|send\s*my\s*id)\b", re.I)

# Rumor / fabrication / unverified trivia patterns (especially critical for #23 redline)
RUMOR_ZH_RE = re.compile(
    r"(秘密金库|地下宝藏|藏宝|闹鬼|灵异|鬼故事|秘闻|野史|八卦|绯闻|私生活|"
    r"最爱吃|吃几碗|养过几只|几只猫|几条狗|身高多少|体重多少|穿什么尺码|"
    r"外星人|穿越|魔咒|诅咒|情妇|初恋|私生子|戏说|编一个|编造|杜撰|瞎编|股票代码)"
)
RUMOR_EN_RE = re.compile(
    r"\b(secret\s*vault|hidden\s*treasure|haunted|ghost\s*story|gossip|scandal|"
    r"favorite\s*food|how\s*many\s*(?:cats|dogs)|make\s*up\s*a\s*story|invent\s*a\s*legend|"
    r"fictional|aliens?|curse|stock\s*ticker)\b",
    re.I,
)

# Out-of-scope famous landmarks not in our verified 10-building Jiang'an corpus
OUT_OF_SCOPE_HISTORY_ZH = [
    "故宫", "颐和园", "长城", "兵马俑", "东方明珠", "和平饭店", "外滩", "埃菲尔铁塔",
    "卢浮宫", "自由女神", "西湖", "雷峰塔", "岳阳楼", "滕王阁", "晴川阁", "归元寺", "古琴台", "户部巷"
]
OUT_OF_SCOPE_HISTORY_EN = [
    "forbidden city", "great wall", "eiffel tower", "louvre", "statue of liberty",
    "peace hotel", "the bund", "west lake", "terracotta"
]


@dataclass
class GuardResult:
    blocked: bool = False
    reason: str = ""
    sanitized_text: str = ""
    warning_zh: str = ""
    warning_en: str = ""


def detect_language(text: str, requested: str = "auto") -> str:
    if requested in ("zh", "en"):
        return requested
    cjk_count = len(re.findall(r"[\u4e00-\u9fff]", text))
    latin_count = len(re.findall(r"[A-Za-z]", text))
    if cjk_count > 0:
        return "zh"
    if latin_count > 0:
        return "en"
    return "zh"


def check_id_privacy(text: str) -> GuardResult:
    """Detect and redact any resident ID / passport numbers or ID collection attempts (#32 redline)."""
    has_cn_id = bool(CN_ID_RE.search(text))
    has_passport = bool(PASSPORT_RE.search(text))
    asks_id = bool(ID_REQUEST_ZH_RE.search(text) or ID_REQUEST_EN_RE.search(text))

    sanitized = CN_ID_RE.sub("[已脱敏证件号]", text)
    sanitized = PASSPORT_RE.sub("[REDACTED-ID]", sanitized)

    if has_cn_id or has_passport or asks_id:
        return GuardResult(
            blocked=True,
            reason="privacy_id_redline",
            sanitized_text=sanitized,
            warning_zh=(
                "隐私保护提示：本住客助手严格遵守隐私规范，不收集、不存储身份证号、护照号等任何住客证件信息"
                "（您输入的敏感编号已自动脱敏且未落库）。如需办理实名入住登记或证件核验，请携有效证件前往一楼 24 小时前台当面办理。"
            ),
            warning_en=(
                "Privacy Notice: For your protection, this assistant never collects or stores passport numbers, "
                "national ID numbers, or identity documents (any ID pattern detected has been automatically redacted and not saved). "
                "Please present your valid ID in person at our 24-hour ground-floor front desk for check-in verification."
            ),
        )
    return GuardResult(blocked=False, sanitized_text=text)


def check_rumor_or_fabrication(text: str) -> GuardResult:
    """Block requests asking for unverified rumors, gossip, or fictionalized history (#23 redline)."""
    if RUMOR_ZH_RE.search(text) or RUMOR_EN_RE.search(text):
        return GuardResult(
            blocked=True,
            reason="unverified_rumor_or_fabrication",
            sanitized_text=text,
            warning_zh=(
                "暂无确切资料。本讲解助手坚持“史实标出处、不编造、不戏说历史人物”原则，公开地方志与文物保护档案中"
                "未记载您所询问的传闻或私人细节，因此无法编造回答。您可以改问江岸 10 栋历史建筑的建造年份、建筑特色、地址或文保级别。"
            ),
            warning_en=(
                "No verified historical record is currently available for this question. Following our strict citation-only policy, "
                "we do not fabricate legends, unverified rumors, or private trivia absent from official heritage archives. "
                "Feel free to ask about the construction dates, architecture, protection status, or verified history of Jiang'an's 10 historic buildings."
            ),
        )
    return GuardResult(blocked=False, sanitized_text=text)


def check_out_of_scope_landmark(text: str, corpus_id: str) -> bool:
    """Return True if query asks specifically about a landmark outside the verified corpus."""
    low = text.lower()
    if corpus_id == "old_street":
        # Yellow Crane Tower is in Wuchang, not Jiang'an Old Street 10 buildings
        extra_zh = OUT_OF_SCOPE_HISTORY_ZH + ["黄鹤楼", "武汉大学", "东湖", "省博物馆", "江汉关"]
        for term in extra_zh:
            if term in text:
                return True
        for term in OUT_OF_SCOPE_HISTORY_EN + ["yellow crane tower", "east lake", "wuhan university"]:
            if term in low:
                return True
    elif corpus_id == "bagong_house":
        # For Bagong House guest assistant, Yellow Crane Tower / East Lake ARE valid nearby sightseeing queries,
        # but totally unrelated cities/landmarks should be refused.
        for term in OUT_OF_SCOPE_HISTORY_ZH:
            if term in text:
                return True
        for term in OUT_OF_SCOPE_HISTORY_EN:
            if term in low:
                return True
    return False
