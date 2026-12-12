import { Game } from "./game";
import { io } from "socket.io-client";
import * as THREE from "three";

declare const Peer: any;

const urlParams = new URLSearchParams(window.location.search);
// Web: the game is served by the API server at the same origin.
// Native (Capacitor): there is no API origin, so use the configured API host.
const isNative = window.location.protocol === 'capacitor:' || window.location.protocol === 'file:';
const defaultServer = isNative ? (localStorage.getItem('apiBase') || 'https://gamebler.xyz') : window.location.origin;
const customServer = urlParams.get('server') || localStorage.getItem('customServerUrl') || defaultServer;

// Connect Socket.IO directly to HTTP/HTTPS server
const socket = io(customServer, {
  transports: ['polling', 'websocket'],
  query: { matchToken: urlParams.get('matchToken') || '' },
  extraHeaders: {
    "ngrok-skip-browser-warning": "true"
  }
});

export interface Quaternion {
  x: number;
  y: number;
  z: number;
  w: number;
}

let activeGame: Game | null = null;

const keysPressed: { [key: string]: boolean } = {};

function setScores(score: [number, number]) {
  const team1 = document.getElementById("team0");
  const team2 = document.getElementById("team1");

  if (team1 && team2) {
    team1.innerText = score[0].toString();
    team2.innerText = score[1].toString();
  }
}

// The camera is a fixed broadcast view, so movement keys are camera-relative. The server rotates
// input by each player's `looking`, so we send the camera's horizontal forward direction as `looking`.
let lastLookSent: Quaternion | null = null;
function syncLookToCamera() {
  if (!activeGame) return;
  const q = activeGame.getCameraLookQuaternion();
  const prev = lastLookSent;
  if (prev && Math.abs(prev.x - q.x) + Math.abs(prev.y - q.y) + Math.abs(prev.z - q.z) + Math.abs(prev.w - q.w) < 1e-4) return;
  lastLookSent = q;
  socket.emit("set looking", q);
}
setInterval(syncLookToCamera, 50);

// --- Left Movement Analog Touch Joystick ---
function setupMoveTouchJoystick() {
  const container = document.getElementById("move-joystick-container");
  const thumb = document.getElementById("move-joystick-thumb");
  if (!container || !thumb) return;

  let activeTouchId: number | null = null;
  let centerX = 0, centerY = 0;
  const maxRadius = 45;

  let activeInputs = new Set<string>();

  const updateJoystick = (clientX: number, clientY: number) => {
    let dx = clientX - centerX;
    let dy = clientY - centerY;
    const distance = Math.hypot(dx, dy);

    if (distance > maxRadius) {
      dx = (dx / distance) * maxRadius;
      dy = (dy / distance) * maxRadius;
    }

    thumb.style.transform = `translate(${dx}px, ${dy}px)`;

    const normX = dx / maxRadius;
    const normY = dy / maxRadius;
    const threshold = 0.22;

    const newInputs = new Set<string>();
    if (normY < -threshold) newInputs.add("forward");
    if (normY > threshold) newInputs.add("backward");
    if (normX < -threshold) newInputs.add("left");
    if (normX > threshold) newInputs.add("right");

    activeInputs.forEach((input) => {
      if (!newInputs.has(input)) {
        socket.emit("input up", input);
      }
    });

    newInputs.forEach((input) => {
      if (!activeInputs.has(input)) {
        socket.emit("input down", input);
      }
    });

    activeInputs = newInputs;
  };

  const handleTouchStart = (e: TouchEvent) => {
    e.preventDefault();
    if (activeTouchId !== null) return;
    const touch = e.changedTouches[0];
    activeTouchId = touch.identifier;

    const rect = container.getBoundingClientRect();
    centerX = rect.left + rect.width / 2;
    centerY = rect.top + rect.height / 2;
    updateJoystick(touch.clientX, touch.clientY);
  };

  const handleTouchMove = (e: TouchEvent) => {
    e.preventDefault();
    if (activeTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === activeTouchId) {
        updateJoystick(e.changedTouches[i].clientX, e.changedTouches[i].clientY);
        break;
      }
    }
  };

  const handleTouchEnd = (e: TouchEvent) => {
    if (activeTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === activeTouchId) {
        activeTouchId = null;
        thumb.style.transform = `translate(0px, 0px)`;

        activeInputs.forEach((input) => {
          socket.emit("input up", input);
        });
        activeInputs.clear();
        break;
      }
    }
  };

  container.addEventListener("touchstart", handleTouchStart, { passive: false });
  window.addEventListener("touchmove", handleTouchMove, { passive: false });
  window.addEventListener("touchend", handleTouchEnd, { passive: false });
  window.addEventListener("touchcancel", handleTouchEnd, { passive: false });
}

