// Постобработка. Именно она отделяет «сцену в браузере» от «кадра из игры»:
// свечение ламп, цветокоррекция, виньетка, зерно плёнки и дрожь изображения.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

/**
 * Контактные тени: углы и стыки темнеют, и предметы перестают «висеть».
 *
 * Считаем в половинном разрешении: тень всё равно размытая, а пикселей
 * вчетверо меньше — на интегрированной графике это решает.
 */
class ContactShadows extends GTAOPass {
  constructor(scene, camera) {
    super(scene, camera, 1, 1);
    // радиус в метрах: полметра хватает на угол, больше — грязь по всей стене
    this.updateGtaoMaterial({
      radius: 0.5, distanceExponent: 1.5, thickness: 0.6, scale: 1.15, samples: 12,
    });
    this.updatePdMaterial({ samples: 8, radius: 4 });
    this.blendIntensity = 0.85;
  }

  setSize(width, height) {
    super.setSize(Math.max(1, Math.ceil(width / 2)), Math.max(1, Math.ceil(height / 2)));
  }

  // Воздух в луче фонаря — не поверхность: в карту глубины его пускать нельзя
  overrideVisibility() {
    super.overrideVisibility();
    this.scene.traverse(o => { if (o.userData.noAO) o.visible = false; });
  }

  // Проход рисует сцену второй раз ради нормалей. Карты теней при этом уже
  // готовы, а пересчитывать их заново — удвоить самую дорогую часть кадра.
  renderOverride(renderer, ...rest) {
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    super.renderOverride(renderer, ...rest);
    renderer.shadowMap.autoUpdate = auto;
  }
}

/**
 * Финальный шейдер: цветокоррекция, хроматическая аберрация, виньетка,
 * зерно, дрожание кадра при погоне и опциональная развёртка ЭЛТ.
 */
const GradeShader = {
  uniforms: {
    tDiffuse:   { value: null },
    uTime:      { value: 0 },
    uGrain:     { value: 0.035 },
    uVignette:  { value: 1.0 },
    uAberration:{ value: 0.0016 },
    uPanic:     { value: 0.0 },   // 0..1 — насколько близко врач
    uScanlines: { value: 0.0 },   // включается в ретро-режиме
    uResolution:{ value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime, uGrain, uVignette, uAberration, uPanic, uScanlines;
    uniform vec2 uResolution;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    void main() {
      vec2 uv = vUv;

      // при погоне картинку ведёт — как будто сбивается дыхание
      float wobble = uPanic * 0.0035;
      uv.x += sin(uTime * 9.0 + uv.y * 24.0) * wobble;
      uv.y += cos(uTime * 7.3 + uv.x * 19.0) * wobble * 0.6;

      // хроматическая аберрация усиливается к краям кадра
      vec2 center = uv - 0.5;
      float edge = dot(center, center);
      float ab = uAberration * (1.0 + edge * 6.0) * (1.0 + uPanic * 3.0);
      vec3 col;
      col.r = texture2D(tDiffuse, uv + center * ab).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - center * ab).b;

      // цветокоррекция: тени уводим в холодную зелень, света — в жёлтый
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 shadowTint = vec3(0.72, 0.92, 0.84);
      vec3 lightTint  = vec3(1.06, 1.02, 0.86);
      col *= mix(shadowTint, lightTint, smoothstep(0.08, 0.6, lum));

      // лёгкая S-кривая: глубже чёрный, мягче света
      col = clamp(col, 0.0, 4.0);
      col = col * col * (3.0 - 2.0 * clamp(col, 0.0, 1.0)) * 0.42 + col * 0.62;

      // красный налёт, когда врач рядом
      col = mix(col, col * vec3(1.5, 0.52, 0.5), uPanic * 0.5);

      // виньетка
      float vig = 1.0 - uVignette * smoothstep(0.26, 0.86, length(center) * 1.32);
      col *= vig;

      // зерно плёнки
      float g = hash(uv * uResolution + fract(uTime) * 437.0);
      col += (g - 0.5) * uGrain * (1.0 + uPanic);

      // строчная развёртка — только в ретро-режиме
      if (uScanlines > 0.01) {
        float line = sin(vUv.y * uResolution.y * 1.6) * 0.5 + 0.5;
        col *= mix(1.0, 0.78 + line * 0.22, uScanlines);
      }

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class PostFX {
  /**
   * @param {boolean} retro вид 1998 года: низкое разрешение и развёртка
   */
  constructor(renderer, scene, camera, retro = false) {
    this.renderer = renderer;
    this.retro = retro;

    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));

    // до блума: иначе затемнение легло бы и на само свечение.
    // В 1998 году такого не было, поэтому ретро обходится без него.
    if (!retro) {
      this.ao = new ContactShadows(scene, camera);
      this.composer.addPass(this.ao);
    }

    // свечение ламп, таблички выхода и колб с кровью
    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(1, 1),
      retro ? 0.32 : 0.42,  // сила
      0.5,                  // радиус
      retro ? 0.8 : 0.88,   // порог: что считать источником света
    );
    this.composer.addPass(this.bloom);

    if (!retro) {
      this.fxaa = new ShaderPass(FXAAShader);
      this.composer.addPass(this.fxaa);
    }

    this.grade = new ShaderPass(GradeShader);
    this.grade.uniforms.uScanlines.value = retro ? 0.85 : 0.0;
    this.grade.uniforms.uGrain.value = retro ? 0.085 : 0.03;
    this.grade.uniforms.uAberration.value = retro ? 0.0 : 0.0018;
    this.composer.addPass(this.grade);

    this.composer.addPass(new OutputPass());
  }

  setSize(width, height, pixelRatio) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.bloom.setSize(width * pixelRatio, height * pixelRatio);
    this.grade.uniforms.uResolution.value.set(width * pixelRatio, height * pixelRatio);
    if (this.fxaa) {
      this.fxaa.material.uniforms.resolution.value.set(
        1 / (width * pixelRatio),
        1 / (height * pixelRatio),
      );
    }
  }

  /** @param {number} panic 0..1 — насколько близко врач */
  render(dt, panic) {
    const u = this.grade.uniforms;
    u.uTime.value += dt;
    u.uPanic.value += (panic - u.uPanic.value) * Math.min(1, dt * 4);
    this.composer.render(dt);
  }

  dispose() {
    // сам композитор буферы проходов не освобождает — без этого
    // каждый перезапуск забега оставлял бы их в видеопамяти
    for (const pass of this.composer.passes) pass.dispose();
    this.composer.dispose();
  }
}
