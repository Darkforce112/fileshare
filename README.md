<div align="center">

# ⚡ Direct File Share

**Encrypted, peer-to-peer file transfers straight from browser to browser—with zero server storage and no file size limits.**

[![Live Demo](https://img.shields.io/badge/Live_Demo-fileshare--mkv9.onrender.com-2563eb?style=for-the-badge&logo=render&logoColor=white)](https://fileshare-mkv9.onrender.com)
[![Python](https://img.shields.io/badge/Python-3.12-3776ab?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Signaling-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![WebRTC](https://img.shields.io/badge/WebRTC-DataChannel-333333?style=for-the-badge&logo=webrtc&logoColor=white)](https://webrtc.org/)

[Try Live App](https://fileshare-mkv9.onrender.com) · [How It Works](#how-it-works) · [Run Locally](#run-locally) · [Deploy](#deploy-to-render)

</div>

---

## Why Direct File Share?

Most file-sharing tools upload your files to a cloud server first, imposing strict size limits, slow speeds, and privacy trade-offs. **Direct File Share** establishes an encrypted **WebRTC `RTCDataChannel`** directly between the sender's and receiver's browsers:

* 🔒 **Private by Design:** Files never touch the server—only tiny SDP/ICE handshake messages pass through WebSockets during initial pairing.
* 💾 **Stream 4 GB+ Files Without Crashing:** Uses the browser's File System Access API (`showSaveFilePicker`) on Chromium desktop browsers to write chunks straight to disk as they arrive.
* 🚦 **Smart Dual-Layer Backpressure:** Balances sender network buffers (`bufferedAmount`) with receiver disk-write speed (`pause`/`resume` control signals) so slow drives never overwhelm memory.
* 📱 **Mobile-Friendly Fallback & QR Pairing:** Automatically generates a scannable QR code for instant phone pairing and safely folds chunks into `Blob` parts on browsers that lack direct disk-streaming APIs.
* 🔌 **Zero-Idle Server Overhead:** Tears down the signaling WebSocket the millisecond the direct P2P link opens.
* 🌙 **Thoughtful UX:** Real-time transfer speed (MB/s), live ETA, Screen Wake Lock support during transfers, and automatic dark/light mode.

---

## How It Works

```text
Sender Browser                  FastAPI Server (/ws/{room})               Receiver Browser
      │                                      │                                    │
      ├─── 1. Connect & create room ────────►│                                    │
      │◄── 2. Role: "sender" ────────────────┤                                    │
      │                                      │◄─── 3. Open link / scan QR ────────┤
      │◄── 4. Peer joined ───────────────────┼───► 4. Role: "receiver" ───────────┤
      │                                      │                                    │
      ├─── 5. WebRTC Offer + ICE ───────────►├───────► Forward Offer + ICE ──────►│
      │◄────── Forward Answer + ICE ─────────┼◄─── 6. WebRTC Answer + ICE ────────┤
      │                                      │                                    │
      │═══════ 7. Direct Encrypted WebRTC DataChannel Established ════════════════│
      ├─── 8. Close WebSocket ──────────────►X (Room freed from server memory)    │
      │                                                                           │
      │═══════ 9. Stream 64 KB file chunks directly browser-to-browser ══════════►│
```

---

## Project Structure

```text
fileshare/
├── main.py              # FastAPI WebSocket signaling server & static file host
├── requirements.txt     # Python dependencies (FastAPI, Uvicorn, WebSockets)
├── render.yaml          # Render Blueprint for one-click deployment
└── static/
    ├── index.html       # Bootstrap 5 UI with drag-and-drop & QR code card
    └── app.js           # WebRTC peer connection, flow control, & disk streaming
```

---

## Run Locally

### Prerequisites
* Python **3.10+**

### Setup

1. **Clone the repository**
   ```bash
   git clone https://github.com/<your-username>/fileshare.git
   cd fileshare
   ```

2. **Create and activate a virtual environment**
   ```bash
   python -m venv .venv

   # Windows (PowerShell)
   .venv\Scripts\Activate.ps1

   # macOS / Linux
   source .venv/bin/activate
   ```

3. **Install dependencies and start the server**
   ```bash
   pip install -r requirements.txt
   uvicorn main:app --reload --port 8000
   ```

4. Open **`http://localhost:8000`** in two browser windows (or two devices on the same Wi-Fi) and drop a file to test.

---

## Deploy to Render

This repository includes a preconfigured [`render.yaml`](render.yaml) Blueprint:

1. Push your code to GitHub.
2. Open the [Render Dashboard](https://dashboard.render.com/) and click **New +** → **Blueprint**.
3. Connect your `fileshare` repository and click **Deploy Blueprint**.

> **Deployment Note:** Room state lives in process memory, so Uvicorn runs with a single worker (`uvicorn main:app --host 0.0.0.0 --port $PORT`). On Render's free tier, waking an idle instance takes ~30–50 seconds; the UI automatically displays a status notice if cold-start takes longer than 3 seconds.

---

## Browser Support

| Browser | Direct-to-Disk Streaming (`4 GB+`) | In-Memory Download (`< 1–2 GB`) |
| :--- | :---: | :---: |
| **Chrome / Edge / Opera** (Desktop) | ✅ Supported | Automatic fallback if canceled |
| **Firefox / Safari** (Desktop) | — | ✅ Supported |
| **Chrome / Safari** (Android & iOS) | — | ✅ Supported |
