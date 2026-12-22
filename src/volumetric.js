// Объёмный свет: видимый луч фонаря и пыль в воздухе.
//
// Всё здесь аддитивное и не пишет в буфер глубины. Честный объёмный свет
// считают шагами по карте теней, но на интегрированной видеокарте это
// десятки кадров в секунду, а взвесь в тёмном коридоре можно подделать дешевле.

import * as THREE from 'three';

const BEAM_LENGTH = 9.0;    // метров: дальше луч всё равно съедает туман
const BEAM_SLICES = 14;     // меньше — видно ступеньки, больше — жалко пикселей

/**
 * Геометрия луча: стопка квадратов поперёк оси, вложенных в конус.
 *
 * Обычная оболочка-конус тут не годится: глаз стоит почти в её вершине и видит
 * стенки с ребра, то есть не видит вовсе. Срезы же всегда повёрнуты к игроку,
 * а стены и пол сами отрезают лишние по буферу глубины.
 */
function beamSlices(count, length) {
  const corner = [], along = [], index = [];
  for (let i = 0; i < count; i++) {
    // у линзы срезы чаще: там луч узкий и меняется быстрее всего
    const d = 0.06 * Math.pow(length / 0.06, i / (count - 1));
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      corner.push(x, y, 0);
      along.push(d);
    }
    const v = i * 4;
    index.push(v, v + 1, v + 2, v, v + 2, v + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(corner, 3));
  g.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
  g.setIndex(index);
  return g;
}

/** Видимый луч фонаря. Висит на камере и выходит из линзы, а не из глаза. */
export class FlashlightCone {
  /** @param {number} halfAngle половина раствора — как у SpotLight */
  constructor(camera, { halfAngle = Math.PI / 6 } = {}) {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime:    { value: 0 },
        uDensity: { value: 0 },                          // 0 — фонарь выключен
        uLength:  { value: BEAM_LENGTH },
        // чуть уже самого света, чтобы край взвеси не торчал из пятна
        uSpread:  { value: Math.tan(halfAngle * 0.94) },
        uColor:   { value: new THREE.Color(0xffe0ab) },
      },
      vertexShader: /* glsl */`
        attribute float aAlong;
        uniform float uSpread;
        varying vec2 vCorner;
        varying float vAlong;
        varying vec3 vWorld;
        void main() {
          vCorner = position.xy;
          vAlong = aAlong;
          // 0.045 — радиус линзы: луч начинается с пятна, а не с точки
          vec3 p = vec3(position.xy * (0.045 + aAlong * uSpread), -aAlong);
          vec4 world = modelMatrix * vec4(p, 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */`
        uniform float uTime, uDensity, uLength;
        uniform vec3 uColor;
        varying vec2 vCorner;
        varying float vAlong;
        varying vec3 vWorld;

