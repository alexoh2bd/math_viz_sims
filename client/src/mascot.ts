import * as THREE from "three";

/** What the tutor is doing when it isn't speaking or reacting. */
export type MascotMood = "idle" | "listening" | "thinking";
/** A moment the mascot reacts to. */
export type MascotReaction = "correct" | "celebrate" | "wrong" | "nudge" | "nod";

/** Where the mascot gets what it can't see for itself. */
export type MascotSources = {
  /** Whether the voice is speaking, and how loud right now (0..1), or null when the loudness isn't known. */
  speech: () => { speaking: boolean; level: number | null };
  /** A point on the page (client pixels) the tutor is pointing at in the scene, if any. */
  focus: () => { x: number; y: number } | null;
};

// Clay colours, from the reference sheet: warm white cloth, cream face, ink eyes, a brass compass.
const COL = {
  hood: 0xf1ede6,
  hoodInside: 0xd8d0c4,
  beard: 0xfbfaf7,
  face: 0xf3e2b3,
  eye: 0x2a2a38,
  brass: 0xc79a3c,
};

const SIZE = 168;
/** How quickly each part catches up with where it's heading (per second); eyes lead, the head follows. */
const EASE = { eye: 18, head: 6, body: 4, face: 10 };

const smooth = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const bump = (t: number) => (t > 0 && t < 1 ? Math.sin(Math.PI * t) : 0);

/**
 * The tutor's face: a hooded geometer in clay, with a long white beard and a
 * drafting compass. It never talks over the lesson; it only answers what is
 * happening: blinks and breathes when idle, turns toward the learner when they
 * speak or type, looks up and twirls its compass while thinking, its beard
 * moves with the voice, it nods at a right answer and tilts its head at a
 * wrong one, and it looks at whatever the tutor points to in the scene.
 */
export class Mascot {
  /** Set by the lesson; speaking and reactions play over it. */
  mood: MascotMood = "idle";

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
  private readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly beard = new THREE.Group();
  private readonly compass = new THREE.Group();
  private readonly eyes: { group: THREE.Group; open: THREE.Group; happy: THREE.Mesh }[] = [];
  private readonly brows: THREE.Mesh[] = [];
  private readonly moustache: THREE.Mesh[] = [];
  private readonly reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

  private t = 0;
  private reaction: { kind: MascotReaction; t: number } | null = null;
  private nextBlink = 2;
  private blinkT = -1;
  private glanceAt = 6;
  private chatterUntil = 0;
  private level = 0;
  /** Current pose, eased toward targets each frame. */
  private pose = { yaw: 0, pitch: 0, roll: 0, eyeX: 0, eyeY: 0, eyeScale: 1, browL: 0, browR: 0, happy: 0, lean: 0, twirl: 0 };

  constructor(
    private readonly host: HTMLElement,
    private readonly sources: MascotSources,
  ) {
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    host.append(canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(SIZE, SIZE, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.camera.position.set(0, 0.95, 6.4);
    this.camera.lookAt(0, 0.72, 0);

    // Soft studio light for clay: a broad sky, a warm key from the upper left, a cool rim from behind.
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xe9dccb, 1.25));
    const key = new THREE.DirectionalLight(0xfff4e6, 1.9);
    key.position.set(-3, 4, 5);
    const rim = new THREE.DirectionalLight(0xdfe8ff, 1.1);
    rim.position.set(3.5, 2.5, -4);
    this.scene.add(key, rim);

    this.build();
    this.scene.add(this.root);

    let last = performance.now();
    this.renderer.setAnimationLoop((now) => {
      this.frame(Math.min(0.05, (now - last) / 1000));
      last = now;
    });
  }

  react(kind: MascotReaction) {
    this.reaction = { kind, t: 0 };
  }

  /** Talking without audio (the voice is muted): the beard moves for a moment as words appear. */
  chatter() {
    this.chatterUntil = this.t + 0.5;
  }

  // ---------- building ----------

