# Reunity Voice Agent

A proof-of-concept for an AI-powered outbound voice agent that handles appointment coordination calls for home renovation and furniture service inquiries.

## Architecture

```
├── backend/          FastAPI server
│   ├── main.py       API routes, session management, WebRTC orchestration
│   └── config.ini    Lyzr API keys and agent configuration
├── frontend/         Static web UI
│   ├── index.html    Single-page app with sidebar navigation
│   └── js/app.js     WebRTC client, call management, live transcript
```

## How It Works

1. **Agent fills in customer details** (name, phone, address, purpose) and starts a call
2. **Backend** creates a session and requests a WebRTC connection from the Lyzr Voice Agent API
3. **Frontend** establishes a WebRTC peer connection with the AI voice agent
4. **Voice agent** greets the customer naturally and conducts the appointment coordination call
5. **Live transcript** is captured via data channel events and stored server-side
6. **On call end**, an email agent is triggered in the background to send follow-up details

## Tech Stack

| Layer    | Technology                          |
|----------|-------------------------------------|
| Backend  | Python, FastAPI, Uvicorn            |
| Frontend | Vanilla HTML/CSS/JS, WebRTC         |
| Voice AI | Lyzr Voice Agent (OpenAI Realtime)  |
| Email    | Lyzr Chat Agent (background task)   |

## Setup

### Prerequisites

- Python 3.10+
- Lyzr API key and configured voice/email agents

### Install Dependencies

```bash
cd backend
pip install fastapi uvicorn requests
```

### Configure

Edit `backend/config.ini` with your Lyzr credentials:

```ini
[reunity-voice-agent]
LYZR_API_KEY = your-api-key
VOICE_AGENT_ID = your-voice-agent-id
VOICE_ID = sage

[reunity-email-agent]
LYZR_API_URL = https://agent-prod.studio.lyzr.ai/v3/inference/chat/
LYZR_API_KEY = your-api-key
AGENT_ID = your-email-agent-id
```

### Run

**Backend:**
```bash
cd backend
uvicorn main:app --reload --port 8000
```

**Frontend:**
```bash
cd frontend
python -m http.server 5500
```

Open [http://localhost:5500](http://localhost:5500) in your browser.

## API Endpoints

| Method | Endpoint                          | Description                  |
|--------|-----------------------------------|------------------------------|
| POST   | `/api/session/create`             | Create session + WebRTC conn |
| POST   | `/api/transcript/add`             | Save a transcript entry      |
| GET    | `/api/transcript/{session_id}`    | Get transcript for a session |
| POST   | `/api/session/{session_id}/end`   | End session, trigger email   |
| GET    | `/api/sessions`                   | List all sessions            |
| GET    | `/health`                         | Health check                 |
