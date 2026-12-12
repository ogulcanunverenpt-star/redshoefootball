import * as THREE from "three";
import { Ball } from "./ball";
import { Quaternion } from "./main";
import { CustomMap } from "./map";
import { Player } from "./player";

export type Position = { x: number; y: number; z: number };

export type Players = {
  [key: string]: {
    position: Position;
    looking: Quaternion;
    facing?: Quaternion;
    team: number;
    username?: string;
    sprinting?: boolean;
    kit?: string;
    isKeeper?: boolean;
    controlledBy?: string | null;
  };
};

// Broadcast camera from League-Soccer (Match::UpdateIngameCamera, camMethod 1) with its default settings.
// League-Soccer is Z-up (x = length, y = width, z = height); three.js is Y-up, so see toLeagueSoccer.
const BROADCAST_FOV = 21.5;
const BROADCAST_FOLLOW = { x: 0.85, y: 0.75, z: 0.2 };
// Zoomed out 1.35x from the League-Soccer defaults so the whole pitch width fits on screen.
const BROADCAST_OFFSET = { x: 0, y: -78.2, z: 39.2 };
const BROADCAST_MAX_LENGTH = 90.6;
const BROADCAST_MAX_WIDTH = 24.9;
const FOCUS_HISTORY = 150;

// Converts a three.js point to League-Soccer axes. three.z is the pitch length, three.x the width and three.y the height.
const toLeagueSoccer = (x: number, y: number, z: number) => ({ x: z, y: x, z: y });