// --- Action Power Charge System ---
let powerChargeTimer: number | null = null;
let currentActionPower = 0;
let activeActionType: string | null = null;

function startActionCharging(actionType: string) {
  if (powerChargeTimer !== null) return;

  activeActionType = actionType;
  currentActionPower = 0;

  const powerMeterContainer = document.getElementById("power-meter-container");
  const powerMeterBar = document.getElementById("power-meter-bar");

  if (powerMeterContainer) powerMeterContainer.style.display = "block";
  if (powerMeterBar) powerMeterBar.style.width = "0%";

  powerChargeTimer = window.setInterval(() => {
    currentActionPower += 4.5;
    if (currentActionPower > 100) currentActionPower = 100;

    if (powerMeterBar) powerMeterBar.style.width = `${currentActionPower}%`;

    if (activeGame && activeActionType) {
      activeGame.updateTrajectoryLine(
        activeActionType,
        currentActionPower,
        0,
        -1
      );
    }
  }, 25);
}

function releaseAndExecuteAction(actionType: string) {
  // Only the action that started the charge may release it; other releases (second key, stray mouseup) are ignored.
  if (powerChargeTimer === null || activeActionType !== actionType) return;
  clearInterval(powerChargeTimer);
  powerChargeTimer = null;

  const powerMeterContainer = document.getElementById("power-meter-container");
  if (powerMeterContainer) powerMeterContainer.style.display = "none";

  // Sol/sağ ok tuşu basılıyken vuruş eğim (spin) alır.
  const curve = (keysPressed["ArrowLeft"] ? 1 : 0) - (keysPressed["ArrowRight"] ? 1 : 0);
  socket.emit("kick_action", {
    type: actionType,
    power: Math.max(20, currentActionPower),
    curve,
  });

  if (activeGame) {
    activeGame.hideTrajectoryLine();
  }

  currentActionPower = 0;
  activeActionType = null;
}

// --- PlayStation Touch Action Buttons Setup ---
function setupPlayStationActionButtons() {
  const bindPowerButton = (btnId: string, actionType: string) => {
    const el = document.getElementById(btnId);
    if (!el) return;

    const onStart = (e: Event) => {
      e.preventDefault();
      startActionCharging(actionType);
    };

    const onEnd = (e: Event) => {
      e.preventDefault();
      releaseAndExecuteAction(actionType);
    };

    el.addEventListener("touchstart", onStart, { passive: false });
    el.addEventListener("touchend", onEnd, { passive: false });
    el.addEventListener("mousedown", onStart);
    el.addEventListener("mouseup", onEnd);
  };

  bindPowerButton("btn-circle", "boot");
  bindPowerButton("btn-cross", "tap");
  bindPowerButton("btn-triangle", "through_pass");
  bindPowerButton("btn-square", "cross");

  const sprintBtn = document.getElementById("btn-sprint");
  if (sprintBtn) {
    const sprintDown = (e: Event) => {
      e.preventDefault();
      socket.emit("input down", "sprint");
    };
    const sprintUp = (e: Event) => {
      e.preventDefault();
      socket.emit("input up", "sprint");
    };
    sprintBtn.addEventListener("touchstart", sprintDown, { passive: false });
    sprintBtn.addEventListener("touchend", sprintUp, { passive: false });
    sprintBtn.addEventListener("mousedown", sprintDown);
    sprintBtn.addEventListener("mouseup", sprintUp);
    sprintBtn.addEventListener("mouseleave", sprintUp);
  }

  // Touch equivalent of the F key: tackle (markaj) the ball carrier.
  const tackleBtn = document.getElementById("btn-tackle");
  if (tackleBtn) {
    const tackle = (e: Event) => {
      e.preventDefault();
      socket.emit("tackle");
    };
    tackleBtn.addEventListener("touchstart", tackle, { passive: false });
    tackleBtn.addEventListener("mousedown", tackle);
  }

  // Touch equivalent of the Q key: switch the controlled player to the one nearest the ball.
  const switchBtn = document.getElementById("btn-switch");
  if (switchBtn) {
    const switchPlayer = (e: Event) => {
      e.preventDefault();
      socket.emit("switch_player");
    };
    switchBtn.addEventListener("touchstart", switchPlayer, { passive: false });
    switchBtn.addEventListener("mousedown", switchPlayer);
  }
}

