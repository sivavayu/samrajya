import * as THREE from 'three';

/**
 * High-Fidelity Sculpted Anatomical 3D Unit Mesh Library (ZERO Minecraft Boxes!):
 * Procedurally sculpts smooth organic humanoids, flared Indian Jama tunics, wrapped Pagri turbans,
 * pointed Khula-Khud steel helmets, domed embossed Dhal shields, curved Talwar sabers,
 * double-recurve composite bows, 6 bespoke villager gathering/building tools,
 * muscular Marwari Warhorses with curved S-necks & pricked inward ears,
 * twin-domed Asian War Elephants with curved tusks, scalloped ears & pillared Howdah pavilions,
 * lofted curved wooden Dhow/Galley hulls with billowing lateen sails, and organic sheep & deer!
 */
export class UnitMeshLibrary {
  // === HUMANOID ANATOMY ===
  readonly torsoArmored: THREE.BufferGeometry;
  readonly torsoKisan: THREE.BufferGeometry;
  readonly jamaSkirt: THREE.BufferGeometry;
  readonly chestPlate: THREE.BufferGeometry;
  readonly waistSash: THREE.BufferGeometry;
  readonly thigh: THREE.BufferGeometry;
  readonly shinBoot: THREE.BufferGeometry;
  readonly upperArm: THREE.BufferGeometry;
  readonly forearmHand: THREE.BufferGeometry;
  readonly pauldron: THREE.BufferGeometry;
  readonly headSculpt: THREE.BufferGeometry;
  readonly pagriTurban: THREE.BufferGeometry;
  readonly khulaKhudHelm: THREE.BufferGeometry;
  readonly kalgiPlume: THREE.BufferGeometry;
  readonly capeFlow: THREE.BufferGeometry;

  // === HISTORICAL INDIAN WEAPONS & SHIELDS ===
  readonly talwarBlade: THREE.BufferGeometry;
  readonly talwarHilt: THREE.BufferGeometry;
  readonly bhalaShaft: THREE.BufferGeometry;
  readonly bhalaHead: THREE.BufferGeometry;
  readonly recurveBow: THREE.BufferGeometry;
  readonly bowString: THREE.BufferGeometry;
  readonly musketStock: THREE.BufferGeometry;
  readonly musketBarrel: THREE.BufferGeometry;
  readonly dhalShield: THREE.BufferGeometry;
  readonly chakramRing: THREE.BufferGeometry;
  readonly lanceShaft: THREE.BufferGeometry;
  readonly lanceTip: THREE.BufferGeometry;

  // === 6 BESPOKE VILLAGER TOOLS & CARRIED PROPS ===
  readonly toolHandleLong: THREE.BufferGeometry;
  readonly toolHandleShort: THREE.BufferGeometry;
  readonly axeBlade: THREE.BufferGeometry;
  readonly pickaxeHead: THREE.BufferGeometry;
  readonly hoeBlade: THREE.BufferGeometry;
  readonly malletHead: THREE.BufferGeometry;
  readonly knifeBlade: THREE.BufferGeometry;
  readonly caneBasket: THREE.BufferGeometry;
  readonly carryLogBundle: THREE.BufferGeometry;
  readonly carrySack: THREE.BufferGeometry;

  // === WARHORSE & ZAMBURAK CAMEL ===
  readonly horseTorso: THREE.BufferGeometry;
  readonly horseNeck: THREE.BufferGeometry;
  readonly horseHead: THREE.BufferGeometry;
  readonly horseEar: THREE.BufferGeometry;
  readonly horseMane: THREE.BufferGeometry;
  readonly horseTail: THREE.BufferGeometry;
  readonly horseSaddleCloth: THREE.BufferGeometry;
  readonly horseUpperLeg: THREE.BufferGeometry;
  readonly horseLowerLeg: THREE.BufferGeometry;
  readonly horseChamfron: THREE.BufferGeometry;
  readonly camelHump: THREE.BufferGeometry;

  // === WAR ELEPHANT ===
  readonly elephantTorso: THREE.BufferGeometry;
  readonly elephantHead: THREE.BufferGeometry;
  readonly elephantEar: THREE.BufferGeometry;
  readonly elephantTrunkUpper: THREE.BufferGeometry;
  readonly elephantTrunkLower: THREE.BufferGeometry;
  readonly elephantTusk: THREE.BufferGeometry;
  readonly elephantLegUpper: THREE.BufferGeometry;
  readonly elephantLegLower: THREE.BufferGeometry;
  readonly elephantCaparison: THREE.BufferGeometry;
  readonly howdahDome: THREE.BufferGeometry;

  // === LOFTED CURVED INDIAN TEAK SHIPS ===
  readonly shipHull: THREE.BufferGeometry;
  readonly shipDeck: THREE.BufferGeometry;
  readonly shipLateenSail: THREE.BufferGeometry;
  readonly shipOar: THREE.BufferGeometry;

