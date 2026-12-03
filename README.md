<div align="center">

# ⚡ Direct File Share

**Encrypted, peer-to-peer file transfers straight from browser to browser—with zero server storage, multi-file batching, and installable PWA support.**

[![Live Demo](https://img.shields.io/badge/Live_Demo-fileshare--mkv9.onrender.com-2563eb?style=for-the-badge&logo=render&logoColor=white)](https://fileshare-mkv9.onrender.com)
[![Python](https://img.shields.io/badge/Python-3.12-3776ab?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Signaling-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![WebRTC](https://img.shields.io/badge/WebRTC-DataChannel-333333?style=for-the-badge&logo=webrtc&logoColor=white)](https://webrtc.org/)
[![PWA](https://img.shields.io/badge/PWA-Installable-5a0fc8?style=for-the-badge&logo=pwa&logoColor=white)](https://web.dev/progressive-web-apps/)

[Try Live App](https://fileshare-mkv9.onrender.com) · [Features](#why-direct-file-share) · [How It Works](#how-it-works) · [Run Locally](#run-locally) · [Deploy](#deploy-to-render)

</div>

---

## Why Direct File Share?

Most file-sharing tools upload your files to a cloud server first, imposing strict size limits, slow speeds, and privacy trade-offs. **Direct File Share** establishes an encrypted **WebRTC `RTCDataChannel`** directly between the sender's and receiver's browsers:

- 🔒 **Private by Design:** Files never touch the server—only tiny SDP/ICE handshake messages pass through WebSockets during initial pairing.
- 📦 **Multi-File Batch Queue:** Drag and drop or select multiple files at once; the receiver sees the full file manifest upfront and approves the entire batch in one click.
- 💾 **Stream 4 GB+ Files & Folders Straight to Disk:** Uses the File System Access API (`showDirectoryPicker` / `showSaveFilePicker`) on Chromium desktop browsers to stream entire batches directly into a chosen folder without hitting RAM limits.
- 📲 **Installable Progressive Web App (PWA):** Install directly to your desktop or mobile home screen with offline shell caching and standalone window support.
- 🚦 **Smart Dual-Layer Backpressure:** Balances sender network buffers (`bufferedAmount`) with receiver disk-write speed (`pause`/`resume` control signals) so slow drives never overwhelm memory.
- 📱 **Mobile-Friendly Fallback & QR Pairing:** Automatically generates a scannable QR code for instant phone pairing and safely folds chunks into `Blob` parts on browsers that lack direct disk-streaming APIs.
- 🔌 **Zero-Idle Server Overhead:** Tears down the signaling WebSocket the millisecond the direct P2P link opens.
- 🌙 **Thoughtful UX:** Real-time transfer speed (MB/s), live ETA, Screen Wake Lock support during transfers, and automatic dark/light mode.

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
      │═══════ 9. Stream 64 KB file chunks sequentially browser-to-browser ══════►│
```

---

## Project Structure

```text
fileshare/
├── main.py              # FastAPI WebSocket signaling server, root /sw.js, & static host
├── requirements.txt     # Python dependencies (FastAPI, Uvicorn, WebSockets)
├── render.yaml          # Render Blueprint for one-click deployment
└── static/
    ├── index.html       # Bootstrap 5 UI with multi-file queue, QR card, & PWA tags
    ├── app.js           # WebRTC peer connection, batch queue, flow control, & disk streaming
    ├── manifest.json    # Web App Manifest for standalone desktop & mobile installation
    ├── sw.js            # Network-first Service Worker scoped to /
    ├── icon-192.png     # 192x192 PWA app icon
    └── icon-512.png     # 512x512 PWA app icon
```

---

## Run Locally

### Prerequisites
- Python **3.10+**

### Setup

1. **Clone the repository**
   ```bash
   git clone [https://github.com/](https://github.com/)<your-username>/fileshare.git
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
   uvicorn main:app --host 127.0.0.1 --port 8000 --reload
   ```

4. **Test the app & PWA**
   - Open **`http://localhost:8000`** in Chrome or Edge.
   - Click the **Install** icon in the address bar to test the standalone PWA window.
   - Open the generated room link in a second browser window (or Incognito tab) and drop multiple files to test the peer-to-peer transfer.

---

## Deploy to Render

This repository includes a preconfigured [`render.yaml`](render.yaml) Blueprint:

1. Push your code to GitHub.
2. Open the [Render Dashboard](https://dashboard.render.com/) and click **New +** → **Blueprint**.
3. Connect your `fileshare` repository and click **Deploy Blueprint**.

> **Deployment Note:** Room state lives in process memory, so Uvicorn runs with a single worker (`uvicorn main:app --host 0.0.0.0 --port $PORT`). On Render's free tier, waking an idle instance takes ~30–50 seconds; the UI automatically displays a status notice if cold-start takes longer than 3 seconds.

---

## Browser Support

| Browser | Direct-to-Disk Folder/File Streaming (`4 GB+`) | In-Memory Download (`< 1–2 GB`) | Installable PWA |
| :--- | :---: | :---: | :---: |
| **Chrome / Edge / Opera** (Desktop) | ✅ Supported (`showDirectoryPicker`) | Automatic fallback if canceled | ✅ Supported |
| **Firefox / Safari** (Desktop) | — | ✅ Supported | ✅ Safari (`Add to Dock`) |
| **Chrome / Safari** (Android & iOS) | — | ✅ Supported | ✅ Supported (`Add to Home Screen`) |

---

## Tech Stack

- **Backend:** Python 3.12, FastAPI, Uvicorn, WebSockets
- **Frontend:** Vanilla JavaScript (ES2022), HTML5, Bootstrap 5.3, QRCode.js
- **Networking & Storage:** WebRTC (`RTCDataChannel`), File System Access API, Screen Wake Lock API, Service Workers & Web App Manifest

---

<div align="center">
  Made by <strong>xyz</strong> · <a href="https://github.com/<your-username>/fileshare">GitHub</a>
</div>