// Phones should play in landscape. Android browsers allow orientation lock only in fullscreen,
// and the request must come from a user gesture (the "join" click). iOS Safari ignores it,
// so index.html shows a rotate hint in portrait as a fallback.
async function enterLandscape() {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    }
    await (screen.orientation as any)?.lock?.("landscape");
  } catch {
    // Not supported on this device or browser; the rotate hint covers it.
  }
}

socket.on("start", ({ id, players, score, team }) => {
  setScores(score);

  for (const teamId of [0, 1]) {
    const element = document.getElementById(`team${teamId}`);
    if (element) element.style.color = "";
  }
  const scoreElement = document.getElementById(`team${team}`);
  if (scoreElement) {
    scoreElement.style.color = "yellow";
  }

  console.log("Game started:", id, players);
  if (activeGame) {
    activeGame.reconnect(id, players);
  } else {
    activeGame = new Game(id, players);

    setupMoveTouchJoystick();
    setupPlayStationActionButtons();
  }
});

socket.on("update clock", (time) => {
  const element = document.getElementById("timer");
  if (element) {
    const mins = Math.floor(time / 60);
    const sec = time % 60;
    element.innerText = `${mins}m${sec}`;
  }
});

socket.on("action", ({ id, type }) => {
  if (activeGame) activeGame.playAction(id, type);
});

socket.on("speaking_update", ({ id, isSpeaking }) => {
  if (activeGame) activeGame.setPlayerSpeaking(id, isSpeaking);
});

socket.on("match_ended", ({ reason }) => {
  alert(reason === "player_left" ? "Rakip maçtan ayrıldı. Lobiye dönülüyor." : "Maç sona erdi. Lobiye dönülüyor.");
  window.location.href = "../lobby.html";
});

socket.on("goal", ({ score }) => {
  setScores(score);
  const goalElement = document.getElementById("goal");
  if (goalElement) {
    goalElement.style.visibility = "visible";
    setTimeout(() => (goalElement.style.visibility = "hidden"), 5000);
  }
});

socket.on("tick", (players, ball) => {
  if (activeGame) activeGame.tick(players, ball);
});

// PC Keyboard Controls
// Arrows move (camera-relative), W/A/S/D are actions (through pass / cross / pass / shot; hold to charge), E or Shift sprint.
const heldActionKeys = new Set<string>();
const keyActions: { [key: string]: string } = {
  w: "through_pass",
  s: "tap",
  d: "boot",
  a: "cross",
};
const moveKeys: { [key: string]: string } = {
  ArrowUp: "forward",
  ArrowLeft: "left",
  ArrowDown: "backward",
  ArrowRight: "right",
};
const isTextField = (target: EventTarget | null) =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

document.addEventListener("keydown", (e) => {
  if (isTextField(e.target)) return;
  const key = e.key;
  const lower = key.toLowerCase();
  keysPressed[key] = true;

  if (moveKeys[key]) {
    socket.emit("input down", moveKeys[key]);
  } else if (lower === "q") {
    if (!e.repeat) socket.emit("switch_player");
  } else if (lower === "f") {
    if (!e.repeat) socket.emit("tackle");
  } else if (lower === "e" || key === "Shift") {
    socket.emit("input down", "sprint");
  } else if (keyActions[lower]) {
    if (!e.repeat && !heldActionKeys.has(lower)) {
      heldActionKeys.add(lower);
      startActionCharging(keyActions[lower]);
    }
  } else if (key === " ") {
    socket.emit("jump");
  }
});

document.addEventListener("keyup", (e) => {
  if (isTextField(e.target)) return;
  const key = e.key;
  const lower = key.toLowerCase();
  keysPressed[key] = false;

  if (moveKeys[key]) {
    socket.emit("input up", moveKeys[key]);
  } else if (lower === "e" || key === "Shift") {
    socket.emit("input up", "sprint");
  } else if (keyActions[lower] && heldActionKeys.has(lower)) {
    heldActionKeys.delete(lower);
    releaseAndExecuteAction(keyActions[lower]);
  }
});

// PC Mouse Controls
document.addEventListener("mousedown", (e) => {
  const target = e.target as HTMLElement;
  if (target && target.closest("#mobile-controls")) return;

  if (e.button === 0) {
    startActionCharging("boot");
  } else if (e.button === 2) {
    startActionCharging("tap");
  }
});

document.addEventListener("mouseup", (e) => {
  const target = e.target as HTMLElement;
  if (target && target.closest("#mobile-controls")) return;

  if (e.button === 0) {
    releaseAndExecuteAction("boot");
  } else if (e.button === 2) {
    releaseAndExecuteAction("tap");
  }
});

document.addEventListener("contextmenu", (event) => event.preventDefault());

