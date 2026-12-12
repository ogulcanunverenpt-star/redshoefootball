import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Crowd } from "./crowd";
import { Position } from "./game";
import { Goal } from "./goal";
import { Grass } from "./grass";
import { PITCH_HALF_LENGTH, PITCH_HALF_WIDTH } from "./pitch";

const gltfLoader = new GLTFLoader();

// Draws the standard pitch markings on a transparent canvas sized to the 72 x 110 m pitch.
// Dimensions are FIFA standard markings (penalty area 40.3 x 16.5 m, goal area 18.3 x 5.5 m,
// centre circle 9.15 m, penalty spot 11 m) so they stay proportional to the League-Soccer pitch.
function createPitchLines(rotation: THREE.Vector3): THREE.Mesh {
  const PX_PER_M = 12;
  const W = PITCH_HALF_WIDTH * 2 * PX_PER_M;
  const H = PITCH_HALF_LENGTH * 2 * PX_PER_M;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const m = (metres: number) => metres * PX_PER_M;
  const cx = W / 2;
  const cy = H / 2;

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = m(0.2);

  ctx.beginPath();
  ctx.moveTo(0, cy);
  ctx.lineTo(W, cy);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, m(9.15), 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(cx, cy, m(0.25), 0, Math.PI * 2);
  ctx.fill();

  // Penalty spots and arcs at both ends. The arcs are only visible outside the penalty area,
  // so the area interior is erased after drawing the full circle.
  const spotOffset = m(11);
  const areaHalfW = m(40.3 / 2);
  const areaDepth = m(16.5);
  const goalHalfW = m(18.3 / 2);
  const goalDepth = m(5.5);
  for (const end of [-1, 1]) {
    const spotY = cy + end * (H / 2 - spotOffset);
    ctx.beginPath();
    ctx.arc(cx, spotY, m(9.15), 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, spotY, m(0.25), 0, Math.PI * 2);
    ctx.fill();

    const areaTop = end < 0 ? 0 : H - areaDepth;
    const goalTop = end < 0 ? 0 : H - goalDepth;
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillRect(cx - areaHalfW, areaTop, areaHalfW * 2, areaDepth);
    ctx.restore();
    ctx.strokeRect(cx - areaHalfW, areaTop, areaHalfW * 2, areaDepth);
    ctx.strokeRect(cx - goalHalfW, goalTop, goalHalfW * 2, goalDepth);
  }

  // Redraw the touchlines and goal lines, since the area erase above clears part of the goal lines.
  const inset = ctx.lineWidth / 2;
  ctx.strokeRect(inset, inset, W - ctx.lineWidth, H - ctx.lineWidth);

  const texture = new THREE.CanvasTexture(canvas);
  texture.encoding = THREE.sRGBEncoding;
  const geometry = new THREE.PlaneGeometry(PITCH_HALF_WIDTH * 2, PITCH_HALF_LENGTH * 2);
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const lines = new THREE.Mesh(geometry, material);
  lines.rotation.setFromVector3(rotation);
  lines.position.y = 0.05;
  return lines;
}

export class CustomMap extends THREE.Scene {
  grasses: Grass[] = [];