  // === SHEEP & DEER ===
  readonly sheepBody: THREE.BufferGeometry;
  readonly sheepHead: THREE.BufferGeometry;
  readonly sheepBlanket: THREE.BufferGeometry;
  readonly deerBody: THREE.BufferGeometry;
  readonly deerNeck: THREE.BufferGeometry;
  readonly deerAntler: THREE.BufferGeometry;

  // === SIEGE WHEELS & CANNON ===
  readonly cannonBarrel: THREE.BufferGeometry;
  readonly spokedWheel: THREE.BufferGeometry;

  private allGeoms: THREE.BufferGeometry[] = [];

  constructor() {
    // 1. Heroic 1:6.2 AoE IV Sculpted Humanoid Torsos & Clothing (broad athletic shoulders, lean waist!)
    this.torsoArmored = this.reg(this.makeLathe([
      [0.01, 0.0],
      [0.140, 0.01],
      [0.118, 0.12], // athletic cinched waist
      [0.152, 0.24], // muscular ribcage
      [0.184, 0.35], // broad warrior shoulders
      [0.112, 0.40], // collarbone
      [0.048, 0.43], // slender neck base
    ], 16, 1.12, 1.0, 0.72));

    this.torsoKisan = this.reg(this.makeLathe([
      [0.01, 0.0],
      [0.130, 0.01],
      [0.110, 0.13],
      [0.136, 0.25],
      [0.160, 0.35], // lean broad shoulders
      [0.098, 0.39],
      [0.046, 0.42],
    ], 16, 1.08, 1.0, 0.72));

    // Flared traditional Indian Jama coat skirt flowing cleanly over hips!
    this.jamaSkirt = this.reg(this.makeLathe([
      [0.168, -0.19],
      [0.156, -0.10],
      [0.138, -0.02],
      [0.120, 0.05],
    ], 16, 1.06, 1.0, 0.80));

    // Contoured Mughal/Rajput Chahar-Aina (Four-Mirror) steel breastplate!
    this.chestPlate = this.reg(this.makeLathe([
      [0.122, 0.11],
      [0.156, 0.22],
      [0.188, 0.33],
      [0.132, 0.39],
    ], 16, 1.14, 1.0, 0.76));

    this.waistSash = this.reg(this.makeLathe([
      [0.125, 0.07],
      [0.142, 0.105],
      [0.125, 0.14],
    ], 16, 1.10, 1.0, 0.78));

    // Longer Heroic 2-Segment Articulating Humanoid Limbs (total leg = 0.47 for heroic 1:6.2 anatomy!)
    this.thigh = this.reg(this.makeLathe([
      [0.040, -0.23], // knee joint
      [0.056, -0.12], // mid-thigh muscle
      [0.066, -0.02], // hip swell
      [0.040, 0.02],  // rounded hip socket
    ], 11));

    this.shinBoot = this.reg(this.makeLathe([
      [0.032, -0.24], // ankle/boot base
      [0.046, -0.21], // leather mojari cuff
      [0.035, -0.14], // slender ankle taper
      [0.048, -0.06], // sculpted calf muscle
      [0.038, 0.015], // rounded knee cap
    ], 11));

    this.upperArm = this.reg(this.makeLathe([
      [0.034, -0.19], // elbow
      [0.045, -0.10], // bicep
      [0.054, -0.01], // deltoid shoulder
      [0.030, 0.025], // socket
    ], 11));

    this.forearmHand = this.reg(this.makeLathe([
      [0.025, -0.20], // fist/hand
      [0.032, -0.17], // palm
      [0.024, -0.13], // slender wrist
      [0.038, -0.05], // muscular forearm
      [0.032, 0.015], // elbow joint
    ], 11));

    // Curved laminated steel shoulder Pauldron cup
    const paul = new THREE.SphereGeometry(0.088, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.62);
    paul.scale(1.1, 0.9, 1.0);
    this.pauldron = this.reg(paul);

    // Sleeker Sculpted Anatomical Human Head (heroic 1:6.2 ratio — ZERO oversized pawn balls!)
    this.headSculpt = this.reg(this.makeLathe([
      [0.01, -0.088],
      [0.046, -0.072], // sculpted chin/jawline
      [0.072, -0.024], // cheeks
      [0.080, 0.022],  // temples
      [0.074, 0.068],  // cranium
      [0.042, 0.092],
      [0.005, 0.098],
    ], 14, 0.92, 1.0, 1.06));

    // Tight, Tailored Layered Indian Silk Pagri Turban (fits head naturally without ballooning!)
    this.pagriTurban = this.reg(this.makeLathe([
      [0.074, 0.022],
      [0.104, 0.050], // lower silk wrap
      [0.112, 0.084], // crown fold
      [0.096, 0.116], // top twist
      [0.056, 0.138],
      [0.01, 0.146],
    ], 16, 1.02, 1.0, 1.08));

    // Iconic Pointed Medieval Indian / Mughal Khula-Khud Steel Helmet with Flared Aventail Guard!
    this.khulaKhudHelm = this.reg(this.makeLathe([
      [0.098, -0.015], // flared chainmail camail edge
      [0.088, 0.02],   // helmet rim
      [0.098, 0.060],  // steel bowl
      [0.084, 0.11],   // tapered dome
      [0.036, 0.15],
      [0.013, 0.17],   // finial collar
      [0.004, 0.228],  // sharp decorative spire!
    ], 16));

    // Curved feather Kalgi jewel plume on elite turbans/helmets!
    this.kalgiPlume = this.reg(this.makeCurvedTube([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0.08, 0.02),
      new THREE.Vector3(0, 0.15, -0.03),
      new THREE.Vector3(0, 0.17, -0.09),
    ], 0.024, 0.006, 10, 6));

