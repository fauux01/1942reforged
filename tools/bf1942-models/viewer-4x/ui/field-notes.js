// The loading screen's field manual (the owner, 2026-11-16: "can you add
// these tool tips to the random field notes when loading any map?"): the
// owner's list, from the EA manual, period guides and player lore, by topic,
// and the map-specific ones keyed by the level (lower case). "Veteran lore"
// is community-reported engine behaviour, not every one of it checked against
// this rework. A note that names one level is that level's alone
// (`MAP_NOTES`), never shown on another. `progress.js` shows one and a new one every 5 s while a level
// loads (`tipFor`, ui/map-copy.js).

export const FIELD_NOTES = [
  {
    "title": "Flags win wars.",
    "body": "Capturing control points unlocks forward spawn positions and can force the enemy team to lose tickets.",
    "topic": "Flags and tickets"
  },
  {
    "title": "Hold the majority.",
    "body": "Each flag carries a weight set by the map. Once the flags a team holds add up to more than 99, the other team's tickets drain. On most maps that means holding nearly every flag, not just more than half.",
    "topic": "Flags and tickets"
  },
  {
    "title": "A white flag isn't yours.",
    "body": "Neutralizing an enemy flag is only half the job. Stay until it changes to your team's color.",
    "topic": "Flags and tickets"
  },
  {
    "title": "Find the hidden defender.",
    "body": "If a flag refuses to change, an enemy soldier may still be hiding within its capture radius.",
    "topic": "Flags and tickets"
  },
  {
    "title": "Contest the position.",
    "body": "Staying alive inside an enemy-controlled capture zone can prevent reinforcements from spawning there.",
    "topic": "Flags and tickets"
  },
  {
    "title": "Read the red slash.",
    "body": "Flags marked with a red prohibition symbol cannot be captured.",
    "topic": "Flags and tickets"
  },
  {
    "title": "Defend the last flag.",
    "body": "Without a controlled spawn point, your team may have nowhere to return after death.",
    "topic": "Flags and tickets"
  },
  {
    "title": "Attack before time runs out.",
    "body": "On Assault maps, the defenders start out holding enough flags that the attackers lose tickets from the first moment. The drain stops once the defenders' flags weigh 99 or less, which can take more than one capture.",
    "topic": "Flags and tickets"
  },
  {
    "title": "Watch the map.",
    "body": "A control point turning neutral behind you usually means an enemy is already inside the capture zone.",
    "topic": "Flags and tickets"
  },
  {
    "title": "Capture the equipment.",
    "body": "Some control points immediately spawn fresh vehicles when captured for the first time.",
    "topic": "Flags and tickets"
  },
  {
    "title": "Choose your reinforcements.",
    "body": "Select a forward spawn point to return directly to the fighting instead of traveling from the main base.",
    "topic": "Flags and tickets"
  },
  {
    "title": "Reinforcements arrive in waves.",
    "body": "Soldiers respawn at reinforcement intervals, not necessarily the instant they die.",
    "topic": "Flags and tickets"
  },
  {
    "title": "Steal a new profession.",
    "body": "Press G near a fallen soldier's equipment to swap your entire kit for theirs.",
    "topic": "Flags and tickets"
  },
  {
    "title": "Read the grid.",
    "body": "Map coordinates provide a shared reference for locating objectives, vehicles and artillery targets.",
    "topic": "Flags and tickets"
  },
  {
    "title": "Get down.",
    "body": "Going prone improves shooting accuracy and makes you a smaller target.",
    "topic": "Infantry"
  },
  {
    "title": "Control your fire.",
    "body": "Short, deliberate bursts are more accurate than emptying an entire magazine at once.",
    "topic": "Infantry"
  },
  {
    "title": "Aim for the head.",
    "body": "Headshots inflict significantly more damage than hits to the torso or legs.",
    "topic": "Infantry"
  },
  {
    "title": "Stay off the skyline.",
    "body": "A soldier standing on a hilltop is an easy silhouette for enemy snipers.",
    "topic": "Infantry"
  },
  {
    "title": "Move between shots.",
    "body": "Remaining stationary in the open gives enemy marksmen an easy target.",
    "topic": "Infantry"
  },
  {
    "title": "Get closer before firing.",
    "body": "Submachine guns and pistols lose effectiveness over longer distances.",
    "topic": "Infantry"
  },
  {
    "title": "A pistol is still a weapon.",
    "body": "When your primary weapon runs dry, switching to your sidearm can save your life.",
    "topic": "Infantry"
  },
  {
    "title": "Look before you climb.",
    "body": "Check staircases and upper floors before entering buildings occupied by enemy soldiers.",
    "topic": "Infantry"
  },
  {
    "title": "Control the throw.",
    "body": "Holding the alternate-fire button with a grenade lets you adjust its throwing distance.",
    "topic": "Infantry"
  },
  {
    "title": "Drop, don't throw.",
    "body": "Alternate fire can drop a grenade close to your feet instead of sending it flying.",
    "topic": "Infantry"
  },
  {
    "title": "Get some air.",
    "body": "Jumping while throwing a grenade can extend its range.",
    "topic": "Infantry"
  },
  {
    "title": "Clear the room.",
    "body": "Grenades are particularly effective against enemies hiding in bunkers and buildings.",
    "topic": "Infantry"
  },
  {
    "title": "Keep the scope up.",
    "body": "Holding the fire button after a sniper shot keeps you scoped in until you release it.",
    "topic": "Infantry"
  },
  {
    "title": "The wire won't stop you.",
    "body": "Barbed wire can be crossed, but prolonged contact causes damage.",
    "topic": "Infantry"
  },
  {
    "title": "Crouch and advance.",
    "body": "You can move while crouching, allowing a lower profile when approaching dangerous positions.",
    "topic": "Infantry"
  },
  {
    "title": "Everyone can parachute.",
    "body": "Every infantry class in the original game carries a parachute, not just pilots.",
    "topic": "Infantry"
  },
  {
    "title": "Walk, don't sprint.",
    "body": "In the original controls, holding Shift makes your soldier walk rather than run.",
    "topic": "Infantry"
  },
  {
    "title": "Fight from cover.",
    "body": "Soldiers crouched behind rocks, sandbags and wreckage are much harder to pick out.",
    "topic": "Infantry"
  },
  {
    "title": "Eyes for the artillery.",
    "body": "Scouts can use their binoculars to provide targeting cameras for friendly artillery.",
    "topic": "Scouts and artillery"
  },
  {
    "title": "Mark the target.",
    "body": "With binoculars equipped, press fire to establish an artillery observation point.",
    "topic": "Scouts and artillery"
  },
  {
    "title": "See through their eyes.",
    "body": "Artillery gunners can switch to a Scout's remote camera using alternate fire.",
    "topic": "Scouts and artillery"
  },
  {
    "title": "A temporary advantage.",
    "body": "A Scout's artillery marker lasts 120 seconds and stays up even if the Scout is killed. He can have only one out at a time.",
    "topic": "Scouts and artillery"
  },
  {
    "title": "One camera at a time.",
    "body": "Placing a new artillery observation point replaces the Scout's previous one.",
    "topic": "Scouts and artillery"
  },
  {
    "title": "Choose your view.",
    "body": "Artillery gunners can cycle between available Scout cameras using the mouse wheel.",
    "topic": "Scouts and artillery"
  },
  {
    "title": "Spot the battlefield.",
    "body": "A wide observation angle gives artillery crews a better view of surrounding targets than pointing straight down.",
    "topic": "Scouts and artillery"
  },
  {
    "title": "Don't keep remarking.",
    "body": "Repeatedly placing new artillery cameras can interrupt a gunner who is already aiming.",
    "topic": "Scouts and artillery"
  },
  {
    "title": "No line of sight required.",
    "body": "With a Scout providing observation, artillery can engage positions hidden beyond hills and buildings.",
    "topic": "Scouts and artillery"
  },
  {
    "title": "Lead the shells.",
    "body": "Artillery rounds take time to arrive. Aim ahead of moving vehicles and advancing troops.",
    "topic": "Scouts and artillery"
  },
  {
    "title": "Call for fire.",
    "body": "Artillery operators can request new observation points through the radio command menu.",
    "topic": "Scouts and artillery"
  },
  {
    "title": "Keep your distance.",
    "body": "Mobile artillery can fire from behind the frontline, reducing its exposure to enemy armor.",
    "topic": "Scouts and artillery"
  },
  {
    "title": "The fleet has guns too.",
    "body": "Battleships and the rear guns of destroyers can use Scout-provided artillery observations.",
    "topic": "Scouts and artillery"
  },
  {
    "title": "Keep the squad alive.",
    "body": "Medics can heal wounded soldiers without requiring a fixed medical station.",
    "topic": "Medics and support"
  },
  {
    "title": "Heal yourself.",
    "body": "Equip the Medikit and use it to restore your own health.",
    "topic": "Medics and support"
  },
  {
    "title": "The wounded come first.",
    "body": "When a Medic activates the Medikit, nearby injured teammates are healed before the Medic.",
    "topic": "Medics and support"
  },
  {
    "title": "One kit, several soldiers.",
    "body": "Medikit healing reaches every soldier within 10 metres, not just a single target. It does not check sides: an enemy standing close is healed too.",
    "topic": "Medics and support"
  },
  {
    "title": "Read their condition.",
    "body": "Medics can see numerical health information for friendly soldiers.",
    "topic": "Medics and support"
  },
  {
    "title": "The medical cabinet.",
    "body": "Any infantry class can recover health by remaining near a first-aid supply point.",
    "topic": "Medics and support"
  },
  {
    "title": "Medical supplies aren't restricted.",
    "body": "First-aid cabinets in enemy-held bases can still heal you.",
    "topic": "Medics and support"
  },
  {
    "title": "The Medic can fight.",
    "body": "A Medic's submachine gun offers effective firepower in close-quarters engagements.",
    "topic": "Medics and support"
  },
  {
    "title": "The kit recharges.",
    "body": "A Medic's healing capacity replenishes over time after being depleted.",
    "topic": "Medics and support"
  },
  {
    "title": "Travel in an APC.",
    "body": "Passengers riding in the rear of an armored personnel carrier can receive healing.",
    "topic": "Medics and support"
  },
  {
    "title": "The wrench fixes everything.",
    "body": "Engineers can repair damaged vehicles, aircraft, ships and stationary weapon emplacements.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "Defuse the danger.",
    "body": "Crouch beside a landmine and use the engineer's wrench to remove it.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "Recycle the explosives.",
    "body": "Engineers can recover planted mines and explosive packs with the wrench when inventory space is available.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "One mine is enough.",
    "body": "In the original game, a single well-placed landmine can destroy even a fully operational heavy tank.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "Infantry can pass.",
    "body": "Landmines are triggered by vehicles, not soldiers walking across them.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "Mine the bottleneck.",
    "body": "Bridges, narrow roads and vehicle entrances are effective places for anti-tank minefields.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "Hide beyond the crest.",
    "body": "Mines placed just behind the top of a hill are difficult for approaching drivers to spot.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "Use natural camouflage.",
    "body": "Grass, roadside bushes and shallow depressions can conceal landmines.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "Watch for friendly warnings.",
    "body": "Friendly mines display warning indicators, while enemy mines do not.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "Spacing matters.",
    "body": "Spread mines across the width of a road rather than placing every mine in one small cluster.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "Mine the exits.",
    "body": "Landmines around an enemy vehicle's escape route can prevent a quick retreat.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "The plunger comes last.",
    "body": "Place explosive packs, activate the detonator with alternate fire, then fire to trigger the explosion.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "No soft rear.",
    "body": "An explosive pack does the same damage whichever side of a vehicle it sits on. Its blast is measured to the vehicle's centre point, so the closer it is to that point, the harder it hits.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "Trap the objective.",
    "body": "An Engineer can conceal explosives near a flag and detonate them when enemies move in to capture it.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "Mines and TNT work together.",
    "body": "Use visible mines to slow an enemy column, then detonate concealed explosives nearby.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "Nine in the field.",
    "body": "Original community testing reported a limit of nine active mines and nine explosive packs per player.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "The clock is ticking.",
    "body": "Placed explosive packs eventually expire and can detonate automatically rather than simply vanish.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "Repair between attacks.",
    "body": "An Engineer traveling with armor can restore a damaged tank before the next engagement.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "The Engineer has range.",
    "body": "The standard rifle offers accurate long-distance fire, compensating for its slower rate of fire.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "A vehicle makes a delivery system.",
    "body": "Explosive packs can be loaded into a jeep and detonated after driving it toward enemy armor.",
    "topic": "Engineers and explosives"
  },
  {
    "title": "Protect your rear.",
    "body": "Tank armor is generally weakest at the sides and rear, making flanking attacks especially dangerous.",
    "topic": "Armor"
  },
  {
    "title": "Hit them square.",
    "body": "Tank shells striking armor at a perpendicular angle generally cause more damage than glancing hits.",
    "topic": "Armor"
  },
  {
    "title": "Aim below the turret.",
    "body": "The lower hull of many tanks is more vulnerable than the heavily protected turret.",
    "topic": "Armor"
  },
  {
    "title": "Tracks are not a weak point.",
    "body": "A hit on a tank's tracks or wheels does no damage. Aim for the hull and the turret.",
    "topic": "Armor"
  },
  {
    "title": "No secret fuel tank.",
    "body": "The Tiger doesn't have a special rear fuel-tank hitbox. Its rear armor is simply vulnerable.",
    "topic": "Armor"
  },
  {
    "title": "Smoke tells a story.",
    "body": "A heavily smoking tank has already suffered serious damage. Black smoke signals imminent destruction.",
    "topic": "Armor"
  },
  {
    "title": "Two weapons, one tank.",
    "body": "Tank crews can use primary fire for the main cannon and alternate fire for the coaxial machine gun.",
    "topic": "Armor"
  },
  {
    "title": "Bullets won't stop a Tiger.",
    "body": "Ordinary infantry machine guns cannot penetrate a tank's heavy armor.",
    "topic": "Armor"
  },
  {
    "title": "Light armor is different.",
    "body": "Assault rifles and machine guns can damage certain vulnerable sections of APCs and mobile artillery.",
    "topic": "Armor"
  },
  {
    "title": "Get under the barrel.",
    "body": "Tanks have limited gun depression. A vehicle positioned directly below an enemy on a steep slope may escape its cannon.",
    "topic": "Armor"
  },
  {
    "title": "Walls throw no fragments.",
    "body": "A shell that strikes a wall throws no fragments. Its blast hurts only those within its radius, whatever it lands on.",
    "topic": "Armor"
  },
  {
    "title": "Direct hits matter.",
    "body": "A tank shell exploding next to another tank is much less effective than a direct hit.",
    "topic": "Armor"
  },
  {
    "title": "Flak against armor.",
    "body": "Anti-aircraft cannons can damage enemy vehicles, not just aircraft.",
    "topic": "Armor"
  },
  {
    "title": "The repair platform.",
    "body": "Garage repair pads can restore a vehicle's health and replenish ammunition.",
    "topic": "Armor"
  },
  {
    "title": "Mobile ammunition.",
    "body": "Friendly APCs and mobile spawn points rearm vehicles of their own side within 20 metres.",
    "topic": "Armor"
  },
  {
    "title": "Park beside the supplies.",
    "body": "Ammunition crates can also replenish nearby armored vehicles.",
    "topic": "Armor"
  },
  {
    "title": "Keep the tank moving.",
    "body": "Changing position between shots makes your tank harder for enemy gunners to hit.",
    "topic": "Armor"
  },
  {
    "title": "Drive with a wider view.",
    "body": "Third-person vehicle cameras improve awareness of nearby obstacles, infantry and enemy vehicles.",
    "topic": "Armor"
  },
  {
    "title": "Ignore the wire.",
    "body": "Vehicles can drive through barbed-wire obstacles without suffering the damage infantry would take.",
    "topic": "Armor"
  },
  {
    "title": "Deny the respawn.",
    "body": "Stealing enemy vehicles keeps them unavailable to the opposing team until they are destroyed or otherwise removed.",
    "topic": "Armor"
  },
  {
    "title": "Finish the wreck.",
    "body": "Destroying a badly damaged, unused friendly vehicle can allow a replacement to spawn sooner.",
    "topic": "Armor"
  },
  {
    "title": "Use the nose camera.",
    "body": "The F9 camera modes provide a clearer forward view for precise aircraft maneuvering and targeting.",
    "topic": "Aircraft"
  },
  {
    "title": "See the whole aircraft.",
    "body": "The external chase camera gives pilots a better view of their wings and surroundings.",
    "topic": "Aircraft"
  },
  {
    "title": "Landing isn't always necessary.",
    "body": "Aircraft can replenish ammunition by flying low and slowly over a friendly resupply area.",
    "topic": "Aircraft"
  },
  {
    "title": "Aim for the engines.",
    "body": "Aircraft engines are vulnerable targets. On heavy bombers, remember that the engines are mounted on the wings.",
    "topic": "Aircraft"
  },
  {
    "title": "Lead your target.",
    "body": "Aircraft machine guns fire projectiles with travel time. Aim ahead of moving enemy planes.",
    "topic": "Aircraft"
  },
  {
    "title": "Mind the gun spacing.",
    "body": "Aircraft with wing-mounted guns fire from two separate positions. Adjust your aim so the streams connect with your target.",
    "topic": "Aircraft"
  },
  {
    "title": "Rudder for precision.",
    "body": "Small rudder adjustments can improve aim during strafing and aerial combat.",
    "topic": "Aircraft"
  },
  {
    "title": "Save the bombs.",
    "body": "Aircraft machine guns are effective against jeeps, artillery, landing craft and lightly armored vehicles.",
    "topic": "Aircraft"
  },
  {
    "title": "Bomb along the deck.",
    "body": "Attacking a warship lengthwise can reduce exposure to some of its anti-aircraft positions.",
    "topic": "Aircraft"
  },
  {
    "title": "Don't follow your bombs.",
    "body": "Diving sharply after releasing a bomb can put your aircraft dangerously close to its own falling ordnance.",
    "topic": "Aircraft"
  },
  {
    "title": "Use the rear gunner.",
    "body": "Multi-seat aircraft have defensive weapon positions that can protect against pursuing fighters.",
    "topic": "Aircraft"
  },
  {
    "title": "Keep the gunner steady.",
    "body": "Wild maneuvering makes it difficult for rear gunners to track and hit an attacking aircraft.",
    "topic": "Aircraft"
  },
  {
    "title": "Fly toward friendly flak.",
    "body": "Nearby friendly anti-aircraft positions can help remove enemy fighters from your tail.",
    "topic": "Aircraft"
  },
  {
    "title": "Stay unpredictable.",
    "body": "Changing altitude and direction makes it harder for anti-aircraft gunners to lead their shots.",
    "topic": "Aircraft"
  },
  {
    "title": "The sky isn't equally safe.",
    "body": "Very low flying can conceal aircraft behind terrain, while steep high-altitude attacks may catch flak gunners by surprise.",
    "topic": "Aircraft"
  },
  {
    "title": "Eject before opening.",
    "body": "Leave the aircraft first, then deploy your parachute using the parachute key.",
    "topic": "Aircraft"
  },
  {
    "title": "An airborne pickup.",
    "body": "In multiplayer, a plane flying low enough can allow nearby soldiers to enter an empty passenger or gunner seat.",
    "topic": "Aircraft"
  },
  {
    "title": "Torpedoes belong in water.",
    "body": "Aerial torpedoes are especially effective when released low over the water toward a ship's hull.",
    "topic": "Aircraft"
  },
  {
    "title": "Don't turn with a Spitfire.",
    "body": "Veteran pilots reported that the Bf 109 performs better in climbing attacks than prolonged turning fights against Spitfires.",
    "topic": "Aircraft"
  },
  {
    "title": "Lower the ramp.",
    "body": "Landing craft use the raise and lower vehicle controls to open and close their forward ramps.",
    "topic": "Naval"
  },
  {
    "title": "Keep them protected.",
    "body": "Opening a landing craft's ramp too early exposes its passengers to enemy fire.",
    "topic": "Naval"
  },
  {
    "title": "Bring the whole squad.",
    "body": "Landing craft can carry a driver, a gunner and four passengers.",
    "topic": "Naval"
  },
  {
    "title": "Launch the boat.",
    "body": "Landing craft attached to warships can be released by entering the driver's position and moving forward.",
    "topic": "Naval"
  },
  {
    "title": "The silent approach.",
    "body": "A landing craft can build up speed, cut its throttle and drift toward the beach.",
    "topic": "Naval"
  },
  {
    "title": "Use both batteries.",
    "body": "Destroyers and battleships have separate gun positions capable of engaging targets on different bearings.",
    "topic": "Naval"
  },
  {
    "title": "Switch during reload.",
    "body": "A single player can alternate between a ship's gun positions while their cannons reload.",
    "topic": "Naval"
  },
  {
    "title": "Take care of the ship.",
    "body": "Engineers can repair damaged vessels, greatly improving their survival during prolonged engagements.",
    "topic": "Naval"
  },
  {
    "title": "Depth charges away.",
    "body": "Destroyers carry depth charges for attacking submerged enemy submarines.",
    "topic": "Naval"
  },
  {
    "title": "Listen for sonar.",
    "body": "Destroyer sonar can reveal nearby submarines, even when they are hidden underwater.",
    "topic": "Naval"
  },
  {
    "title": "Stay near the surface.",
    "body": "Submarines can observe and fire torpedoes while partially submerged.",
    "topic": "Naval"
  },
  {
    "title": "Depth has a price.",
    "body": "Diving too far reduces visibility, consumes oxygen and can eventually damage a submarine.",
    "topic": "Naval"
  },
  {
    "title": "Torpedoes fire forward.",
    "body": "Submarine torpedoes launch along the vessel's heading, not necessarily where its periscope is looking.",
    "topic": "Naval"
  },
  {
    "title": "Watch your depth.",
    "body": "Torpedoes fired from too deep may travel underneath smaller vessels without hitting them.",
    "topic": "Naval"
  },
  {
    "title": "Aim ahead of the ship.",
    "body": "Torpedoes need time to reach their destination. Lead moving targets accordingly.",
    "topic": "Naval"
  },
  {
    "title": "Get aboard.",
    "body": "The cargo nets along some warships can be climbed to board their decks.",
    "topic": "Naval"
  },
  {
    "title": "The fleet isn't yours.",
    "body": "Enemy destroyers, battleships, carriers and submarines cannot be commandeered in vanilla BF1942.",
    "topic": "Naval"
  },
  {
    "title": "But their aircraft are.",
    "body": "Enemy aircraft parked on carriers can be stolen.",
    "topic": "Naval"
  },
  {
    "title": "Watch the shallow water.",
    "body": "Large warships can become permanently stuck if driven too close to shore.",
    "topic": "Naval"
  },
  {
    "title": "The ship is a spawn point.",
    "body": "Warships provide mobile reinforcement positions for friendly soldiers.",
    "topic": "Naval"
  },
  {
    "title": "Slide, don't fall.",
    "body": "Going prone before descending a steep hill can sometimes allow you to slide down without taking fall damage.",
    "topic": "Veteran lore"
  },
  {
    "title": "Face the mountain.",
    "body": "Moving backward or toward the slope while descending can reduce fall damage on certain terrain.",
    "topic": "Veteran lore"
  },
  {
    "title": "The parachute shortcut.",
    "body": "Parachutes can be deployed after jumping from cliffs and bridges, provided there is enough height.",
    "topic": "Veteran lore"
  },
  {
    "title": "Healing through walls.",
    "body": "The Medic's healing radius was reported to extend through some solid surfaces, allowing teammates to recover from the other side.",
    "topic": "Veteran lore"
  },
  {
    "title": "The tank trap.",
    "body": "A landmine placed on an enemy tank's tracks can shift beneath it and explode when the tank starts moving.",
    "topic": "Veteran lore"
  },
  {
    "title": "Sabotage the runway.",
    "body": "Landmines placed beneath or near the wheels of parked aircraft can destroy them during takeoff.",
    "topic": "Veteran lore"
  },
  {
    "title": "The hidden passenger.",
    "body": "A soldier can ride on the outside of a moving vehicle even when all its proper seats are occupied.",
    "topic": "Veteran lore"
  },
  {
    "title": "The ship-gun trick.",
    "body": "Quickly alternating between two naval cannons lets one reload while the other is firing.",
    "topic": "Veteran lore"
  },
  {
    "title": "The endless barrage.",
    "body": "Standing near an ammunition box can allow a soldier to replenish grenades repeatedly.",
    "topic": "Veteran lore"
  },
  {
    "title": "The mine within a mine.",
    "body": "Enemy engineers can conceal their mines inside friendly minefields, exploiting the fact that friendly mines display warning indicators.",
    "topic": "Veteran lore"
  },
  {
    "title": "Repair on the move.",
    "body": "Engineers were reported to be able to repair vehicles while walking or lying prone beside them.",
    "topic": "Veteran lore"
  },
  {
    "title": "The airborne mechanic.",
    "body": "A particularly daring Engineer can climb onto a B-17's wing during flight and attempt repairs.",
    "topic": "Veteran lore"
  },
  {
    "title": "The aircraft hitchhiker.",
    "body": "A very low-flying aircraft can pick up a soldier who enters an empty seat while the aircraft is moving.",
    "topic": "Veteran lore"
  },
  {
    "title": "The disappearing vehicle.",
    "body": "Abandoned vehicles eventually remove themselves from the battlefield, allowing replacements to spawn.",
    "topic": "Veteran lore"
  },
  {
    "title": "The off-center cannon.",
    "body": "At extremely close range, the projectile's actual origin can differ slightly from the center of your tank's view.",
    "topic": "Veteran lore"
  },
  {
    "title": "Fire on reload.",
    "body": "Holding the fire button with certain vehicle cannons causes them to fire immediately when reloading finishes.",
    "topic": "Veteran lore"
  },
  {
    "title": "Look out of the corner of your eye.",
    "body": "The original distance-fog clipping could reveal objects farther away when viewed off-center.",
    "topic": "Veteran lore"
  },
  {
    "title": "Even the radio has secrets.",
    "body": "Some local soldier voice commands could be heard by nearby enemies, unlike teamwide radio messages.",
    "topic": "Veteran lore"
  },
  {
    "title": "The underwater blind spot.",
    "body": "Small boats close alongside large warships can sometimes sit beneath the larger vessel's gun depression.",
    "topic": "Veteran lore"
  }
];

