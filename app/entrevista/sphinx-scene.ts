import * as THREE from 'three';

type Cloud = { positions: number[]; colors: number[]; weights: number[] };
const blank = (): Cloud => ({ positions: [], colors: [], weights: [] });

// A seeded generator keeps the point cloud stable between renders and devices.
function randomSource() {
  let seed = 0x5f1a9;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function point(cloud: Cloud, x: number, y: number, z: number, light: number, warm = 0, jawWeight = 0, lipWeight = 0) {
  cloud.positions.push(x, y, z);
  cloud.weights.push(jawWeight, lipWeight);
  const v = Math.max(.06, Math.min(1, light));
  cloud.colors.push(Math.min(1, v + warm * .035), v, Math.max(0, v - warm * .06));
}

const gaussian = (x: number, y: number, cx: number, cy: number, sx: number, sy: number) =>
  Math.exp(-((x - cx) ** 2 / (sx * sx) + (y - cy) ** 2 / (sy * sy)));

function faceWidth(y: number) {
  return .69 * (1 - .24 * Math.max(0, -y) - .08 * Math.max(0, y));
}

function faceDepth(x: number, y: number) {
  const width = faceWidth(y);
  const norm = (x / width) ** 2 + (y / .96) ** 2;
  const base = .19 + .44 * Math.sqrt(Math.max(0, 1 - norm));
  const nose = .22 * gaussian(x, y, 0, -.04, .125, .36) + .11 * gaussian(x, y, 0, -.25, .13, .12);
  const cheeks = .045 * (gaussian(x, y, .35, -.19, .19, .2) + gaussian(x, y, -.35, -.19, .19, .2));
  const eyeSockets = .055 * (gaussian(x, y, .29, .22, .2, .1) + gaussian(x, y, -.29, .22, .2, .1));
  const muzzle = .037 * gaussian(x, y, 0, -.42, .29, .16);
  const chin = .065 * gaussian(x, y, 0, -.76, .31, .16);
  return base + nose + cheeks + muzzle + chin - eyeSockets;
}

function makePoints(cloud: Cloud, material: THREE.ShaderMaterial) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(cloud.positions, 3));
  geometry.setAttribute('expression', new THREE.Float32BufferAttribute(cloud.weights, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(cloud.colors, 3));
  return new THREE.Points(geometry, material);
}

function addFeature(cloud: Cloud, random: () => number, x: number, y: number, z: number, brightness: number) {
  point(cloud, x + (random() - .5) * .008, y + (random() - .5) * .008, z, brightness, .4);
}

