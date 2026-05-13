console.log("🔥 app.js loaded");

let pc = null;
let localStream = null;
let remoteAudio = null;
let currentSessionId = null;
let dataChannel = null;
let callTimerInterval = null;
let callStartTime = null;

// ⭐ STORE RUNTIME CONTEXT (CRITICAL)
let runtimeCustomerName = null;
let runtimePurpose = null;

document.addEventListener("DOMContentLoaded", () => {
  console.log("✅ DOM loaded");

  document.getElementById("startCallBtn")
    .addEventListener("click", startCall);

  document.getElementById("endCallBtn")
    .addEventListener("click", endCall);

  loadHistory();
});

/* =========================
   START CALL
========================= */
async function startCall() {
  console.log("🚀 Start Call clicked");

  const name = document.getElementById("customerName").value.trim();
  const phone = document.getElementById("phoneNumber").value.trim();
  const address = document.getElementById("address").value.trim();
  const purpose = document.getElementById("purpose").value.trim();

  if (!name || !phone || !address || !purpose) {
    alert("Please fill all fields");
    return;
  }

  // ⭐ SAVE CONTEXT FOR FIRST AGENT MESSAGE
  runtimeCustomerName = name;
  runtimePurpose = purpose;

  try {
    const res = await fetch("http://127.0.0.1:8000/api/session/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, phone, address, purpose })
    });

    const data = await res.json();
    currentSessionId = data.session_id;

    // Update call screen with customer info
    document.getElementById("callDisplayName").textContent = name;
    document.getElementById("callDisplayPurpose").textContent = `Purpose: ${purpose}`;
    document.getElementById("liveTranscript").innerHTML =
      '<div class="transcript-empty">Waiting for conversation...</div>';

    showPage("call");
    startCallTimer();
    await initWebRTC(data.webrtc);

  } catch (err) {
    console.error("❌ Start call failed", err);
    alert(err.message);
  }
}

/* =========================
   WEBRTC + DATA CHANNEL
========================= */
async function initWebRTC(session) {
  try {
    console.log("🎤 Requesting microphone");

    localStream = await navigator.mediaDevices.getUserMedia({ audio: true });

    pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
    });

    // =========================
    // DATA CHANNEL (TELSTRA-PARITY FIX)
    // =========================
    dataChannel = pc.createDataChannel("oai-events");

    dataChannel.onopen = () => {
      console.log("📡 Data channel opened");

      // 🔐 Lock turn detection settings (instructions come from Lyzr agent config)
      dataChannel.send(JSON.stringify({
        type: "session.update",
        session: {
          turn_detection: session.turn_detection
        }
      }));

      // 🎯 Provide runtime context and let the agent greet naturally
      setTimeout(() => {
        dataChannel.send(JSON.stringify({
          type: "response.create",
          response: {
            instructions: `The customer's name is ${runtimeCustomerName}. The purpose of this call is: ${runtimePurpose}. Now begin the call by introducing yourself and greeting the customer as per your instructions.`
          }
        }));

        console.log("🗣️ Runtime context sent, agent will greet naturally");
      }, 800);
    };

    dataChannel.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);

        // 👤 USER SPEECH
        if (msg.type === "conversation.item.input_audio_transcription.completed") {
          saveTranscript("user", msg.transcript);
        }

        // 🤖 AGENT SPEECH
        if (msg.type === "response.audio_transcript.done") {
          saveTranscript("agent", msg.transcript);
        }

      } catch {
        // ignore non-JSON
      }
    };

    localStream.getTracks().forEach(track =>
      pc.addTrack(track, localStream)
    );

    pc.ontrack = event => {
      if (!remoteAudio) {
        remoteAudio = document.createElement("audio");
        remoteAudio.autoplay = true;
        remoteAudio.playsInline = true;
        document.body.appendChild(remoteAudio);
      }
      remoteAudio.srcObject = event.streams[0];
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    const answerRes = await fetch(
      `https://api.openai.com/v1/realtime?model=${session.model}`,
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${session.client_secret.value}`,
          "Content-Type": "application/sdp"
        },
        body: offer.sdp
      }
    );

    const answerSDP = await answerRes.text();
    await pc.setRemoteDescription({ type: "answer", sdp: answerSDP });

    console.log("✅ WebRTC connected");

  } catch (err) {
    console.error("❌ WebRTC error:", err);
    alert(err.message);
  }
}

/* =========================
   SAVE TRANSCRIPT
========================= */
async function saveTranscript(speaker, text) {
  if (!text || !currentSessionId) return;

  // Update live transcript UI
  const panel = document.getElementById("liveTranscript");
  const empty = panel.querySelector(".transcript-empty");
  if (empty) empty.remove();

  const msg = document.createElement("div");
  msg.className = `transcript-msg ${speaker}`;
  msg.innerHTML = `<span class="speaker">${speaker === "agent" ? "Agent" : "Customer"}:</span> ${text}`;
  panel.appendChild(msg);
  panel.scrollTop = panel.scrollHeight;

  try {
    await fetch("http://127.0.0.1:8000/api/transcript/add", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        session_id: currentSessionId,
        speaker,
        text
      })
    });
  } catch (err) {
    console.error("❌ Failed to save transcript", err);
  }
}

/* =========================
   END CALL
========================= */
async function endCall() {
  if (pc) pc.close();
  if (localStream) localStream.getTracks().forEach(t => t.stop());
  if (remoteAudio) remoteAudio.remove();
  if (dataChannel) dataChannel.close();
  stopCallTimer();

  if (currentSessionId) {
    await fetch(`http://127.0.0.1:8000/api/session/${currentSessionId}/end`, {
      method: "POST"
    });
    currentSessionId = null;
  }

  showPage("history");
  loadHistory();
}

/* =========================
   HISTORY
========================= */
async function loadHistory() {
  const tbody = document.getElementById("historyBody");
  if (!tbody) return;

  const res = await fetch("http://127.0.0.1:8000/api/sessions");
  const sessions = await res.json();

  if (!sessions.length) {
    tbody.innerHTML = `<tr><td colspan="5"><div class="empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg><p>No calls yet</p></div></td></tr>`;
    return;
  }

  tbody.innerHTML = "";
  sessions.forEach(s => {
    const badgeClass = s.status === "ended" ? "badge-ended" : "badge-active";
    tbody.innerHTML += `
      <tr>
        <td>${s.name}</td>
        <td>${s.phone}</td>
        <td>${s.purpose}</td>
        <td>${s.duration}s</td>
        <td><span class="badge ${badgeClass}"><span class="badge-dot"></span>${s.status}</span></td>
      </tr>
    `;
  });
}

/* =========================
   ROUTER
========================= */
function showPage(page) {
  document.querySelectorAll(".page").forEach(p => p.style.display = "none");
  document.getElementById(`page-${page}`).style.display = "block";

  // Update nav highlighting
  document.querySelectorAll(".nav-item").forEach(item => {
    item.classList.toggle("active", item.dataset.page === page);
  });
}

/* =========================
   CALL TIMER
========================= */
function startCallTimer() {
  callStartTime = Date.now();
  const timerEl = document.getElementById("callTimer");
  callTimerInterval = setInterval(() => {
    const elapsed = Math.floor((Date.now() - callStartTime) / 1000);
    const mins = String(Math.floor(elapsed / 60)).padStart(2, "0");
    const secs = String(elapsed % 60).padStart(2, "0");
    timerEl.textContent = `${mins}:${secs}`;
  }, 1000);
}

function stopCallTimer() {
  if (callTimerInterval) {
    clearInterval(callTimerInterval);
    callTimerInterval = null;
  }
}
