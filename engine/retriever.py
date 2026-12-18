"""Hybrid BM25 (SQLite FTS5) + TF-IDF Cosine + Entity-Aware Grounded Q&A Retriever."""
from __future__ import annotations

import json
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import jieba
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from .privacy_guard import (
    check_id_privacy,
    check_out_of_scope_landmark,
    check_rumor_or_fabrication,
    detect_language,
)
from .schema import DB_PATH, get_connection, seed_corpora, tokenize_for_fts

# Recognized legitimate query intent cues when an entity is explicitly mentioned
VALID_HISTORY_INTENT_ZH = re.compile(
    r"(哪年|何时|什么时候|建|造|落成|始建|竣工|设计|谁|历史|故事|简介|介绍|背景|意义|事件|发生|"
    r"地址|在哪|位置|怎么去|保护|文保|级别|国保|省保|市保|遗存|遗产|风格|特点|建筑|外观|红砖|三角|"
    r"大巴公|小巴公|修缮|改造|活化|现在|用途|开放|参观|纪念馆|博物馆|旧址|故居|多少|全长|多长|几栋|哪些|讲讲|说说|是什么)"
)
VALID_HISTORY_INTENT_EN = re.compile(
    r"\b(when|where|who|what|why|how|built|build|constructed|completed|year|history|story|about|tell|"
    r"address|location|heritage|protect|status|level|architect|architecture|style|feature|brick|triangle|"
    r"restor|renov|now|today|open|visit|museum|memorial|significance|event|long|length|list|overview|explain)\b",
    re.I,
)

# Unverified quantitative/price/private queries that should not be guessed when not in corpus
UNVERIFIED_DETAIL_ZH = re.compile(
    r"(房价|多少钱一晚|门票多少钱|停车费多少|wifi密码|无线密码|门禁密码|老板电话|经理手机号|"
    r"身高|体重|几岁|结婚|离婚|存款|工资|租金多少|电梯有几部|空调品牌|床垫品牌|几楼有游泳池|游泳池|健身房开放)"
)
UNVERIFIED_DETAIL_EN = re.compile(
    r"\b(room\s*rate|price\s*per\s*night|how\s*much\s*(?:is\s*a\s*room|does\s*a\s*room\s*cost)|"
    r"wifi\s*password|wi-fi\s*password|door\s*code|swimming\s*pool|gym\s*hours|manager\s*phone|"
    r"mattress\s*brand|how\s*many\s*elevators)\b",
    re.I,
)

# Front-desk action intent cues for #32
HANDOFF_CUES_ZH = re.compile(r"(转人工|找人工|转前台|找前台|联系前台|叫车|接机|加床|婴儿床|报修|开票|发票|换房|投诉|延迟退房|行李寄存|人工客服)")
HANDOFF_CUES_EN = re.compile(r"\b(human|front\s*desk|reception|staff|speak\s*to|contact\s*desk|extra\s*bed|airport\s*pickup|invoice|receipt|repair|complaint|late\s*check)\b", re.I)


@dataclass
class CorpusIndex:
    corpus_id: str
    cards: list[dict[str, Any]]
    buildings: list[dict[str, Any]]
    vectorizer_char: TfidfVectorizer
    matrix_char: Any
    vectorizer_word: TfidfVectorizer
    matrix_word: Any