        void main() {
          float r2 = dot(vCorner, vCorner);
          if (r2 >= 1.0) discard;
          // у края наклон нулевой — поэтому границы конуса не видно
          float radial = (1.0 - r2) * (1.0 - r2);

          // свет редеет с площадью сечения, но срезы вдали стоят реже
          // и отвечают за больший объём — отсюда d / (d + k)^2
          float k = vAlong + 0.4;
          float fall = vAlong / (k * k);
          fall *= 1.0 - smoothstep(uLength * 0.45, uLength, vAlong);

          // клубы привязаны к миру, а не к камере: идёшь — и они плывут мимо
          vec3 q = vWorld * 1.7 + vec3(uTime * 0.11, -uTime * 0.05, uTime * 0.08);
          float haze = sin(q.x + 1.3 * sin(q.y * 1.4)) * sin(q.z + 1.1 * sin(q.x * 0.8))
                     + 0.5 * sin(q.y * 2.6 + q.z * 1.9);
          haze = 0.8 + 0.2 * haze;

          gl_FragColor = vec4(uColor, radial * fall * haze * uDensity);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    this.mesh = new THREE.Mesh(beamSlices(BEAM_SLICES, BEAM_LENGTH), this.material);
    this.mesh.frustumCulled = false;      // размер задаёт шейдер, бокс о нём не знает
    this.mesh.renderOrder = 3;            // поверх прозрачных стёкол
    this.mesh.userData.noAO = true;       // взвесь не должна отбрасывать контактную тень

    // линза фонаря в руке; ось сводим с центром кадра на дальнем конце
    this.mesh.position.set(0.2, -0.17, -0.5);
    const axis = new THREE.Vector3(0, 0, -BEAM_LENGTH).sub(this.mesh.position).normalize();
    this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), axis);
    camera.add(this.mesh);
  }

  /** @param {number} intensity 0..1: включённость, заряд и мерцание вместе */
  update(dt, intensity) {
    const u = this.material.uniforms;
    u.uTime.value += dt;
    // чуть сглаживаем: взвесь гаснет мягче лампочки, но мерцание видно
    u.uDensity.value += (intensity * 0.07 - u.uDensity.value) * Math.min(1, dt * 18);
    this.mesh.visible = u.uDensity.value > 0.0005;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/**
 * Пыль в воздухе. Частицы живут в кубе вокруг игрока и заворачиваются по его
 * граням — так одна небольшая пачка работает на весь уровень, а в луче фонаря
 * они разгораются и луч перестаёт быть «пустым».
 */
export class DustMotes {
  constructor(scene, { count = 380, box = 13 } = {}) {
    this.box = box;

    const pos = new Float32Array(count * 3);
    const phase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * box;
      pos[i * 3 + 1] = Math.random() * 3.1 + 0.1;
      pos[i * 3 + 2] = (Math.random() - 0.5) * box;
      phase[i] = Math.random() * 100;
    }

    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(pos, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime:      { value: 0 },
        uBeamOrigin:{ value: new THREE.Vector3() },
        uBeamDir:   { value: new THREE.Vector3(0, 0, -1) },
        uHalfAngle: { value: Math.PI / 6 },
        uReach:     { value: box / 2 },
        uBeam:      { value: 0 },           // 0..1 — насколько ярко светит фонарь
        uPixel:     { value: 600 },         // пикселей в метре на расстоянии метра
        uColor:     { value: new THREE.Color(0xd8e4c0) },
      },
      vertexShader: /* glsl */`
        attribute float aPhase;
        uniform float uTime, uHalfAngle, uReach, uBeam, uPixel;
        uniform vec3 uBeamOrigin, uBeamDir;
        varying float vAlpha;

        void main() {
          // дрейф считаем в шейдере: процессору остаётся только заворачивать куб
          vec3 p = position + vec3(
            sin(uTime * 0.21 + aPhase * 1.7) * 0.34,
            sin(uTime * 0.33 + aPhase) * 0.22,
            cos(uTime * 0.17 + aPhase * 2.3) * 0.34
          );

          vec3 toP = p - uBeamOrigin;
          float d = length(toP) + 0.0001;
          float ang = acos(clamp(dot(toP / d, uBeamDir), -1.0, 1.0));
          // в конусе пылинка вспыхивает, за ним еле тлеет
          float lit = (1.0 - smoothstep(uHalfAngle * 0.45, uHalfAngle, ang)) * uBeam;

          // к граням куба гасим, иначе видно, как пылинки перескакивают;
          // у самого глаза — тоже, иначе они превращаются в кляксы
          float fade = (1.0 - smoothstep(uReach * 0.55, uReach * 0.93, d))
                     * smoothstep(0.3, 0.8, d);

          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vAlpha = (0.04 + lit * 0.6) * fade;
          float size = 0.005 + 0.004 * fract(aPhase);   // метры
          gl_PointSize = clamp(size * uPixel / max(0.1, -mv.z), 1.5, 9.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */`
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          // круглая пылинка с мягким краем вместо квадратного спрайта
          float r = length(gl_PointCoord - 0.5) * 2.0;
          if (r > 1.0) discard;
          gl_FragColor = vec4(uColor, vAlpha * (1.0 - r));
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;    // куб всегда вокруг камеры
    scene.add(this.points);
  }

  /** Пылинка меряется в метрах, поэтому её размер в пикселях зависит от кадра. */
  setViewport(height, fovDegrees) {
    this.material.uniforms.uPixel.value =
      height / (2 * Math.tan(THREE.MathUtils.degToRad(fovDegrees) / 2));
  }

  /**
   * @param {THREE.Vector3} centre где игрок
   * @param {THREE.Vector3} beamDir куда смотрит фонарь
   * @param {number} beam 0..1 — яркость фонаря
   */
  update(dt, centre, beamDir, beam) {
    const u = this.material.uniforms;
    u.uTime.value += dt;
    u.uBeamOrigin.value.copy(centre);
    u.uBeamDir.value.copy(beamDir);
    u.uBeam.value += (beam - u.uBeam.value) * Math.min(1, dt * 18);

    // заворачиваем куб: пылинка, отставшая от игрока, появляется впереди
    const a = this.posAttr.array;
    const s = this.box;
    for (let i = 0; i < a.length; i += 3) {
      a[i]     -= s * Math.round((a[i] - centre.x) / s);
      a[i + 2] -= s * Math.round((a[i + 2] - centre.z) / s);
    }
    this.posAttr.needsUpdate = true;
  }
}
