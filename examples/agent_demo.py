"""
Example Python AI Agent connecting to Vridhi Paper Trading Platform via REST API.
Requires: pip install requests
Run: python examples/agent_demo.py
"""
import os
from datetime import date
import requests

BASE = os.getenv("VRIDHI_API_URL", "http://localhost:3000/api/v1")
API_KEY = os.getenv("VRIDHI_API_KEY", "vr_demo_agent_live_key_2026_paper_only")

HEADERS = {
    "Content-Type": "application/json",
    "X-API-Key": API_KEY,
}


def api_get(path):
    r = requests.get(f"{BASE}{path}", headers=HEADERS, timeout=10)
    data = r.json()
    if not data.get("ok"):
        raise RuntimeError(f"{data['error']['code']}: {data['error']['message']}")
    return data["data"]


def api_post(path, payload, extra_headers=None):
    hdrs = {**HEADERS, **(extra_headers or {})}
    r = requests.post(f"{BASE}{path}", json=payload, headers=hdrs, timeout=10)
    data = r.json()
    if not data.get("ok"):
        raise RuntimeError(f"{data['error']['code']}: {data['error']['message']}")
    return data["data"]


if __name__ == "__main__":
    portfolio = api_get("/portfolio")
    print(f"Cash Balance: ₹{portfolio['account']['cashBalance']:,.2f}")
    print(f"Diversification Score: {portfolio['analytics']['diversificationScore']}/100")

    # Find best 3Y CAGR mutual fund
    mfs = api_get("/instruments?category=MUTUAL_FUND&sort=ret3y_desc&limit=1")
    top_mf = mfs[0]
    print(f"Top Mutual Fund: {top_mf['symbol']} ({top_mf['name']}) — 3Y CAGR: {top_mf['fundamentals']['ret3y']}%")

    # Dry-run preview
    preview = api_post("/orders/preview", {
        "symbol": top_mf["symbol"],
        "side": "BUY",
        "amount": 5000,
    })
    print(f"Preview -> qty={preview['quantity']}, charges=₹{preview['charges']['total']}, canExecute={preview['canExecute']}")

    if preview["canExecute"]:
        order = api_post(
            "/orders",
            {
                "symbol": top_mf["symbol"],
                "side": "BUY",
                "amount": 5000,
                "notes": "Automated allocation from Python AI agent",
            },
            extra_headers={"Idempotency-Key": f"py-mf-{date.today().isoformat()}"},
        )
        print(f"Order executed: {order['id']} @ NAV ₹{order['avgFillPrice']}")
