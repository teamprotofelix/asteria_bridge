'use strict';

const AsteriaMarieV13Pose = (() => {
  const identity = () => new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const mix = (a, b, t) => a + (b - a) * t;
  const add = (a, b) => a.map((v, i) => v + b[i]);
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const mul = (a, n) => a.map(v => v * n);
  const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
  const cross = ([x,y,z], [a,b,c]) => [y*c-z*b, z*a-x*c, x*b-y*a];
  const unit = v => mul(v, 1 / (Math.hypot(...v) || 1));
  const ease = n => { const t = clamp(n, 0, 1); return t*t*(3-2*t); };
  const point = m => [m[12], m[13], m[14]];

  function multiply(a, b) {
    const result = new Float32Array(16);
    for (let col = 0; col < 16; col += 4) {
      for (let row = 0; row < 4; row++) {
        result[col + row] = a[row]*b[col] + a[row+4]*b[col+1] + a[row+8]*b[col+2] + a[row+12]*b[col+3];
      }
    }
    return result;
  }

  function rotation(x = 0, y = 0, z = 0) {
    const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y);
    const cz = Math.cos(z), sz = Math.sin(z);
    return new Float32Array([
      cy*cz+sy*sx*sz, cx*sz, -sy*cz+cy*sx*sz, 0,
      -cy*sz+sy*sx*cz, cx*cz, sy*sz+cy*sx*cz, 0,
      sy*cx, -sx, cy*cx, 0,
      0,0,0,1,
    ]);
  }

  function inverse(m) {
    return new Float32Array([m[0],m[4],m[8],0, m[1],m[5],m[9],0, m[2],m[6],m[10],0, 0,0,0,1]);
  }

  function vector(m, [x,y,z]) {
    return [m[0]*x+m[4]*y+m[8]*z, m[1]*x+m[5]*y+m[9]*z, m[2]*x+m[6]*y+m[10]*z];
  }

  // Ver13's two-bone IK. The pole keeps knees facing forward and elbows outward.
  function solve(origin, target, l1, l2, pole) {
    const delta = sub(target, origin);
    const distance = Math.hypot(...delta);
    const length = clamp(distance, Math.abs(l1-l2)+.00001, l1+l2-.00001);
    const axis = distance > 1e-8 ? mul(delta, 1/distance) : [0,-1,0];
    let bend = sub(pole, mul(axis, dot(pole,axis)));
    if (Math.hypot(...bend) < 1e-6) bend = cross(axis, Math.abs(axis[0]) < .8 ? [1,0,0] : [0,1,0]);
    const along = (l1*l1-l2*l2+length*length)/(2*length);
    const height = Math.sqrt(Math.max(0, l1*l1-along*along));
    return [add(origin, add(mul(axis, along), mul(unit(bend), height))), add(origin, mul(axis, length))];
  }

  function align(from, to) {
    const a = unit(from), b = unit(to);
    const c = clamp(dot(a,b), -1, 1);
    if (c < -.999999) {
      const axis = unit(cross(a, Math.abs(a[0]) < .8 ? [1,0,0] : [0,1,0]));
      const m = identity();
      for (let i=0;i<3;i++) for (let j=0;j<3;j++) m[j*4+i] = 2*axis[i]*axis[j] - Number(i===j);
      return m;
    }
    const [x,y,z] = cross(a,b), k = 1/(1+c);
    return new Float32Array([
      1-k*(y*y+z*z), z+k*x*y, -y+k*x*z, 0,
      -z+k*x*y, 1-k*(x*x+z*z), x+k*y*z, 0,
      y+k*x*z, -x+k*y*z, 1-k*(x*x+y*y), 0, 0,0,0,1,
    ]);
  }

  function feetAt(distance, right) {
    const stride = .49;
    const phase = (distance/stride + (right ? .5 : 0)) % 1;
    if (phase < .5) return [stride*(.25-phase), 0];
    const t = (phase-.5)*2;
    return [stride*(-.25+.5*ease(t)), .085*Math.sin(Math.PI*t)**2];
  }

  const gestures = {
    CHECK_CONSOLE: [.21, .08], OBSERVE: [-.10, .18], REPORT: [.15, 0],
    ALERT: [-.06, -.15], ASSIST_NAVIGATION: [.18, -.12],
    PREPARE_TEA: [.23, .03], SERVE_TEA: [.06, 0], CONTROL_DRONE: [.14, .16],
  };

  function create(bones) {
    const ids = Object.fromEntries(bones.map(({name}, i) => [name, i]));
    const pivots = bones.map(({pos, parent}) => sub(pos, bones[parent]?.pos ?? [0,0,0]));
    const chains = ['Left', 'Right'].map(side => [
      ['UpLeg','Leg','Foot'].map(name => ids[side+name]),
      ['Arm','ForeArm','Hand'].map(name => ids[side+name]),
    ]);
    return function animate(pose) {
      const {time, gait, phase, reduced, sit, carry} = pose;
      const distance = phase*1.05/(2*Math.PI);
      const drop = .34*sit + .022*gait*(.5+.5*Math.cos(distance/.49*4*Math.PI));
      const last = gestures[pose.previous] ?? [0,0];
      const goal = gestures[pose.state] ?? [0,0];
      const [pitch, yaw] = last.map((v,i) => mix(v,goal[i],pose.blend));
      const local = [];
      let world = [];
      function matrix(i) {
        if (world[i]) return world[i];
        const transform = local[i] ?? identity();
        transform.set(pivots[i],12);
        const parent = bones[i].parent;
        world[i] = parent < 0 ? transform : multiply(matrix(parent), transform);
        return world[i];
      }
      function set(i, transform) {
        local[i] = transform;
        world = [];
      }
      function chain([upper, lower, end], target, pole, orientation) {
        const origin = point(matrix(upper));
        const [joint, tip] = solve(origin, target, Math.hypot(...pivots[lower]), Math.hypot(...pivots[end]), pole);
        const parent = bones[upper].parent;
        set(upper, align(pivots[lower], vector(inverse(matrix(parent)), sub(joint, origin))));
        set(lower, align(pivots[end], vector(inverse(matrix(upper)), sub(tip, joint))));
        set(end, multiply(inverse(matrix(lower)), orientation));
        return point(matrix(end));
      }
      set(ids.Head, rotation(pitch, yaw, -.015 + (reduced ? 0 : .013*Math.sin(time*2.3))));
      set(ids.Spine, rotation(.06*sit, 0, reduced ? 0 : .012*Math.sin(time*2)));
      const hands = chains.map(([leg, arm], right) => {
        const sign = right ? -1 : 1;
        const [z, lift] = feetAt(distance, right);
        const foot = bones[leg[2]].pos;
        chain(leg, add(foot, [0,drop+lift*gait,z*gait+.35*sit]), [0,0,1], identity());
        const swing = Math.sin(distance/.49*2*Math.PI)*sign;
        const check = (pose.state === 'CHECK_CONSOLE' || pose.state === 'CONTROL_DRONE') && right;
        set(arm[0], rotation(swing*.13*gait - (check ? .35*(1-gait) : 0), 0, -sign*1.13));
        set(arm[1], rotation(check ? -.23*(1-gait) : 0, -sign*.15, -sign*(.10+.06*gait)));
        set(arm[2], rotation(0,0,-sign*.045));
        const hand = point(matrix(arm[2]));
        if (!carry && !sit) return hand;
        const target = carry ? [sign*.18,.235,.25] : [sign*.13,.10,.17];
        return chain(arm, hand.map((v,i) => mix(v,target[i],Math.max(carry,sit))),
          [sign,-1,0], rotation(0,-sign*Math.PI*.48,0));
      });
      const skin = bones.map(({pos}, i) => {
        const m = matrix(i).slice();
        m.set(sub(point(m), vector(m,pos)), 12);
        return m;
      });
      const tray = mul(add(...hands), .5);
      const blink = reduced ? 0 : Math.max(0, 1-Math.abs(time%5.27-3.9)*9);
      return {skin, tray, drop, blink};
    };
  }

  return {create, ease};
})();

if (typeof module === 'object' && module.exports) module.exports = AsteriaMarieV13Pose;