  constructor(position: Position) {
    super();

    // Balanced Lighting
    const light1 = new THREE.DirectionalLight(0xffffff, 1.8);
    light1.position.set(20, 40, 20);
    this.add(light1);

    const light2 = new THREE.AmbientLight(0xffffff, 0.8);
    this.add(light2);

    // Load Low-Poly Stadium GLB
    const stadiumPaths = ["/stadium.glb", "/mini_stadium.glb", "stadium.glb", "mini_stadium.glb"];
    const loadStadium = (index: number) => {
      if (index >= stadiumPaths.length) return;
      const path = stadiumPaths[index];
      gltfLoader.load(
        path,
        (gltf) => {
          const stadium = gltf.scene;
          stadium.scale.set(3, 3, 3);
          stadium.position.set(0, -1.8, 0);

          stadium.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              const mesh = child as THREE.Mesh;
              mesh.receiveShadow = true;
              mesh.castShadow = true;

              if (mesh.material) {
                const mat = mesh.material as THREE.MeshStandardMaterial;
                if (mat.color && mat.color.r > 0.98 && mat.color.g > 0.98 && mat.color.b > 0.98) {
                  mat.color.setHex(0x3a4f66);
                }
                mat.roughness = 0.7;
                mat.metalness = 0.2;
              }
            }
          });

          this.add(stadium);
          console.log(`Loaded ${path} successfully at position Y = -1.8`);
        },
        undefined,
        () => {
          loadStadium(index + 1);
        }
      );
    };

    loadStadium(0);

    const planeGeometry = new THREE.PlaneGeometry(PITCH_HALF_WIDTH * 2 + 10, PITCH_HALF_LENGTH * 2 + 10);
    const planeMaterial = new THREE.MeshBasicMaterial({
      color: 0x2e7d32,
      side: THREE.DoubleSide,
    });
    const plane = new THREE.Mesh(planeGeometry, planeMaterial);
    const rotation = new THREE.Vector3(-Math.PI / 2, 0, 0);
    plane.rotation.setFromVector3(rotation);
    this.add(plane);

    // End boards behind each goal line, scaled from the old 11.25 m segments to the 72 m width.
    const sideAGeometry = new THREE.PlaneGeometry(27, 2.5);
    const redMaterial = new THREE.MeshBasicMaterial({
      color: 0xff0000,
      side: THREE.DoubleSide,
    });
    const blueMaterial = new THREE.MeshBasicMaterial({
      color: 0x0000ff,
      side: THREE.DoubleSide,
    });
    const side1a = new THREE.Mesh(sideAGeometry, redMaterial);
    const side2a = new THREE.Mesh(sideAGeometry, blueMaterial);
    side1a.position.z = PITCH_HALF_LENGTH;
    side1a.position.x = -22.5;
    side2a.position.z = -PITCH_HALF_LENGTH;
    side2a.position.x = 22.5;
    this.add(side1a);
    this.add(side2a);
    const side1b = new THREE.Mesh(sideAGeometry, redMaterial);
    const side2b = new THREE.Mesh(sideAGeometry, blueMaterial);
    side1b.position.z = PITCH_HALF_LENGTH;
    side1b.position.x = 22.5;
    side2b.position.z = -PITCH_HALF_LENGTH;
    side2b.position.x = -22.5;
    this.add(side1b);
    this.add(side2b);

    const sideBGeometry = new THREE.PlaneGeometry(PITCH_HALF_LENGTH * 2, 2.5);
    const sideBMaterial = new THREE.MeshBasicMaterial({
      color: 0x606060,
      side: THREE.DoubleSide,
    });
    const sideBRotation = new THREE.Vector3(0, Math.PI / 2, 0);
    const side3 = new THREE.Mesh(sideBGeometry, sideBMaterial);
    const side4 = new THREE.Mesh(sideBGeometry, sideBMaterial);
    side3.rotation.setFromVector3(sideBRotation);
    side3.position.x = PITCH_HALF_WIDTH;
    side4.rotation.setFromVector3(sideBRotation);
    side4.position.x = -PITCH_HALF_WIDTH;
    this.add(side3);
    this.add(side4);
    const side5 = new THREE.Mesh(sideBGeometry, redMaterial);
    const side6 = new THREE.Mesh(sideBGeometry, blueMaterial);
    side5.rotation.setFromVector3(sideBRotation);
    side5.position.x = PITCH_HALF_WIDTH;
    side6.rotation.setFromVector3(sideBRotation);
    side6.position.x = -PITCH_HALF_WIDTH;
    this.add(side5);
    this.add(side6);

    const goal1 = new Goal();
    goal1.position.z = PITCH_HALF_LENGTH;
    const goal1Rotation = new THREE.Vector3(0, Math.PI, 0);
    goal1.rotation.setFromVector3(goal1Rotation);
    this.add(goal1);

    const goal2 = new Goal();
    goal2.position.z = -PITCH_HALF_LENGTH;
    this.add(goal2);

    this.add(createPitchLines(rotation));

    this.add(new Crowd());

    // GRASS
    // Cells are 4 m across the width and 5.5 m along the length (72 x 110 m pitch).
    const X_CELL = 4;
    const Z_CELL = 5.5;
    const clock = new THREE.Clock();

    for (let x = -PITCH_HALF_WIDTH + X_CELL / 2; x <= PITCH_HALF_WIDTH - X_CELL / 2; x += X_CELL) {
      for (let z = -PITCH_HALF_LENGTH + Z_CELL / 2; z <= PITCH_HALF_LENGTH - Z_CELL / 2; z += Z_CELL) {
        const distance = Math.hypot(position.x - x, position.z - z);
        const density = 10000 / (Math.pow(distance, 2) + 10) + 5;
        const grass = new Grass(X_CELL, Z_CELL, density, clock);
        grass.position.x = x;
        grass.position.z = z;
        this.grasses.push(grass);
        this.add(grass);
      }
    }
  }

  animate = (position: Position) => {
    this.grasses.forEach((grass) => {
      grass.animate(position);
    });
  };
}
