import * as THREE from "three";

/** What the tutor is doing when it isn't speaking or reacting. */
export type MascotMood = "idle" | "listening" | "thinking";
/** A moment the mascot reacts to. */
export type MascotReaction = "correct" | "celebrate" | "wrong" | "nudge" | "nod";

/** Where the mascot gets what it can't see for itself. */
export type MascotSources = {
  /** What the tutor is doing when it isn't speaking or reacting. */
  mood: () => MascotMood;
  /** Whether the voice is speaking, and how loud right now (0..1), or null when the loudness isn't known. */
  speech: () => { speaking: boolean; level: number | null };
  /** A point on the page (client pixels) the tutor is pointing at in the scene, if any. */
  focus: () => { x: number; y: number } | null;
};

/** The brand coral, softened toward peach. */
const BODY = 0xff9f8c;
const EYE = 0x2b2129;
/** How quickly the eyes and face catch up with where they're heading (per second). The body moves on springs. */
const EASE = { eye: 16, face: 12 };
/** The body's springs, as [stiffness, damping]. Light damping is what makes it jelly. */
const SPRING = { stretch: [190, 6.5], lean: [110, 7], turn: [70, 10] } as const;
/** Height of the blob's centre above the floor. */
const CENTRE = 0.82;
/** The top half is a sphere stretched this much upward: a drop, not a dome. */
const TALL = 1.18;

const smooth = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const bump = (t: number) => (t > 0 && t < 1 ? Math.sin(Math.PI * t) : 0);

/** A damped spring: it overshoots and settles, so the body jiggles on its way to a pose. */
class Spring {
  v = 0;
  constructor(public x = 0) {}
  step(target: number, [k, c]: readonly [number, number], dt: number) {
    // Small steps keep a stiff spring stable at any frame rate.
    const n = Math.ceil(dt * 240);
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (k * (target - this.x) - c * this.v) * h;
      this.x += this.v * h;
    }
  }
  settle(x: number) {
    this.x = x;
    this.v = 0;
  }
}

/** One bounce of a reaction: when it leaves the floor (seconds in), how long it's in the air, how high it goes. */
type Bounce = [start: number, air: number, height: number];

/** A splash of little drops flung from the base when it lands hard. */
type Drop = { mesh: THREE.Mesh; v: THREE.Vector3; life: number; size: number };
const DROP_LIFE = 0.8;

/** A reaction starts this long (seconds) before its first move, so the mascot has grown by then. */
const GROW_LEAD = 0.25;

/**
 * The tutor's companion: a soft coral blob with two eyes, small at the top
 * centre of the stage. It grows for its reactions and shrinks back once
 * they're done (the host's data-reacting; the sizes are in styles.css).
 * At rest it stays quiet so the lesson leads: it
 * breathes and blinks, turns its eyes toward the chat while the learner
 * speaks or types, looks up while the tutor thinks, follows the tutor's marks
 * with its eyes, and moves a little with the voice. Its reactions are where it
 * lets go: a crouch, a stretched hop and a jelly landing that splashes drops
 * for a right answer, a spinning leap at the lesson's end, a wobbling shake
 * and a squint for a wrong one, bounces for a nudge or a finished task.
 */
export class Mascot {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(24, 1, 0.1, 50);
  /** The blob and everything on it. Its matrix is set by hand each frame, so it can lean (shear) as well as squash. */
  private readonly blob = new THREE.Group();
  /** Turns the eyes over the surface, toward where they look. */
  private readonly eyeRig = new THREE.Group();
  private readonly eyes: { open: THREE.Group; happy: THREE.Mesh }[] = [];
  private readonly drops: Drop[] = [];
  private readonly shadow: THREE.Mesh;
  private readonly wobble = { time: { value: 0 }, amount: { value: 0 } };
  private readonly reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

