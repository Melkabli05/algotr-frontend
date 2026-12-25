import os
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4
import json
import uvicorn
from datetime import date

import sqlalchemy as sa
from fastapi.responses import FileResponse
from app.main import app
from app.core.database import transaction
from app.core import tables, audit
from app.core.settings import get_settings
from app.bridge import commands
from app.features.systematic.schemas import AutomationStatus, AutomationConfig
from app.features.systematic.nav import Book

# A disposable, explicitly offline fixture, never used for trading.
assert get_settings().database_url.endswith("/algotr_browser_e2e_test")
assert get_settings().alpaca_api_key == "test"
assert get_settings().alpaca_paper
app.state.automation = SimpleNamespace(
    trading=SimpleNamespace(
        get_account=lambda: {
            "status": "ACTIVE",
            "currency": "USD",
            "equity": 1000,
            "last_equity": 1000,
            "cash": 1000,
            "buying_power": 1000,
            "trading_blocked": False,
        },
        get_all_positions=lambda: [],
    ),
    settings=get_settings(),
    status=lambda: AutomationStatus(
        config=AutomationConfig(mode="off"),
        next_run=None,
        halted=None,
        book=Book(),
        books={},
        runs=[],
    ),
    audit=audit.AuditLog(
        Path(
            os.environ.get(
                "ALGO_SMOKE_AUDIT", "/tmp/algotr-browser-fixture-audit.jsonl"
            )
        )
    ),
)
with transaction() as conn:
    decision_id = uuid4()
    conn.execute(
        sa.insert(tables.decisions).values(
            id=decision_id,
            as_of=date.today(),
            instrument="SPUS",
            strategy="fixture-only",
            action="authorize",
            authorized=True,
            proposed_weight=0.1,
            payload={},
        )
    )
    command = commands.submit(
        conn,
        "submit",
        {"symbol": "SPUS", "side": "buy", "qty": 1},
        decision_id=decision_id,
    )
    row_id = conn.execute(
        sa.insert(tables.arbiter_runs)
        .values(
            equity=1000,
            targets=[],
            weights={},
            notes=["Offline E2E fixture"],
            orders=[],
            command_id=command.id,
            target_batch_id=uuid4(),
            detail="Offline test only",
        )
        .returning(tables.arbiter_runs.c.id)
    ).scalar_one()
Path(os.environ.get("ALGO_SMOKE_IDS", "/tmp/algotr-browser-ids.json")).write_text(
    json.dumps(
        {
            "decision_id": str(decision_id),
            "command_id": str(command.id),
            "arbiter_id": row_id,
        }
    )
)
dist = Path(__file__).resolve().parents[1] / "dist"


@app.get("/ui/{path:path}", include_in_schema=False)
def ui(path: str):
    candidate = (dist / path).resolve()
    if candidate.is_relative_to(dist) and candidate.is_file():
        return FileResponse(candidate)
    return FileResponse(dist / "index.html")


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8099, lifespan="off")
