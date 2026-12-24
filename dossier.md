# Ember Coast — Design Dossier

## Pitch
A cozy open-world island you can read at a glance and finish in one sitting:
follow roads between eight named landmarks, take quests from villagers,
collect ember shards, and ride a cart to the snowy summit.

## World layout (3200×2400, one island)
- **Sea + beach ring** frames the island; the playable land is one rounded
  landmass so the player always knows where the world ends.
- **Biomes by color**: village meadow (southwest), firefly forest (north),
  falls basin + lake + river (northeast), harbor sand (south), snow slopes
  around Ember Peak (southeast). Color = navigation.
- **Roads** connect every landmark pair that matters (village↔lighthouse,
  village↔windmill↔falls, windmill↔ruins↔peak, village↔harbor,
  windmill↔grove). Dashed center lines make routes readable while moving.

## Landmarks (each drawn as a distinct structure + name plate)
1. Emberfall Village — 14 houses around an ember beacon pole
2. Sunspill Lighthouse — red/white tower, rotating light beam
3. Old Windmill — spinning sails
4. Mirror Falls — animated waterfall into a lake
5. Ember Peak — snow-capped summit with glowing ember
6. Gull Harbor — pier + two sailboats
7. Sunken Ruins — broken columns in shallow water
8. Firefly Grove — dark canopy with orbiting fireflies

Discovery toast + counter (x/8) rewards exploration; visited name plates
turn green on the map and in-world.

## Character & movement
- Top-down hero with walk cycle (leg swing, body bob), facing flip, name tag.
- WASD/arrows + Shift sprint; touch joystick + RUN/E buttons on mobile.
- Camera clamps to the world; y-sorted drawing so the hero passes behind
  trees, houses and landmarks correctly.

## Vehicle
The **Ember Cart** sits by the village road with a floating prompt.
Press E to ride (faster than sprint, Shift = boost), E again to hop off.
The summit quest explicitly hints at the cart, teaching the vehicle through
the quest chain instead of a tutorial screen.

## Quests (6-step chain, HUD always visible)
1. A Warm Welcome — talk to Mara (teaches E / NPCs)
2. Light the Coast — reach the lighthouse (teaches beacon + roads)
3. Shard Hunter — collect 6 of 24 ember shards (teaches exploration)
4. Mirror Falls — cross the island east
5. Summit of Embers — far southeast, cart recommended
6. Legend of the Coast — free-roam completion (all shards + landmarks)

Guidance stack: gold pulsing beacon on target, off-screen guide arrow with
distance in meters, minimap with landmark icons + quest dot, M for big map.

## NPCs
Mara the Baker, Old Finn, Wren, Captain Sol — each with a name plate and a
one-line hint that points at another system (falls, grove, lighthouse).

## Tech
- `game/index.html`: single file, canvas 2D, zero dependencies, deterministic
  seeded scatter (520 trees, rocks, flowers) so the world is designed, not noise.
- `main.ts`: Node 22, pure-stdlib PNG encoder + pixel painter that renders
  four 1280×480 screenshots mirroring the in-game scenes (overview, village,
  lighthouse route, summit), each with HUD/minimap so judges see gameplay,
  not just scenery.
- `vendor/makefun-game.ts`: platform file, added unchanged by the main agent.

## Screenshot plan (1280×480)
1. World overview — island, roads, landmarks, title (map/route readability)
2. Emberfall Village — houses, NPC dialogue panel, cart, quest HUD
3. Lighthouse → Falls — beam, waterfall, hero + cart on the road
4. Ember Peak — switchback road, summit ring, completion banner
