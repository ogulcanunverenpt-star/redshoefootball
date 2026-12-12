const { test } = require("node:test");
const assert = require("node:assert/strict");
const { applyBallMotionForces, DEFAULT_CONFIG } = require("../physics/ballPhysics");

const EPS = 1e-4;
const near = (actual, expected, msg) => assert.ok(Math.abs(actual - expected) < EPS, `${msg}: ${actual} != ${expected}`);
const vec = (x, y, z) => ({ x, y, z });

test("gravity acts before drag", () => {
  const config = { drag: 0, friction: 0, linearFriction: 0 };
  const state = { position: vec(0, 0, 1), momentum: vec(10, 0, 10) };
  applyBallMotionForces(state, config, 0.1);
  near(state.momentum.x, 10, "x");
  near(state.momentum.y, 0, "y");
  near(state.momentum.z, 9.019, "z");
});

test("drag reduces airborne speed", () => {
  const config = { gravity: 0, friction: 0, linearFriction: 0 };
  const state = { position: vec(0, 0, 1), momentum: vec(10, 0, 0) };
  applyBallMotionForces(state, config, 0.1);
  near(Math.hypot(state.momentum.x, state.momentum.y, state.momentum.z), 9.83, "speed");
});

test("bounce clamps ball to ground and returns impact strength", () => {
  const config = { gravity: 0, drag: 0, friction: 0, linearFriction: 0 };
  const state = { position: vec(0, 0, 0.05), momentum: vec(0, 0, -10) };
  const interaction = applyBallMotionForces(state, config, 0.1);
  near(state.position.z, DEFAULT_CONFIG.ballRadius, "position z");
  near(state.momentum.z, 6.35, "momentum z");
  near(interaction.frictionFactor, 9.5 / 12, "friction factor");
});

test("ground friction slows a rolling ball", () => {
  const config = { gravity: 0, drag: 0 };
  const state = { position: vec(0, 0, DEFAULT_CONFIG.ballRadius), momentum: vec(5, 0, 0) };
  const interaction = applyBallMotionForces(state, config, 0.1);
  near(state.momentum.x, 4.695, "x");
  near(state.momentum.y, 0, "y");
  near(interaction.grassInfluenceBias, 1, "grass bias");
});

test("airborne ball avoids grass friction", () => {
  const config = { gravity: 0, drag: 0 };
  const state = {
    position: vec(0, 0, DEFAULT_CONFIG.ballRadius + DEFAULT_CONFIG.grassHeight + 0.05),
    momentum: vec(5, 1, 0),
  };
  const interaction = applyBallMotionForces(state, config, 0.1);
  near(state.momentum.x, 5, "x");
  near(state.momentum.y, 1, "y");
  near(interaction.grassInfluenceBias, 0, "grass bias");
});

test("wind bends an airborne ball", () => {
  const config = { gravity: 0, drag: 0, friction: 0, linearFriction: 0, wind: vec(5, 0, 0) };
  const state = { position: vec(0, 0, 1), momentum: vec(10, 0, 0) };
  applyBallMotionForces(state, config, 0.1);
  near(state.momentum.x, 10.5, "x");
  near(state.momentum.y, 0, "y");
});

test("wind does not shove a grounded ball", () => {
  const config = { gravity: 0, drag: 0, wind: vec(5, 0, 0) };
  const state = { position: vec(0, 0, DEFAULT_CONFIG.ballRadius), momentum: vec(5, 0, 0) };
  applyBallMotionForces(state, config, 0.1);
  near(state.momentum.x, 4.695, "x");
  near(state.momentum.y, 0, "y");
});

test("wet pitch lets ball skid further", () => {
  const dry = { position: vec(0, 0, DEFAULT_CONFIG.ballRadius), momentum: vec(5, 0, 0) };
  const wet = { position: vec(0, 0, DEFAULT_CONFIG.ballRadius), momentum: vec(5, 0, 0) };
  applyBallMotionForces(dry, { gravity: 0, drag: 0 }, 0.1);
  applyBallMotionForces(wet, { gravity: 0, drag: 0, wetness: 1 }, 0.1);
  near(dry.momentum.x, 4.695, "dry");
  near(wet.momentum.x, 4.8475, "wet");
  assert.ok(wet.momentum.x > dry.momentum.x);
});

test("zero momentum stays zero without NaN", () => {
  const state = { position: vec(0, 0, 1), momentum: vec(0, 0, 0) };
  applyBallMotionForces(state, {}, 0.016);
  assert.ok(Object.values(state.momentum).every(Number.isFinite));
});