  private clay(color: number, side: THREE.Side = THREE.FrontSide) {
    return new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0, side });
  }

  private build() {
    const { root, body, head, beard } = this;
    root.add(body, head, this.compass);
    head.position.set(0, 0.5, 0); // the neck: the head turns about it
    beard.position.set(0, 0.36, 0.4);
    head.add(beard);

    // Shoulders: a cowl that flares out under the hood.
    const cowl = new THREE.LatheGeometry(
      [[0, 0.62], [0.5, 0.6], [0.7, 0.45], [0.92, 0.12], [1.1, -0.3], [1.16, -0.7]].map(([r, y]) => new THREE.Vector2(r, y)),
      64,
    );
    body.add(new THREE.Mesh(cowl, this.clay(COL.hood)));

    // Face: a soft oval, set back inside the hood.
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.58, 48, 32), this.clay(COL.face));
    face.scale.set(0.92, 1.06, 0.84);
    face.position.set(0, 0.52, 0.06);
    head.add(face);

    // Hood: a shell around the head with a wedge open at the front. The wedge narrows to the hood's peak,
    // which frames the face, and its edge is rolled into a hem.
    const profile = [[0, 1.42], [0.16, 1.38], [0.4, 1.26], [0.6, 1.08], [0.74, 0.84], [0.79, 0.56], [0.76, 0.3], [0.7, 0.1], [0.68, 0.0]];
    const open = 0.7; // half-angle of the opening, radians
    const pts = profile.map(([r, y]) => new THREE.Vector2(r, y));
    const hoodGeo = new THREE.LatheGeometry(pts, 64, open, Math.PI * 2 - 2 * open);
    head.add(new THREE.Mesh(hoodGeo, this.clay(COL.hood)));
    head.add(new THREE.Mesh(hoodGeo, this.clay(COL.hoodInside, THREE.BackSide)));
    const edge = (side: 1 | -1, list: number[][]) => list.map(([r, y]) => new THREE.Vector3(side * Math.sin(open) * r, y, Math.cos(open) * r));
    const hemPts = [...edge(-1, [...profile].reverse()).slice(0, -1), ...edge(1, profile)];
    head.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hemPts), 96, 0.055, 10), this.clay(COL.hood)));

    // Eyes: ink ovals with a catch-light, and a happy arc that replaces them when pleased.
    for (const side of [-1, 1]) {
      const group = new THREE.Group();
      group.position.set(side * 0.19, 0.6, 0.47);
      const open = new THREE.Group();
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.07, 24, 16), this.clay(COL.eye));
      pupil.scale.set(0.82, 1.15, 0.55);
      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      glint.position.set(0.022, 0.03, 0.035);
      open.add(pupil, glint);
      const happy = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.02, 10, 20, Math.PI), this.clay(COL.eye));
      happy.position.y = -0.02;
      happy.visible = false;
      group.add(open, happy);
      head.add(group);
      this.eyes.push({ group, open, happy });

      // Bushy white brows: the face's main way of saying "hmm".
      const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.13, 6, 12), this.clay(COL.beard));
      brow.rotation.z = Math.PI / 2 + side * 0.12;
      brow.position.set(side * 0.2, 0.77, 0.45);
      head.add(brow);
      this.brows.push(brow);

      // Moustache: two soft drooping rolls over the beard.
      const tache = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.2, 6, 14), this.clay(COL.beard));
      tache.rotation.z = side * (Math.PI / 2 - 0.42);
      tache.position.set(side * 0.13, 0.4, 0.55);
      head.add(tache);
      this.moustache.push(tache);
    }

    // Beard: a long soft teardrop, flattened front to back, hanging from under the moustache.
    const beardGeo = new THREE.LatheGeometry(
      [[0, 0.06], [0.3, 0.03], [0.4, -0.1], [0.42, -0.32], [0.36, -0.58], [0.22, -0.84], [0.08, -1.0], [0, -1.04]].map(([r, y]) => new THREE.Vector2(r, y)),
      48,
    );
    const beardMesh = new THREE.Mesh(beardGeo, this.clay(COL.beard));
    beardMesh.scale.set(1, 1, 0.52);
    beard.add(beardMesh);
    // A few clay strands so it reads as hair, not a cone.
    for (const [x, len, tilt] of [[-0.2, 0.62, 0.12], [0, 0.82, 0], [0.2, 0.62, -0.12]] as const) {
      const strand = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, len, 6, 12), this.clay(COL.beard));
      strand.position.set(x, -0.18 - len / 2, 0.14);
      strand.rotation.z = tilt;
      beard.add(strand);
    }

    // The compass, held up at the shoulder: two tapered legs from a hinge, with a handle.
    const brass = new THREE.MeshStandardMaterial({ color: COL.brass, roughness: 0.35, metalness: 0.55 });
    const leg = new THREE.CylinderGeometry(0.026, 0.008, 0.72, 10);
    leg.translate(0, -0.36, 0);
    const legs = new THREE.Group();
    for (const side of [-1, 1]) {
      const l = new THREE.Mesh(leg, brass);
      l.rotation.z = side * 0.26;
      legs.add(l);
    }
    const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 20), brass);
    hinge.rotation.x = Math.PI / 2;
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.14, 10), brass);
    handle.position.y = 0.09;
    this.compass.add(legs, hinge, handle);
    this.compass.position.set(0.74, 0.42, 0.62);
    this.compass.rotation.z = -0.22;
  }

  // ---------- per frame ----------

  private frame(dt: number) {
    this.t += dt;
    const t = this.t;
    const still = this.reduceMotion.matches;
    const p = this.pose;

    // Speech: follow the voice's loudness, quick to open and slower to close, like a jaw.
    const speech = this.sources.speech();
    const chattering = t < this.chatterUntil;
    const talking = speech.speaking || chattering;
    // Without a loudness to follow, a gentle made-up syllable rhythm still reads as speaking.
    const heard = speech.speaking && speech.level !== null ? Math.min(1, speech.level * 1.6) : talking ? 0.35 + 0.35 * Math.sin(t * 11) * Math.sin(t * 4.3) : 0;
    this.level = smooth(this.level, heard, heard > this.level ? 30 : 12, dt);

    // Where to look, and how to hold the head, by mood; reactions and pointing take over.
    let yaw = 0, pitch = 0.04, roll = 0, eyeScale = 1, browL = 0, browR = 0, happy = 0, lean = 0, twirl = 0;
    if (this.mood === "listening") {
      // Toward the chat, where the learner is speaking or typing, with an attentive tilt.
      yaw = -0.5; pitch = 0.02; roll = -0.1; eyeScale = 1.1; browL = browR = 0.25; lean = 0.6;
    } else if (this.mood === "thinking") {
      // Eyes up and aside, as people do when working something out, while the compass turns.
      yaw = 0.3; pitch = -0.22; roll = 0.06; browL = 0.35; browR = 0.1; twirl = 1;
    } else if (!talking && t > this.glanceAt) {
      // Now and then, a glance over at the scene, then back.
      yaw = 0.42; pitch = -0.05;
      if (t > this.glanceAt + 1.4) this.glanceAt = t + 7 + Math.random() * 6;
    }

    const focus = this.sources.focus();
    if (focus) {
      // Look at what the tutor is pointing at: the head turns most of the way, the eyes the rest.
      const r = this.host.getBoundingClientRect();
      const dx = focus.x - (r.left + r.width / 2), dy = focus.y - (r.top + r.height * 0.32);
      yaw = clamp(Math.atan2(dx, 520), -0.7, 0.7);
      pitch = clamp(Math.atan2(dy, 640), -0.35, 0.3);
      roll = clamp(-dx / 4000, -0.08, 0.08);
      lean = 0.4;
    }

    let hop = 0, spin = 0, nod = 0;
    const rx = this.reaction;
    if (rx) {
      rx.t += dt;
      const k = rx.t;
      switch (rx.kind) {
        case "correct":
          hop = 0.11 * bump(k / 0.38);
          nod = 0.12 * Math.sin(k * 13) * Math.exp(-k * 3.5);
          happy = k < 1.5 ? 1 : 0;
          browL = browR = 0.4;
          if (k > 1.6) this.reaction = null;
          break;
        case "nod":
          nod = 0.1 * Math.sin(k * 12) * Math.exp(-k * 4);
          happy = k < 0.9 ? 1 : 0;
          if (k > 1) this.reaction = null;
          break;
        case "celebrate":
          // The whole lesson done: a hop and a full turn.
          hop = 0.22 * bump(k / 0.6);
          spin = Math.PI * 2 * easeOut(clamp((k - 0.05) / 0.85, 0, 1));
          happy = k < 2.4 ? 1 : 0;
          browL = browR = 0.5;
          if (k > 2.5) this.reaction = null;
          break;
        case "wrong":
          // "Hmm, not quite": a thoughtful tilt and one raised brow. Never sad.
          roll = 0.16; yaw *= 0.4; pitch = 0.06; browL = 0.7; browR = -0.15;
          if (k > 1.7) this.reaction = null;
          break;
        case "nudge":
          // Leaning in, with a little tap of the compass: "shall we try something?"
          lean = 1; browL = browR = 0.35;
          twirl = 0;
          if (k > 1.3) this.reaction = null;
          break;
      }
    }

    p.yaw = smooth(p.yaw, yaw, EASE.head, dt);
    p.pitch = smooth(p.pitch, pitch, EASE.head, dt);
    p.roll = smooth(p.roll, roll, EASE.head, dt);
    p.eyeX = smooth(p.eyeX, clamp(yaw * 0.07, -0.05, 0.05), EASE.eye, dt);
    p.eyeY = smooth(p.eyeY, clamp(-pitch * 0.08, -0.03, 0.035), EASE.eye, dt);
    p.eyeScale = smooth(p.eyeScale, eyeScale, EASE.face, dt);
    p.browL = smooth(p.browL, browL, EASE.face, dt);
    p.browR = smooth(p.browR, browR, EASE.face, dt);
    p.happy = smooth(p.happy, happy, EASE.face, dt);
    p.lean = smooth(p.lean, lean, EASE.body, dt);
    p.twirl = smooth(p.twirl, twirl, EASE.body, dt);

    // Body: breathing and a slow sway, unless motion is unwelcome.
    const breath = still ? 0 : Math.sin(t * 1.7);
    const sway = still ? 0 : Math.sin(t * 0.6) * 0.025 + Math.sin(t * 1.3) * 0.01;
    this.root.position.y = (still ? 0 : hop) - 0.05;
    this.root.position.z = p.lean * 0.12;
    this.root.rotation.y = still ? 0 : spin;
    this.body.scale.set(1 + breath * 0.008, 1 + breath * 0.014, 1);

    this.head.rotation.set(p.pitch + nod + this.level * 0.05, p.yaw, p.roll + sway);
    this.head.position.y = 0.5 + breath * 0.01;

    // The beard is the mouth: it drops and stretches with the voice.
    this.beard.scale.set(1 - this.level * 0.03, 1 + this.level * 0.09, 1);
    this.beard.rotation.x = -this.level * 0.08;
    this.moustache.forEach((m, i) => (m.position.y = 0.4 + this.level * 0.025 + (i ? 0 : 0.002)));

    // Eyes: blink every few seconds (sometimes twice), follow the gaze, and turn to arcs when pleased.
    if (this.blinkT < 0 && t > this.nextBlink && p.happy < 0.5) this.blinkT = 0;
    let lid = 1;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      lid = 1 - bump(this.blinkT / 0.15);
      if (this.blinkT > 0.15) {
        this.blinkT = -1;
        this.nextBlink = t + (Math.random() < 0.18 ? 0.18 : 2.5 + Math.random() * 3.5);
      }
    }
    const isHappy = p.happy > 0.5;
    this.eyes.forEach((e, i) => {
      const side = i ? 1 : -1;
      e.group.position.set(side * 0.19 + p.eyeX, 0.6 + p.eyeY, 0.47);
      e.open.visible = !isHappy;
      e.happy.visible = isHappy;
      e.open.scale.set(p.eyeScale, p.eyeScale * Math.max(0.08, lid), 1);
      e.happy.scale.setScalar(0.8 + 0.2 * p.happy);
    });
    this.brows.forEach((b, i) => {
      const raise = i ? p.browR : p.browL;
      b.position.y = 0.77 + raise * 0.06 + (lid < 0.5 ? -0.015 : 0);
      b.rotation.z = Math.PI / 2 + (i ? 1 : -1) * (0.12 - raise * 0.18);
    });

    // The compass turns while the tutor thinks, and taps down once for a nudge.
    const tap = rx?.kind === "nudge" ? 0.5 * bump(rx.t / 0.45) : 0;
    this.compass.rotation.y += p.twirl * dt * 4.5;
    if (p.twirl < 0.05) this.compass.rotation.y = smooth(this.compass.rotation.y % (Math.PI * 2), 0, 3, dt);
    this.compass.rotation.x = tap;
    this.compass.position.y = 0.42 + (still ? 0 : Math.sin(t * 1.7 + 0.6) * 0.012);

    this.renderer.render(this.scene, this.camera);
  }
}
