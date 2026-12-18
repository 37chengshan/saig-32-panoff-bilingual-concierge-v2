"""SQLite schema & seeding for item52 shared Q&A engine (FTS5 + Handoff Tickets)."""
from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any

import jieba

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
DB_PATH = DATA_DIR / "knowledge_base.db"

# Register Jiang'an heritage & hotel proper nouns into jieba dictionary
CUSTOM_TERMS = [
    "巴公房子", "大巴公", "小巴公", "巴诺夫", "巴公邸", "武汉风貌巴公邸酒店",
    "黎黄陂路", "咸安坊", "鄱阳街", "洞庭街", "兰陵路", "沿江大道", "胜利街", "青岛路",
    "宋庆龄", "华俄道胜银行", "八七会议", "八七会议会址", "怡和新房",
    "詹天佑", "詹天佑故居", "平和打包厂", "平和洋行",
    "新四军", "新四军军部旧址", "中共中央机关旧址", "四民街",
    "汇丰银行", "汉口东正教堂", "阿列克桑德涅夫堂", "美国海军青年会",
    "万里茶道", "东方茶港", "大智路", "江汉路", "武汉关", "汉口江滩",
    "延迟退房", "提前入住", "行李寄存", "转前台", "转人工", "全国重点文物保护单位", "湖北省文物保护单位",
]
for _term in CUSTOM_TERMS:
    jieba.add_word(_term)


def tokenize_for_fts(text: str) -> str:
    """Tokenize mixed Chinese/English text into space-separated tokens for SQLite FTS5."""
    tokens = [t.strip().lower() for t in jieba.cut_for_search(text) if t.strip()]
    return " ".join(tokens)


def get_connection(db_path: Path = DB_PATH) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    return conn


def init_db(db_path: Path = DB_PATH) -> None:
    conn = get_connection(db_path)
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE TABLE IF NOT EXISTS buildings (
            id TEXT PRIMARY KEY,
            corpus_id TEXT NOT NULL,
            name_zh TEXT NOT NULL,
            name_en TEXT NOT NULL,
            aliases_json TEXT NOT NULL,
            address_zh TEXT NOT NULL,
            address_en TEXT NOT NULL,
            year TEXT NOT NULL,
            protection_zh TEXT NOT NULL,
            protection_en TEXT NOT NULL,
            samples_zh_json TEXT NOT NULL,
            samples_en_json TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS fact_cards (
            id TEXT PRIMARY KEY,
            corpus_id TEXT NOT NULL,
            entity_id TEXT NOT NULL,
            topic TEXT NOT NULL,
            keywords_zh_json TEXT NOT NULL,
            keywords_en_json TEXT NOT NULL,
            answer_zh TEXT NOT NULL,
            answer_en TEXT NOT NULL,
            citations_json TEXT NOT NULL
        );

        CREATE VIRTUAL TABLE IF NOT EXISTS fact_fts USING fts5(
            card_id UNINDEXED,
            corpus_id UNINDEXED,
            tokens_zh,
            tokens_en,
            tokenize='unicode61'
        );

        CREATE TABLE IF NOT EXISTS handoff_tickets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ticket_code TEXT UNIQUE NOT NULL,
            guest_label TEXT NOT NULL,
            room_number TEXT NOT NULL,
            category TEXT NOT NULL,
            lang TEXT NOT NULL,
            note TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            staff_reply TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS qa_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            corpus_id TEXT NOT NULL,
            query_sanitized TEXT NOT NULL,
            lang TEXT NOT NULL,
            answered INTEGER NOT NULL,
            card_id TEXT,
            confidence REAL NOT NULL,
            created_at TEXT NOT NULL
        );
        """
    )
    conn.commit()
    conn.close()


def seed_corpora(db_path: Path = DB_PATH) -> dict[str, int]:
    """Load both JSON corpora into SQLite tables and rebuild FTS5 index."""
    init_db(db_path)
    conn = get_connection(db_path)
    cur = conn.cursor()
    cur.execute("DELETE FROM buildings;")
    cur.execute("DELETE FROM fact_cards;")
    cur.execute("DELETE FROM fact_fts;")

    counts = {"buildings": 0, "fact_cards": 0}
    corpus_files = [DATA_DIR / "old_street_corpus.json", DATA_DIR / "bagong_hotel_corpus.json"]

    for fpath in corpus_files:
        payload: dict[str, Any] = json.loads(fpath.read_text(encoding="utf-8"))
        corpus_id = payload["corpus_id"]

        for b in payload.get("buildings", []):
            cur.execute(
                """
                INSERT INTO buildings (
                    id, corpus_id, name_zh, name_en, aliases_json,
                    address_zh, address_en, year, protection_zh, protection_en,
                    samples_zh_json, samples_en_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    b["id"],
                    corpus_id,
                    b["name_zh"],
                    b["name_en"],
                    json.dumps(b["aliases"], ensure_ascii=False),
                    b["address_zh"],
                    b["address_en"],
                    b["year"],
                    b["protection_zh"],
                    b["protection_en"],
                    json.dumps(b.get("sample_questions_zh", []), ensure_ascii=False),
                    json.dumps(b.get("sample_questions_en", []), ensure_ascii=False),
                ),
            )
            counts["buildings"] += 1

        for card in payload.get("fact_cards", []):
            cur.execute(
                """
                INSERT INTO fact_cards (
                    id, corpus_id, entity_id, topic,
                    keywords_zh_json, keywords_en_json,
                    answer_zh, answer_en, citations_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    card["id"],
                    corpus_id,
                    card["entity_id"],
                    card["topic"],
                    json.dumps(card["keywords_zh"], ensure_ascii=False),
                    json.dumps(card["keywords_en"], ensure_ascii=False),
                    card["answer_zh"],
                    card["answer_en"],
                    json.dumps(card["citations"], ensure_ascii=False),
                ),
            )
            zh_doc = " ".join(card["keywords_zh"]) + " " + card["answer_zh"]
            en_doc = " ".join(card["keywords_en"]) + " " + card["answer_en"]
            cur.execute(
                "INSERT INTO fact_fts (card_id, corpus_id, tokens_zh, tokens_en) VALUES (?, ?, ?, ?)",
                (card["id"], corpus_id, tokenize_for_fts(zh_doc), en_doc.lower()),
            )
            counts["fact_cards"] += 1

    conn.commit()
    conn.close()
    return counts


if __name__ == "__main__":
    res = seed_corpora()
    print(f"Seeded knowledge_base.db: {res}")
