import * as THREE from "three";
import { PITCH_HALF_LENGTH, PITCH_HALF_WIDTH } from "./pitch";

// Spectator ring sits outside the pitch: 8 m beyond the touchlines and 8 m beyond the goal lines.
const RING_HALF_X = PITCH_HALF_WIDTH + 8;
const RING_HALF_Z = PITCH_HALF_LENGTH + 8;
const SPACING = 6;

export class Crowd extends THREE.Scene {
  constructor() {
    super();
    let x = -RING_HALF_X;
    let z = -RING_HALF_Z;

    //for loop for each side of the pitch
    for (; x < RING_HALF_X; x += SPACING) {
      let spectator = new Spectator(x, z);
      spectator.position.x = x + Math.random() * 5;
      spectator.position.z = z;
      this.add(spectator);
    }

    for (; z < RING_HALF_Z; z += SPACING) {
      let spectator = new Spectator(x, z);
      spectator.position.x = x;
      spectator.position.z = z + Math.random() * 5;
      spectator.rotateY(Math.PI / 2);
      this.add(spectator);
    }

    for (; x > -RING_HALF_X; x -= SPACING) {
      let spectator = new Spectator(x, z);
      spectator.position.x = x + Math.random() * 5;
      spectator.position.z = z;
      this.add(spectator);
    }

    for (; z > -RING_HALF_Z; z -= SPACING) {
      let spectator = new Spectator(x, z);
      spectator.position.x = x;
      spectator.position.z = z + Math.random() * 5;
      spectator.rotateY(Math.PI / 2);
      this.add(spectator);
    }
  }
}

class Spectator extends THREE.Scene {
  head: THREE.Mesh;
  body: THREE.Mesh;
  constructor(_x: number, _z: number) {
    super();
    const colours = [
      0x3cac15, 0x9bac15, 0x157fac, 0x6815ac, 0xac157f, 0xac1536,
    ];
    let Colour = colours[Math.floor(Math.random() * 6)];

    //let Colour = Math.random() * 0xfffffff;§

    {
      const geometry = new THREE.BoxGeometry(0.45, 0.45, 0.45);

      const material = new THREE.MeshBasicMaterial({
        color: Colour,
      });
      this.head = new THREE.Mesh(geometry, material);
      //this.head.position.y = 4.6;
      this.head.position.y = 2.0;
      this.add(this.head);
    }

    {
      const geometry = new THREE.BoxGeometry(0.95, 1.5, 0.55);
      const material = new THREE.MeshBasicMaterial({ color: Colour });
      this.body = new THREE.Mesh(geometry, material);
      //this.body.position.y = 3.35;
      this.body.position.y = 0.75;
      this.add(this.body);

      console.log(this.body.quaternion);
    }
  }
}