export const MAP_NOTES = {
  "gavutu_tanambogo_night": [
    {
      "title": "The lamps give you away.",
      "body": "The causeway's lamps light anyone crossing it. Move fast between them and do not stop in the light."
    },
    {
      "title": "Watch your back on Gavutu.",
      "body": "Every Gavutu flag starts American, but the Japanese can take them back. A flag left unguarded will not stay yours for long."
    },
    {
      "title": "Fire lights the water.",
      "body": "Boats that come in near the burning shore are seen from far away. Land in the dark stretches of beach."
    }
  ],
  "gavutu_tanambogo": [
    {
      "title": "The causeway is the only road.",
      "body": "Tanambogo is joined to Gavutu by one narrow causeway. Whoever holds both ends decides who crosses."
    },
    {
      "title": "Clear the caves.",
      "body": "Hill 148 and Tanambogo hide cave networks with their own spawn points. Take the cave flags, or the enemy will keep coming out behind you."
    },
    {
      "title": "Get off the slipway.",
      "body": "The slipway beach is the obvious landing, and Hill 148 looks down on it. Move inland before you stop to fight."
    }
  ],
  "stalingrad": [
    {
      "title": "Control the city.",
      "body": "Holding two control points on Stalingrad is enough to force the opposing team to lose tickets."
    },
    {
      "title": "The back entrance.",
      "body": "Several captured buildings have rear ladders that offer an escape route when their main entrances are under attack."
    },
    {
      "title": "Look above the battlefield.",
      "body": "Elevated planks and upper floors provide valuable firing positions overlooking the streets."
    },
    {
      "title": "Shell the windows.",
      "body": "A tank shell fired into the upper floors of an occupied control-point building can eliminate concealed defenders."
    },
    {
      "title": "Supplies below your feet.",
      "body": "Some ammunition supplies on Stalingrad can be accessed from directly beneath their elevated positions."
    },
    {
      "title": "A gap in the wall.",
      "body": "Grenades can be thrown through a narrow opening near the rear ladder of the southern control-point building."
    }
  ],
  "berlin": [
    {
      "title": "Capture from cover.",
      "body": "The southeastern control point can be contested from inside an adjacent building without standing next to its flag."
    },
    {
      "title": "Stop the armored advance.",
      "body": "The road junction approaching the Allied tanks is an effective location for Axis minefields."
    },
    {
      "title": "Fight between the ruins.",
      "body": "Buildings and side streets allow infantry to approach positions without directly confronting enemy armor."
    }
  ],
  "bocage": [
    {
      "title": "The windmill watches.",
      "body": "The windmill's upper windows provide excellent positions for observing and sniping across the battlefield."
    },
    {
      "title": "Take the river.",
      "body": "Swimming across the river can be safer than crossing bridges watched by enemy armor."
    },
    {
      "title": "Remember the barn.",
      "body": "A mounted machine gun on the upper floor of the barn provides a useful defensive position."
    }
  ],
  "market_garden": [
    {
      "title": "Under the bridge.",
      "body": "Some bridge control points can be captured or contested from beneath the structure."
    },
    {
      "title": "Own the rooftops.",
      "body": "The central town flag can be captured from surrounding rooftops, not just from the street."
    },
    {
      "title": "The church sees everything.",
      "body": "The church tower offers a valuable elevated view across much of the central town."
    },
    {
      "title": "Check the walkways.",
      "body": "The narrow walkways alongside certain bridges are wide enough for a jeep."
    }
  ],
  "omaha_beach": [
    {
      "title": "The beach must fall.",
      "body": "Allied forces need to establish control beyond the beach before their remaining tickets disappear."
    },
    {
      "title": "A flag that cannot be taken.",
      "body": "Axis soldiers cannot capture the Allied beach control point, but can contest it from inside its capture radius."
    },
    {
      "title": "The destroyer's second gun.",
      "body": "The rear gun position on the Allied destroyer can use Scout-directed indirect fire."
    },
    {
      "title": "Silence the bunkers.",
      "body": "Scouts and naval artillery can work together to destroy fortified defensive positions before the infantry assault."
    }
  ],
  "wake": [
    {
      "title": "Take the water route.",
      "body": "A landing craft can enter the central bay and approach the airfield village from an unexpected direction."
    },
    {
      "title": "The guns turn inland.",
      "body": "The coastal defense gun near the central village can engage targets across the island."
    },
    {
      "title": "Hide mines beyond the rise.",
      "body": "A small rise in the road near F4–F5 allows mines to be concealed from approaching vehicles."
    }
  ],
  "iwo_jima": [
    {
      "title": "The guns have inland targets.",
      "body": "Coastal defense cannons can be used against land positions, not just ships."
    },
    {
      "title": "Watch the landing zones.",
      "body": "Allied landing craft approaching near Mount Suribachi or the eastern shore provide clues to their next attack."
    },
    {
      "title": "The beach is protected.",
      "body": "Axis forces cannot capture the Allied beach reinforcement point."
    }
  ],
  "kursk": [
    {
      "title": "Rocket artillery needs eyes.",
      "body": "Katyusha batteries become far more dangerous when a Scout provides observation of distant targets."
    },
    {
      "title": "The lumbermill matters.",
      "body": "Artillery positioned near its ammunition supplies can maintain sustained bombardment."
    },
    {
      "title": "Green hides danger.",
      "body": "Kursk's grassy terrain can conceal anti-tank mines remarkably well."
    }
  ],
  "el_alamein": [
    {
      "title": "Parachute for armor.",
      "body": "Capturing an isolated outpost early can bring a newly spawned tank into the battle."
    },
    {
      "title": "Mine the mountain pass.",
      "body": "Hidden mines beyond a ridge can catch tanks attempting to use the narrow mountain routes."
    }
  ],
  "gazala": [
    {
      "title": "Capture without exposure.",
      "body": "Some outposts can be captured from nearby cliffs, rooftops or the far side of their perimeter fences."
    },
    {
      "title": "The mountain offers cover.",
      "body": "Elevated positions overlooking isolated bases can give tanks firing angles that enemy flak guns cannot answer."
    },
    {
      "title": "The Gazala mystery pit.",
      "body": "Veteran players documented a strange terrain hole near G1 that could teleport soldiers out and toss vehicles upward."
    }
  ],
  "kharkov": [
    {
      "title": "The river is a route.",
      "body": "Bridge control points can be contested from the riverbank, and some shallow crossings require no swimming."
    },
    {
      "title": "Mine the grass.",
      "body": "The grassy approaches to Kharkov's bridges are ideal places to conceal explosives before an armored advance."
    }
  ],
  "tobruk": [
    {
      "title": "Attack from behind.",
      "body": "Axis vehicles can follow the northern edge of the water to reach the rear of Allied positions."
    },
    {
      "title": "An unexpected return.",
      "body": "When reduced to the last defended outpost, slipping toward a distant abandoned flag can reverse the battle."
    }
  ],
  "battleaxe": [
    {
      "title": "The guns can reach.",
      "body": "Axis artillery positioned near the right edge of its home base can reach multiple distant objectives."
    },
    {
      "title": "Let them come to you.",
      "body": "Defensive armor backed against cover can ambush enemy infantry attempting to recapture nearby flags."
    }
  ],
  "guadalcanal": [
    {
      "title": "Close the village roads.",
      "body": "Landmines at the village's vehicle entrances can prevent armor from entering while friendly infantry defends the flag."
    },
    {
      "title": "The fleet can be challenged.",
      "body": "Self-propelled artillery positioned near the coast can damage enemy destroyers from land."
    }
  ]
};
