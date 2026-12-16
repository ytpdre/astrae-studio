// Move gizmo for the 3D studio, as in the usual 3D apps: an arrow per axis (X red, Y green up, Z blue) drags along
// that axis, a square per plane drags across it, the centre ball drags in the view plane. It keeps one size on
// screen and draws over the scene. The owner supplies the position, applies the moves and decides about snapping.
import * as THREE from 'three';

const COLORS = {x: 0xe5484d, y: 0x7ac943, z: 0x3e8bff, free: 0xffffff};
const HOVER = 0xffd23f;
const AXES = {x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1)};
// plane squares sit between their two axes; each is named by the axes it moves along
const PLANES = {xy: ['x', 'y', 'z'], yz: ['y', 'z', 'x'], xz: ['x', 'z', 'y']};

function material(color, opacity = 1) {
  return new THREE.MeshBasicMaterial({color, transparent: true, opacity, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false});
}

export function createGizmo(renderer, camera, canvas) {
  const scene = new THREE.Scene(), root = new THREE.Group(), handles = [], pickers = [];
  // fingers: a larger gizmo with wider grab areas
  const touch = matchMedia('(pointer: coarse)').matches, grab = touch ? 2.2 : 1, size = touch ? .42 : .3;
  scene.add(root); root.visible = false;
  // arrows: a shaft and a cone; the picker is a fatter invisible cylinder over both
  for (const [axis, dir] of Object.entries(AXES)) {
    const group = new THREE.Group(), m = material(COLORS[axis]);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(.012, .012, .78, 8), m); shaft.position.y = .39 + .08;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(.055, .18, 16), m); cone.position.y = .95;
    group.add(shaft, cone);
    const pick = new THREE.Mesh(new THREE.CylinderGeometry(.07 * grab, .07 * grab, 1, 6), material(0)); pick.position.y = .55;
    const pickGroup = new THREE.Group(); pickGroup.add(pick);
    for (const g of [group, pickGroup]) g.quaternion.setFromUnitVectors(AXES.y, dir);
    group.traverse(o => { if (o.isMesh) o.renderOrder = 999 });
    group.userData = {name: axis, color: COLORS[axis], mat: m};
    root.add(group); handles.push(group);
    pickGroup.userData = {name: axis}; pick.userData = {name: axis}; pickGroup.visible = true; pick.material.visible = false; root.add(pickGroup); pickers.push(pick);
  }
  // plane squares, coloured by the axis they hold still (as Blender and three.js do)
  for (const [name, [a, b, normal]] of Object.entries(PLANES)) {
    const geo = new THREE.PlaneGeometry(.16, .16), m = material(COLORS[normal], .55), sq = new THREE.Mesh(geo, m);
    const pos = AXES[a].clone().add(AXES[b]).multiplyScalar(.3);
    sq.position.copy(pos); sq.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), AXES[normal]);
    sq.renderOrder = 999; sq.userData = {name, color: COLORS[normal], mat: m}; root.add(sq); handles.push(sq);
    const pick = new THREE.Mesh(geo, material(0)); pick.material.visible = false; pick.position.copy(pos); pick.quaternion.copy(sq.quaternion);
    pick.scale.setScalar(1.4 * Math.min(grab, 1.5)); pick.userData = {name}; root.add(pick); pickers.push(pick);
  }
  // centre: a ball and a ring around it (free move in the view plane)
  const ballMat = material(0xffb02e), ball = new THREE.Mesh(new THREE.SphereGeometry(.045, 16, 12), ballMat);
  ball.renderOrder = 1000; ball.userData = {name: 'free', color: 0xffb02e, mat: ballMat}; root.add(ball); handles.push(ball);
  const ringMat = material(COLORS.free, .9), ring = new THREE.Mesh(new THREE.RingGeometry(.085, .1, 40), ringMat);
  ring.renderOrder = 1000; ring.userData = {name: 'free', color: COLORS.free, mat: ringMat}; root.add(ring); handles.push(ring);
  const ballPick = new THREE.Mesh(new THREE.SphereGeometry(.12 * grab, 8, 6), material(0)); ballPick.material.visible = false; ballPick.userData = {name: 'free'}; root.add(ballPick); pickers.push(ballPick);

  const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2(), plane = new THREE.Plane();
  let hover = null, drag = null, locked = new Set();
  const api = {
    get active() { return !!drag },
    get visible() { return root.visible },
    show(position) { root.visible = !!position; if (position) root.position.copy(position) },
    // axes that cannot be dragged (Y while snapped to the ground)
    lock(names) { locked = new Set(names); for (const h of handles) h.visible = !isLocked(h.userData.name) },
    // keep the same size on screen: about a seventh of the view's height
    update() {
      if (!root.visible) return;
      const d = camera.position.distanceTo(root.position), k = d * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * size;
      root.scale.setScalar(k);
      ring.quaternion.copy(camera.quaternion);
      // fade an arrow seen end-on and a square seen edge-on (they cannot be aimed then)
      const view = camera.position.clone().sub(root.position).normalize();
      for (const h of handles) {
        const n = h.userData.name, m = h.userData.mat; if (!m) continue;
        let o = n === 'free' ? (h === ring ? .9 : 1) : 1;
        if (AXES[n]) o = Math.abs(view.dot(AXES[n])) > .97 ? .15 : 1;
        if (PLANES[n]) o = Math.abs(view.dot(AXES[PLANES[n][2]])) < .15 ? .1 : .55;
        m.opacity = o; m.color.setHex(hover === n || drag?.name === n ? HOVER : h.userData.color);
      }
    },
    render() {
      if (!root.visible) return;
      const auto = renderer.autoClear; renderer.autoClear = false; renderer.clearDepth(); renderer.render(scene, camera); renderer.autoClear = auto;
    },
    // the handle under the pointer, or null
    pick(e) {
      if (!root.visible) return null;
      setRay(e); root.updateMatrixWorld(true);
      for (const p of pickers) p.material.visible = true;
      const hits = raycaster.intersectObjects(pickers, false).filter(h => !isLocked(h.object.userData.name));
      for (const p of pickers) p.material.visible = false;
      if (!hits.length) return null;
      // the centre wins over arrows passing through it, then planes over arrows
      const order = n => n === 'free' ? 0 : PLANES[n] ? 1 : 2;
      hits.sort((a, b) => order(a.object.userData.name) - order(b.object.userData.name) || a.distance - b.distance);
      return hits[0].object.userData.name;
    },
    hover(e) { const n = drag ? drag.name : api.pick(e); if (n !== hover) hover = n; canvas.style.cursor = n ? 'grab' : ''; return n },
    // start a drag on handle `name` from the gizmo's current position
    start(name, e) {
      const at = root.position.clone(), view = camera.getWorldDirection(new THREE.Vector3());
      let normal;
      if (AXES[name]) {
        const d = AXES[name]; normal = view.clone().sub(d.clone().multiplyScalar(view.dot(d)));
        if (normal.lengthSq() < 1e-6) return false;
      } else if (PLANES[name]) normal = AXES[PLANES[name][2]].clone();
      else normal = view.clone();
      plane.setFromNormalAndCoplanarPoint(normal.normalize(), at);
      const p = hit(e); if (!p) return false;
      drag = {name, from: at, grab: p}; canvas.style.cursor = 'grabbing';
      return true;
    },
    // the position the drag asks for (the owner applies it, snapping as it likes)
    move(e) {
      if (!drag) return null;
      const p = hit(e); if (!p) return null;
      const delta = p.sub(drag.grab);
      if (AXES[drag.name]) { const d = AXES[drag.name], along = delta.dot(d); delta.copy(d).multiplyScalar(along) }
      return drag.from.clone().add(delta);
    },
    end() { drag = null; canvas.style.cursor = '' },
    dispose() { root.traverse(o => { o.geometry?.dispose(); o.material?.dispose() }) },
  };
  // a locked axis takes its arrow and the squares that move along it (the centre stays: the owner snaps it)
  function isLocked(name) { return name !== 'free' && [...name].some(c => locked.has(c)) }
  function setRay(e) { const r = canvas.getBoundingClientRect(); pointer.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); raycaster.setFromCamera(pointer, camera) }
  function hit(e) { setRay(e); return raycaster.ray.intersectPlane(plane, new THREE.Vector3()) }
  return api;
}
