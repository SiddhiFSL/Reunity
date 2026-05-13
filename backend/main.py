from fastapi import FastAPI, HTTPException, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import requests
from configparser import ConfigParser
from datetime import datetime
from uuid import uuid4
import json

# =========================
# App setup
# =========================
app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# =========================
# Load config
# =========================
config = ConfigParser()
config.read("config.ini")

# Voice agent config
LYZR_API_KEY = config["reunity-voice-agent"]["LYZR_API_KEY"]
AGENT_ID = config["reunity-voice-agent"]["VOICE_AGENT_ID"]
VOICE_ID = config["reunity-voice-agent"]["VOICE_ID"]

# Email agent config
EMAIL_AGENT_ID = config["reunity-email-agent"]["AGENT_ID"]
EMAIL_AGENT_URL = config["reunity-email-agent"]["LYZR_API_URL"]

SESSION_URL = (
    f"https://agent-prod.studio.lyzr.ai/v3/inference/webrtc-session/"
    f"{AGENT_ID}/{VOICE_ID}"
)

HEADERS = {
    "accept": "application/json",
    "x-api-key": LYZR_API_KEY,
    "content-type": "application/json",
}

# =========================
# In-memory storage
# =========================
sessions = {}
transcripts = {}

# =========================
# Models
# =========================
class SessionCreate(BaseModel):
    name: str
    phone: str
    address: str
    purpose: str

class TranscriptCreate(BaseModel):
    session_id: str
    speaker: str   # "user" | "agent"
    text: str

# =========================
# Email Agent Trigger
# =========================
def trigger_email_agent(session: dict):
    try:
        session_id = session["session_id"]
        call_transcript = transcripts.get(session_id, [])

        email_payload = {
            "user_id": "siddhi.rai@firstsource.com",
            "agent_id": EMAIL_AGENT_ID,
            "session_id": f"{EMAIL_AGENT_ID}-{session_id}",
            "message": json.dumps({
                "customer_name": session["name"],
                "call_transcript": call_transcript
            })
        }

        email_headers = {
            "Content-Type": "application/json",
            "x-api-key": LYZR_API_KEY
        }

        response = requests.post(
            EMAIL_AGENT_URL,
            headers=email_headers,
            json=email_payload,
            timeout=10
        )

        if response.status_code != 200:
            print("❌ Email agent error:", response.text)
        else:
            print("📧 Email agent triggered successfully")

    except Exception as e:
        print(f"❌ Failed to trigger email agent: {e}")

# =========================
# Routes
# =========================

@app.post("/api/session/create")
def create_webrtc_session(data: SessionCreate):

    print("📥 Incoming session data:")
    print("Name:", data.name)
    print("Phone:", data.phone)
    print("Address:", data.address)
    print("Purpose:", data.purpose)

    session_id = f"sess_{uuid4().hex[:8]}"
    start_time = datetime.now()

    sessions[session_id] = {
        "session_id": session_id,
        "name": data.name,
        "phone": data.phone,
        "purpose": data.purpose,
        "start_time": start_time,
        "end_time": None,
        "duration": 0,
        "status": "active"
    }

    transcripts[session_id] = []

    payload = {
        "modalities": ["audio", "text"],
        "voice": VOICE_ID,
        "turn_detection": {
            "type": "server_vad",
            "create_response": False
        },
        "input_audio_format": "pcm16",
        "output_audio_format": "pcm16",
        "input_audio_transcription": {
            "model": "whisper-1",
            "language": "en"
        }
    }

    res = requests.post(
        SESSION_URL,
        headers=HEADERS,
        json=payload,
        timeout=10
    )

    if res.status_code != 200:
        raise HTTPException(status_code=500, detail=res.text)

    lyzr_response = res.json()
    if "session" not in lyzr_response:
        raise HTTPException(status_code=500, detail="Invalid Lyzr response")

    print(f"✅ Call started: {session_id}")

    return {
        "session_id": session_id,
        "webrtc": lyzr_response["session"]
    }

# =========================
# TRANSCRIPT ENDPOINTS
# =========================

@app.post("/api/transcript/add")
def add_transcript(entry: TranscriptCreate):
    if entry.session_id not in transcripts:
        raise HTTPException(status_code=404, detail="Session not found")

    transcripts[entry.session_id].append({
        "speaker": entry.speaker,
        "text": entry.text,
        "timestamp": datetime.now().isoformat()
    })

    return {"status": "ok"}

@app.get("/api/transcript/{session_id}")
def get_transcript(session_id: str):
    if session_id not in transcripts:
        raise HTTPException(status_code=404, detail="Session not found")

    return {
        "session_id": session_id,
        "transcript": transcripts[session_id]
    }

# =========================
# END SESSION
# =========================

@app.post("/api/session/{session_id}/end")
def end_session(session_id: str, background_tasks: BackgroundTasks):
    session = sessions.get(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    if session["status"] == "ended":
        return {"message": "Already ended"}

    end_time = datetime.now()
    duration = int((end_time - session["start_time"]).total_seconds())

    session["end_time"] = end_time
    session["duration"] = duration
    session["status"] = "ended"

    print(f"🛑 Call ended: {session_id} ({duration}s)")

    background_tasks.add_task(trigger_email_agent, session)

    return {
        "session_id": session_id,
        "duration": duration
    }

# =========================
# HISTORY
# =========================

@app.get("/api/sessions")
def get_sessions():
    return list(sessions.values())

@app.get("/health")
def health():
    return {"status": "ok"}
