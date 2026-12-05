// Browser side of the Mia voice demo: a WebRTC call to GPT-Live, brokered by our API so no
// provider key or prompt ships in the site. Framework-free so it can be tested in Node.

const MAX_TURNS = 8;

// GPT-Live streams transcript fragments with timeline times but no turn boundaries. Group them
// into turns on speaker change, folding late fragments back into the turn they belong to.
export function applyLiveEvent(turns, event) {
  const role =
    event?.type === "session.input_transcript.delta"
      ? "visitor"
      : event?.type === "session.output_transcript.delta"
        ? "mia"
        : null;
  if (!role || !event.delta) return turns;
  const startMs = Number.isFinite(event.start_ms) ? event.start_ms : Number.MAX_SAFE_INTEGER;
  const next = turns.slice();
  const last = next.at(-1);
  const previous = next.at(-2);
  if (last?.role === role) {
    next[next.length - 1] = { ...last, text: last.text + event.delta };
  } else if (last && previous?.role === role && startMs < last.startMs) {
    next[next.length - 2] = { ...previous, text: previous.text + event.delta };
  } else {
    next.push({ id: `${role}-${startMs}-${next.length}`, role, text: event.delta, startMs });
  }
  return next.slice(-MAX_TURNS);
}

export const visibleText = (text) => text.replace(/\s+/g, " ").replace(/^[\s.,!?]+/, "").trim();

export function describeError(error) {
  if (error?.name === "NotAllowedError" || error?.name === "SecurityError") {
    return "Microphone access is blocked. Allow it for this site to talk with Mia.";
  }
  if (error?.name === "NotFoundError" || error?.name === "OverconstrainedError") {
    return "No microphone was found on this device.";
  }
  return error?.userMessage || "Couldn't connect to Mia. Please try again, or call or text instead.";
}

// Starts a live voice session. Callbacks: onStatus("connecting"|"live"|"ended"), onEvent(event),
// onSpeaking(boolean). Returns stop(). Throws (after cleaning up) if the call can't start.
export async function startMiaCall({ apiBase, onStatus = () => {}, onEvent = () => {}, onSpeaking = () => {}, env = globalThis }) {
  let pc;
  let mic;
  let channel;
  let meter;
  let context;
  let limit;
  let audio;
  let stopped = false;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    env.clearTimeout(limit);
    env.clearInterval(meter);
    try {
      if (channel?.readyState === "open") channel.send(JSON.stringify({ type: "session.close" }));
    } catch {}
    mic?.getTracks().forEach((track) => track.stop());
    env.setTimeout(() => pc?.close(), 300); // Let session.close reach the server first.
    context?.close?.().catch?.(() => {});
    if (audio) audio.srcObject = null;
    onSpeaking(false);
    onStatus("ended");
  };

  // Mia "is talking" while her audio track carries sound.
  const watchLevel = (stream) => {
    const AudioContextCtor = env.AudioContext || env.webkitAudioContext;
    if (!AudioContextCtor) return;
    context = new AudioContextCtor();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    let quietSince = 0;
    let speaking = false;
    meter = env.setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      let peak = 0;
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample - 128));
      const now = Date.now();
      if (peak > 6) quietSince = now;
      const next = now - quietSince < 350;
      if (next !== speaking) onSpeaking((speaking = next));
    }, 80);
  };

  try {
    onStatus("connecting");
    mic = await env.navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    pc = new env.RTCPeerConnection();
    audio = new env.Audio();
    audio.autoplay = true;
    pc.ontrack = (event) => {
      audio.srcObject = event.streams[0];
      audio.play?.().catch?.(() => {});
      watchLevel(event.streams[0]);
    };
    mic.getTracks().forEach((track) => pc.addTrack(track, mic));
    channel = pc.createDataChannel("oai-events");
    channel.onmessage = (message) => {
      let event;
      try {
        event = JSON.parse(message.data);
      } catch {
        return;
      }
      if (event.type === "session.started") onStatus("live");
      onEvent(event);
      if (event.type === "session.closed") stop();
    };
    channel.onclose = () => stop(); // e.g. the server hung up at the time limit

    pc.onconnectionstatechange = () => {
      if (["failed", "closed", "disconnected"].includes(pc.connectionState)) stop();
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const response = await env.fetch(`${apiBase}/api/agent/call`, {
      method: "POST",
      headers: { "Content-Type": "application/sdp" },
      body: offer.sdp,
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw Object.assign(new Error(`HTTP ${response.status}`), { userMessage: data.error });
    }
    const maxSeconds = Number(response.headers.get("X-Mia-Max-Seconds")) || 300;
    await pc.setRemoteDescription({ type: "answer", sdp: await response.text() });
    limit = env.setTimeout(stop, maxSeconds * 1000);
    if (stopped) throw new Error("stopped");
    return stop;
  } catch (error) {
    stopped = true;
    mic?.getTracks().forEach((track) => track.stop());
    pc?.close();
    context?.close?.().catch?.(() => {});
    env.clearInterval(meter);
    throw error;
  }
}