// =========================================================
// PEERJS VOICE CHAT & SCREEN SHARE ENGINE
// =========================================================

let peer: any = null;
let myPeerId: string | null = null;
let gameIdentity: { username: string; roomId: string } | null = null;

socket.on("connect", () => {
  if (!gameIdentity) return;
  socket.emit("set username", gameIdentity.username);
  if (myPeerId) {
    socket.emit("peer_register", { peerId: myPeerId, ...gameIdentity });
  }
});
let localAudioStream: MediaStream | null = null;
let isGameMicMuted = false;
const peerCalls = new Map<string, any>();

function setupInGameButtons() {
  const micBtn = document.getElementById("game-mic-btn");
  const micIcon = document.getElementById("game-mic-icon");
  const micStatus = document.getElementById("game-mic-status");

  if (micBtn) {
    micBtn.style.display = "flex";
    micBtn.addEventListener("click", () => {
      if (!localAudioStream) return;
      isGameMicMuted = !isGameMicMuted;
      localAudioStream.getAudioTracks().forEach(track => track.enabled = !isGameMicMuted);

      if (micStatus) micStatus.textContent = isGameMicMuted ? "Sesi Aç" : "Sesi Kapat";
      if (micIcon) micIcon.className = isGameMicMuted ? "fas fa-microphone-slash" : "fas fa-microphone";
      micBtn.style.borderColor = isGameMicMuted ? "#ff3355" : "#00ff9b";
      micBtn.style.color = isGameMicMuted ? "#ff3355" : "#00ff9b";
    });
  }
}

function initPeerJSVoiceChat(username: string, roomId: string) {
  gameIdentity = { username, roomId };
  socket.emit("set username", username);

  const apiUrl = new URL(customServer);
  let peerHost = apiUrl.hostname || 'localhost';
  let peerSecure = apiUrl.protocol === 'https:';
  let peerPort = apiUrl.port ? parseInt(apiUrl.port) : (peerSecure ? 443 : 80);

  const savedServer = urlParams.get('server') || localStorage.getItem('customServerUrl');
  if (savedServer) {
    try {
      const parsed = new URL(savedServer.startsWith('http') ? savedServer : `http://${savedServer}`);
      peerHost = parsed.hostname;
      if (parsed.port) {
        peerPort = parseInt(parsed.port);
      } else {
        peerPort = parsed.protocol === 'https:' ? 443 : 4000;
      }
      peerSecure = parsed.protocol === 'https:';
    } catch (e) {}
  }

  // Ensure clean hostname without colons or slashes
  peerHost = peerHost.replace(/[^a-zA-Z0-9.-]/g, '');

  if (typeof Peer !== 'undefined') {
    peer = new Peer({
      host: peerHost,
      port: peerPort,
      path: '/peerjs/',
      secure: peerSecure,
      pingInterval: 5000,
      debug: 2
    });

    peer.on('open', (id: string) => {
      console.log("PeerJS Voice Chat Connected. ID:", id);
      myPeerId = id;
      socket.emit("peer_register", { peerId: id, username, roomId });
    });

    peer.on('disconnected', () => {
      console.warn("PeerJS disconnected, attempting reconnect...");
      if (peer) peer.reconnect();
    });

    peer.on('error', (err: any) => {
      console.error("PeerJS error:", err);
    });

    peer.on('call', (call: any) => {
      console.log("Incoming PeerJS call from peer:", call.peer);
      peerCalls.set(call.peer, call);

      if (localAudioStream) {
        call.answer(localAudioStream);
      } else {
        call.answer();
      }

      call.on('stream', (remoteStream: MediaStream) => {
        console.log("Remote voice stream received from peer:", call.peer);
        playRemoteAudioStream(call.peer, remoteStream);
      });

      call.on('close', () => {
        removeAudioElement(call.peer);
        peerCalls.delete(call.peer);
      });
    });
  }

  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    navigator.mediaDevices.getUserMedia({ audio: true, video: false })
      .then(stream => {
        localAudioStream = stream;
        console.log("Microphone connected. PeerJS voice chat active.");

        setupAudioSpeakingDetector(stream, (isSpeaking: boolean) => {
          socket.emit("speaking", isSpeaking);
        });
      })
      .catch(err => {
        console.warn("Microphone not found or permission denied. Listening mode active.", err);
      });
  }
}

