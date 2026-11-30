import * as THREE from 'three';

type Cloud = { positions: number[]; colors: number[] };
const blank = (): Cloud => ({ positions: [], colors: [] });

// A seeded generator keeps the point cloud stable between renders and devices.
function randomSource() {
  let seed = 0x5f1a9;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function point(cloud: Cloud, x: number, y: number, z: number, light: number, warm = 0) {
  cloud.positions.push(x, y, z);
  const v = Math.max(.06, Math.min(1, light));
  cloud.colors.push(Math.min(1, v + warm * .035), v, Math.max(0, v - warm * .06));
}

const gaussian = (x: number, y: number, cx: number, cy: number, sx: number, sy: number) =>
  Math.exp(-((x - cx) ** 2 / (sx * sx) + (y - cy) ** 2 / (sy * sy)));

function faceWidth(y: number) {
  return .69 * (1 - .17 * Math.max(0, -y) - .08 * Math.max(0, y));
}

function faceDepth(x: number, y: number) {
  const width = faceWidth(y);
  const norm = (x / width) ** 2 + (y / .96) ** 2;
  const base = .19 + .44 * Math.sqrt(Math.max(0, 1 - norm));
  const nose = .22 * gaussian(x, y, 0, -.04, .125, .36) + .11 * gaussian(x, y, 0, -.25, .13, .12);
  const cheeks = .045 * (gaussian(x, y, .35, -.19, .19, .2) + gaussian(x, y, -.35, -.19, .19, .2));
  const eyeSockets = .055 * (gaussian(x, y, .29, .22, .2, .1) + gaussian(x, y, -.29, .22, .2, .1));
  return base + nose + cheeks - eyeSockets;
}

function makePoints(cloud: Cloud, material: THREE.ShaderMaterial) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(cloud.positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(cloud.colors, 3));
  return new THREE.Points(geometry, material);
}

function addFeature(cloud: Cloud, random: () => number, x: number, y: number, z: number, brightness: number) {
  point(cloud, x + (random() - .5) * .008, y + (random() - .5) * .008, z, brightness, .4);
}

