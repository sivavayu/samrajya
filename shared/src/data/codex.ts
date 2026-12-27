export interface CodexEntry {
  id: string;
  category: 'empires' | 'doctrine' | 'units' | 'buildings' | 'technology' | 'battles';
  title: string;
  subtitle: string;
  eraOrDate: string;
  summary: string;
  details: string[];
  tags: string[];
}

export const CODEX_ENTRIES: CodexEntry[] = [
  // === EMPIRES ===
  {
    id: 'civ_chola',
    category: 'empires',
    title: 'Chola Empire',
    subtitle: 'Tamilakam, Kaveri Delta & Maritime Southeast Asia',
    eraOrDate: 'c. 848–1279 CE',
    summary:
      'Under Rajaraja I and Rajendra I, the Imperial Cholas transformed the Kaveri basin into an agrarian powerhouse using Eri tank irrigation and sent naval expeditions across the Bay of Bengal.',
    details: [
      'Society & Economy: Autonomous village assemblies (Ur & Sabha) maintained interconnected Eri reservoirs and stone sluices, while Ayyavole-500 and Manigramam merchant guilds financed overland and oceanic trade.',
      'Military: Anchored by the Velaikkarar—oath-bound royal bodyguard regiments inscribed on temple walls—supported by massive war elephant corps and blue-water war fleets.',
      'Architecture: Towering Dravidian granite Vimanas and Gopurams exemplified by Brihadisvara Temple at Thanjavur.',
    ],
    tags: ['chola', 'eri', 'ayyavole', 'velaikkarar', 'kaveri', 'tamil'],
  },
  {
    id: 'civ_rajput',
    category: 'empires',
    title: 'Rajput Kingdoms',
    subtitle: 'Mewar, Chauhan Ajmer & Gurjara-Pratihara Heartland',
    eraOrDate: 'c. 750–1700 CE',
    summary:
      'Martial Rajput clans governed Rajasthan and central-western India from soaring sandstone Durga hill-fortresses such as Chittorgarh, Ranthambore, Kumbhalgarh, and Taragarh.',
    details: [
      'Fortification Mastery: Rajput Durgas utilized terraced hillside ramparts, curved elephant-spike gates, and stepped water baolis to endure months-long sieges.',
      'Cavalry & Chivalry: Marwari warhorses bred for endurance carried heavily armored lancers wielding Khanda broadswords and Katar punch-daggers forged of Wootz steel.',
      'Architecture: Sandstone palaces crowned with domed Chhatri pavilions and carved Jharokha balconies.',
    ],
    tags: ['rajput', 'durga', 'marwari', 'lancer', 'chittorgarh', 'mewar', 'chauhan'],
  },
  {
    id: 'civ_sultanate',
    category: 'empires',
    title: 'Delhi Sultanate',
    subtitle: 'Mamluk, Khalji, Tughlaq & Lodi Dynasties',
    eraOrDate: 'c. 1206–1526 CE',
    summary:
      'Centered on Delhi, the Sultanate fused Central Asian composite-bow heavy cavalry with North Indian agrarian revenue and war elephants, successfully repelling repeated Mongol invasions.',
    details: [
      'Iqta & Bazaar Economics: Military commanders held transferable Iqta tax assignments rather than hereditary fiefs; Alauddin Khalji instituted strictly regulated urban Bazaars (Shahna-i-Mandi) to provision a vast standing army.',
      'Siege & Cavalry: Introduced counterweight Manjaniq trebuchets and heavily armored horse-archers alongside Indian Pilkhana elephant divisions.',
      'Architecture: True arches, bulbous limestone domes, and monumental fortifications like Tughlaqabad and Siri.',
    ],
    tags: ['sultanate', 'delhi', 'iqta', 'alauddin', 'bazaar', 'manjaniq'],
  },
  {
    id: 'civ_vijayanagara',
    category: 'empires',
    title: 'Vijayanagara Empire',
    subtitle: 'City of Victory — Hampi & the Southern Deccan',
    eraOrDate: 'c. 1336–1646 CE',
    summary:
      'Founded on the granite boulders of the Tungabhadra river and peaking under Krishnadevaraya, Vijayanagara commanded immense wealth from Deccan diamond mines, pepper trade, and Arab horse imports.',
    details: [
      'Nayankara System: Regional military governors (Nayakas) maintained agrarian estates and standing levies of infantry, cavalry, and war elephants ready to mobilize from fortified towns.',
      'Combined Arms: Deployed Nayaka Howdah Elephants carrying archers and matchlockmen alongside European-traded firearms and disciplined infantry.',
      'Architecture: Expansive pillared Mandapa halls, stepped stone pushkarini tanks, and the Elephant Stables of Hampi.',
    ],
    tags: ['vijayanagara', 'hampi', 'nayankara', 'krishnadevaraya', 'elephant', 'raichur'],
  },
  {
    id: 'civ_mughal',
    category: 'empires',
    title: 'Mughal Empire',
    subtitle: 'Indo-Gangetic Gunpowder Sovereign Empire',
    eraOrDate: 'c. 1526–1707 CE',
    summary:
      'Established by Babur at Panipat and consolidated by Akbar, the Mughal Empire became one of the world’s largest early-modern economies, synthesizing Persian, Turkic, and Indian statecraft.',
    details: [
      'Mansabdari & Karkhanas: Officials held decimal military-administrative ranks (Mansabs), while imperial Karkhana workshops mass-produced textiles, Wootz armor, matchlocks, and bronze Topkhana cannons.',
      'Battlefield Doctrine: Combined Araba chained wagon-forts, Topkhana artillery, mobile Zamburak camel swivel-guns, and Tulughma cavalry encirclements.',
      'Architecture: Red sandstone fortresses inlaid with white marble domes and Pietra Dura floral stonework.',
    ],
    tags: ['mughal', 'mansabdari', 'karkhana', 'topkhana', 'zamburak', 'tulughma', 'araba', 'babur'],
  },
  {
    id: 'civ_maratha',
    category: 'empires',
    title: 'Maratha Confederacy',
    subtitle: 'Swarajya of the Sahyadri Western Ghats',
    eraOrDate: 'c. 1645–1818 CE',
    summary:
      'Forged by Chhatrapati Shivaji Maharaj amid the craggy ridges of the Western Ghats, the Marathas pioneered asymmetric hill-fort warfare and lightning cavalry campaigns across the subcontinent.',
    details: [
      'Ganimi Kava & Chauth: Refusing pitched battles on enemy terms, mobile Mavala foot-soldiers and Bargir cavalry struck imperial supply lines and levied Chauth (a quarter tribute) to fund Swarajya.',
      'Hill-Fort Network: Over 300 mountain and coastal forts—including Raigad, Pratapgad, Sinhagad, and Sindhudurg—acted as unsinkable bases of supply and refuge.',
      'Architecture: Basalt bastion walls clinging to cliff edges, hidden escape gates, and timber-courtyard Wadas.',
    ],
    tags: ['maratha', 'shivaji', 'ganimi kava', 'chauth', 'mavala', 'bargir', 'sahyadri', 'pratapgad'],
  },
  {
    id: 'civ_kakatiya',
    category: 'empires',
    title: 'Kakatiya Empire',
    subtitle: 'Telugu Dynasty of Orugallu (Warangal) & the Eastern Deccan',
    eraOrDate: 'c. 1083–1323 CE',
    summary:
      'Rising from the granite heartland of Telangana to unite the Telugu-speaking Deccan, the Kakatiyas flourished under Ganapati Deva, Queen Rudrama Devi (admired by Marco Polo), and Prataparudra II.',
    details: [
      'Chain-of-Tanks (Cheruvu): Engineered thousands of interconnected granite-bund reservoirs such as Ramappa, Pakhal, and Laknavaram to turn semi-arid Deccan plateaus into flourishing rice valleys.',
      'Motupalli Maritime Charter & Nayankara: Ganapati Deva’s celebrated Abhaya Shasana pillar inscription guaranteed fair duties and safety to foreign ships at Motupalli port, while Queen Rudrama Devi refined the Nayankara fortress-command system.',
      'Kakatiya Lenkas & Warangal Fort: Protected concentric granite-and-earth bastions framed by four towering Kakatiya Kala Thoranam archways; sworn Lenka warriors vowed loyalty unto death.',
      'Architecture & Wonder: Star-plan black basalt Trikuta shrines like the Thousand Pillar Temple and UNESCO World Heritage Ramappa Temple built with earthquake-proof sandbox foundations and floating bricks.',
    ],
    tags: ['kakatiya', 'telugu', 'warangal', 'orugallu', 'rudrama devi', 'ramappa', 'thoranam', 'lenka', 'cheruvu', 'motupalli'],
  },

  // === DOCTRINE & TECHNOLOGY ===
  {
    id: 'tech_chaturanga',
    category: 'doctrine',
    title: 'Chaturanga — The Four-Fold Army',
    subtitle: 'Padati · Dhanurdhar · Ashvarohi · Gajabala',
    eraOrDate: 'Classical to Early Modern India',
    summary:
      'Indian military treatises from the Arthashastra onward organized royal armies into four interdependent arms (Chaturanga)—the very concept that inspired the game of chess—later expanded with gunpowder artillery.',
    details: [
      'Padati (Infantry): Paik levies, Khandayat swordsmen, and Bhala spearmen who hold terrain and brace against cavalry/elephants.',
      'Ashvarohi (Cavalry): Sawars, Lancers, and Horse Archers providing reconnaissance, flank encirclement, and pursuit.',
      'Gajabala (War Elephants): Living siege engines and morale shock troops devastating infantry and timber gates.',
      'Yantra & Topkhana (Siege & Gunpowder): Evolved from catapults and Manjaniqs into iron-cased Baan rockets, matchlocks, and bronze cannons.',
    ],
    tags: ['chaturanga', 'padati', 'ashvarohi', 'gajabala', 'dhanurdhar', 'doctrine'],
  },
  {
    id: 'tech_wootz',
    category: 'technology',
    title: 'Wootz Crucible Steel (Ukku)',
    subtitle: 'High-Carbon Watered Steel Metallurgy',
    eraOrDate: 'c. 300 BCE–1700 CE',
    summary:
      'Pioneered in Tamilakam, Telangana, and Karnataka, Wootz steel was smelted in sealed clay crucibles with iron, charcoal, and glass-forming fluxes, producing ultra-hard nano-banded blades prized from Delhi to Damascus.',
    details: [
      'Historical Impact: Wootz ingots were exported across the Indian Ocean and overland caravan routes, becoming the raw material of legendary Damascus blades.',
      'In-Game Effect: Researched at the Lohakara (Blacksmith) to grant melee attack bonuses across infantry, cavalry, and war elephants.',
    ],
    tags: ['wootz', 'steel', 'lohakara', 'metallurgy', 'khanda', 'ukku'],
  },
  {
    id: 'tech_eri_baoli',
    category: 'technology',
    title: 'Eri Irrigation Tanks & Baoli Stepwells',
    subtitle: 'Monsoon Water-Harvesting Architecture',
    eraOrDate: 'c. 600–1700 CE',
    summary:
      'Because Indian agriculture relied on seasonal monsoons, dynasties engineered cascading earthen-and-stone Eri reservoirs in the south and sculpted subterranean Baoli stepwells in the north and west.',
    details: [
      'Ecological Ingenuity: Cascading tanks prevented floods during monsoon cloudbursts, recharged groundwater tables, and sustained double or triple rice crops through dry months.',
      'In-Game Effect: Building a Baoli / Eri creates a visible hydraulic aura boosting all Khet Farms within 7.5 tiles (+20% yield; +35% for the Chola Empire).',
    ],
    tags: ['eri', 'baoli', 'stepwell', 'irrigation', 'farm', 'agriculture'],
  },
  {
    id: 'tech_baan',
    category: 'technology',
    title: 'Baan Iron-Cased War Rockets',
    subtitle: 'Pioneering Indian Rocket Artillery',
    eraOrDate: 'c. 1400–1799 CE',
    summary:
      'Unlike paper fireworks elsewhere, Medieval Indian rocketeers hammered wrought-iron propellant tubes bound to bamboo guide shafts, achieving long range, fiery shrapnel bursts, and terrifying shrieks.',
    details: [
      'Battlefield Role: Used by the Bahmanis, Vijayanagara, Mughals, Marathas, and later Mysore to spook cavalry and stampede enemy war elephants before melee contact.',
      'In-Game Effect: Trained at the Topkhana from Era 3; fires explosive area salvos with heavy bonus damage against War Elephants and clustered infantry.',
    ],
    tags: ['baan', 'rocket', 'gunpowder', 'topkhana', 'artillery'],
  },
  {
    id: 'tech_tulughma',
    category: 'doctrine',
    title: 'Tulughma & Araba Tactics',
    subtitle: 'Artillery Anchor + Cavalry Encirclement',
    eraOrDate: '16th Century CE (Panipat, 1526)',
    summary:
      'Babur paired Ottoman-style chained supply carts (Araba) protecting matchlockmen and cannons in the center with rapid wheeling cavalry detachments (Tulughma) sweeping around both enemy flanks.',
    details: [
      'Synergy: Enemy forces trying to charge the central artillery stalled against the chained carts while Tulughma horsemen compressed their rear with arrows and swivel-guns.',
      'In-Game Effect: Cavalry command the Tulughma Flank (Q) speed/damage surge; Mughals unlock Araba Wagon-Fort armor bonuses near siege engines.',
    ],
    tags: ['tulughma', 'araba', 'mughal', 'panipat', 'flank', 'cavalry'],
  },
  {
    id: 'tech_ganimi_kava',
    category: 'doctrine',
    title: 'Ganimi Kava Guerrilla Warfare',
    subtitle: 'Mobility, Terrain Mastery & Chauth Raiding',
    eraOrDate: '17th Century CE (Sahyadri Campaigns)',
    summary:
      'Codified by Shivaji Maharaj in the steep passes of the Western Ghats, Ganimi Kava ("enemy-outwitting craft") defeated huge imperial armies via surprise ambushes, rapid night marches, and supply-line interdiction.',
    details: [
      'Asymmetric Edge: Lightly burdened Mavala infantry and Bargir horsemen vanished into mountain forests before heavy cannons could deploy.',
      'In-Game Effect: Marathas loot Chauth gold from attacking enemy infrastructure, Mavala infantry surge in forests/hills, and Ranged/Guerrilla units trigger Ganimi Kava Ambush (Q).',
    ],
    tags: ['ganimi kava', 'maratha', 'guerrilla', 'ambush', 'chauth', 'mavala'],
  },

  // === BUILDINGS ===
  {
    id: 'bld_rajadhani_durga',
    category: 'buildings',
    title: 'Rajadhani, Durga & Burj Fortifications',
    subtitle: 'Citadels, Hill-Forts & Bastion Watchtowers',
    eraOrDate: '750–1700 CE',
    summary:
      'From the concentric hill walls of Chittorgarh and Daulatabad to the river citadels of Agra and Raigad, Indian forts combined steep terrain, bent-axis elephant-spike gates, and elevated Burj watchtowers.',
    details: [
      'Rajadhani: Your administrative citadel—trains Kisan villagers, stores all resources, advances Eras, and fires defensive arrows.',
      'Qila Castle (Era 3): Massive civilization-specific stone stronghold sheltering 20 troops, unleashing multi-arrow volleys, and training each empire’s Unique Unit and siege engines.',
      'Durga Walls, Gates & Burj Towers: Anchor choke points on the Sahyadri Ghats and Deccan Plateau; especially resilient under Rajput, Kakatiya, and Maratha command.',
    ],
    tags: ['rajadhani', 'durga', 'burj', 'wall', 'gate', 'fort', 'castle', 'qila'],
  },
  {
    id: 'bld_wonders',
    category: 'buildings',
    title: 'Mahavastu Wonders & Regional Sacred Architecture',
    subtitle: 'Seven Iconic Monuments of Medieval India',
    eraOrDate: '1010–1674 CE',
    summary:
      'Every empire builds a historically distinct regional Temple Monastery (Mandir / Madrasa) and can raise a grand Era 4 Mahavastu Wonder to claim Wonder Victory if defended until the countdown concludes.',
    details: [
      'Chola: Brihadeeswarar Grand Temple (Thanjavur, 1010 CE) — soaring granite Dravidian Vimana.',
      'Rajput: Vijaya Stambha (Chittorgarh, 1448 CE) — nine-story sandstone Tower of Victory.',
      'Delhi Sultanate: Qutb Minar (Delhi, 1199 CE) — fluted red sandstone victory minaret.',
      'Vijayanagara: Vittala Stone Chariot & Grand Gopuram (Hampi, 1513 CE) — iconic carved granite chariot.',
      'Mughal: Taj Mahal (Agra, 1648 CE) — Makrana white marble mausoleum and Charbagh garden.',
      'Maratha: Raigad Coronation Nagarkhana (Sahyadris, 1674 CE) — sovereign mountain fort gateway & throne canopy.',
      'Kakatiya: Ramappa Temple & Kakatiya Kala Thoranam (Warangal, 1213 CE) — star-plan black granite & floating-brick UNESCO masterpiece.',
    ],
    tags: ['wonder', 'taj mahal', 'brihadeeswarar', 'ramappa', 'qutb minar', 'vijaya stambha', 'vittala', 'raigad', 'temple', 'mandir'],
  },
  {
    id: 'bld_mandir_bazaar',
    category: 'buildings',
    title: 'Bazaar, Caravanserai & Mandir / Madrasa',
    subtitle: 'Commerce, Guilds, Healing & Relics',
    eraOrDate: '750–1700 CE',
    summary:
      'Fortified highway Caravanserais and urban Bazaars linked Indian textiles, spices, and steel to global trade, while Mandirs, Mahaviharas, and Madrasas served as centers of learning, medicine, and sacred patronage.',
    details: [
      'Bazaar: Exchange Anna, Kashtha, and Shila for Suvarna gold and send Vyapari Trade Carts on profitable trade routes.',
      'Mandir / Madrasa: Trains Vaidya Healers who mend troops and secure scattered Relics (+1.8 Gold/sec each when garrisoned).',
    ],
    tags: ['bazaar', 'caravanserai', 'mandir', 'madrasa', 'relic', 'healer', 'trade'],
  },
  {
    id: 'bld_bandar_navy',
    category: 'buildings',
    title: 'Bandar Docks, Chola Fleets & Maratha Ghurabs',
    subtitle: 'Indian Ocean Thalassocracy, Riverine Logistics & Coastal Warfare',
    eraOrDate: '1000–1729 CE',
    summary:
      'Indian empires mastered maritime commerce and river warfare—from Rajendra Chola’s 1025 CE overseas naval expedition across the Bay of Bengal to Malabar teak-hulled Dhows and Kanhoji Angre’s cannon-armed Maratha Ghurab gunboats along the Konkan coast.',
    details: [
      'Bandar Dock: Built along any river or coastline; launches Machua Fishing Boats for fast Fish Shoal harvesting and Kappal Trade Dhows for lucrative water-route Suvarna gold.',
      'Naval Warships: Nauka War Galleys project arrow volleys, Agni-Nauka Fire Ships incinerate enemy hulls up close, and Era 4 Ghurab Cannon Frigates bombard coastal fortifications from afar.',
    ],
    tags: ['bandar', 'dock', 'fishing', 'chola', 'navy', 'galley', 'fire ship', 'ghurab', 'maratha'],
  },

  // === BATTLES ===
  {
    id: 'battle_tarain',
    category: 'battles',
    title: 'Battles of Tarain (1191–1192)',
    subtitle: 'Chauhan Rajputs vs. Ghurid-Sultanate Cavalry',
    eraOrDate: '1191–1192 CE',
    summary:
      'Fought on the strategic plains guarding the approaches to Delhi, the two clashes at Tarain pitted Rajput heavy shock cavalry and war elephants against highly mobile Central Asian horse-archers.',
    details: [
      'First Tarain (1191): Prithviraj Chauhan shattered the invading flanks and routed the Ghurid army.',
      'Second Tarain (1192): Returning with disciplined mounted archers and a fresh heavy cavalry reserve, the Sultanate army wore down the Rajput center over a full day before launching a decisive dusk charge.',
    ],
    tags: ['tarain', 'prithviraj', 'rajput', 'sultanate', '1192'],
  },
  {
    id: 'battle_raichur',
    category: 'battles',
    title: 'Battle of Raichur Doab (1520)',
    subtitle: 'Vijayanagara Empire vs. Bijapur Sultanate',
    eraOrDate: 'May 1520 CE',
    summary:
      'Contesting the fertile diamond-rich Doab between the Krishna and Tungabhadra rivers, Emperor Krishnadevaraya overcame entrenched cannon batteries along the river bank to storm Raichur Fortress.',
    details: [
      'Combined Arms Victory: After an initial cannonade battered his vanguard, Krishnadevaraya rallied his divisions personally, pushing Bijapur’s cavalry back across the Krishna before taking Raichur.',
    ],
    tags: ['raichur', 'vijayanagara', 'krishnadevaraya', 'deccan', '1520'],
  },
  {
    id: 'battle_panipat',
    category: 'battles',
    title: 'First Battle of Panipat (1526)',
    subtitle: 'Mughal Gunpowder & Tulughma vs. Lodi Elephants',
    eraOrDate: 'April 21, 1526 CE',
    summary:
      'One of the watershed battles of Asian military history: Babur’s smaller army integrated field cannons, matchlockmen behind chained Araba carts, and enveloping cavalry wings to defeat Ibrahim Lodi’s enormous elephant host.',
    details: [
      'Gunpowder Revolution: Thunderous cannon blasts and matchlock smoke panicked the Lodi war elephants, turning their weight against their own crowded ranks.',
    ],
    tags: ['panipat', 'babur', 'mughal', 'lodi', 'elephants', 'cannons', '1526'],
  },
  {
    id: 'battle_pratapgad',
    category: 'battles',
    title: 'Battle of Pratapgad (1659)',
    subtitle: 'Maratha Ganimi Kava in the Sahyadris',
    eraOrDate: 'November 10, 1659 CE',
    summary:
      'Refusing to meet a vastly larger imperial expedition on the open Deccan plain, Shivaji Maharaj lured his rival into the heavily wooded ravines beneath Pratapgad fort and sprang a coordinated hill-forest ambush.',
    details: [
      'Tactical Triumph: Conch-shell and cannon signals from Pratapgad unleashed hidden Mavala infantry and Netaji Palkar’s cavalry, routing the trapped columns and establishing Maratha sovereignty.',
    ],
    tags: ['pratapgad', 'shivaji', 'maratha', 'mavala', 'sahyadri', '1659'],
  },
];
