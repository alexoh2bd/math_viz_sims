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
const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;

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

/** Things it does on its own now and then when nothing is happening. */
type Fidget = "glance" | "look-around" | "bloop" | "wiggle";
const FIDGETS: readonly Fidget[] = ["glance", "look-around", "bloop", "wiggle", "glance", "bloop"];

/**
 * The tutor's companion: a soft coral blob with two eyes, sitting in the
 * corner of the stage. It never talks over the lesson; it only answers what is
 * happening. It breathes, blinks and fidgets when idle, watches the pointer,
 * leans toward the chat and bobs as the learner types, looks up and sways
 * while thinking, wobbles with the voice, hops at a right answer and lands
 * with a jiggle, squints at a wrong one, and looks at whatever the tutor
 * points to in the scene. Its body moves on springs, so it is always elastic.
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
  private readonly shadow: THREE.Mesh;
  private readonly wobble = { time: { value: 0 }, amount: { value: 0 } };
  private readonly reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

  private t = 0;
  private reaction: { kind: MascotReaction; t: number } | null = null;
  private fidget: { kind: Fidget; t: number } | null = null;
  private nextFidget = 5;
  private nextBlink = 2;
  private blinkT = -1;
  private chatterUntil = 0;
  private level = 0;
  /** A ripple over the surface after a landing or a bloop; it dies away. */
  private jelly = 0;
  private hop = 0;
  private hopV = 0;
  /** Where the pointer last was on the page, and when (seconds, on the frame clock). */
  private pointer: { x: number; y: number; at: number } | null = null;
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

    window.addEventListener("pointermove", (e) => (this.pointer = { x: e.clientX, y: e.clientY, at: this.t }), { passive: true });

    let last = performance.now();
    this.renderer.setAnimationLoop((now) => {
      this.frame(Math.min(0.05, (now - last) / 1000));
      last = now;
    });
  }

  react(kind: MascotReaction) {
    this.reaction = { kind, t: 0 };
    this.fidget = null;
  }

  /** Talking without audio (the voice is muted): it moves for a moment as words appear. */
  chatter() {
    this.chatterUntil = this.t + 0.5;
  }

  /** A little bounce, as if to say "mm-hm": for each key the learner types. */
  bob() {
    this.body.stretch.v += 0.45;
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

    const skin = new THREE.MeshPhysicalMaterial({ color: BODY, roughness: 0.5, sheen: 0.6, sheenColor: new THREE.Color(0xffe2d4), sheenRoughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.45 });
    // A gentle ripple over the surface while it talks.
    skin.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.wobble.time;
      shader.uniforms.uWobble = this.wobble.amount;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;\nuniform float uWobble;")
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nfloat ripple = sin(position.y * 5.0 + uTime * 9.0) * 0.6 + sin(position.x * 4.0 - uTime * 6.5) * 0.4;\ntransformed += normal * ripple * uWobble * 0.025 * smoothstep(0.1, 0.9, position.y);",
        );
    };
    this.blob.add(new THREE.Mesh(geo, skin));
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
    /** Whether a moment `at` seconds into a reaction or fidget happened this frame. */
    const at = (k: number, when: number) => k - dt <= when && k > when;

    // Speech: follow the voice's loudness, quick to rise and slower to fall.
    const speech = this.sources.speech();
    const talking = speech.speaking || t < this.chatterUntil;
    // Without a loudness to follow, a made-up syllable rhythm still reads as speaking.
    const heard = speech.speaking && speech.level !== null ? Math.min(1, speech.level * 1.4) : talking ? Math.max(0, 0.4 + 0.45 * Math.sin(t * 11) * Math.sin(t * 4.3)) : 0;
    this.level = smooth(this.level, heard, heard > this.level ? 28 : 10, dt);

    const mood = this.sources.mood();
    const focus = this.sources.focus();
    const rx = this.reaction;

    // Where to look and how to lean. Positive lean is toward the scene (right), negative toward the chat.
    let yaw = 0, pitch = 0, lean = 0, leanFwd = 0, eyeScale = 1, squintL = 0, squintR = 0, happy = 0;
    /** Added to the body's height: a crouch before a hop is negative. */
    let poise = 0;
    if (mood === "listening") {
      // Toward the chat, where the learner is speaking or typing, eyes wide.
      yaw = -0.45; pitch = 0.05; lean = -0.12; leanFwd = 0.05; eyeScale = 1.12;
    } else if (mood === "thinking") {
      // Eyes up and aside, drifting, with a slow sway and now and then a small "hmm" bounce.
      yaw = 0.25 + Math.sin(t * 0.9) * 0.2; pitch = -0.35; lean = Math.sin(t * 1.4) * 0.08; squintL = squintR = 0.15;
      if (at(t % 2.4, 1.2)) stretch.v += 0.9;
    }

    // Idle: watch the pointer when it's near and moving, and now and then do something on its own.
    const idle = mood === "idle" && !talking && !rx && !focus;
    if (!idle) this.fidget = null;
    else if (!this.fidget && t > this.nextFidget) this.fidget = { kind: pick(FIDGETS), t: 0 };
    const fx = this.fidget;
    if (fx) {
      fx.t += dt;
      const k = fx.t;
      let length = 0.8;
      switch (fx.kind) {
        case "glance":
          yaw = 0.5; pitch = -0.1; length = 1.4;
          break;
        case "look-around":
          yaw = k < 0.9 ? -0.55 : 0.55; pitch = -0.05; lean = k < 0.9 ? -0.05 : 0.05; length = 1.8;
          break;
        case "bloop":
          // A little hiccup of a bounce.
          if (at(k, 0)) { stretch.v += 2.4; this.jelly += 0.5; }
          break;
        case "wiggle":
          // A shake of the hips.
          if (at(k, 0)) leanX.v += 1.6;
          if (at(k, 0.16)) leanX.v -= 2.4;
          if (at(k, 0.34)) leanX.v += 1.4;
          break;
      }
      if (k > length) {
        this.fidget = null;
        this.nextFidget = t + 4 + Math.random() * 5;
      }
    } else if (idle && this.pointer && t - this.pointer.at < 2.5) {
      const near = this.toward(this.pointer, 520);
      if (near) ({ yaw, pitch } = near);
    }

    if (focus) {
      // Look at what the tutor is pointing at: the eyes lead, the body leans after them.
      ({ yaw, pitch } = this.toward(focus, Infinity)!);
      lean = yaw * 0.14; leanFwd = 0.04;
    }

    let hop = 0, spin = 0;
    if (rx) {
      rx.t += dt;
      const k = rx.t;
      let length = 1;
      switch (rx.kind) {
        case "correct":
          // Crouch, hop, land with a jiggle, beaming.
          poise = k < 0.14 ? -0.16 : 0;
          hop = 0.32 * bump((k - 0.14) / 0.42);
          happy = k < 1.5 ? 1 : 0;
          length = 1.8;
          break;
        case "celebrate":
          // The whole lesson done: a deep crouch, a big hop with a full turn, a jelly landing.
          poise = k < 0.18 ? -0.22 : 0;
          hop = 0.5 * bump((k - 0.18) / 0.68);
          spin = Math.PI * 2 * easeOut(clamp((k - 0.18) / 0.68, 0, 1));
          happy = k < 2.4 ? 1 : 0;
          length = 2.6;
          break;
        case "nod":
          // Two small pleased bounces.
          if (at(k, 0)) stretch.v += 2;
          if (at(k, 0.26)) stretch.v += 1.4;
          happy = k < 0.9 ? 1 : 0;
          break;
        case "wrong":
          // "Hmm, not quite": a recoil, one eye narrows, a thoughtful tilt. Never sad.
          if (at(k, 0)) { leanX.v -= 1.4; stretch.v -= 1.2; }
          lean = -0.1; yaw *= 0.3; pitch = 0.05; squintL = 0; squintR = 0.55;
          length = 1.7;
          break;
        case "nudge":
          // Leaning toward the scene with a couple of bounces: "shall we try something?"
          if (at(k, 0)) stretch.v += 2;
          if (at(k, 0.3)) stretch.v += 1.5;
          lean = 0.18; leanFwd = 0.08; yaw = 0.5; pitch = -0.05; eyeScale = 1.1;
          length = 1.3;
          break;
      }
      if (k > length) this.reaction = null;
    }

    // The hop: stretched while it flies, and the landing kicks the body into a jiggle and a ripple.
    if (still) hop = 0;
    const hopV = (hop - this.hop) / Math.max(dt, 1e-3);
    if (this.hop > 0 && hop === 0) {
      stretch.v -= Math.abs(this.hopV) * 2.2;
      leanX.v += (Math.random() - 0.5) * 1.2;
      this.jelly += 0.9;
    }
    this.hop = hop;
    this.hopV = hopV;
    const flying = hop > 0 ? Math.min(0.22, Math.abs(hopV) * 0.09) : 0;

    // The body on its springs. Unwelcome motion: straight to the pose, no jiggle.
    const breath = still ? 0 : Math.sin(t * 1.8) * 0.014;
    const stretchTo = 1 + breath + poise + flying + (still ? 0 : this.level * 0.12);
    const turnTo = yaw * 0.35;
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
    const sy = clamp(stretch.x, 0.6, 1.5), sxz = 1 / Math.sqrt(sy);
    const shear = new THREE.Matrix4().set(1, clamp(leanX.x, -0.4, 0.4), 0, 0, 0, 1, 0, 0, 0, clamp(leanZ.x, -0.3, 0.3), 1, 0, 0, 0, 0, 1);
    this.blob.matrix
      .makeTranslation(0, hop, 0)
      .multiply(shear)
      .multiply(new THREE.Matrix4().makeRotationY(turn.x + spin))
      .multiply(new THREE.Matrix4().makeScale(sxz, sy, sxz));
    this.blob.matrixWorldNeedsUpdate = true;
    this.jelly *= Math.exp(-2.6 * dt);
    this.wobble.time.value = t;
    this.wobble.amount.value = still ? 0 : Math.max(this.level, this.jelly);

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

  /** The gaze toward a point on the page, or null if it is farther than `reach` pixels. */
  private toward(pt: { x: number; y: number }, reach: number) {
    const r = this.host.getBoundingClientRect();
    const dx = pt.x - (r.left + r.width / 2), dy = pt.y - (r.top + r.height * 0.4);
    if (Math.hypot(dx, dy) > reach) return null;
    return { yaw: clamp(Math.atan2(dx, 500), -0.75, 0.75), pitch: clamp(Math.atan2(dy, 600), -0.45, 0.3) };
  }
}
