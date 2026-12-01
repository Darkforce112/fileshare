Direct File ShareA fast, serverless-style peer-to-peer (P2P) file transfer web application that sends files directly from browser to browser using WebRTC DataChannels, with a lightweight FastAPI WebSocket signaling server.Live Demo: https://fileshare-mkv9.onrender.comFeaturesTrue Peer-to-Peer Transfers: Files stream directly between sender and receiver over an encrypted WebRTC RTCDataChannel—nothing is stored on or routed through the server.Zero-RAM-Bloat Streaming: Uses the File System Access API (showSaveFilePicker) on Chromium desktop browsers to stream multi-gigabyte files directly to disk, with automatic in-memory Blob folding fallback for mobile and non-Chromium browsers.Dual-Layer Flow Control: Prevents tab crashes and memory spikes using WebRTC bufferedAmount backpressure on the sender and explicit disk-write pause/resume signaling from the receiver.Instant Room Links & QR Codes: Generates a unique room URL and scannable QR code on load so mobile devices can join in seconds.Minimal Server Footprint: Automatically closes the signaling WebSocket as soon as the direct P2P connection opens.Built-in UX Safeguards: Includes real-time transfer speed and ETA calculation, Screen Wake Lock support during active transfers, and automatic dark/light theme switching.Project Structurefileshare/
├── main.py              # FastAPI signaling server & static file host
├── requirements.txt     # Python dependencies
├── render.yaml          # Render Blueprint deployment configuration
└── static/
    ├── index.html       # Responsive Bootstrap 5 frontend UI
    └── app.js           # WebRTC, flow control, & file streaming logic
Run LocallyClone the repository:git clone https://github.com/<your-username>/fileshare.git
cd fileshare
Create a virtual environment and install dependencies:python -m venv .venv
# Windows
.venv\Scripts\activate
# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
Start the server:uvicorn main:app --reload --port 8000
Open http://localhost:8000 in two browser tabs or devices on your network to test a transfer.Deploy to RenderThis repository includes a render.yaml Blueprint preconfigured for Render's free tier:Push this repository to GitHub.In the Render Dashboard, click New + → Blueprint.Select your fileshare repository and click Deploy Blueprint.Note: Because room state is stored in memory, the service runs with a single Uvicorn worker (uvicorn main:app --host 0.0.0.0 --port $PORT). On Render's free tier, the initial request after an idle period may take up to 50 seconds while the container wakes up.Browser CompatibilityBrowserDirect-to-Disk Streaming (4 GB+)In-Memory Fallback (< 1–2 GB)Chrome / Edge / Opera (Desktop)Yes—Firefox / Safari (Desktop)—YesiOS / Android Browsers—Yes