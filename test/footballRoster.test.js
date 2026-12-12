const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createRoster, yawQuaternion, planMovement } = require("../physics/footballRoster");

// Rotates the default facing (0, 0, -1) by a unit quaternion about the y axis.
function forwardOf(q) {
  const yaw = 2 * Math.atan2(q.y, q.w);
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}

test("roster has 7 bodies per team with one green keeper each", () => {
  const bodies = createRoster();
  assert.equal(bodies.length, 14);
  for (const team of [0, 1]) {
    const mine = bodies.filter((b) => b.team === team);
    assert.equal(mine.length, 7);
    const keepers = mine.filter((b) => b.isKeeper);
    assert.equal(keepers.length, 1);
    assert.equal(keepers[0].kit, "#22ff55");
    assert.ok(mine.filter((b) => !b.isKeeper).every((b) => b.kit === (team === 0 ? "#ff0022" : "#0044ff")));
  }
});

test("each team's keeper starts near its own goal line", () => {
  const bodies = createRoster();
  const keeperOf = (team) => bodies.find((b) => b.team === team && b.isKeeper);
  assert.ok(keeperOf(0).home.z > 50, "team 0 keeper sits at +z goal");
  assert.ok(keeperOf(1).home.z < -50, "team 1 keeper sits at -z goal");
});

test("keeper dives toward the predicted goal-line crossing of an incoming shot", () => {
  const bodies = createRoster();
  const keeper = bodies.find((b) => b.team === 0 && b.isKeeper);
  const shot = planMovement(bodies, { x: -3, y: 1, z: 45 }, { x: -6, y: 0, z: 12 }).moves.get(keeper.key);
  assert.equal(shot.diving, true);
  assert.equal(shot.speed, 12);
  assert.ok(Math.abs(shot.x) <= 3.35 + 1e-9, "dive stays inside the posts");

  const away = planMovement(bodies, { x: -3, y: 1, z: 45 }, { x: -6, y: 0, z: -12 }).moves.get(keeper.key);
  assert.equal(away.diving, false);
});
test("yaw quaternion faces the requested direction", () => {
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.6, -0.8]]) {
    const f = forwardOf(yawQuaternion(dx, dz));
    const len = Math.hypot(dx, dz);
    assert.ok(Math.abs(f.x - dx / len) < 1e-9, `x for (${dx},${dz})`);
    assert.ok(Math.abs(f.z - dz / len) < 1e-9, `z for (${dx},${dz})`);
  }
});
