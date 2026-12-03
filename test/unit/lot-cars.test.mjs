// Other customers' cars in the lot (lot-cars.js): you can't walk through them, and the
// footprints come and go with the cars.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LotCars } from '../../src/lot-cars.js';

function lot() {
  const box = (x) => ({ minX: x - 1, maxX: x + 1, minZ: 9, maxZ: 11 });
  const stalls = Array.from({ length: 6 }, (_, i) => ({ x: i * 3, z: 10, yaw: Math.PI / 2, box: box(i * 3) }));
  const parked = [{ x: 0, z: 10, yaw: 0, lot: true, box: box(0) }, { x: 99, z: 0, yaw: 0, box: box(99) }]; // (a lot car; the gas pump's)
  const bodies = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), parked.length);
  new THREE.Group().add(bodies);
  const wall = { wall: true };
  const colliders = [wall, parked[0].box, parked[1].box];
  const cars = new LotCars({ stalls, parked, bodies, ground: 0, colors: [0xff0000] }, colliders);
  const solid = () => colliders.filter((c) => stalls.some((s) => s.box === c)).length;
  return { cars, colliders, parked, wall, solid };
}

const run = (cars, seconds) => {
  for (let t = 0; t < seconds; t += 0.1) cars.update(0.1);
};

test('the decorative lot cars go, footprints too; the others stay', () => {
  const { colliders, parked, wall } = lot();
  assert.ok(!colliders.includes(parked[0].box));
  assert.ok(colliders.includes(parked[1].box));
  assert.ok(colliders.includes(wall));
});

test('a car is solid while it is parked, and its stall is clear once it has gone', () => {
  const { cars, solid } = lot();
  assert.equal(solid(), 2); // (the two staff cars)
  cars.set(['a', 'b']);
  run(cars, 1);
  assert.equal(solid(), 4);
  cars.set(['a']);
  run(cars, 2);
  assert.equal(solid(), 3);
});
