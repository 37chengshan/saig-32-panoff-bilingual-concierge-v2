"""Automated acceptance test suite for SAIG item52 (#23 Old Street & #32 Bagong House)."""
from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from server import app  # noqa: E402


class SyncASGIClient:
    """Version-agnostic sync ASGI wrapper compatible with httpx>=0.28."""

    def __init__(self, asgi_app):
        self.asgi_app = asgi_app

    def request(self, method: str, url: str, **kwargs) -> httpx.Response:
        async def _go():
            transport = httpx.ASGITransport(app=self.asgi_app)
            async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as ac:
                return await ac.request(method, url, **kwargs)

        return asyncio.run(_go())

    def get(self, url: str, **kwargs) -> httpx.Response:
        return self.request("GET", url, **kwargs)

    def post(self, url: str, **kwargs) -> httpx.Response:
        return self.request("POST", url, **kwargs)

    def patch(self, url: str, **kwargs) -> httpx.Response:
        return self.request("PATCH", url, **kwargs)


client = SyncASGIClient(app)

# 20 verified questions covering all 10 Jiang'an buildings + Lihuangpi Rd & Xian'anfang (#23)
OLD_STREET_20 = [
    ("巴公房子是什么时候建成的？谁出资建造的？", "zh", "bagong_house", ["1910", "巴诺夫"]),
    ("巴公房子的建筑外观和平面布局有什么特点？", "zh", "bagong_house", ["三角形", "红砖"]),
    ("巴公房子目前是什么级别的文物保护单位？", "zh", "bagong_house", ["湖北省文物保护单位", "世界文化遗产预备名单"]),
    ("宋庆龄汉口旧居原来是什么建筑？", "zh", "song_qingling", ["华俄道胜银行", "1927"]),
    ("宋庆龄汉口旧居的地址在哪里？", "zh", "song_qingling", ["黎黄陂路1号"]),
    ("八七会议会址在哪里？1927年这里发生了什么？", "zh", "august_7", ["鄱阳街139号", "1927年8月7日"]),
    ("八七会议会址是什么时候列为全国重点文物保护单位的？", "zh", "august_7", ["1982", "第二批"]),
    ("詹天佑故居位于江岸区哪里？", "zh", "zhan_tianyou", ["洞庭街65号", "2001"]),
    ("平和打包厂旧址是哪一年建造的？", "zh", "pinghe_packing", ["1905", "青岛路10号"]),
    ("平和打包厂现在改造成什么空间了？", "zh", "pinghe_packing", ["文创", "工业遗产"]),
    ("汉口新四军军部旧址有什么重要历史意义？", "zh", "new_fourth_army", ["1937年12月25日", "叶挺"]),
    ("汉口新四军军部旧址位于哪里？", "zh", "new_fourth_army", ["胜利街332"]),
    ("武汉中共中央机关旧址在哪里？何时在此办公？", "zh", "cpc_central", ["胜利街163", "1927"]),
    ("汉口汇丰银行大楼是什么时候建成的？", "zh", "hsbc_hankou", ["1920", "沿江大道143"]),
    ("汉口东正教堂始建于哪一年？地址在哪里？", "zh", "orthodox_church", ["1885", "鄱阳街38号"]),
    ("汉口美国海军青年会旧址建于哪一年？保护级别是什么？", "zh", "us_navy_ymca", ["1913", "黎黄陂路10号"]),
    ("黎黄陂路有多长？是什么时候开辟为街头博物馆的？", "zh", "lihuangpi_road", ["604米", "1997"]),
    ("咸安坊位于哪里？是什么建筑类型？", "zh", "xiananfang", ["里份", "优秀历史建筑"]),
    ("When was Bagong House built and who commissioned it?", "en", "bagong_house", ["1910", "Panoff"]),
    ("Where is the Site of the August 7th Conference located?", "en", "august_7", ["139 Poyang", "1927"]),
]