  private t = 0;
  private reaction: { kind: MascotReaction; t: number; landings: number } | null = null;
  private nextBlink = 2;
  private blinkT = -1;
  private chatterUntil = 0;
  private level = 0;
  /** A ripple over the surface after a hard landing or a shake; it dies away. */
  private jelly = 0;
  private hop = 0;
  private hopV = 0;
  private readonly body = { stretch: new Spring(1), leanX: new Spring(), leanZ: new Spring(), turn: new Spring() };
  /** The eyes and face, eased toward targets each frame. */
  private pose = { yaw: 0, pitch: 0, eyeScale: 1, squintL: 0, squintR: 0, happy: 0 };

  constructor(
    private readonly host: HTMLElement,
    private readonly sources: MascotSources,
  ) {
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    host.append(canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    // Drawn at whatever size the page gives its host.
    new ResizeObserver(() => this.renderer.setSize(host.clientWidth, host.clientHeight)).observe(host);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.camera.position.set(0, 1.6, 8.8);
    this.camera.lookAt(0, 1.25, 0);

    // Soft studio light: a warm sky, a key from the upper left, a cool rim from behind to lift the edge off the page.
    this.scene.add(new THREE.HemisphereLight(0xfff8f4, 0xf3d9d6, 2.2));
    const key = new THREE.DirectionalLight(0xfff1e6, 2.1);
    key.position.set(-3, 5, 5);
    const rim = new THREE.DirectionalLight(0xe4ecff, 1.6);
    rim.position.set(4, 3, -5);
    this.scene.add(key, rim);

    this.build();
    this.shadow = this.contactShadow();
    this.scene.add(this.blob, this.shadow);
    this.show(true);
  }

  /** Shows or hides it. Hidden, it draws nothing and lets reactions pass. */
  show(on: boolean) {
    this.host.hidden = !on;
    if (!on) {
      this.renderer.setAnimationLoop(null);
      return;
    }
    let last = performance.now();
    this.renderer.setAnimationLoop((now) => {
      this.frame(Math.min(0.05, (now - last) / 1000));
      last = now;
    });
  }

  react(kind: MascotReaction) {
    if (this.host.hidden) return;
    const growing = this.host.dataset.reacting === undefined;
    this.host.dataset.reacting = "";
    this.reaction = { kind, t: growing ? -GROW_LEAD : 0, landings: 0 };
  }

  /** Talking without audio (the voice is muted): it moves for a moment as words appear. */
  chatter() {
    this.chatterUntil = this.t + 0.5;
  }

  // ---------- building ----------

  private build() {
    // A sphere drawn up into a soft drop, its lower half settling onto a flat base, like a drop of clay on a table.
    const geo = new THREE.SphereGeometry(1, 96, 64);
    const pos = geo.attributes.position!;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const y = v.y;
      v.y = y >= 0 ? y * TALL : y - 0.4 * y * y - 0.6 * y * y * y; // flat at the bottom, smooth at the middle
      pos.setXYZ(i, v.x, v.y + CENTRE, v.z);
    }
    geo.computeVertexNormals();

    const clay = () => new THREE.MeshPhysicalMaterial({ color: BODY, roughness: 0.5, sheen: 0.6, sheenColor: new THREE.Color(0xffe2d4), sheenRoughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.45 });
    const skin = clay();
    // A jelly ripple over the surface after a hard landing or a shake.
    skin.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.wobble.time;
      shader.uniforms.uWobble = this.wobble.amount;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;\nuniform float uWobble;")
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nfloat ripple = sin(position.y * 5.0 + uTime * 9.0) * 0.6 + sin(position.x * 4.0 - uTime * 6.5) * 0.4;\ntransformed += normal * ripple * uWobble * 0.035 * smoothstep(0.1, 0.9, position.y);",
        );
    };
    this.blob.add(new THREE.Mesh(geo, skin));

    // Drops for a splash, waiting out of sight.
    const dropGeo = new THREE.SphereGeometry(1, 20, 14);
    const dropMat = clay();
    for (let i = 0; i < 16; i++) {
      const mesh = new THREE.Mesh(dropGeo, dropMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.drops.push({ mesh, v: new THREE.Vector3(), life: DROP_LIFE, size: 0.1 });
    }
    this.blob.matrixAutoUpdate = false;

    // Eyes: tall ink ovals with a catch-light, set into the upper front of the sphere; a happy arc replaces each when pleased.
    this.eyeRig.position.y = CENTRE;
    this.blob.add(this.eyeRig);
    const ink = new THREE.MeshStandardMaterial({ color: EYE, roughness: 0.25 });
    for (const side of [-1, 1]) {
      const socket = new THREE.Group();
      // On the stretched sphere, facing along its surface normal.
      const dir = new THREE.Vector3(side * 0.3, 0.16, 1).normalize();
      const at = new THREE.Vector3(dir.x, dir.y * TALL, dir.z).multiplyScalar(0.985);
      const normal = new THREE.Vector3(dir.x, dir.y / TALL, dir.z).normalize();
      socket.position.copy(at);
      socket.lookAt(at.clone().add(normal));
      const open = new THREE.Group();
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.16, 32, 20), ink);
      pupil.scale.set(0.72, 1, 0.32);
      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      glint.position.set(0.036, 0.058, 0.04);
      open.add(pupil, glint);
      const happy = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.03, 12, 24, Math.PI), ink);
      happy.position.y = -0.03;
      happy.visible = false;
      socket.add(open, happy);
      this.eyeRig.add(socket);
      this.eyes.push({ open, happy });
    }
  }

  /** A soft dark ellipse on the floor, drawn from a radial gradient. */
  private contactShadow() {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(80, 40, 30, 0.34)");
    grad.addColorStop(0.55, "rgba(80, 40, 30, 0.14)");
    grad.addColorStop(1, "rgba(80, 40, 30, 0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, toneMapped: false }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.002;
    mesh.renderOrder = -1;
    return mesh;
  }

  // ---------- per frame ----------

  private frame(dt: number) {
    this.t += dt;
    const t = this.t;
    const still = this.reduceMotion.matches;
    const p = this.pose;
    const { stretch, leanX, leanZ, turn } = this.body;
    /** Whether the moment `when` seconds into a reaction passed this frame. */
    const at = (k: number, when: number) => k - dt <= when && k > when;

    // Speech: follow the voice's loudness, quick to rise and slower to fall.
    const speech = this.sources.speech();
    const talking = speech.speaking || t < this.chatterUntil;
    // Without a loudness to follow, a made-up syllable rhythm still reads as speaking.
    const heard = speech.speaking && speech.level !== null ? Math.min(1, speech.level * 1.4) : talking ? Math.max(0, 0.4 + 0.45 * Math.sin(t * 11) * Math.sin(t * 4.3)) : 0;
    this.level = smooth(this.level, heard, heard > this.level ? 28 : 10, dt);

    // At rest it stays quiet: where it looks says what it's paying attention to. Positive lean is toward the scene.
    let yaw = 0, pitch = 0, lean = 0, leanFwd = 0, eyeScale = 1, squintL = 0, squintR = 0, happy = 0;
    /** Added to the body's height: a crouch before a hop is negative. */
    let poise = 0;
    const mood = this.sources.mood();
    if (mood === "listening") {
      // Toward the chat, where the learner is speaking or typing.
      yaw = -0.35; pitch = 0.05; lean = -0.05; eyeScale = 1.08;
    } else if (mood === "thinking") {
      // Eyes up and aside, as people do when working something out.
      yaw = 0.3; pitch = -0.3; squintL = squintR = 0.12;
    }
    const focus = this.sources.focus();
    if (focus) {
      // Follow the tutor's mark with the eyes.
      ({ yaw, pitch } = this.toward(focus));
      lean = yaw * 0.05;
    }

    // Reactions: this is where it lets go.
    let bounces: Bounce[] = [], spin = 0, splash = 0;
    const rx = this.reaction;
    if (rx) {
      rx.t += dt;
      const k = rx.t;
      let length = 1;
      switch (rx.kind) {
        case "correct":
          // Crouch, a stretched hop, a jelly landing that splashes, and a little second bounce of joy.
          poise = k < 0.14 ? -0.2 : 0;
          bounces = [[0.14, 0.46, 0.42], [0.66, 0.3, 0.12]];
          splash = rx.landings === 0 ? 6 : 0;
          happy = k < 1.6 ? 1 : 0;
          length = 1.9;
          break;
        case "celebrate":
          // The whole lesson done: a deep crouch, a spinning leap, a big splash, and bounces that die away.
          poise = k < 0.2 ? -0.28 : 0;
          bounces = [[0.2, 0.72, 0.62], [0.98, 0.4, 0.2], [1.44, 0.26, 0.07]];
          spin = Math.PI * 2 * easeOut(clamp((k - 0.2) / 0.72, 0, 1));
          splash = rx.landings === 0 ? 14 : 0;
          happy = k < 2.6 ? 1 : 0;
          length = 2.8;
          break;
        case "nod":
          // A task done: two small pleased bounces.
          bounces = [[0.04, 0.24, 0.1], [0.32, 0.2, 0.05]];
          happy = k < 1 ? 1 : 0;
          break;
        case "wrong":
          // "Hmm, not quite": it shakes like a jelly and one eye narrows. Never sad.
          if (at(k, 0)) { stretch.v -= 1.5; leanX.v -= 2.2; this.jelly += 0.8; }
          if (at(k, 0.14)) leanX.v += 3;
          if (at(k, 0.3)) leanX.v -= 2.2;
          if (at(k, 0.46)) leanX.v += 1.2;
          lean = -0.06; yaw *= 0.3; pitch = 0.05; squintL = 0; squintR = 0.55;
          length = 1.7;
          break;
        case "nudge":
          // Leaning toward the scene with a couple of bounces: "shall we try something?"
          bounces = [[0.05, 0.3, 0.16], [0.4, 0.22, 0.06]];
          lean = 0.18; leanFwd = 0.08; yaw = 0.5; pitch = -0.05; eyeScale = 1.1;
          length = 1.3;
          break;
      }
      if (k > length) {
        this.reaction = null;
        delete this.host.dataset.reacting;
      }
    }

    // The hops: stretched while it flies; each landing kicks the body into a jiggle and a ripple.
    const k = rx?.t ?? 0;
    const hop = still ? 0 : bounces.reduce((sum, [start, air, height]) => sum + height * bump((k - start) / air), 0);
    const hopV = (hop - this.hop) / Math.max(dt, 1e-3);
    if (this.hop > 0 && hop === 0) {
      const impact = Math.abs(this.hopV);
      stretch.v -= impact * 2.6;
      leanX.v += (Math.random() - 0.5) * 1.5;
      this.jelly += 0.4 + impact * 0.35;
      if (splash) this.splash(splash, Math.min(1.2, impact / 2.5));
      if (rx) rx.landings++;
    }
    this.hop = hop;
    this.hopV = hopV;
    const flying = hop > 0 ? Math.min(0.3, Math.abs(hopV) * 0.1) : 0;

    // The body on its springs. Unwelcome motion: straight to the pose, no jiggle.
    const breath = still ? 0 : Math.sin(t * 1.8) * 0.012;
    const stretchTo = 1 + breath + poise + flying + (still ? 0 : this.level * 0.05);
    const turnTo = yaw * 0.25;
    if (still) {
      stretch.settle(1);
      leanX.settle(lean * 0.5);
      leanZ.settle(leanFwd * 0.5);
      turn.settle(turnTo);
    } else {
      stretch.step(stretchTo, SPRING.stretch, dt);
      leanX.step(lean, SPRING.lean, dt);
      leanZ.step(leanFwd, SPRING.lean, dt);
      turn.step(turnTo, SPRING.turn, dt);
    }

    p.yaw = smooth(p.yaw, yaw, EASE.eye, dt);
    p.pitch = smooth(p.pitch, pitch, EASE.eye, dt);
    p.eyeScale = smooth(p.eyeScale, eyeScale, EASE.face, dt);
    p.squintL = smooth(p.squintL, squintL, EASE.face, dt);
    p.squintR = smooth(p.squintR, squintR, EASE.face, dt);
    p.happy = smooth(p.happy, happy, EASE.face, dt);

    // Squash and stretch about the base, keeping the volume; lean is a shear, so it stays on the floor.
    const sy = clamp(stretch.x, 0.55, 1.55), sxz = 1 / Math.sqrt(sy);
    const shear = new THREE.Matrix4().set(1, clamp(leanX.x, -0.45, 0.45), 0, 0, 0, 1, 0, 0, 0, clamp(leanZ.x, -0.3, 0.3), 1, 0, 0, 0, 0, 1);
    this.blob.matrix
      .makeTranslation(0, hop, 0)
      .multiply(shear)
      .multiply(new THREE.Matrix4().makeRotationY(turn.x + (still ? 0 : spin)))
      .multiply(new THREE.Matrix4().makeScale(sxz, sy, sxz));
    this.blob.matrixWorldNeedsUpdate = true;
    this.jelly = still ? 0 : Math.min(2, this.jelly) * Math.exp(-2.4 * dt);
    this.wobble.time.value = t;
    this.wobble.amount.value = this.jelly;
    this.moveDrops(dt);

    // The shadow shrinks and fades as it leaves the floor.
    const s = 1 / (1 + hop * 1.2);
    this.shadow.scale.set(s * sxz, s * sxz, 1);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = s;

    // Eyes: turn over the surface toward the gaze, blink every few seconds (sometimes twice), squint, or beam.
    this.eyeRig.rotation.set(p.pitch * 0.5, (p.yaw - turn.x) * 0.6, 0);
    if (this.blinkT < 0 && t > this.nextBlink && p.happy < 0.5) this.blinkT = 0;
    let lid = 1;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      lid = 1 - bump(this.blinkT / 0.16);
      if (this.blinkT > 0.16) {
        this.blinkT = -1;
        this.nextBlink = t + (Math.random() < 0.18 ? 0.2 : 2.5 + Math.random() * 3.5);
      }
    }
    const isHappy = p.happy > 0.5;
    this.eyes.forEach((e, i) => {
      const squint = i ? p.squintR : p.squintL;
      e.open.visible = !isHappy;
      e.happy.visible = isHappy;
      e.open.scale.set(p.eyeScale, p.eyeScale * Math.max(0.08, lid * (1 - squint)), 1);
      e.happy.scale.setScalar(0.85 + 0.15 * p.happy);
    });

    this.renderer.render(this.scene, this.camera);
  }

  /** Flings `n` drops out from the base, up and to the sides. */
  private splash(n: number, power: number) {
    for (let i = 0; i < n; i++) {
      const drop = this.drops.find((d) => d.life >= DROP_LIFE);
      if (!drop) return;
      // Out to the sides and a little back, so none lands in front of the face.
      const side = i % 2 ? 1 : -1;
      const a = (Math.random() - 0.65) * 1.2;
      drop.mesh.position.set(side * 1.1 * Math.cos(a), 0.2, 1.1 * Math.sin(a));
      drop.v.set(side * Math.cos(a) * (0.9 + Math.random() * 0.7), 2.6 + Math.random() * 1.6, Math.sin(a) * 0.9).multiplyScalar(power);
      drop.size = 0.07 + Math.random() * 0.06;
      drop.life = 0;
      drop.mesh.visible = true;
    }
  }

  private moveDrops(dt: number) {
    for (const d of this.drops) {
      if (d.life >= DROP_LIFE) continue;
      d.life += dt;
      d.v.y -= 9 * dt;
      d.mesh.position.addScaledVector(d.v, dt);
      if (d.mesh.position.y < d.size) {
        // A drop that lands splats a little and stops.
        d.mesh.position.y = d.size;
        d.v.set(d.v.x * 0.5, Math.abs(d.v.y) * 0.25, d.v.z * 0.5);
      }
      const left = 1 - d.life / DROP_LIFE;
      d.mesh.scale.setScalar(d.size * Math.max(0.001, Math.sqrt(left)));
      d.mesh.visible = d.life < DROP_LIFE;
    }
  }

  /** The gaze toward a point on the page. */
  private toward(pt: { x: number; y: number }) {
    const r = this.host.getBoundingClientRect();
    const dx = pt.x - (r.left + r.width / 2), dy = pt.y - (r.top + r.height * 0.4);
    return { yaw: clamp(Math.atan2(dx, 500), -0.75, 0.75), pitch: clamp(Math.atan2(dy, 600), -0.45, 0.3) };
  }
}
