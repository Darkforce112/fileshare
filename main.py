"""P2P file transfer: WebSocket signaling + static frontend in one FastAPI service."""
import json
import re
from pathlib import Path

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
INDEX_FILE = STATIC_DIR / "index.html"

ROOM_RE = re.compile(r"^[A-Za-z0-9_-]{4,64}$")
RELAY_TYPES = {"offer", "answer", "ice-candidate"}
MAX_PEERS = 2
MAX_MSG_CHARS = 64 * 1024  # signaling messages are tiny; drop anything bigger

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

# room_id -> connected peers (max 2). Deleted as soon as the room is empty.
rooms: dict[str, list[WebSocket]] = {}


async def safe_send(ws: WebSocket, payload: dict) -> None:
    try:
        await ws.send_text(json.dumps(payload))
    except Exception:
        pass  # peer already gone; its own handler will clean up


@app.get("/health")
async def health():
    return {"status": "ok", "rooms": len(rooms)}


@app.websocket("/ws/{room_id}")
async def signaling(ws: WebSocket, room_id: str):
    await ws.accept()

    if not ROOM_RE.match(room_id):
        await safe_send(ws, {"type": "error", "message": "Invalid room id."})
        await ws.close(code=1008)
        return

    peers = rooms.setdefault(room_id, [])
    if len(peers) >= MAX_PEERS:
        await safe_send(ws, {"type": "error", "message": "This room already has two peers."})
        await ws.close(code=1008)
        return

    # First peer to arrive is the sender; whoever joins next is the receiver.
    sender_taken = any(getattr(p.state, "role", None) == "sender" for p in peers)
    ws.state.role = "receiver" if sender_taken else "sender"
    peers.append(ws)

    await safe_send(ws, {"type": "joined", "role": ws.state.role})
    if len(peers) == MAX_PEERS:
        for p in peers:  # the sender reacts by creating the WebRTC offer
            await safe_send(p, {"type": "peer-joined"})

    try:
        while True:
            raw = await ws.receive_text()
            if len(raw) > MAX_MSG_CHARS:
                continue
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            if not isinstance(msg, dict):
                continue

            kind = msg.get("type")
            if kind == "ping":  # app-level heartbeat (keeps proxies from idling us out)
                await safe_send(ws, {"type": "pong"})
            elif kind in RELAY_TYPES:
                for p in rooms.get(room_id, []):
                    if p is not ws:
                        await safe_send(p, msg)
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        members = rooms.get(room_id)
        if members is not None:
            if ws in members:
                members.remove(ws)
            for p in members:
                await safe_send(p, {"type": "peer-left"})
            if not members:
                rooms.pop(room_id, None)


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/")
async def index():
    return FileResponse(INDEX_FILE, headers={"Cache-Control": "no-cache"})


@app.get("/{room_id}")
async def room_page(room_id: str):
    if not ROOM_RE.match(room_id):
        raise HTTPException(status_code=404)
    return FileResponse(INDEX_FILE, headers={"Cache-Control": "no-cache"})