function callPeerVoice(peerId: string) {
  if (!peer || !localAudioStream || peerCalls.has(peerId) || peerId === myPeerId) return;

  console.log("Calling peer for voice chat:", peerId);
  const call = peer.call(peerId, localAudioStream);
  peerCalls.set(peerId, call);

  call.on('stream', (remoteStream: MediaStream) => {
    console.log("Remote voice stream received from called peer:", peerId);
    playRemoteAudioStream(peerId, remoteStream);
  });

  call.on('close', () => {
    removeAudioElement(peerId);
    peerCalls.delete(peerId);
  });

  call.on('error', (err: any) => {
    console.error("Error calling peer voice:", peerId, err);
  });
}

function playRemoteAudioStream(peerId: string, stream: MediaStream) {
  let audioElem = document.getElementById(`audio-${peerId}`) as HTMLAudioElement;
  if (!audioElem) {
    audioElem = document.createElement("audio");
    audioElem.id = `audio-${peerId}`;
    audioElem.autoplay = true;
    audioElem.setAttribute("playsinline", "true");
    audioElem.controls = false;
    audioElem.style.display = "none";
    document.body.appendChild(audioElem);
  }
  audioElem.srcObject = stream;
  audioElem.muted = false;
  audioElem.volume = 1.0;
  audioElem.play().catch(e => console.warn("Audio play error:", e));
}

function removeAudioElement(peerId: string) {
  const audioElem = document.getElementById(`audio-${peerId}`);
  if (audioElem) audioElem.remove();
}

function setupAudioSpeakingDetector(stream: MediaStream, onSpeakingCallback: (isSpeaking: boolean) => void) {
  if (!stream || stream.getAudioTracks().length === 0) return;

  try {
    const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContext) return;

    const audioCtx = new AudioContext();
    if (audioCtx.state === 'suspended') {
      const resumeAudio = () => { audioCtx.resume(); document.removeEventListener('click', resumeAudio); };
      document.addEventListener('click', resumeAudio);
      audioCtx.resume();
    }

    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);

    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    let lastSpeaking = false;

    function checkSpeaking() {
      analyser.getByteFrequencyData(dataArray);
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) {
        sum += dataArray[i];
      }
      const average = sum / dataArray.length;
      const isSpeaking = average > 12;

      if (isSpeaking !== lastSpeaking) {
        lastSpeaking = isSpeaking;
        onSpeakingCallback(isSpeaking);
      }

      requestAnimationFrame(checkSpeaking);
    }

    checkSpeaking();
  } catch (err) {
    console.warn("Could not setup audio speaking detector:", err);
  }
}

socket.on("game_peer_list", (peers: { peerId: string; socketId: string }[]) => {
  if (!peers) return;
  peers.forEach(p => {
    if (p.peerId && p.peerId !== myPeerId) {
      callPeerVoice(p.peerId);
    }
  });
});

socket.on("game_peer_joined", ({ peerId }) => {
  if (peerId && peerId !== myPeerId) {
    callPeerVoice(peerId);
  }
});

window.addEventListener("DOMContentLoaded", () => {
  const btn = document.getElementById("enter-game-btn");
  const input = document.getElementById("username-input") as HTMLInputElement;
  const serverInput = document.getElementById("serverurl-input") as HTMLInputElement;
  const roomInput = document.getElementById("gameroom-input") as HTMLInputElement;
  const modal = document.getElementById("name-modal");

  const storedNickname = localStorage.getItem('userNickname') || "";
  const prefilledNickname = urlParams.get('nickname') || storedNickname;
  const prefilledRoom = urlParams.get('room') || "saha-1";

  if (input && prefilledNickname) input.value = prefilledNickname;
  // The display name is managed on the web settings page, so it is read-only once it has been saved.
  if (input && storedNickname) {
    input.readOnly = true;
    input.title = "Adını Ayarlar sayfasından değiştirebilirsin";
  }
  if (roomInput && prefilledRoom) roomInput.value = prefilledRoom;
  if (serverInput) serverInput.value = customServer;

  const startGame = () => {
    const username = input ? input.value.trim() || "Oyuncu" : "Oyuncu";
    const gameRoomId = roomInput ? roomInput.value.trim() || "saha-1" : "saha-1";

    localStorage.setItem('userNickname', username);
    if (modal) modal.style.display = "none";
    document.body.classList.add("in-game");
    void enterLandscape();
    setupInGameButtons();

    initPeerJSVoiceChat(username, gameRoomId);
  };

  if (btn) btn.addEventListener("click", startGame);
  if (input) {
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") startGame();
    });
  }

  // AUTO JOIN: If nickname query param is present in URL (e.g. from Cundai WebView)
  if (prefilledNickname && (urlParams.has('nickname') || urlParams.has('auto'))) {
    console.log("Auto-joining 3D Stadium World for user:", prefilledNickname);
    startGame();
  }
});