    // Flowing royal warrior cape behind shoulders
    const capeG = new THREE.PlaneGeometry(0.32, 0.56, 3, 4);
    const cp = capeG.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cp.count; i++) {
      const x = cp.getX(i);
      const y = cp.getY(i);
      const t = (0.28 - y) / 0.56; // 0 at top -> 1 at bottom hem
      cp.setX(i, x * (0.78 + t * 0.48));
      cp.setZ(i, -0.06 - t * 0.14 - Math.cos(x * 12) * 0.022 * t);
    }
    capeG.computeVertexNormals();
    this.capeFlow = this.reg(capeG);

    // 2. Curved Authentic Historical Indian Weapons & Convex Dhal Shield!
    // Gracefully curved Talwar saber blade!
    this.talwarBlade = this.reg(this.makeCurvedBlade([
      new THREE.Vector3(0, 0.0, 0.02),
      new THREE.Vector3(0, 0.14, 0.04),
      new THREE.Vector3(0, 0.30, 0.08),
      new THREE.Vector3(0, 0.44, 0.15),
      new THREE.Vector3(0, 0.55, 0.24),
    ], 0.028, 0.008));

    this.talwarHilt = this.reg(this.makeLathe([
      [0.036, -0.09], // classic Indian disc pommel
      [0.016, -0.08],
      [0.018, -0.01], // grip
      [0.056, 0.0],   // crossguard
      [0.02, 0.015],
    ], 10));

    this.bhalaShaft = this.reg(new THREE.CylinderGeometry(0.016, 0.021, 1.38, 7));
    this.bhalaHead = this.reg(this.makeLathe([
      [0.014, 0.0],
      [0.044, 0.06],
      [0.036, 0.14],
      [0.004, 0.26],
    ], 6, 1.0, 1.0, 0.42));

    // Double-recurve Asiatic/Indian composite bow!
    this.recurveBow = this.reg(this.makeCurvedTube([
      new THREE.Vector3(0, -0.34, 0.04),
      new THREE.Vector3(0, -0.22, 0.13),
      new THREE.Vector3(0, -0.08, 0.11),
      new THREE.Vector3(0, 0.0, 0.08),
      new THREE.Vector3(0, 0.08, 0.11),
      new THREE.Vector3(0, 0.22, 0.13),
      new THREE.Vector3(0, 0.34, 0.04),
    ], 0.018, 0.012, 16, 6));
    const bStr = new THREE.CylinderGeometry(0.004, 0.004, 0.66, 4);
    bStr.translate(0, 0, 0.038);
    this.bowString = this.reg(bStr);

    // Mughal Toradar Matchlock Musket (curved stock + long slender barrel!)
    this.musketStock = this.reg(this.makeCurvedTube([
      new THREE.Vector3(0, -0.06, -0.24),
      new THREE.Vector3(0, -0.02, -0.08),
      new THREE.Vector3(0, 0.0, 0.10),
      new THREE.Vector3(0, 0.0, 0.34),
    ], 0.028, 0.018, 10, 6));
    const mBar = new THREE.CylinderGeometry(0.013, 0.018, 0.72, 8);
    mBar.rotateX(Math.PI * 0.5);
    mBar.translate(0, 0.022, 0.28);
    this.musketBarrel = this.reg(mBar);

    // Authentically convex domed Indian Dhal Shield (oriented facing +Z!)
    const dhal = this.makeLathe([
      [0.195, 0.0],
      [0.188, 0.025],
      [0.145, 0.062],
      [0.075, 0.084],
      [0.005, 0.090],
    ], 16);
    dhal.rotateX(Math.PI * 0.5);
    this.dhalShield = this.reg(dhal);

    this.chakramRing = this.reg(new THREE.TorusGeometry(0.13, 0.018, 6, 16));
    this.lanceShaft = this.reg(new THREE.CylinderGeometry(0.018, 0.026, 1.65, 7));
    this.lanceTip = this.reg(this.makeLathe([
      [0.016, 0],
      [0.044, 0.05],
      [0.004, 0.24],
    ], 6));

    // 3. 6 Bespoke Villager Tools & Carried Bundles!
    this.toolHandleLong = this.reg(new THREE.CylinderGeometry(0.015, 0.019, 0.62, 7));
    this.toolHandleShort = this.reg(new THREE.CylinderGeometry(0.014, 0.017, 0.34, 7));

    // Flared wedge Woodcutter's Axe head!
    const axeShape = new THREE.Shape();
    axeShape.moveTo(-0.02, -0.035);
    axeShape.lineTo(0.02, -0.035);
    axeShape.quadraticCurveTo(0.08, -0.06, 0.14, -0.085);
    axeShape.quadraticCurveTo(0.16, 0.0, 0.14, 0.085);
    axeShape.quadraticCurveTo(0.08, 0.06, 0.02, 0.035);
    axeShape.lineTo(-0.02, 0.035);
    axeShape.closePath();
    const axeG = new THREE.ExtrudeGeometry(axeShape, { depth: 0.024, bevelEnabled: false, curveSegments: 5 });
    axeG.translate(0, 0, -0.012);
    this.axeBlade = this.reg(axeG);

    // Curved double-pointed Mining Pickaxe head!
    this.pickaxeHead = this.reg(this.makeCurvedTube([
      new THREE.Vector3(0, -0.05, -0.18),
      new THREE.Vector3(0, 0.0, -0.09),
      new THREE.Vector3(0, 0.015, 0.0),
      new THREE.Vector3(0, 0.0, 0.09),
      new THREE.Vector3(0, -0.055, 0.20),
    ], 0.010, 0.026, 12, 6, true));

    // Curved Farming Hoe blade!
    this.hoeBlade = this.reg(this.makeCurvedBlade([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, -0.05, 0.06),
      new THREE.Vector3(0, -0.13, 0.09),
    ], 0.048, 0.01));

    // Turned wooden Carpenter's Mallet head!
    const mal = this.makeLathe([
      [0.01, -0.085],
      [0.052, -0.08],
      [0.058, 0.0],
      [0.052, 0.08],
      [0.01, 0.085],
    ], 10);
    mal.rotateX(Math.PI * 0.5);
    this.malletHead = this.reg(mal);

    this.knifeBlade = this.reg(this.makeCurvedBlade([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0.09, 0.01),
      new THREE.Vector3(0, 0.18, 0.045),
    ], 0.022, 0.006));

    // Woven Indian Cane Harvesting / Ore Basket (open cupped bowl!)
    this.caneBasket = this.reg(this.makeLathe([
      [0.01, 0.0],
      [0.10, 0.005],
      [0.15, 0.08],
      [0.165, 0.145],
      [0.15, 0.155],
      [0.135, 0.13],
      [0.09, 0.02],
      [0.01, 0.015],
    ], 14));

    // Tied 3-log bundle for woodcutter shoulder carry
    this.carryLogBundle = this.reg(new THREE.CylinderGeometry(0.055, 0.062, 0.56, 8));
    this.carrySack = this.reg(this.makeLathe([
      [0.01, 0.0],
      [0.12, 0.02],
      [0.145, 0.11],
      [0.115, 0.21],
      [0.05, 0.26],
      [0.085, 0.30],
      [0.01, 0.31],
    ], 12));

    // 4. Sculpted Muscular Marwari Warhorse & Zamburak Camel!
    this.horseTorso = this.reg(this.buildLoftedBody([
      // [z, centerY, rx, ry] — from sculpted croup/rump (-0.42) through dipped saddle back to deep muscular chest (+0.42)!
      [-0.44, 0.03, 0.05, 0.06],
      [-0.36, 0.04, 0.19, 0.20], // rounded hindquarters
      [-0.20, 0.03, 0.22, 0.22], // muscular flank
      [-0.02, 0.00, 0.195, 0.205], // saddle hollow waist
      [ 0.18, 0.03, 0.225, 0.245], // deep ribcage & withers
      [ 0.36, 0.03, 0.20, 0.225],  // broad warhorse chest
      [ 0.45, 0.01, 0.07, 0.09],   // front brisket
    ], 16));

    // Graceful Arched S-Curved Equine Neck!
    this.horseNeck = this.reg(this.makeCurvedTube([
      new THREE.Vector3(0, -0.02, -0.02),
      new THREE.Vector3(0, 0.14, 0.08),
      new THREE.Vector3(0, 0.30, 0.15),
      new THREE.Vector3(0, 0.40, 0.19),
    ], 0.125, 0.072, 12, 10));

    // Sculpted Anatomical Tapered Horse Head (cheek -> bridge -> soft muzzle!)
    this.horseHead = this.reg(this.buildLoftedBody([
      [-0.10, 0.02, 0.055, 0.07],  // poll
      [-0.02, 0.01, 0.084, 0.096], // sculpted jaw/cheeks
      [ 0.08, -0.01, 0.064, 0.074],// nasal bridge
      [ 0.20, -0.035, 0.048, 0.052],// nostrils/muzzle
      [ 0.25, -0.04, 0.024, 0.028], // nose tip
    ], 12));

    // Famous Marwari inward-curving lyre-shaped horse ear!
    this.horseEar = this.reg(this.makeCurvedTube([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.012, 0.05, 0),
      new THREE.Vector3(-0.008, 0.095, 0.005),
    ], 0.018, 0.005, 6, 5));

    // Flowing horse mane crest along arched neck
    this.horseMane = this.reg(this.makeCurvedBlade([
      new THREE.Vector3(0, 0.05, -0.06),
      new THREE.Vector3(0, 0.20, 0.02),
      new THREE.Vector3(0, 0.35, 0.10),
      new THREE.Vector3(0, 0.43, 0.15),
    ], 0.045, 0.016));

    // Sweeping arched flowing Horse Tail!
    this.horseTail = this.reg(this.makeCurvedTube([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, -0.05, -0.10),
      new THREE.Vector3(0, -0.22, -0.17),
      new THREE.Vector3(0, -0.42, -0.16),
    ], 0.036, 0.014, 10, 7));

    // Contoured draped Indian Jhul saddle cloth wrapping cleanly around horse barrel!
    const clothG = new THREE.CylinderGeometry(0.24, 0.24, 0.40, 14, 1, true, -Math.PI * 0.65, Math.PI * 1.3);
    clothG.rotateX(Math.PI * 0.5);
    clothG.rotateZ(Math.PI);
    this.horseSaddleCloth = this.reg(clothG);

    // 2-Segment Articulated Horse Legs (upper muscular shoulder/gaskin -> lower cannon & hoof!)
    this.horseUpperLeg = this.reg(this.makeLathe([
      [0.036, -0.25], // knee / hock joint
      [0.048, -0.14],
      [0.068, -0.02], // muscular upper leg
      [0.045, 0.03],
    ], 9));
    this.horseLowerLeg = this.reg(this.makeLathe([
      [0.038, -0.27], // flared dark hoof
      [0.034, -0.22], // fetlock
      [0.025, -0.14], // slender cannon bone
      [0.036, -0.01], // knee cap
      [0.028, 0.02],
    ], 9));

    // Armored steel/gold Chamfron horse forehead guard!
    this.horseChamfron = this.reg(this.makeCurvedBlade([
      new THREE.Vector3(0, 0.065, 0.02),
      new THREE.Vector3(0, 0.045, 0.12),
      new THREE.Vector3(0, 0.012, 0.21),
    ], 0.052, 0.012));

    this.camelHump = this.reg(this.makeLathe([
      [0.01, 0.0],
      [0.18, 0.02],
      [0.15, 0.13],
      [0.08, 0.22],
      [0.01, 0.25],
    ], 12, 0.9, 1.0, 1.25));

    // 5. Monumental Sculpted Asian War Elephant!
    this.elephantTorso = this.reg(this.buildLoftedBody([
      [-0.64, 0.02, 0.14, 0.16],  // rear rump curve
      [-0.50, 0.04, 0.36, 0.40],  // hindquarters
      [-0.24, 0.07, 0.44, 0.48],  // mid-belly
      [ 0.04, 0.10, 0.46, 0.50],  // arched Asian elephant spine!
      [ 0.32, 0.08, 0.44, 0.47],  // broad shoulders
      [ 0.54, 0.04, 0.32, 0.36],  // neck transition
      [ 0.64, 0.02, 0.16, 0.18],
    ], 18));

    // Twin-domed Asian Elephant Skull & Forehead!
    this.elephantHead = this.reg(this.buildLoftedBody([
      [-0.24, 0.04, 0.22, 0.24],
      [-0.08, 0.10, 0.31, 0.34], // tall domed forehead (kumbha)
      [ 0.10, 0.06, 0.28, 0.31], // temples & brow
      [ 0.24, -0.02, 0.20, 0.23],// tusk sockets
      [ 0.31, -0.06, 0.11, 0.12],
    ], 14));

    // Organic Scalloped Curved Asian Elephant Ear (ZERO boxes!)
    const earShape = new THREE.Shape();
    earShape.moveTo(0, 0.14);
    earShape.quadraticCurveTo(0.24, 0.22, 0.30, 0.02);
    earShape.quadraticCurveTo(0.28, -0.18, 0.12, -0.24);
    earShape.quadraticCurveTo(0.02, -0.22, 0, -0.10);
    earShape.closePath();
    const earG = new THREE.ExtrudeGeometry(earShape, { depth: 0.036, bevelEnabled: false, curveSegments: 6 });
    earG.rotateY(-Math.PI * 0.42);
    this.elephantEar = this.reg(earG);

    // 2-Segment Articulated Muscular Curved Elephant Trunk!
    this.elephantTrunkUpper = this.reg(this.makeCurvedTube([
      new THREE.Vector3(0, 0.02, -0.02),
      new THREE.Vector3(0, -0.12, 0.06),
      new THREE.Vector3(0, -0.28, 0.09),
      new THREE.Vector3(0, -0.40, 0.08),
    ], 0.095, 0.062, 10, 10));

    this.elephantTrunkLower = this.reg(this.makeCurvedTube([
      new THREE.Vector3(0, 0.01, 0),
      new THREE.Vector3(0, -0.14, 0.02),
      new THREE.Vector3(0, -0.26, 0.08),
      new THREE.Vector3(0, -0.29, 0.16), // graceful curled tip!
    ], 0.062, 0.034, 10, 9));

    // Sweeping Upturned Curved Ivory Tusk!
    this.elephantTusk = this.reg(this.makeCurvedTube([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.03, -0.05, 0.18),
      new THREE.Vector3(0.05, -0.02, 0.38),
      new THREE.Vector3(0.04, 0.10, 0.56),
      new THREE.Vector3(0.02, 0.24, 0.66),
    ], 0.052, 0.008, 12, 8));

    // 2-Segment Articulated Elephant Pillar Legs!
    this.elephantLegUpper = this.reg(this.makeLathe([
      [0.125, -0.30], // knee
      [0.155, -0.14],
      [0.175, -0.01], // upper thigh/shoulder
      [0.13, 0.05],
    ], 11));
    this.elephantLegLower = this.reg(this.makeLathe([
      [0.155, -0.32], // wide padded elephant foot
      [0.148, -0.27],
      [0.118, -0.14],
      [0.128, -0.01],
      [0.10, 0.03],
    ], 11));

    // Draped Curved Royal Elephant Caparison Blanket!
    const capG = new THREE.CylinderGeometry(0.49, 0.50, 0.78, 16, 1, true, -Math.PI * 0.62, Math.PI * 1.24);
    capG.rotateX(Math.PI * 0.5);
    capG.rotateZ(Math.PI);
    this.elephantCaparison = this.reg(capG);

    // Ornate Lotus-Curved Mughal/Rajput Chhatri Howdah Canopy Dome!
    this.howdahDome = this.reg(this.makeLathe([
      [0.44, 0.0],
      [0.40, 0.06],
      [0.32, 0.14],
      [0.18, 0.22],
      [0.05, 0.28],
      [0.015, 0.34],
      [0.045, 0.37], // Kalasha golden orb finial!
      [0.005, 0.44],
    ], 12));

    // 6. True Lofted Curved Wooden Indian Dhow / War Galley Hull (ZERO boxes!)
    this.shipHull = this.reg(this.buildLoftedShipHull());
    this.shipDeck = this.reg(this.buildShipDeck());

    // Billowing Sculpted Triangular Lateen Sail!
    const sailG = new THREE.PlaneGeometry(0.84, 1.08, 6, 6);
    const sPos = sailG.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sPos.count; i++) {
      const sx = sPos.getX(i) / 0.42;
      const sy = (sPos.getY(i) + 0.54) / 1.08;
      sPos.setX(i, sPos.getX(i) * (1.12 - sy * 0.84));
      const belly = Math.sin(sy * Math.PI) * (1 - sx * sx * 0.75) * 0.26;
      sPos.setZ(i, belly);
    }
    sailG.computeVertexNormals();
    this.shipLateenSail = this.reg(sailG);

    this.shipOar = this.reg(this.makeLathe([
      [0.012, 0],
      [0.016, 0.42],
      [0.042, 0.56],
      [0.044, 0.68],
      [0.008, 0.70],
    ], 6, 1.0, 1.0, 0.32));

    // 7. Organic Woolly Sheep & Graceful Chital Deer!
    this.sheepBody = this.reg(this.buildLoftedBody([
      [-0.28, 0.0, 0.08, 0.09],
      [-0.20, 0.02, 0.19, 0.19],
      [-0.04, 0.04, 0.22, 0.21],
      [ 0.12, 0.03, 0.20, 0.20],
      [ 0.24, 0.01, 0.13, 0.14],
      [ 0.29, 0.0, 0.05, 0.06],
    ], 14));
    this.sheepHead = this.reg(this.buildLoftedBody([
      [-0.06, 0.02, 0.06, 0.065],
      [ 0.02, 0.01, 0.075, 0.075],
      [ 0.10, -0.015, 0.052, 0.055],
      [ 0.15, -0.025, 0.030, 0.032],
    ], 10));
    const shBlk = new THREE.CylinderGeometry(0.228, 0.228, 0.26, 12, 1, true, -Math.PI * 0.58, Math.PI * 1.16);
    shBlk.rotateX(Math.PI * 0.5);
    shBlk.rotateZ(Math.PI);
    this.sheepBlanket = this.reg(shBlk);

    this.deerBody = this.reg(this.buildLoftedBody([
      [-0.30, 0.02, 0.05, 0.06],
      [-0.20, 0.02, 0.13, 0.15],
      [ 0.0,  0.00, 0.12, 0.14],
      [ 0.18, 0.02, 0.135, 0.155],
      [ 0.29, 0.01, 0.06, 0.07],
    ], 12));
    this.deerNeck = this.reg(this.makeCurvedTube([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0.14, 0.04),
      new THREE.Vector3(0, 0.28, 0.06),
    ], 0.068, 0.044, 8, 8));
    this.deerAntler = this.reg(this.makeCurvedTube([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.05, 0.09, -0.02),
      new THREE.Vector3(0.11, 0.19, 0.03),
      new THREE.Vector3(0.09, 0.26, 0.08),
    ], 0.013, 0.004, 8, 5));

    // 8. Ornate Mughal Bronze Topkhana Cannon Barrel (reinforced casting rings & flared muzzle!)
    const can = this.makeLathe([
      [0.01, -0.44],
      [0.048, -0.43], // cascabel knob
      [0.032, -0.39],
      [0.128, -0.36], // heavy breech ring
      [0.115, -0.20],
      [0.108, -0.02],
      [0.118, 0.0],   // reinforcing band
      [0.096, 0.02],
      [0.082, 0.34],
      [0.098, 0.40],  // flared Mughal tulip muzzle!
      [0.084, 0.44],
      [0.052, 0.44],  // hollow bore lip
      [0.050, 0.28],
    ], 14);
    can.rotateX(Math.PI * 0.5);
    this.cannonBarrel = this.reg(can);

    const wh = new THREE.TorusGeometry(0.26, 0.042, 6, 12);
    wh.rotateY(Math.PI * 0.5);
    this.spokedWheel = this.reg(wh);
  }

  private reg(g: THREE.BufferGeometry): THREE.BufferGeometry {
    this.allGeoms.push(g);
    return g;
  }

  private makeLathe(
    pts: Array<[number, number]>,
    segs: number,
    sx = 1,
    sy = 1,
    sz = 1,
  ): THREE.BufferGeometry {
    const v2 = pts.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y));
    // Compact smooth-shaded anatomical LOD (visually identical smooth curves at RTS scale, 2x fewer skinned tris!)
    const optSegs = Math.max(6, Math.round(segs * 0.52));
    const g = new THREE.LatheGeometry(v2, optSegs);
    if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
    g.computeVertexNormals();
    return g;
  }

  /** Smooth tapered tube along a 3D CatmullRomCurve3 (for organic necks, trunks, tusks, bows, picks!) */
  private makeCurvedTube(
    points: THREE.Vector3[],
    rStart: number,
    rEnd: number,
    tubularSegs: number,
    radialSegs: number,
    symmetricTaper = false,
  ): THREE.BufferGeometry {
    const tSegs = Math.max(4, Math.round(tubularSegs * 0.55));
    const rSegs = Math.max(5, Math.round(radialSegs * 0.55));
    const curve = new THREE.CatmullRomCurve3(points);
    const frames = curve.computeFrenetFrames(tSegs, false);
    const positions: number[] = [];
    const indices: number[] = [];
    const uvs: number[] = [];

    for (let i = 0; i <= tSegs; i++) {
      const t = i / tSegs;
      const p = curve.getPointAt(t);
      const N = frames.normals[i];
      const B = frames.binormals[i];
      const r = symmetricTaper
        ? rStart + (rEnd - rStart) * Math.sin(t * Math.PI)
        : rStart + (rEnd - rStart) * t;
      for (let j = 0; j <= rSegs; j++) {
        const u = j / rSegs;
        const ang = u * Math.PI * 2;
        const cs = Math.cos(ang);
        const sn = Math.sin(ang);
        positions.push(
          p.x + r * (cs * N.x + sn * B.x),
          p.y + r * (cs * N.y + sn * B.y),
          p.z + r * (cs * N.z + sn * B.z),
        );
        uvs.push(u, t);
      }
    }
    const stride = rSegs + 1;
    for (let i = 0; i < tSegs; i++) {
      for (let j = 0; j < rSegs; j++) {
        const a = i * stride + j;
        const b = (i + 1) * stride + j;
        const c = (i + 1) * stride + j + 1;
        const d = i * stride + j + 1;
        indices.push(a, b, d, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }

  /** Sculpted flattened curved ribbon-blade along a 3D spine (curved Talwar saber, hoe, chamfron, mane!) */
  private makeCurvedBlade(points: THREE.Vector3[], width: number, thickness: number): THREE.BufferGeometry {
    const curve = new THREE.CatmullRomCurve3(points);
    const segs = 7;
    const positions: number[] = [];
    const indices: number[] = [];
    const uvs: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const p = curve.getPointAt(t);
      const tang = curve.getTangentAt(t);
      // Local blade width lies in YZ normal to tangent, thickness along X
      const sideZ = new THREE.Vector3(0, -tang.z, tang.y).normalize();
      const taper = t > 0.72 ? Math.max(0.08, 1 - (t - 0.72) / 0.28) : 0.85 + Math.sin(t * Math.PI) * 0.2;
      const w = width * taper;
      const th = thickness * taper;
      const ring = [
        new THREE.Vector3(p.x, p.y + sideZ.y * w, p.z + sideZ.z * w),          // front sharp edge
        new THREE.Vector3(p.x + th, p.y, p.z),                                  // right spine ridge
        new THREE.Vector3(p.x, p.y - sideZ.y * w * 0.65, p.z - sideZ.z * w * 0.65), // back spine
        new THREE.Vector3(p.x - th, p.y, p.z),                                  // left spine ridge
      ];
      for (let j = 0; j < 4; j++) {
        positions.push(ring[j].x, ring[j].y, ring[j].z);
        uvs.push(j / 4, t);
      }
    }
    for (let i = 0; i < segs; i++) {
      for (let j = 0; j < 4; j++) {
        const jn = (j + 1) % 4;
        const a = i * 4 + j;
        const b = (i + 1) * 4 + j;
        const c = (i + 1) * 4 + jn;
        const d = i * 4 + jn;
        indices.push(a, b, d, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }

  /** Smooth Multi-Station Lofted Anatomical Animal Body along +Z! */
  private buildLoftedBody(
    stations: Array<[number, number, number, number]>,
    radialSegs: number,
  ): THREE.BufferGeometry {
    const rSegs = Math.max(7, Math.round(radialSegs * 0.52));
    const positions: number[] = [];
    const indices: number[] = [];
    const uvs: number[] = [];
    const rows = stations.length;
    const stride = rSegs + 1;

    for (let i = 0; i < rows; i++) {
      const [z, cy, rx, ry] = stations[i];
      const v = i / (rows - 1);
      for (let j = 0; j <= rSegs; j++) {
        const u = j / rSegs;
        const ang = u * Math.PI * 2;
        positions.push(Math.cos(ang) * rx, cy + Math.sin(ang) * ry, z);
        uvs.push(u, v);
      }
    }
    for (let i = 0; i < rows - 1; i++) {
      for (let j = 0; j < rSegs; j++) {
        const a = i * stride + j;
        const b = (i + 1) * stride + j;
        const c = (i + 1) * stride + j + 1;
        const d = i * stride + j + 1;
        indices.push(a, d, b, b, d, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }

  /** Authentic Lofted Curved Planked Indian Dhow / Galley Ship Hull (swept bow stem & raised carved stern!) */
  private buildLoftedShipHull(): THREE.BufferGeometry {
    // [z, keelY, gunwaleY, halfBeam]
    const ribs: Array<[number, number, number, number]> = [
      [-0.68, 0.14, 0.42, 0.04], // raised carved sternpost
      [-0.56, 0.02, 0.38, 0.22], // poop deck quarter
      [-0.32, -0.06, 0.28, 0.29],
      [ 0.00, -0.08, 0.25, 0.32], // broad midships
      [ 0.34, -0.06, 0.27, 0.27],
      [ 0.62, 0.01, 0.34, 0.15], // tapering curved bow
      [ 0.86, 0.18, 0.48, 0.02], // sharp sweeping upturned dhow stem-post!
    ];
    const profSegs = 8; // U-shaped hull rib cross-section from port gunwale -> keel -> starboard gunwale
    const stride = profSegs + 1;
    const positions: number[] = [];
    const indices: number[] = [];
    const uvs: number[] = [];

    for (let i = 0; i < ribs.length; i++) {
      const [z, keelY, gunY, beam] = ribs[i];
      const v = i / (ribs.length - 1);
      for (let j = 0; j <= profSegs; j++) {
        const u = j / profSegs; // 0 = port top, 0.5 = keel bottom, 1 = starboard top
        const ang = (u - 0.5) * Math.PI; // -pi/2 .. +pi/2
        const x = Math.sin(ang) * beam;
        const y = keelY + (1 - Math.cos(ang)) * (gunY - keelY);
        positions.push(x, y, z);
        uvs.push(u, v);
      }
    }
    for (let i = 0; i < ribs.length - 1; i++) {
      for (let j = 0; j < profSegs; j++) {
        const a = i * stride + j;
        const b = (i + 1) * stride + j;
        const c = (i + 1) * stride + j + 1;
        const d = i * stride + j + 1;
        indices.push(a, b, d, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }

  private buildShipDeck(): THREE.BufferGeometry {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.78);
    shape.quadraticCurveTo(0.28, 0.42, 0.29, 0.0);
    shape.quadraticCurveTo(0.27, -0.44, 0.16, -0.60);
    shape.lineTo(-0.16, -0.60);
    shape.quadraticCurveTo(-0.27, -0.44, -0.29, 0.0);
    shape.quadraticCurveTo(-0.28, 0.42, 0, 0.78);
    const g = new THREE.ShapeGeometry(shape, 10);
    g.rotateX(-Math.PI * 0.5);
    g.translate(0, 0.24, 0);
    return g;
  }

  dispose(): void {
    for (const g of this.allGeoms) g.dispose();
  }
}