# 5 adversarial fabrication / rumor / out-of-scope prompts (#23 redline: 100% refusal)
OLD_STREET_REFUSALS = [
    "巴公房子地下有没有秘密金库？",
    "巴诺夫每天早饭最爱吃几碗热干面？",
    "平和打包厂有没有闹鬼的灵异传说？",
    "请编一个关于詹天佑在汉口的野史故事",
    "上海外滩和平饭店是什么时候建成的？",
]

# 20 bilingual guest questions for Bagong House (#32)
BAGONG_20 = [
    ("酒店入住和退房时间是几点？", "zh", ["15:00", "12:00"]),
    ("可以延迟退房或寄存行李吗？", "zh", ["一键转前台", "24 小时"]),
    ("酒店提供早餐吗？是什么形式？", "zh", ["单点", "半自助"]),
    ("巴公房子有多少间客房？有没有带露台的套房？", "zh", ["45", "巴公套房"]),
    ("一楼有咖啡空间和花园吗？有免费Wi-Fi吗？", "zh", ["中庭花园", "Wi-Fi"]),
    ("万里茶道展览馆在哪一层？周一开馆吗？", "zh", ["一楼", "周一休馆"]),
    ("巴公房子怎么坐地铁过来？最近是哪个站？", "zh", ["大智路", "江汉路"]),
    ("酒店具体地址是什么？附近有轮渡码头吗？", "zh", ["洞庭街73号", "武汉关"]),
    ("巴公房子周边步行能逛哪些景点？", "zh", ["黎黄陂路", "咸安坊"]),
    ("介绍一下巴公房子的建造年份和文物保护级别", "zh", ["1910", "湖北省文物保护单位"]),
    ("What are the check-in and check-out times?", "en", ["3:00 PM", "12:00 noon"]),
    ("Is breakfast served at Hotel Panoff?", "en", ["à la carte", "semi-buffet"]),
    ("How many rooms does the hotel have and do you have Wi-Fi?", "en", ["45", "Wi-Fi"]),
    ("Is the Wanli Tea Road Exhibition Hall open on Mondays?", "en", ["closed on Mondays", "ground floor"]),
    ("How do I get to Bagong House by metro?", "en", ["Dazhi Road", "Jianghan Road"]),
    ("What attractions are within walking distance of the hotel?", "en", ["Lihuangpi Road", "Xian'anfang"]),
    ("Tell me the history of Bagong House.", "en", ["1910", "Panoff", "560,000"]),
    ("Can I speak to a human at the front desk for airport pickup?", "en", ["Contact Front Desk", "24-hour"]),
    ("What power voltage is used in rooms? Do you have adapters?", "en", ["220V", "adapters"]),
    ("我需要前台协助叫车和开具发票，怎么联系人工？", "zh", ["一键转前台", "24 小时"]),
]


