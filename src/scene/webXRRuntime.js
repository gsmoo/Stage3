export function createWebXRRuntime(THREE, renderer, { pick, onHover, onSelect, onEnd, scene }) {
  let session = null;
  let pending = false;
  let revision = 0;
  let sessionMode = null;
  const ray = new THREE.Raycaster();
  const rotation = new THREE.Quaternion();
  const pointers = new Map();

  function aim(frame, input) {
    const space = renderer.xr.getReferenceSpace();
    const pose = space && frame.getPose(input.targetRaySpace, space);
    if (!pose) return false;
    const { position, orientation } = pose.transform;
    ray.ray.origin.set(position.x, position.y, position.z);
    rotation.set(orientation.x, orientation.y, orientation.z, orientation.w);
    ray.ray.direction.set(0, 0, -1).applyQuaternion(rotation);
    return true;
  }

  function removePointer(input) {
    const pointer = pointers.get(input);
    if (!pointer) return;
    pointer.removeFromParent();
    pointer.geometry.dispose();
    pointer.material.dispose();
    pointers.delete(input);
  }

  function showPointer(input, distance) {
    if (!scene) return;
    let pointer = pointers.get(input);
    if (!pointer) {
      const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
      pointer = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: "#8fffc8", toneMapped: false }));
      pointers.set(input, pointer);
      scene.add(pointer);
    }
    pointer.visible = true;
    pointer.position.copy(ray.ray.origin);
    pointer.quaternion.copy(rotation);
    pointer.scale.z = distance ?? 4;
  }

  const select = (event) => {
    if (aim(event.frame, event.inputSource)) onSelect?.(ray);
  };
  const ended = () => {
    const endedSession = session;
    session = null;
    sessionMode = null;
    endedSession?.removeEventListener("select", select);
    endedSession?.removeEventListener("end", ended);
    for (const input of pointers.keys()) removePointer(input);
    onHover?.([]);
    onEnd?.();
  };

  async function start(mode = "immersive-vr", origin) {
    if (session || pending || renderer.xr.getSession()) throw new Error("An XR session is already starting or active.");
    const xr = globalThis.navigator?.xr;
    if (!xr) throw new Error("WebXR is unavailable. Open Stage3 in a compatible browser on HTTPS or localhost.");
    const attempt = revision;
    pending = true;
    const vr = mode === "immersive-vr";
    try {
      const acquired = await xr.requestSession(mode, vr ? { requiredFeatures: ["local-floor"] } : { requiredFeatures: ["hit-test"] });
      if (attempt !== revision) {
        await acquired.end();
        return;
      }
      session = acquired;
      sessionMode = mode;
      session.addEventListener("end", ended);
      if (vr) session.addEventListener("select", select);
      renderer.xr.enabled = true;
      renderer.xr.setReferenceSpaceType(vr ? "local-floor" : "local");
      await renderer.xr.setSession(session);
      if (vr && session === acquired) {
        const reference = renderer.xr.getReferenceSpace();
        const position = origin?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3(0, 0, 3);
        const worldRotation = origin?.getWorldQuaternion(new THREE.Quaternion()) ?? new THREE.Quaternion();
        const yaw = new THREE.Euler().setFromQuaternion(worldRotation, "YXZ").y;
        const orientation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        const inverseOrigin = new XRRigidTransform(position, orientation).inverse;
        if (reference) renderer.xr.setReferenceSpace(reference.getOffsetReferenceSpace(inverseOrigin));
      }
    } catch (error) {
      if (session) {
        const failed = session;
        ended();
        await failed.end().catch(() => undefined);
      }
      throw error;
    } finally {
      pending = false;
    }
  }

  function update(frame) {
    if (!session || sessionMode !== "immersive-vr" || !frame) return;
    const inputs = [...session.inputSources].filter((input) => input.targetRayMode === "tracked-pointer");
    for (const input of pointers.keys()) if (!inputs.includes(input)) removePointer(input);
    const hits = [];
    for (const input of inputs) {
      if (!aim(frame, input)) {
        const pointer = pointers.get(input);
        if (pointer) pointer.visible = false;
        continue;
      }
      const hit = pick?.(ray);
      if (hit) hits.push(hit.object);
      showPointer(input, hit?.distance);
    }
    onHover?.(hits);
  }

  async function stop() {
    revision++;
    if (session) await session.end();
  }

  function dispose() {
    const active = session;
    revision++;
    if (active) {
      ended();
      void active.end().catch(() => undefined);
    }
  }

  return { start, stop, update, dispose, isPresenting: () => Boolean(session) };
}
