"""FastAPI unified server for SAIG item52 (#23 Old Street Guide & #32 Bagong House Guest Assistant)."""
from __future__ import annotations

import csv
import io
import json
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from engine.llm_rag import get_llm_config, llm_is_configured, stream_rag_qa
from engine.privacy_guard import check_id_privacy
from engine.retriever import GroundedQAEngine
from engine.schema import DATA_DIR, DB_PATH, get_connection, seed_corpora

BASE_DIR = Path(__file__).resolve().parent
WEB_DIR = BASE_DIR / "web"

seed_corpora(DB_PATH)
engine = GroundedQAEngine(DB_PATH)

app = FastAPI(title="SAIG item52 — 江岸老街讲解 & 巴公房子住客助手", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class QARequest(BaseModel):
    corpus: Literal["old_street", "bagong_house"] = "old_street"
    query: str = Field(..., min_length=1, max_length=500)
    lang: Literal["auto", "zh", "en"] = "auto"
    building_id: str | None = None
    history: list[dict[str, str]] = Field(default_factory=list)


class HandoffCreate(BaseModel):
    guest_label: str = Field(default="住客 / Guest", max_length=60)
    room_number: str = Field(default="待到店确认", max_length=24)
    category: str = Field(..., min_length=1, max_length=40)
    lang: Literal["zh", "en"] = "zh"
    note: str = Field(default="", max_length=500)


class HandoffPatch(BaseModel):
    status: Literal["pending", "accepted", "resolved"]
    staff_reply: str = Field(default="", max_length=400)


@app.get("/api/health")
def health() -> dict[str, object]:
    _, _, model_name = get_llm_config()
    return {
        "status": "ok",
        "offline_ready": True,
        "llm_enabled": llm_is_configured(),
        "llm_model": model_name,
        "corpora": list(engine.indices.keys()),
        "buildings_count": len(engine.list_buildings("old_street")),
    }


@app.get("/api/buildings")
def get_buildings() -> dict[str, object]:
    return {"items": engine.list_buildings("old_street")}


@app.get("/api/quick-topics")
def get_quick_topics() -> dict[str, object]:
    payload = json.loads((DATA_DIR / "bagong_hotel_corpus.json").read_text(encoding="utf-8"))
    return {"items": payload.get("quick_topics", [])}


@app.post("/api/qa")
def ask_qa(req: QARequest) -> dict[str, object]:
    return engine.ask(req.corpus, req.query, lang=req.lang, building_id=req.building_id)


@app.post("/api/qa/stream")
def ask_qa_stream(req: QARequest) -> StreamingResponse:
    def _gen():
        for ev_name, payload in stream_rag_qa(
            engine,
            corpus_id=req.corpus,
            query=req.query,
            lang=req.lang,
            building_id=req.building_id,
            history=req.history,
        ):
            yield f"event: {ev_name}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        _gen(),
        media_type="text/event-stream; charset=utf-8",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/api/sources")
def get_sources(
    corpus: str | None = Query(default=None),
    format: Literal["json", "csv", "md"] = Query(default="json"),
):
    rows = engine.list_sources(corpus)
    if format == "json":
        return {"count": len(rows), "items": rows}
    if format == "csv":
        buf = io.StringIO()
        writer = csv.DictWriter(buf, fieldnames=["corpus_id", "card_id", "entity_id", "title", "org", "ref", "verified_type"])
        writer.writeheader()
        writer.writerows(rows)
        return PlainTextResponse(
            content=buf.getvalue(),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="saig-item52-sources.csv"'},
        )
    lines = ["# SAIG item52 史实与资料出处清单", "", "| 语料 | 实体 | 出处文献 | 发布机构 | 参考索引 |", "|---|---|---|---|---|"]
    for r in rows:
        lines.append(f"| {r['corpus_id']} | {r['entity_id']} | {r['title']} | {r['org']} | {r['ref']} |")
    return PlainTextResponse(content="\n".join(lines) + "\n", media_type="text/markdown; charset=utf-8")


@app.post("/api/handoff")
def create_handoff(req: HandoffCreate) -> dict[str, object]:
    # Enforce #32 redline: never store passport / ID numbers in handoff tickets
    combined = f"{req.guest_label} {req.room_number} {req.note}"
    guard = check_id_privacy(combined)
    if guard.blocked:
        raise HTTPException(
            status_code=400,
            detail={
                "code": "privacy_id_redline",
                "message": guard.warning_en if req.lang == "en" else guard.warning_zh,
            },
        )

    now = datetime.now(timezone.utc).isoformat()
    ticket_code = f"FD-{datetime.now().strftime('%H%M')}-{uuid.uuid4().hex[:4].upper()}"
    conn = get_connection(DB_PATH)
    cur = conn.cursor()
    cur.execute(
        """
        INSERT INTO handoff_tickets (ticket_code, guest_label, room_number, category, lang, note, status, staff_reply, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 'pending', '', ?, ?)
        """,
        (ticket_code, req.guest_label.strip(), req.room_number.strip(), req.category.strip(), req.lang, req.note.strip(), now, now),
    )
    ticket_id = cur.lastrowid
    conn.commit()
    row = dict(cur.execute("SELECT * FROM handoff_tickets WHERE id = ?", (ticket_id,)).fetchone())
    conn.close()
    return {
        "ticket": row,
        "eta_message": (
            f"Front desk notified (Ticket {ticket_code}). Our 24-hour concierge will respond within 3 minutes."
            if req.lang == "en"
            else f"已一键通知一楼 24 小时前台（工单号 {ticket_code}），礼宾人员将在 3 分钟内响应。"
        ),
    }


@app.get("/api/handoff")
def list_handoff() -> dict[str, object]:
    conn = get_connection(DB_PATH)
    rows = [dict(r) for r in conn.execute("SELECT * FROM handoff_tickets ORDER BY id DESC LIMIT 50").fetchall()]
    conn.close()
    return {"count": len(rows), "items": rows}


@app.patch("/api/handoff/{ticket_id}")
def update_handoff(ticket_id: int, req: HandoffPatch) -> dict[str, object]:
    now = datetime.now(timezone.utc).isoformat()
    conn = get_connection(DB_PATH)
    cur = conn.cursor()
    existing = cur.execute("SELECT * FROM handoff_tickets WHERE id = ?", (ticket_id,)).fetchone()
    if not existing:
        conn.close()
        raise HTTPException(status_code=404, detail="Ticket not found")
    cur.execute(
        "UPDATE handoff_tickets SET status = ?, staff_reply = ?, updated_at = ? WHERE id = ?",
        (req.status, req.staff_reply.strip(), now, ticket_id),
    )
    conn.commit()
    updated = dict(cur.execute("SELECT * FROM handoff_tickets WHERE id = ?", (ticket_id,)).fetchone())
    conn.close()
    return {"ticket": updated}


app.mount("/static", StaticFiles(directory=str(WEB_DIR)), name="static")


@app.get("/")
def index() -> FileResponse:
    return FileResponse(str(WEB_DIR / "index.html"))


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=3052)