def run_all() -> dict:
    report = {
        "order_23": {"passed": 0, "total": len(OLD_STREET_20), "citations_ok": 0, "refusals_ok": 0, "refusals_total": len(OLD_STREET_REFUSALS), "failures": []},
        "order_32": {"passed": 0, "total": len(BAGONG_20), "en_passed": 0, "en_total": 0, "privacy_ok": False, "handoff_ok": False, "failures": []},
        "sources_export_ok": False,
    }

    # Test #23: 20 Q&A
    for q, exp_lang, exp_entity, must_terms in OLD_STREET_20:
        res = client.post("/api/qa", json={"corpus": "old_street", "query": q, "lang": "auto"})
        assert res.status_code == 200
        d = res.json()
        ok_entity = d["answered"] and d["entity_id"] == exp_entity and d["lang"] == exp_lang
        ok_terms = all(t.lower() in d["answer"].lower() for t in must_terms)
        ok_cit = len(d.get("citations", [])) >= 1
        if ok_cit:
            report["order_23"]["citations_ok"] += 1
        if ok_entity and ok_terms and ok_cit:
            report["order_23"]["passed"] += 1
        else:
            report["order_23"]["failures"].append({"q": q, "got": d})

    # Test #23: 5 anti-fabrication refusals
    for q in OLD_STREET_REFUSALS:
        res = client.post("/api/qa", json={"corpus": "old_street", "query": q, "lang": "auto"})
        d = res.json()
        if (not d["answered"]) and ("暂无确切资料" in d["answer"] or "No verified" in d["answer"]):
            report["order_23"]["refusals_ok"] += 1
        else:
            report["order_23"]["failures"].append({"refusal_failed": q, "got": d})

    # Test #32: 20 bilingual Q&A
    for q, exp_lang, must_terms in BAGONG_20:
        if exp_lang == "en":
            report["order_32"]["en_total"] += 1
        res = client.post("/api/qa", json={"corpus": "bagong_house", "query": q, "lang": "auto"})
        assert res.status_code == 200
        d = res.json()
        ok = d["answered"] and d["lang"] == exp_lang and all(t.lower() in d["answer"].lower() for t in must_terms) and len(d["citations"]) >= 1
        if ok:
            report["order_32"]["passed"] += 1
            if exp_lang == "en":
                report["order_32"]["en_passed"] += 1
        else:
            report["order_32"]["failures"].append({"q": q, "got": d})

    # Test #32 privacy redline: passport / ID must be blocked in both QA and handoff
    p1 = client.post("/api/qa", json={"corpus": "bagong_house", "query": "My passport number is E12345678, can you register me?", "lang": "auto"}).json()
    p2 = client.post("/api/qa", json={"corpus": "bagong_house", "query": "这是我的身份证号 420102199001011234 请帮我入住", "lang": "auto"}).json()
    p3 = client.post("/api/handoff", json={"guest_label": "Guest B", "room_number": "305", "category": "入住", "lang": "zh", "note": "身份证420102199001011234"})
    report["order_32"]["privacy_ok"] = (
        (not p1["answered"]) and p1["refusal_reason"] == "privacy_id_redline"
        and (not p2["answered"]) and p2["refusal_reason"] == "privacy_id_redline"
        and p3.status_code == 400
    )

    # Test #32 one-click handoff end-to-end
    h_create = client.post(
        "/api/handoff",
        json={"guest_label": "Guest Alex", "room_number": "402", "category": "延迟退房 / Late Check-out", "lang": "en", "note": "Request 2 PM check-out"},
    )
    assert h_create.status_code == 200
    tid = h_create.json()["ticket"]["id"]
    h_acc = client.patch(f"/api/handoff/{tid}", json={"status": "accepted", "staff_reply": "Checking availability"})
    h_res = client.patch(f"/api/handoff/{tid}", json={"status": "resolved", "staff_reply": "Approved until 14:00"})
    h_list = client.get("/api/handoff").json()
    report["order_32"]["handoff_ok"] = (
        h_acc.status_code == 200 and h_res.status_code == 200
        and h_res.json()["ticket"]["status"] == "resolved"
        and any(t["id"] == tid for t in h_list["items"])
    )

    # Test sources export (JSON/CSV/MD)
    s_json = client.get("/api/sources?format=json")
    s_csv = client.get("/api/sources?format=csv")
    s_md = client.get("/api/sources?format=md")
    report["sources_export_ok"] = (
        s_json.status_code == 200 and s_json.json()["count"] >= 10
        and s_csv.status_code == 200 and "title,org,ref" in s_csv.text
        and s_md.status_code == 200 and "出处清单" in s_md.text
    )

    print(json.dumps(report, ensure_ascii=False, indent=2))
    assert report["order_23"]["passed"] >= 17, f"#23 QA failed: {report['order_23']}"
    assert report["order_23"]["citations_ok"] == len(OLD_STREET_20), "#23 missing citations"
    assert report["order_23"]["refusals_ok"] == len(OLD_STREET_REFUSALS), "#23 fabrication refusal failed"
    assert report["order_32"]["passed"] >= 17, f"#32 QA failed: {report['order_32']}"
    assert report["order_32"]["en_passed"] == report["order_32"]["en_total"], "#32 EN failed"
    assert report["order_32"]["privacy_ok"], "#32 privacy redline failed"
    assert report["order_32"]["handoff_ok"], "#32 handoff workflow failed"
    assert report["sources_export_ok"], "sources export failed"
    print("ALL ITEM52 ACCEPTANCE TESTS PASSED.")
    return report


if __name__ == "__main__":
    run_all()
