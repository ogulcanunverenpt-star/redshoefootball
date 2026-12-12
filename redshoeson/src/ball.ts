import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const BALL_RADIUS = 0.11;
// Visual size only; physics keeps BALL_RADIUS. The visual is lifted so its bottom still rests on the grass.
const VISUAL_RADIUS = 0.2;

export class Ball extends THREE.Group {
  constructor() {
    super();

    const visual = new THREE.Group();
    visual.position.y = VISUAL_RADIUS - BALL_RADIUS;
    this.add(visual);

    // Visible immediately with the textured sphere; replaced by ball.glb once it loads.
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(VISUAL_RADIUS, 24, 24),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 })
    );
    sphere.castShadow = true;
    visual.add(sphere);
    new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}football.jpeg`, (texture) => {
      sphere.material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.5 });
    });

    new GLTFLoader().load(
      `${import.meta.env.BASE_URL}ball.glb`,
      (gltf) => {
        const model = gltf.scene;
        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        // Fit the model to the visual radius and centre it on the visual origin.
        const scale = (VISUAL_RADIUS * 2) / Math.max(size.x, size.y, size.z);
        model.scale.setScalar(scale);
        model.position.copy(center).multiplyScalar(-scale);
        model.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) child.castShadow = true;
        });
        visual.remove(sphere);
        visual.add(model);
      },
      undefined,
      () => {
        // Keep the sphere when ball.glb is missing.
      }
    );
  }
}
