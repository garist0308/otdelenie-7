// Дрожание геометрии, как на PlayStation 1.
// Консоль не умела дробные координаты вершин, и всё слегка прыгало при движении.
// Повторяем: округляем позицию вершины до сетки прямо в шейдере.

const SNAP = 92.0; // меньше число — грубее дрожание

export function applyPsxJitter(material, snap = SNAP) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSnap = { value: snap };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float uSnap;\nvoid main() {')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         {
           // переводим в координаты экрана, округляем, возвращаем обратно
           vec2 res = vec2(uSnap, uSnap * 0.75);
           gl_Position.xy = floor(gl_Position.xy / gl_Position.w * res) / res * gl_Position.w;
         }`,
      );
  };
  material.needsUpdate = true;
  return material;
}