export class Game {
  clock = new THREE.Clock();
  scene = new THREE.Scene();
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });

  camera: THREE.PerspectiveCamera;
  focusHistory: { x: number; y: number; z: number }[] = [];
  ballHolderId: string | null = null;
  ball = new Ball();
  trajectoryLine: THREE.Line | null = null;

  id: string;
  // Roster key of the body this client's socket controls (null while spectating).
  controlKey: string | null = null;
  players: Players;
  map: CustomMap;
  playerObjects: { [key: string]: Player } = {};

  constructor(
    id: string,
    players: Players
  ) {
    this.id = id;
    this.players = players;

    Object.entries(players).forEach(([id, { position, team, username, kit }]) => {
      this.playerJoined(id, position, team, username, kit);
    });

    this.map = new CustomMap({ x: 0, y: 0, z: 0 });

    this.camera = new THREE.PerspectiveCamera(
      BROADCAST_FOV,
      window.innerWidth / window.innerHeight,
      0.1,
      1000
    );

    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    document.body.appendChild(this.renderer.domElement);

    // Keep the view filling the screen when the phone rotates or the window is resized.
    window.addEventListener("resize", () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    const loader = new THREE.TextureLoader();
    loader.load("sky_image.jpeg", (texture) => {
      const rt = new THREE.WebGLCubeRenderTarget(texture.image.height);
      rt.fromEquirectangularTexture(this.renderer, texture);
      this.scene.background = rt.texture;
    });

    this.scene.add(this.map);
    this.ball.position.set(0, 2, 0);
    this.scene.add(this.ball);

    // Create 3D Trajectory Line above ball for power charging
    this.createTrajectoryLine();

    this.animate();
  }

  createTrajectoryLine() {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i < 20; i++) points.push(new THREE.Vector3(0, 0, 0));

    const curveGeo = new THREE.BufferGeometry().setFromPoints(points);
    const curveMat = new THREE.LineDashedMaterial({
      color: 0xffff00,
      linewidth: 3,
      scale: 1,
      dashSize: 0.4,
      gapSize: 0.2,
    });

    this.trajectoryLine = new THREE.Line(curveGeo, curveMat);
    this.trajectoryLine.visible = false;
    this.scene.add(this.trajectoryLine);
  }

  updateTrajectoryLine(
    actionType: string,
    power: number,
    _curveX: number,
    _curveY: number
  ) {
    if (!this.trajectoryLine || power <= 0) {
      if (this.trajectoryLine) this.trajectoryLine.visible = false;
      return;
    }

    const normPower = power / 100;
    const points = this.trajectoryLine.geometry.attributes.position.array as Float32Array;
    const numPoints = 20;

    let speed = 10 + normPower * 18;
    let upSpeed = 2 + normPower * 4;

    if (actionType === "cross") {
      speed = 10 + normPower * 12;
      upSpeed = 6 + normPower * 8;
    } else if (actionType === "tap") {
      speed = 5 + normPower * 6;
      upSpeed = 1.0;
    } else if (actionType === "through_pass") {
      speed = 8 + normPower * 12;
      upSpeed = 0.5;
    }

    // Kicks go where the player is running (facing), so the preview follows that rather than the camera-relative input frame.
    const look = this.controlKey ? (this.players[this.controlKey]?.facing ?? this.players[this.controlKey]?.looking) : undefined;
    const direction = new THREE.Vector3(0, 0, -1);
    if (look) direction.applyQuaternion(new THREE.Quaternion(look.x, look.y, look.z, look.w));
    direction.y = 0;
    direction.normalize();

    let vx = direction.x * speed;
    let vy = upSpeed;
    let vz = direction.z * speed;
    let px = this.ball.position.x;
    let py = this.ball.position.y + 0.35;
    let pz = this.ball.position.z;

    const dt = 0.08;
    const gravity = -10;

    for (let i = 0; i < numPoints; i++) {
      points[i * 3] = px;
      points[i * 3 + 1] = Math.max(py, 0.1);
      points[i * 3 + 2] = pz;

      vy += gravity * dt;
      px += vx * dt;
      py += vy * dt;
      pz += vz * dt;
    }

    this.trajectoryLine.geometry.attributes.position.needsUpdate = true;
    this.trajectoryLine.computeLineDistances();
    this.trajectoryLine.visible = true;
  }

  hideTrajectoryLine() {
    if (this.trajectoryLine) this.trajectoryLine.visible = false;
  }

  playerJoined = (id: string, { x, y, z }: Position, team: number, username: string = "Player", kit: string = "") => {
    this.playerLeft(id);
    const player = new Player(team, username, kit);
    player.position.set(x, y, z);
    this.scene.add(player);
    this.playerObjects[id] = player;
  };

  playerLeft = (id: string) => {
    if (this.playerObjects[id]) {
      this.playerObjects[id].dispose();
      this.scene.remove(this.playerObjects[id]);
      delete this.playerObjects[id];
    }
  };

  reconnect(id: string, players: Players) {
    Object.keys(this.playerObjects).forEach((playerId) => this.playerLeft(playerId));
    this.id = id;
    this.players = players;
    Object.entries(players).forEach(([playerId, { position, team, username, kit }]) => {
      this.playerJoined(playerId, position, team, username, kit);
    });
  }

  setPlayerSpeaking = (id: string, isSpeaking: boolean) => {
    if (this.playerObjects[id]) {
      this.playerObjects[id].setSpeaking(isSpeaking);
    }
  };

  playAction = (id: string, actionType: string) => {
    if (this.playerObjects[id]) {
      if (actionType === "boot" || actionType === "cross") {
        this.playerObjects[id].playKickAnimation();
      } else if (actionType === "tap" || actionType === "through_pass") {
        this.playerObjects[id].playPassAnimation();
      }
    }
  };

  tick = (
    players: Players,
    ball: {
      position: Position;
      attached: null | { id: string; offset: Position };
      orientation: { x: number; y: number; z: number; w: number };
    }
  ) => {
    const delta = 0.016;
    this.players = players;
    this.ballHolderId = ball.attached ? ball.attached.id : null;
    this.controlKey = Object.keys(players).find((k) => players[k].controlledBy === this.id) ?? null;

    Object.entries(players).forEach(([id, data]: [string, any]) => {
      const { position, looking, facing, username } = data;
      // Models turn to the run direction; `looking` is only the camera-relative input frame.
      const orient = facing ?? looking;
      const q = new THREE.Quaternion(orient.x, orient.y, orient.z, orient.w);

      if (!this.playerObjects[id]) {
        this.playerJoined(id, position, data.team, username || "Player", data.kit);
      }
      const player = this.playerObjects[id];
      player.setControlled(id === this.controlKey);
      const prevPos = player.position.clone();
      player.position.set(position.x, position.y, position.z);

      const euler = new THREE.Euler().setFromQuaternion(q, "YXZ");
      const lookYaw = euler.y + Math.PI;

      const distMoved = prevPos.distanceTo(player.position);
      const isMoving = distMoved > 0.01;
      // While running the model turns to the running direction; otherwise it faces the camera look.
      const moveYaw = Math.atan2(player.position.x - prevPos.x, player.position.z - prevPos.z);
      player.faceTowards(isMoving ? moveYaw : lookYaw, delta);
      player.updateAnimation(delta, isMoving, !!data.sprinting);
    });

    Object.values(this.playerObjects).forEach((player) => {
      player.updateNameTagPosition(this.camera);
    });

    this.ball.position.set(ball.position.x, ball.position.y, ball.position.z);
    const o = ball.orientation;
    this.ball.quaternion.set(o.x, o.y, o.z, o.w);
  };

  // Smooths the camera focus over the last FOCUS_HISTORY frames, as in League-Soccer's camera.
  smoothFocus(focus: { x: number; y: number; z: number }) {
    this.focusHistory.unshift(focus);
    if (this.focusHistory.length > FOCUS_HISTORY) this.focusHistory.pop();

    const sum = { x: 0, y: 0, z: 0 };
    let weightSum = 0;
    this.focusHistory.forEach((p, i) => {
      const t = i / FOCUS_HISTORY;
      const weight = (Math.sin((t - 0.3) * 1.4 * Math.PI) * 0.5 + 0.5) * Math.pow(1 - t, 0.3);
      sum.x += p.x * weight;
      sum.y += p.y * weight;
      sum.z += p.z * weight;
      weightSum += weight;
    });
    return { x: sum.x / weightSum, y: sum.y / weightSum, z: sum.z / weightSum };
  }

  updateBroadcastCamera() {
    // The camera follows the ball only. Ball height is scaled by 0.1 as in League-Soccer.
    const ballPos = this.ball.position;
    const b = toLeagueSoccer(ballPos.x, ballPos.y * 0.1, ballPos.z);

    const smoothed = this.smoothFocus(b);
    const look = {
      x: THREE.MathUtils.clamp(smoothed.x, -BROADCAST_MAX_LENGTH, BROADCAST_MAX_LENGTH),
      y: THREE.MathUtils.clamp(smoothed.y, -BROADCAST_MAX_WIDTH, BROADCAST_MAX_WIDTH),
      z: smoothed.z,
    };
    const cam = {
      x: BROADCAST_OFFSET.x + BROADCAST_FOLLOW.x * look.x,
      y: BROADCAST_OFFSET.y + BROADCAST_FOLLOW.y * look.y,
      z: BROADCAST_OFFSET.z + BROADCAST_FOLLOW.z * look.z,
    };

    // Inverse of toLeagueSoccer: League-Soccer (x, y, z) -> three (y, z, x).
    this.camera.position.set(cam.y, cam.z, cam.x);
    this.camera.lookAt(look.y, look.z, look.x);
  }

  // Rotation that maps the default facing (-z) onto the camera's horizontal forward direction.
  // Movement input is rotated by this, so Up moves away from the camera and Left moves screen-left.
  getCameraLookQuaternion(): Quaternion {
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() < 1e-6) return { x: 0, y: 0, z: 0, w: 1 };
    forward.normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), forward);
    return { x: q.x, y: q.y, z: q.z, w: q.w };
  }

  animate = () => {
    requestAnimationFrame(this.animate);

    this.updateBroadcastCamera();
    this.map.animate(this.controlKey && this.players[this.controlKey] ? this.players[this.controlKey].position : { x: 0, y: 0, z: 0 });

    this.renderer.render(this.scene, this.camera);
  };
}
