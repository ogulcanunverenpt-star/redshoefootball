import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";

const gltfLoader = new GLTFLoader();
const PLAYER_HEIGHT = 1.85;
// Clip names inside gdbot.glb
const CLIP = {
  idle: "Idle",
  walk: "walk",
  run: "run",
  kick: "simple_punch",
};
let cachedGltf: { scene: THREE.Group; animations: THREE.AnimationClip[] } | null = null;

export class Player extends THREE.Group {
  team: number;
  kit: string;
  username: string;
  nameTagElement: HTMLDivElement;
  controlMarker: THREE.Mesh;
  isControlled = false;
  mixer: THREE.AnimationMixer | null = null;
  actions: { [key: string]: THREE.AnimationAction } = {};
  currentAction: THREE.AnimationAction | null = null;

  head: THREE.Object3D;
  body: THREE.Object3D;
  leftLeg: THREE.Object3D | null = null;
  rightLeg: THREE.Object3D | null = null;

  isKicking = false;
  kickTimer = 0;

  constructor(team: number, username: string = "Player", kit: string = "") {
    super();
    this.team = team;
    this.username = username;
    this.kit = kit;

    // Create 3D HTML Name Tag element above player head
    this.nameTagElement = document.createElement("div");
    this.nameTagElement.className = "player-nametag";
    this.nameTagElement.textContent = username;
    this.nameTagElement.style.cssText = `
      position: absolute;
      display: none;
      transform: translate(-50%, -100%);
      color: #ffffff;
      background: rgba(0, 0, 0, 0.7);
      padding: 4px 12px;
      border-radius: 6px;
      font-size: 14px;
      font-family: 'Inter', sans-serif;
      font-weight: bold;
      pointer-events: none;
      white-space: nowrap;
      transition: color 0.15s, border-color 0.15s, box-shadow 0.15s;
      z-index: 1500;
      border: 2px solid transparent;
    `;
    document.body.appendChild(this.nameTagElement);

    // Red ring under the feet, shown only for the player this client currently controls.
    this.controlMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.6, 32),
      new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    this.controlMarker.rotation.x = -Math.PI / 2;
    this.controlMarker.position.y = 0.03;
    this.controlMarker.visible = false;
    this.add(this.controlMarker);
    const fallbackGroup = this.createProceduralRiggedPlayer(team, kit);
    this.head = fallbackGroup.getObjectByName("head") || fallbackGroup;
    this.body = fallbackGroup.getObjectByName("body") || fallbackGroup;
    this.add(fallbackGroup);