export function createSphinx() {
  const random = randomSource();
  const face = blank();
  const crown = blank();
  const detail = blank();
  const lips = blank();
  const eyes: { lid: THREE.Group; pupil: THREE.Points }[] = [];
  const root = new THREE.Group();

  // The striped, flared nemes gives the silhouette its Egyptian sphinx profile.
  for (let i = 0; i < 36000; i++) {
    const y = -1.28 + random() * 2.75;
    const crownShape = y > .62 ? Math.sqrt(Math.max(0, 1 - ((y - .62) / .88) ** 2)) : 1;
    const halfWidth = y > .62 ? .16 + .91 * crownShape : .88 + Math.max(0, .3 - y) * .14;
    const x = (random() * 2 - 1) * halfWidth;
    if (y < .79 && Math.abs(x) < .70 - Math.max(0, -y) * .10 && y > -.97) continue;
    if (y < -.96 && Math.abs(x) < .40) continue;
    const z = -.05 + .26 * Math.sqrt(Math.max(0, 1 - (x / halfWidth) ** 2));
    const stripe = .34 + .66 * (.5 + .5 * Math.cos(y * 40 + x * x * 12)) ** 1.4;
    const edge = 1 - .38 * Math.abs(x) / halfWidth;
    point(crown, x, y, z, (.30 + random() * .22) * stripe * edge + .07, .35);
  }

  // Sample the surface of the face, with eye sockets, cheekbones and nose in depth.
  for (let i = 0; i < 40000; i++) {
    const y = (random() * 2 - 1) * .96;
    const x = (random() * 2 - 1) * faceWidth(y);
    if ((x / faceWidth(y)) ** 2 + (y / .96) ** 2 > 1) continue;
    const eye = ((Math.abs(x) - .28) / .158) ** 2 + ((y - .22 - (Math.abs(x)-.28) * .12) / .048) ** 2;
    if (eye < 1) continue;
    const nostril = ((Math.abs(x) - .085) / .028) ** 2 + ((y + .245) / .016) ** 2;
    if (nostril < 1) continue;
    const mouth = (x / .205) ** 2 + ((y + .465) / .027) ** 2;
    if (mouth < 1) continue;
    const z = faceDepth(x, y);
    const normalLight = .41 + .20 * (-x / .69) + .18 * (y / .96) + .23 * (z - .15) / .6;
    const noseShade = .14 * (gaussian(x, y, .12, -.25, .07, .05) + gaussian(x, y, -.12, -.25, .07, .05));
    const sideShade = .21 * (Math.abs(x) / .69) ** 2;
    const noseBridge = .14 * gaussian(x, y, 0, -.05, .075, .30);
    const noseSides = .13 * (gaussian(x, y, .13, -.13, .05, .22) + gaussian(x, y, -.13, -.13, .05, .22));
    const value = normalLight + noseBridge - noseShade - noseSides - sideShade + (random() - .5) * .22;
    const corner = Math.max(0, 1 - Math.abs(x) / .55);
    const weight = THREE.MathUtils.smoothstep(-y, .44, .79) * (.62 + .38 * corner);
    point(face, x, y, z, value, .65, weight, .36 * gaussian(x, y, 0, -.465, .24, .12));
  }

  // Each eye has its own almond-shaped opening, lid and shifting gaze.
  const eyeClouds = [-1, 1].map(side => {
    const lid = blank();
    const iris = blank();
    const cx = side * .28;
    const cy = .22;
    const depth = faceDepth(cx, cy) + .022;
    for (let i = 0; i < 2100; i++) {
      const x = (random() * 2 - 1) * .155;
      const edge = Math.max(0, 1 - (x / .155) ** 2) ** .78;
      const y = ((random() * 2 - 1) * .044 * edge) + side * x * .12;
      const upper = y - side * x * .12 > .032 * edge;
      const z = faceDepth(cx + x, cy + y) - depth + .016;
      point(lid, x, y, z, (upper ? .48 : .22) + random() * .16, .5);
    }
    for (let i = 0; i < 500; i++) {
      const angle = random() * Math.PI * 2;
      const radius = Math.sqrt(random()) * .037;
      const x = radius * Math.cos(angle);
      const y = radius * Math.sin(angle);
      const highlight = gaussian(x, y, -.013, .016, .010, .012);
      point(iris, x, y, .04, .13 + .30 * (radius / .037) + .54 * highlight, .7);
    }
    for (let i = 0; i < 1000; i++) {
      const x = cx + (random() * 2 - 1) * .174;
      const y = .324 + .05 * (1 - ((x - cx) / .18) ** 2) + side * (cx - x) * .09 + (random() - .5) * .04;
      addFeature(detail, random, x, y, faceDepth(x, y) + .014, .32 + random() * .18);
    }
    return { lid, iris, cx, cy, depth };
  });

  // Soft lip surfaces with a Cupid's bow and tapered, stable corners.
  for (let i = 0; i < 4200; i++) {
    const x = (random() * 2 - 1) * .204;
    const taper = Math.max(0, 1 - (x / .204) ** 2) ** .85;
    const bow = .014 * Math.exp(-(((Math.abs(x) - .065) / .035) ** 2));
    const upper = -.457 + (random() * .030 + bow) * taper;
    const lower = -.472 - random() * .042 * taper;
    point(detail, x, upper, faceDepth(x, upper) + .023 * taper, .47 + random() * .18, .9, -.1 * taper, taper);
    point(lips, x, lower, faceDepth(x, lower) + .031 * taper, .45 + random() * .22, .9, taper, taper);
  }

  // The brow band and central ornament anchor the headdress to the face.
  for (let i = 0; i < 2800; i++) {
    const x = (random() * 2 - 1) * .69;
    const y = .80 + (random() - .5) * .045 - .075 * (x / .69) ** 2;
    point(detail, x, y, .48, .45 + random() * .25, .35);
  }
  for (let i = 0; i < 1000; i++) {
    const y = .83 + random() * .20;
    const width = .025 + .07 * Math.sin((y - .83) / .20 * Math.PI);
    const x = (random() * 2 - 1) * width;
    point(detail, x, y, .50, .56 + random() * .23, .35);
  }

  // A narrow ceremonial chin piece finishes the silhouette.
  for (let i = 0; i < 4200; i++) {
    const y = -1.27 + random() * .39;
    const width = .04 + .105 * ((y + 1.27) / .39);
    const x = (random() * 2 - 1) * width;
    const z = .22 + .18 * Math.sqrt(Math.max(0, 1 - (x / width) ** 2));
    const stripe = Math.sin(y * 65) > 0 ? .11 : 0;
    point(lips, x, y, z, .36 + stripe + random() * .17, .55, 1);
  }

  const material = new THREE.ShaderMaterial({
    vertexColors: true, transparent: true, depthWrite: true,
    uniforms: { pointSize: { value: 1.4 }, jawDrop: { value: 0 }, rounding: { value: 0 } },
    vertexShader: `attribute vec2 expression;
      varying vec3 vColor;
      uniform float pointSize, jawDrop, rounding;
      void main() {
        vColor = color;
        vec3 p = position;
        p.y += jawDrop * expression.x;
        p.z += .33 * jawDrop * max(expression.x, 0.0);
        p.x *= 1.0 - .35 * rounding * expression.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        float grain = fract(sin(dot(position.xy, vec2(12.9898, 78.233))) * 43758.5453);
        gl_PointSize = pointSize * (.76 + .56 * grain);
      }`,
    fragmentShader: `varying vec3 vColor;
      void main() { float d = length(gl_PointCoord - vec2(.5)); if (d > .5) discard;
        gl_FragColor = vec4(vColor, 1.0 - smoothstep(.23, .5, d)); }`,
  });
  root.add(makePoints(crown, material), makePoints(face, material), makePoints(detail, material));
  root.add(makePoints(lips, material));
  for (const eye of eyeClouds) {
    const lid = new THREE.Group();
    const pupil = makePoints(eye.iris, material);
    lid.position.set(eye.cx, eye.cy, eye.depth);
    lid.add(makePoints(eye.lid, material), pupil);
    eyes.push({ lid, pupil });
    root.add(lid);
  }

  const air = blank();
  for (let i = 0; i < 7800; i++) {
    const x = (random() * 2 - 1) * 5.4;
    const y = (random() * 2 - 1) * 2.3;
    const z = -1.6 + random() * 1.25;
    const halo = .06 * Math.exp(-.4 * (x * x + y * y));
    point(air, x, y, z, .055 + halo + random() * .115, .18);
  }
  const atmosphere = makePoints(air, material);

  const mouth = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ color: 0x0b0909 }));
  mouth.position.set(0, -.463, .59);
  mouth.scale.set(.188, .011, 1);
  root.add(mouth);
  return { root, mouth, material, eyes, atmosphere };
}