export function createSphinx() {
  const random = randomSource();
  const face = blank();
  const jaw = blank();
  const crown = blank();
  const detail = blank();
  const lips = blank();
  const root = new THREE.Group();
  const jawGroup = new THREE.Group();

  // The striped, flared nemes gives the silhouette its Egyptian sphinx profile.
  for (let i = 0; i < 36000; i++) {
    const y = -1.28 + random() * 2.75;
    const crownShape = y > .62 ? Math.sqrt(Math.max(0, 1 - ((y - .62) / .88) ** 2)) : 1;
    const halfWidth = y > .62 ? .16 + .91 * crownShape : .88 + Math.max(0, .3 - y) * .14;
    const x = (random() * 2 - 1) * halfWidth;
    if (y < .79 && Math.abs(x) < .70 - Math.max(0, -y) * .10 && y > -.97) continue;
    if (y < -.96 && Math.abs(x) < .40) continue;
    const z = -.05 + .26 * Math.sqrt(Math.max(0, 1 - (x / halfWidth) ** 2));
    const stripe = Math.sin(y * 42 + Math.abs(x) * 8) > .08 ? 1 : .32;
    const edge = 1 - .38 * Math.abs(x) / halfWidth;
    point(crown, x, y, z, (.30 + random() * .22) * stripe * edge + .07, .35);
  }

  // Sample the surface of the face, with eye sockets, cheekbones and nose in depth.
  for (let i = 0; i < 40000; i++) {
    const y = (random() * 2 - 1) * .96;
    const x = (random() * 2 - 1) * faceWidth(y);
    if ((x / faceWidth(y)) ** 2 + (y / .96) ** 2 > 1) continue;
    const eye = ((Math.abs(x) - .29) / .18) ** 2 + ((y - .22) / .043) ** 2;
    if (eye < 1) continue;
    const nostril = ((Math.abs(x) - .085) / .028) ** 2 + ((y + .245) / .016) ** 2;
    if (nostril < 1) continue;
    const mouth = (x / .205) ** 2 + ((y + .465) / .027) ** 2;
    if (mouth < 1) continue;
    const z = faceDepth(x, y);
    const normalLight = .41 + .20 * (-x / .69) + .18 * (y / .96) + .23 * (z - .15) / .6;
    const noseShade = .14 * (gaussian(x, y, .12, -.25, .07, .05) + gaussian(x, y, -.12, -.25, .07, .05));
    const sideShade = .11 * Math.abs(x) / .69;
    const noseBridge = .14 * gaussian(x, y, 0, -.05, .075, .30);
    const noseSides = .13 * (gaussian(x, y, .13, -.13, .05, .22) + gaussian(x, y, -.13, -.13, .05, .22));
    const value = normalLight + noseBridge - noseShade - noseSides - sideShade + (random() - .5) * .22;
    point(y < -.47 ? jaw : face, x, y, z, value, .25);
  }

  // Delicate dotted kohl, eyes, brows and the two independently moving lips.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 1600; i++) {
      const t = random() * Math.PI * 2;
      if (Math.sin(t) < 0 && random() < .72) continue;
      const x = side * (.29 + .175 * Math.cos(t));
      const y = .22 + .043 * Math.sin(t) * (.65 + .35 * Math.abs(Math.cos(t)));
      addFeature(detail, random, x, y, faceDepth(x, y) + .01, .52 + random() * .25);
    }
    for (let i = 0; i < 850; i++) {
      const t = random() * Math.PI;
      const x = side * (.29 + .19 * Math.cos(t));
      const y = .34 + .045 * Math.sin(t);
      addFeature(detail, random, x, y, faceDepth(x, y) + .014, .48 + random() * .18);
    }
    for (let i = 0; i < 220; i++) {
      const theta = random() * Math.PI * 2;
      const radius = Math.sqrt(random()) * .024;
      const x = side * .29 + radius * Math.cos(theta);
      const y = .22 + radius * Math.sin(theta);
      addFeature(detail, random, x, y, faceDepth(x, y) + .015, .45 + random() * .25);
    }
  }
  for (let i = 0; i < 2300; i++) {
    const x = (random() * 2 - 1) * .205;
    const curve = Math.sqrt(Math.max(0, 1 - (x / .205) ** 2));
    const upper = -.445 + .026 * curve + (random() - .5) * .013;
    const lower = -.47 - .028 * curve + (random() - .5) * .013;
    addFeature(detail, random, x, upper, faceDepth(x, upper) + .03, .53 + random() * .2);
    addFeature(lips, random, x, lower, faceDepth(x, lower) + .03, .5 + random() * .18);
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
    point(lips, x, y, z, .36 + stripe + random() * .17, .4);
  }

  const material = new THREE.ShaderMaterial({
    vertexColors: true, transparent: true, depthWrite: true,
    uniforms: { pointSize: { value: 1.65 } },
    vertexShader: `varying vec3 vColor; uniform float pointSize;
      void main() { vColor = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = pointSize; }`,
    fragmentShader: `varying vec3 vColor;
      void main() { vec2 p = gl_PointCoord - vec2(0.5); float d = length(p); if (d > 0.5) discard;
        float alpha = 1.0 - smoothstep(0.30, 0.5, d); gl_FragColor = vec4(vColor, alpha); }`,
  });
  root.add(makePoints(crown, material), makePoints(face, material), makePoints(detail, material));
  jawGroup.add(makePoints(jaw, material), makePoints(lips, material));
  root.add(jawGroup);

  // The dark opening sits behind the lips and expands as the jaw moves.
  const mouth = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ color: 0x080807 }));
  mouth.position.set(0, -.46, .56);
  mouth.scale.set(.19, .018, 1);
  root.add(mouth);
  root.position.y = -.05;
  return { root, jaw: jawGroup, mouth, material };
}