    // Load the robot model (gdbot.glb) with its own clips
    const loadPlayerModel = (gltfData: { scene: THREE.Group; animations: THREE.AnimationClip[] }) => {
      this.remove(fallbackGroup);

      // Clone skeleton & scene so each player moves independently
      const clonedScene = SkeletonUtils.clone(gltfData.scene) as THREE.Group;

      // Scale so the model is PLAYER_HEIGHT tall, then rest its feet on the ground
      const box = new THREE.Box3().setFromObject(clonedScene);
      const height = box.max.y - box.min.y;
      const scale = height > 0 ? PLAYER_HEIGHT / height : 1;
      clonedScene.scale.setScalar(scale);
      clonedScene.position.y = -box.min.y * scale;

      clonedScene.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          child.castShadow = true;
          child.receiveShadow = true;
          // Clone materials first: clones share the source material, so tinting it would recolour every player.
          if (kit) {
            const tint = (m: THREE.Material) => {
              const copy = m.clone() as THREE.MeshStandardMaterial;
              if (copy.color) copy.color.set(kit);
              return copy;
            };
            mesh.material = Array.isArray(mesh.material) ? mesh.material.map(tint) : tint(mesh.material);
          }
        }
      });

      this.add(clonedScene);

      if (gltfData.animations && gltfData.animations.length > 0) {
        this.mixer = new THREE.AnimationMixer(clonedScene);

        gltfData.animations.forEach((clip) => {
          if (this.mixer) {
            this.actions[clip.name] = this.mixer.clipAction(clip);
          }
        });

        const idleAction = this.actions[CLIP.idle] || Object.values(this.actions)[0];
        if (idleAction) {
          idleAction.play();
          this.currentAction = idleAction;
        }
      }
    };

    if (cachedGltf) {
      loadPlayerModel(cachedGltf);
    } else {
      const playerUrl = window.location.origin + "/gdbot.glb";
      gltfLoader.load(
        playerUrl,
        (gltf) => {
          console.log("gdbot.glb loaded from:", playerUrl);
          cachedGltf = { scene: gltf.scene, animations: gltf.animations };
          loadPlayerModel(cachedGltf);
        },
        undefined,
        (err) => {
          console.warn("gdbot.glb load failed, keeping procedural player:", err);
        }
      );
    }
  }

  setSpeaking(isSpeaking: boolean) {
    if (this.nameTagElement) {
      this.nameTagElement.style.color = isSpeaking ? "#00ff9b" : "#ffffff";
      this.nameTagElement.style.borderColor = isSpeaking ? "#00ff9b" : "transparent";
      this.nameTagElement.style.borderWidth = isSpeaking ? "2px" : "0px";
      this.nameTagElement.style.borderStyle = "solid";
      if (isSpeaking) {
        this.nameTagElement.style.boxShadow = "0 0 15px #00ff9b";
        this.nameTagElement.innerHTML = `🎤 ${escapeHtml(this.username)}`;
      } else {
        this.nameTagElement.style.boxShadow = "none";
        this.nameTagElement.innerHTML = escapeHtml(this.username);
      }
    }
  }

  updateNameTagPosition(camera: THREE.PerspectiveCamera) {
    if (!this.nameTagElement) return;
    const tempVector = new THREE.Vector3();
    this.getWorldPosition(tempVector);
    tempVector.y += 2.3; // Above head

    tempVector.project(camera);

    const x = (tempVector.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-(tempVector.y * 0.5) + 0.5) * window.innerHeight;

    // Name tags are shown only for the controlled player.
    if (this.isControlled && tempVector.z < 1) {
      this.nameTagElement.style.display = "block";
      this.nameTagElement.style.left = `${x}px`;
      this.nameTagElement.style.top = `${y}px`;
    } else {
      this.nameTagElement.style.display = "none";
    }
  }

  setControlled(on: boolean) {
    if (this.isControlled === on) return;
    this.isControlled = on;
    this.controlMarker.visible = on;
    this.nameTagElement.style.display = on ? "block" : "none";
    this.nameTagElement.style.borderColor = on ? "#ef4444" : "transparent";
    this.nameTagElement.style.boxShadow = on ? "0 0 12px #ef4444" : "none";
  }

  dispose() {
    if (this.nameTagElement && this.nameTagElement.parentNode) {
      this.nameTagElement.parentNode.removeChild(this.nameTagElement);
    }
  }

  createProceduralRiggedPlayer(team: number, kit: string = ""): THREE.Group {
    const group = new THREE.Group();
    const teamColor = kit ? new THREE.Color(kit).getHex() : team === 0 ? 0xff0022 : 0x0044ff;
    const mat = new THREE.MeshStandardMaterial({ color: teamColor, roughness: 0.6 });
    const shortsMat = new THREE.MeshStandardMaterial({ color: team === 0 ? 0x220000 : 0x000033, roughness: 0.6 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xd2a17f, roughness: 0.8 });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.4 });

    const headGeo = new THREE.BoxGeometry(0.42, 0.45, 0.42);
    const head = new THREE.Mesh(headGeo, skinMat);
    head.name = "head";
    head.position.y = 1.65;
    group.add(head);

    const bodyGeo = new THREE.BoxGeometry(0.85, 0.8, 0.45);
    const body = new THREE.Mesh(bodyGeo, mat);
    body.name = "body";
    body.position.y = 1.0;
    group.add(body);

    const shortsGeo = new THREE.BoxGeometry(0.85, 0.35, 0.46);
    const shorts = new THREE.Mesh(shortsGeo, shortsMat);
    shorts.position.y = 0.55;
    group.add(shorts);

    const leftLegGroup = new THREE.Group();
    leftLegGroup.position.set(-0.25, 0.5, 0);
    const leftLegMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.65, 0.24), skinMat);
    leftLegMesh.position.y = -0.32;
    leftLegGroup.add(leftLegMesh);

    const leftBoot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.15, 0.38), bootMat);
    leftBoot.position.set(0, -0.6, 0.08);
    leftLegGroup.add(leftBoot);

    group.add(leftLegGroup);
    this.leftLeg = leftLegGroup;

    const rightLegGroup = new THREE.Group();
    rightLegGroup.position.set(0.25, 0.5, 0);
    const rightLegMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.65, 0.24), skinMat);
    rightLegMesh.position.y = -0.32;
    rightLegGroup.add(rightLegMesh);

    const rightBoot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.15, 0.38), bootMat);
    rightBoot.position.set(0, -0.6, 0.08);
    rightLegGroup.add(rightBoot);

    group.add(rightLegGroup);
    this.rightLeg = rightLegGroup;

    return group;
  }

  playKickAnimation() {
    this.isKicking = true;
    this.kickTimer = 0;

    const kickAction = this.actions[CLIP.kick];
    if (kickAction && this.mixer) {
      if (this.currentAction) this.currentAction.stop();
      kickAction.reset().setLoop(THREE.LoopOnce, 1).play();
      this.currentAction = kickAction;
    }
  }

  playPassAnimation() {
    this.playKickAnimation();
  }

  switchAction(newAction: THREE.AnimationAction | null) {
    if (!newAction || this.currentAction === newAction) return;
    if (this.currentAction) this.currentAction.fadeOut(0.15);
    newAction.reset().fadeIn(0.15).play();
    this.currentAction = newAction;
  }

  // Turns the model towards `yaw` at a fixed rate, taking the shortest way round.
  faceTowards(yaw: number, delta: number) {
    const diff = Math.atan2(Math.sin(yaw - this.rotation.y), Math.cos(yaw - this.rotation.y));
    this.rotation.y += diff * Math.min(1, delta * 12);
  }

  updateAnimation(delta: number, isMoving: boolean, isSprinting = false) {
    if (this.mixer) {
      this.mixer.update(delta);

      if (!this.isKicking) {
        const moveAction = isSprinting
          ? this.actions[CLIP.run] || this.actions[CLIP.walk]
          : this.actions[CLIP.walk] || this.actions[CLIP.run];
        const idleAction = this.actions[CLIP.idle];

        if (isMoving && moveAction) {
          this.switchAction(moveAction);
        } else if (!isMoving && idleAction) {
          this.switchAction(idleAction);
        }
      }
    }

    if (this.isKicking) {
      this.kickTimer += delta * 14;
      const kickPhase = Math.sin(this.kickTimer);
      const kickAngle = kickPhase > 0 ? -kickPhase * 1.5 : kickPhase * 0.5;
      if (this.rightLeg) {
        this.rightLeg.rotation.x = kickAngle;
      }

      if (this.kickTimer >= Math.PI) {
        this.isKicking = false;
        if (this.rightLeg) this.rightLeg.rotation.x = 0;
      }
    } else if (isMoving && this.leftLeg && this.rightLeg) {
      const runCycle = Math.sin(Date.now() * 0.01) * 0.6;
      this.leftLeg.rotation.x = runCycle;
      this.rightLeg.rotation.x = -runCycle;
    } else if (this.leftLeg && this.rightLeg) {
      this.leftLeg.rotation.x = 0;
      this.rightLeg.rotation.x = 0;
    }
  }
}

function escapeHtml(str: string) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