class GroundedQAEngine:
    def __init__(self, db_path: Path = DB_PATH) -> None:
        self.db_path = db_path
        if not self.db_path.exists():
            seed_corpora(self.db_path)
        self.indices: dict[str, CorpusIndex] = {}
        self._load_indices()

    def _load_indices(self) -> None:
        conn = get_connection(self.db_path)
        cur = conn.cursor()
        corpora = [row[0] for row in cur.execute("SELECT DISTINCT corpus_id FROM fact_cards").fetchall()]
        for corpus_id in corpora:
            b_rows = cur.execute("SELECT * FROM buildings WHERE corpus_id = ?", (corpus_id,)).fetchall()
            buildings = []
            for r in b_rows:
                buildings.append(
                    {
                        "id": r["id"],
                        "name_zh": r["name_zh"],
                        "name_en": r["name_en"],
                        "aliases": json.loads(r["aliases_json"]),
                        "address_zh": r["address_zh"],
                        "address_en": r["address_en"],
                        "year": r["year"],
                        "protection_zh": r["protection_zh"],
                        "protection_en": r["protection_en"],
                        "sample_questions_zh": json.loads(r["samples_zh_json"]),
                        "sample_questions_en": json.loads(r["samples_en_json"]),
                    }
                )

            c_rows = cur.execute("SELECT * FROM fact_cards WHERE corpus_id = ?", (corpus_id,)).fetchall()
            cards = []
            docs_char = []
            docs_word = []
            for r in c_rows:
                kw_zh = json.loads(r["keywords_zh_json"])
                kw_en = json.loads(r["keywords_en_json"])
                citations = json.loads(r["citations_json"])
                card = {
                    "id": r["id"],
                    "corpus_id": r["corpus_id"],
                    "entity_id": r["entity_id"],
                    "topic": r["topic"],
                    "keywords_zh": kw_zh,
                    "keywords_en": kw_en,
                    "answer_zh": r["answer_zh"],
                    "answer_en": r["answer_en"],
                    "citations": citations,
                }
                cards.append(card)
                raw_text = " ".join(kw_zh * 3) + " " + r["answer_zh"] + " " + " ".join(kw_en * 3) + " " + r["answer_en"]
                docs_char.append(raw_text.lower())
                docs_word.append(tokenize_for_fts(raw_text))

            vec_char = TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 4), sublinear_tf=True)
            mat_char = vec_char.fit_transform(docs_char)
            vec_word = TfidfVectorizer(token_pattern=r"(?u)\b\w+\b", sublinear_tf=True)
            mat_word = vec_word.fit_transform(docs_word)

            self.indices[corpus_id] = CorpusIndex(
                corpus_id=corpus_id,
                cards=cards,
                buildings=buildings,
                vectorizer_char=vec_char,
                matrix_char=mat_char,
                vectorizer_word=vec_word,
                matrix_word=mat_word,
            )
        conn.close()

    def _match_entity(self, query: str, idx: CorpusIndex, explicit_building_id: str | None) -> str | None:
        if explicit_building_id:
            return explicit_building_id
        q_low = query.lower()
        # Sort aliases by length descending to prefer specific names over short substrings
        best_entity = None
        best_len = 0
        for b in idx.buildings:
            for alias in b["aliases"]:
                al = alias.lower()
                if al in q_low and len(al) > best_len:
                    best_entity = b["id"]
                    best_len = len(al)
        # Also detect non-listed street entities in old_street
        if not best_entity and idx.corpus_id == "old_street":
            for alias, eid in [
                ("黎黄陂路", "lihuangpi_road"),
                ("lihuangpi", "lihuangpi_road"),
                ("咸安坊", "xiananfang"),
                ("xiananfang", "xiananfang"),
                ("xian'anfang", "xiananfang"),
            ]:
                if alias in q_low:
                    return eid
        return best_entity

    def _fts_scores(self, corpus_id: str, query: str) -> dict[str, float]:
        tokens = [t for t in tokenize_for_fts(query).split() if len(t) >= 2 or re.match(r"[\u4e00-\u9fff]", t)]
        if not tokens:
            return {}
        fts_query = " OR ".join(f'"{t.replace(chr(34), "")}"' for t in tokens[:14])
        conn = get_connection(self.db_path)
        scores: dict[str, float] = {}
        try:
            rows = conn.execute(
                """
                SELECT card_id, bm25(fact_fts) AS rank_score
                FROM fact_fts
                WHERE corpus_id = ? AND fact_fts MATCH ?
                ORDER BY rank_score ASC
                LIMIT 10
                """,
                (corpus_id, fts_query),
            ).fetchall()
            for rank_idx, row in enumerate(rows):
                # Convert BM25 rank order into normalized RRF contribution
                scores[row["card_id"]] = 1.0 / (rank_idx + 2.0)
        except Exception:
            pass
        finally:
            conn.close()
        return scores

    def _keyword_overlap(self, query: str, card: dict[str, Any]) -> float:
        q_low = query.lower()
        hits = 0.0
        for kw in card["keywords_zh"]:
            if kw.lower() in q_low:
                hits += 1.6 if len(kw) >= 3 else 1.2
        for kw in card["keywords_en"]:
            kw_low = kw.lower()
            if " " in kw_low:
                if kw_low in q_low:
                    hits += 1.8
            else:
                if re.search(rf"\b{re.escape(kw_low)}\b", q_low):
                    hits += 1.3
        return min(hits / 2.6, 1.0)

    def _log_qa(self, corpus_id: str, sanitized_query: str, lang: str, answered: bool, card_id: str | None, confidence: float) -> None:
        conn = get_connection(self.db_path)
        conn.execute(
            """
            INSERT INTO qa_logs (corpus_id, query_sanitized, lang, answered, card_id, confidence, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                corpus_id,
                sanitized_query[:300],
                lang,
                1 if answered else 0,
                card_id,
                round(confidence, 4),
                datetime.now(timezone.utc).isoformat(),
            ),
        )
        conn.commit()
        conn.close()

    def _refusal_response(
        self,
        corpus_id: str,
        lang: str,
        reason: str,
        sanitized_query: str,
        confidence: float = 0.0,
        custom_zh: str | None = None,
        custom_en: str | None = None,
        privacy_warning: str | None = None,
        suggest_handoff: bool = False,
    ) -> dict[str, Any]:
        if corpus_id == "old_street":
            default_zh = (
                "暂无确切资料。当前核验档案仅收录江岸历史风貌区 10 栋公开文保建筑及黎黄陂路、咸安坊的官方史料，"
                "未查到与该问题直接对应的确切记录，本助手不会编造史实。您可点击下方建筑卡片查看已核验的讲解内容。"
            )
            default_en = (
                "No verified historical record is currently available for this question. Our archive strictly covers "
                "official public records for 10 historic buildings in Wuhan's Jiang'an District plus Lihuangpi Road and Xian'anfang, "
                "and we do not fabricate unverified details."
            )
        else:
            default_zh = (
                "暂无确切资料。当前住客知识库未收录该具体项目的实时政策或细节，为避免提供不准确信息，请点击「一键转前台」"
                "由 24 小时前台工作人员为您现场核实并回复。"
            )
            default_en = (
                "No verified record is currently available for that specific detail. Rather than guessing, please tap "
                "'Contact Front Desk' and our 24-hour reception team will confirm and assist you right away."
            )
            suggest_handoff = True

        answer = (custom_en if lang == "en" else custom_zh) or (default_en if lang == "en" else default_zh)
        self._log_qa(corpus_id, sanitized_query, lang, False, None, confidence)
        return {
            "answered": False,
            "refusal_reason": reason,
            "lang": lang,
            "corpus_id": corpus_id,
            "answer": answer,
            "answer_zh": custom_zh or default_zh,
            "answer_en": custom_en or default_en,
            "card_id": None,
            "entity_id": None,
            "citations": [],
            "confidence": round(confidence, 4),
            "privacy_warning": privacy_warning,
            "suggest_handoff": suggest_handoff,
        }

    def ask(
        self,
        corpus_id: str,
        query: str,
        lang: str = "auto",
        building_id: str | None = None,
    ) -> dict[str, Any]:
        if corpus_id not in self.indices:
            raise ValueError(f"Unknown corpus_id: {corpus_id}")

        raw_query = (query or "").strip()
        detected_lang = detect_language(raw_query, lang)

        if not raw_query:
            return self._refusal_response(corpus_id, detected_lang, "empty_query", "")

        # 1. Privacy Redline Check (#32: never collect ID/passport info)
        privacy = check_id_privacy(raw_query)
        if privacy.blocked:
            return self._refusal_response(
                corpus_id=corpus_id,
                lang=detected_lang,
                reason=privacy.reason,
                sanitized_query=privacy.sanitized_text,
                custom_zh=privacy.warning_zh,
                custom_en=privacy.warning_en,
                privacy_warning=privacy.warning_en if detected_lang == "en" else privacy.warning_zh,
                suggest_handoff=(corpus_id == "bagong_house"),
            )

        # 2. Rumor / Fabrication Check (#23 anti-fabrication redline)
        rumor = check_rumor_or_fabrication(raw_query)
        if rumor.blocked:
            return self._refusal_response(
                corpus_id=corpus_id,
                lang=detected_lang,
                reason=rumor.reason,
                sanitized_query=raw_query,
                custom_zh=rumor.warning_zh,
                custom_en=rumor.warning_en,
                suggest_handoff=False,
            )

        # 3. Unverified operational trivia / pricing / password guard
        if UNVERIFIED_DETAIL_ZH.search(raw_query) or UNVERIFIED_DETAIL_EN.search(raw_query):
            return self._refusal_response(
                corpus_id=corpus_id,
                lang=detected_lang,
                reason="unverified_specific_detail",
                sanitized_query=raw_query,
                suggest_handoff=(corpus_id == "bagong_house"),
            )

        # 4. Out-of-scope landmark guard
        if check_out_of_scope_landmark(raw_query, corpus_id):
            return self._refusal_response(
                corpus_id=corpus_id,
                lang=detected_lang,
                reason="out_of_scope_landmark",
                sanitized_query=raw_query,
                suggest_handoff=(corpus_id == "bagong_house"),
            )

        idx = self.indices[corpus_id]
        matched_entity = self._match_entity(raw_query, idx, building_id)

        # If an entity is matched in old_street, check that the user isn't asking a completely unrecorded facet
        if corpus_id == "old_street" and matched_entity and not building_id:
            has_valid_intent = bool(
                VALID_HISTORY_INTENT_ZH.search(raw_query)
                or VALID_HISTORY_INTENT_EN.search(raw_query)
                or len(raw_query) <= 10  # short entity name lookup like "巴公房子" or "Pinghe Packing Plant"
            )
            if not has_valid_intent:
                return self._refusal_response(
                    corpus_id=corpus_id,
                    lang=detected_lang,
                    reason="unverified_entity_facet",
                    sanitized_query=raw_query,
                )

        # 5. Hybrid Retrieval: Char TF-IDF + Word TF-IDF + SQLite FTS5 BM25 + Keyword Overlap + Entity Lock
        q_char_vec = idx.vectorizer_char.transform([raw_query.lower()])
        sim_char = cosine_similarity(q_char_vec, idx.matrix_char).flatten()

        q_word_vec = idx.vectorizer_word.transform([tokenize_for_fts(raw_query)])
        sim_word = cosine_similarity(q_word_vec, idx.matrix_word).flatten()

        fts_map = self._fts_scores(corpus_id, raw_query)

        scored: list[tuple[float, dict[str, Any]]] = []
        for i, card in enumerate(idx.cards):
            kw_score = self._keyword_overlap(raw_query, card)
            fts_score = fts_map.get(card["id"], 0.0)
            entity_boost = 0.0
            if matched_entity:
                if card["entity_id"] == matched_entity:
                    entity_boost = 0.42
                else:
                    entity_boost = -0.25

            score = (
                0.32 * float(sim_char[i])
                + 0.28 * float(sim_word[i])
                + 0.25 * kw_score
                + 0.15 * fts_score
                + entity_boost
            )
            scored.append((score, card))

        scored.sort(key=lambda x: x[0], reverse=True)
        best_score, best_card = scored[0]

        # Strict acceptance threshold: higher when no entity was matched
        threshold = 0.26 if matched_entity else 0.22
        if best_score < threshold:
            return self._refusal_response(
                corpus_id=corpus_id,
                lang=detected_lang,
                reason="low_confidence_no_record",
                sanitized_query=raw_query,
                confidence=max(best_score, 0.0),
                suggest_handoff=(corpus_id == "bagong_house"),
            )

        # Ensure every returned historical/policy answer carries verified citations
        citations = best_card["citations"]
        if not citations:
            return self._refusal_response(
                corpus_id=corpus_id,
                lang=detected_lang,
                reason="missing_citation",
                sanitized_query=raw_query,
                confidence=best_score,
            )

        suggest_handoff = False
        if corpus_id == "bagong_house":
            if best_card["topic"] == "frontdesk_services" or HANDOFF_CUES_ZH.search(raw_query) or HANDOFF_CUES_EN.search(raw_query):
                suggest_handoff = True

        answer_text = best_card["answer_en"] if detected_lang == "en" else best_card["answer_zh"]
        self._log_qa(corpus_id, raw_query, detected_lang, True, best_card["id"], best_score)

        return {
            "answered": True,
            "refusal_reason": None,
            "lang": detected_lang,
            "corpus_id": corpus_id,
            "answer": answer_text,
            "answer_zh": best_card["answer_zh"],
            "answer_en": best_card["answer_en"],
            "card_id": best_card["id"],
            "entity_id": best_card["entity_id"],
            "topic": best_card["topic"],
            "citations": citations,
            "confidence": round(min(best_score, 0.99), 4),
            "privacy_warning": None,
            "suggest_handoff": suggest_handoff,
        }

    def list_buildings(self, corpus_id: str = "old_street") -> list[dict[str, Any]]:
        return self.indices[corpus_id].buildings

    def list_sources(self, corpus_id: str | None = None) -> list[dict[str, Any]]:
        rows = []
        seen = set()
        target_corpora = [corpus_id] if corpus_id else list(self.indices.keys())
        for cid in target_corpora:
            if cid not in self.indices:
                continue
            for card in self.indices[cid].cards:
                for cit in card["citations"]:
                    key = (cid, card["entity_id"], cit["title"], cit["ref"])
                    if key in seen:
                        continue
                    seen.add(key)
                    rows.append(
                        {
                            "corpus_id": cid,
                            "card_id": card["id"],
                            "entity_id": card["entity_id"],
                            "title": cit["title"],
                            "org": cit["org"],
                            "ref": cit["ref"],
                            "verified_type": cit["verified_type"],
                        }
                    )
        return rows
