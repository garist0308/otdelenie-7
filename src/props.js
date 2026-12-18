// Обстановка отделения. Всё собирается из примитивов, но с пропорциями
// настоящих предметов — именно из-за них коридор перестаёт быть коробкой.

import * as THREE from 'three';

const g = (w, h, d) => new THREE.BoxGeometry(w, h, d);

/** Каталка: рама, матрас, колёса, иногда простыня. */
export function gurney(metal, fabric, rng = Math.random) {
  const grp = new THREE.Group();

  const frame = new THREE.Mesh(g(0.78, 0.06, 1.95), metal);
  frame.position.y = 0.66;
  grp.add(frame);

  const mattress = new THREE.Mesh(g(0.72, 0.13, 1.84), fabric);
  mattress.position.y = 0.75;
  grp.add(mattress);

  // бортики
  for (const s of [-1, 1]) {
    const rail = new THREE.Mesh(g(0.04, 0.3, 1.2), metal);
    rail.position.set(s * 0.4, 0.92, 0);
    if (rng() > 0.4) grp.add(rail);          // часть бортиков опущена
  }

  // ножки и колёса
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(g(0.05, 0.6, 0.05), metal);
      leg.position.set(sx * 0.33, 0.33, sz * 0.84);
      grp.add(leg);
      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.07, 0.07, 0.04, 10), metal,
      );
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(sx * 0.33, 0.07, sz * 0.84);
      grp.add(wheel);
    }
  }

  grp.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return grp;
}

/** Шкаф для медикаментов: высокий, с дверцами и ручками. */
export function locker(metal) {
  const grp = new THREE.Group();
  const body = new THREE.Mesh(g(0.9, 1.95, 0.45), metal);
  body.position.y = 0.975;
  grp.add(body);

  for (const s of [-1, 1]) {
    const door = new THREE.Mesh(g(0.42, 1.8, 0.03), metal);
    door.position.set(s * 0.22, 1.0, 0.235);
    grp.add(door);
    const handle = new THREE.Mesh(g(0.03, 0.18, 0.03), metal);
    handle.position.set(s * 0.04, 1.0, 0.26);
    grp.add(handle);
  }

  grp.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return grp;
}

/** Стойка для капельницы. */
export function ivStand(metal, plastic) {
  const grp = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.75, 8), metal);
  pole.position.y = 0.9;
  grp.add(pole);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.03, 10), metal);
  base.position.y = 0.02;
  grp.add(base);

  const hook = new THREE.Mesh(g(0.26, 0.02, 0.02), metal);
  hook.position.y = 1.74;
  grp.add(hook);

  const bag = new THREE.Mesh(g(0.16, 0.26, 0.06), plastic);
  bag.position.set(0.1, 1.58, 0);
  grp.add(bag);

  grp.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
  return grp;
}

/** Инвалидное кресло. */
export function wheelchair(metal, fabric) {
  const grp = new THREE.Group();

  const seat = new THREE.Mesh(g(0.5, 0.07, 0.48), fabric);
  seat.position.y = 0.5;
  grp.add(seat);

  const back = new THREE.Mesh(g(0.5, 0.56, 0.06), fabric);
  back.position.set(0, 0.78, -0.24);
  grp.add(back);

  for (const s of [-1, 1]) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.025, 6, 14), metal);
    wheel.position.set(s * 0.29, 0.3, -0.05);
    grp.add(wheel);

    const caster = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.02, 6, 10), metal);
    caster.position.set(s * 0.22, 0.1, 0.34);
    grp.add(caster);

    const arm = new THREE.Mesh(g(0.05, 0.05, 0.42), metal);
    arm.position.set(s * 0.27, 0.68, 0);
    grp.add(arm);
  }

  grp.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return grp;
}

/** Опрокинутый стул или куча обломков — чтобы пол не был пустым. */
export function debris(material, rng) {
  const grp = new THREE.Group();
  const n = 2 + ((rng() * 4) | 0);
  for (let i = 0; i < n; i++) {
    const w = 0.12 + rng() * 0.5;
    const h = 0.04 + rng() * 0.16;
    const d = 0.12 + rng() * 0.5;
    const m = new THREE.Mesh(g(w, h, d), material);
    m.position.set((rng() - 0.5) * 1.1, h / 2, (rng() - 0.5) * 1.1);
    m.rotation.y = rng() * Math.PI;
    m.rotation.z = (rng() - 0.5) * 0.3;
    m.castShadow = true;
    m.receiveShadow = true;
    grp.add(m);
  }
  return grp;
}

/** Подвесной светильник: корпус, рассеиватель, крепления. */
export function ceilingLamp(metalMaterial, glassMaterial) {
  const grp = new THREE.Group();

  const housing = new THREE.Mesh(g(1.5, 0.12, 0.42), metalMaterial);
  housing.position.y = 0.06;
  grp.add(housing);

  // рассеиватель — его и подхватывает блум
  const panel = new THREE.Mesh(g(1.36, 0.03, 0.3), glassMaterial);
  panel.position.y = -0.02;
  grp.add(panel);

  for (const s of [-1, 1]) {
    const chain = new THREE.Mesh(g(0.02, 0.22, 0.02), metalMaterial);
    chain.position.set(s * 0.6, 0.2, 0);
    grp.add(chain);
  }

  return { group: grp, panel };
}

/** Труба вдоль потолка — вентиляция или отопление. */
export function pipe(length, material, radius = 0.09) {
  const grp = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, length, 10), material,
  );
  body.rotation.z = Math.PI / 2;
  grp.add(body);

  // фланцы через равные промежутки
  const count = Math.max(1, Math.floor(length / 2.4));
  for (let i = 0; i <= count; i++) {
    const ring = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 1.35, radius * 1.35, 0.06, 10), material,
    );
    ring.rotation.z = Math.PI / 2;
    ring.position.x = -length / 2 + (length / count) * i;
    grp.add(ring);
  }

  grp.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return grp;
}

/** Дверная коробка в проёме между помещениями. */
export function doorFrame(material, width, height) {
  const grp = new THREE.Group();
  const t = 0.12;

  const top = new THREE.Mesh(g(width + t * 2, t, 0.3), material);
  top.position.y = height;
  grp.add(top);

  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(g(t, height, 0.3), material);
    post.position.set(s * (width / 2 + t / 2), height / 2, 0);
    grp.add(post);
  }

  grp.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return grp;
}

/** Колба с образцом крови: стекло, кровь, крышка. */
export function bloodVial(glassMaterial, bloodMaterial, capMaterial) {
  const grp = new THREE.Group();

  const tube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.045, 0.22, 12, 1, true), glassMaterial,
  );
  tube.position.y = 0.11;
  grp.add(tube);

  const blood = new THREE.Mesh(
    new THREE.CylinderGeometry(0.038, 0.038, 0.13, 12), bloodMaterial,
  );
  blood.position.y = 0.07;
  grp.add(blood);

  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 0.035, 12), capMaterial,
  );
  cap.position.y = 0.235;
  grp.add(cap);

  // подставка-штатив, чтобы колба не висела в воздухе
  const rack = new THREE.Mesh(g(0.16, 0.05, 0.16), capMaterial);
  rack.position.y = 0.025;
  grp.add(rack);

  return grp;
}
