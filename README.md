# Apollo mmWave Dashboard

One Home Assistant integration for every Apollo mmWave sensor. It adds a
dashboard where you calibrate each radar and, on sensors that support it,
draw presence zones.

Apollo mmWave Dashboard was called Apollo mmWave before 2.4.2. A setup from
before then keeps its entry and its sidebar dashboard under the old name,
Apollo mmWave, until you rename them: the entry from its ⋮ menu under
**Settings → Devices & services**, the dashboard under
**Settings → Dashboards**.

## Credits and thanks

- **WestwardWinds**, Zachary Graham
  ([@WestwardWinds](https://github.com/WestwardWinds)), built the zone mapper
  for Apollo Automation. It is the zone backend
  ([zone-mapper](https://github.com/ApolloAutomation/zone-mapper)) and the zone
  map card
  ([zone-mapper-card](https://github.com/ApolloAutomation/zone-mapper-card)).
- **Brandon Harvey ([@bharvey88](https://github.com/bharvey88))** got this
  project started and published the original Apollo mmWave repository, which
  this one continues. Thank you, Brandon, for all the work that went into
  getting it off the ground.
- Thank you to Brandon and WestwardWinds for releasing this project under the
  MIT license, so everyone can use, change and share it (see
  [LICENSE](LICENSE)).
- The radar tuning charts were inspired by MirkoP's MSR tuning dashboard.
  That dashboard needed two extra HACS cards and about 950 lines of pasted
  YAML. This integration builds the dashboard for you.
- Several zone map features, such as hold time and movement replay, build on
  ideas from
  [bb12ett/esphome-radar-suite](https://github.com/bb12ett/esphome-radar-suite)
  and [baes-cloud/ha-rmm-replay](https://github.com/baes-cloud/ha-rmm-replay),
  both MIT licensed. They were reimplemented here, and no code was copied.

## What you get

- An **Apollo mmWave Dashboard** in your sidebar with one tab per sensor.
  Add or remove a sensor and its tab comes or goes on its own.
- **Auto-calibration.** Press one button and leave the room. The integration
  listens to the empty room and sets how sensitive the radar is at each
  distance. **Undo** puts your old values back.
- **Zone maps** on the R PRO-1 and MTR-1. Draw zones over the people the
  radar sees, and each zone gets a presence sensor for your automations.
  Each zone's name, type and hold time are right under the map. The map is
  in feet or meters to match Home Assistant, zooms in up to 8x, fills the
  window with one press and snaps corners to round values. A **Radar
  setup** card above it checks the radar's settings and fixes them with one
  tap.
- **Mounted high or on the ceiling.** Tell the zone map the radar is
  high on a wall or looking straight down from the ceiling, and it places
  people on the floor where they really are.
- **Zones you can watch.** Zones light up while someone is in them, a zone
  can stay on for someone sitting still or ignore a fan, and administrators
  can turn on movement history to replay up to 24 hours on the map.
- **Setup checks and plain help on every tab.** A **Radar setup** card flags
  radar settings that are off, a **Start here** list walks you through the
  rest, and an occupancy history shows the last 24 hours. A **Device** card
  at the bottom shows the firmware versions, restarts the device (it asks
  first) and says how to get a support file for Apollo.
- **Sliders that stay put.** Threshold and range sliders start locked, so
  scrolling on a phone cannot move them. Press **Unlock** above them to make
  a change.
- **A dashboard that keeps up.** It builds itself each time it opens, so an
  update brings its new cards. If someone used **Take control** on it, a
  repair offers to put the automatic one back and keeps their copy.
- **No YAML** and no separate card downloads. The integration serves its own
  cards.

![The Auto-calibrate card running a calibration, sped up: a 15 second countdown, a one minute listen that shows the highest energy at each gate, then the result table with each gate's new threshold and an Undo button](https://raw.githubusercontent.com/ApolloAutomation/apollo-mmwave-main/main/docs/images/apollo-mmwave-calibrate.gif)

## Supported sensors

| Sensor | Radar tuning | Zone map |
| --- | --- | --- |
| MSR-1, MSR-2 | Yes (LD2410) | No |
| R PRO-1 | With the optional LD2412 | Yes (LD2450) |
| MTR-1 | No | Yes (LD2450) |

Supported radars: LD2410 and LD2412 (radar tuning), LD2450 (zone map:
Wall, High or Ceiling) and LD2460 (zone map: Wall or Ceiling). An LD2460
is found by its sensors, as ESPHome's ld2460 component names them.

The radar splits the room into distance steps called gates, 0.75 m each by
default. Each gate has a threshold: how strong a signal must be to count as
presence. Radar tuning covers auto-calibration, the distance and gate energy
charts, thresholds, detection range and occupancy. The Gate Energy card also
has a **Map** view: the same gates as a fan from the sensor, with each gate's
moving and still energy, the range the radar uses, the LD2410 zones and the
distance of the target it reports.

![The Gate Energy chart turning on: dimmed until Radar Engineering Mode is on, then a move bar and a still bar for each gate with a triangle marking each threshold, bars above their threshold outlined, the gates past Max Move Gate and Max Still Gate faded, and the radar's answer under the chart as someone walks in and sits down](https://raw.githubusercontent.com/ApolloAutomation/apollo-mmwave-main/main/docs/images/apollo-mmwave-gate-energy-2.4.0.gif)

## <a id="install-with-hacs"></a>Install with HACS or the Marketplace

You need:

- Home Assistant 2026.8.1 or later.
- On Home Assistant 2026.10 or earlier,
  [HACS](https://hacs.xyz/docs/use/download/download/) 2.0.5 or later. To
  check, open the menu (⋮) in HACS, choose **About HACS** and read
  **Integration version**. Home Assistant 2026.11 and later have HACS built
  in as the **Marketplace**, under **Settings → Marketplace**, so there is
  nothing to install.
- Your sensor added to Home Assistant. Apollo sensors use ESPHome, so it
  shows up under **Settings → Devices & services → ESPHome**.

Apollo mmWave Dashboard is in the default HACS list (the Marketplace's
**Community catalog**), so a search finds it. This button opens it in HACS
or the Marketplace and does step 1 for you:

[![Open your Home Assistant instance and open a repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=ApolloAutomation&repository=apollo-mmwave-main&category=integration)

On Home Assistant 2026.11 or later, the Marketplace may first show a warning:
tick **I understand the risks and agree** and press **Continue**.

1. Open **HACS** in the sidebar. On 2026.11 or later, open
   **Settings → Marketplace** instead. Search for **Apollo mmWave** and open
   **Apollo mmWave Dashboard**. For a short while after the rename, the
   listing may still say **Apollo mmWave**.
2. Press **Download** in the bottom right, then **Download** again in the
   window. In the Marketplace, press **Install**, then **Install** again in
   the window. Wait for it to finish.
3. Restart Home Assistant: go to **Settings → System** and press the power
   icon in the top right.

   [![Open your Home Assistant instance and show the system dashboard.](https://my.home-assistant.io/badges/system_dashboard.svg)](https://my.home-assistant.io/redirect/system_dashboard/)

4. Go to **Settings → Devices & services**, press **Add Integration** and pick
   **Apollo mmWave Dashboard**. This button opens the same window:

   [![Open your Home Assistant instance and start setting up a new integration.](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=apollo_mmwave)

   Leave **Add the Apollo mmWave Dashboard to the sidebar** and **Only
   administrators can see it** ticked and press **Submit**. The dashboard is
   created once, now. The integration does not recreate or change it later,
   and you can edit or delete it like any other dashboard; see
   [The Apollo mmWave Dashboard](docs/configuration.md#the-apollo-mmwave-dashboard).

If the search does not find it, add it as a custom repository, then go on
with step 2. If the button above shows an **Add custom repository** box,
press **Add**; that does the same. Adding a custom repository in the
Marketplace needs a GitHub account. If a **Connect GitHub** window opens,
follow its steps, then try again.

- In HACS, open the menu (⋮) in the top right and choose
  **Custom repositories**. In **Repository**, paste
  `https://github.com/ApolloAutomation/apollo-mmwave-main`, set **Type** to
  **Integration**, press **Add** and close the window. Search for
  **Apollo mmWave** again and open it.
- In the Marketplace, press **Add from link** (a link icon on a narrow
  screen), paste the same link in **GitHub link** and press **Add**. Search
  for **Apollo mmWave** and open it.

To update later, make a full Home Assistant backup first. HACS and the
Marketplace both list the update at the top of **Settings**; install it
there. With HACS 2.0.5, update one thing at a time, and if a download fails,
retry it until it finishes before you restart: a failed HACS 2.0.5 download
can remove the installed files. Then restart Home Assistant and reload the
page: press Ctrl/Cmd+Shift+R in a browser, or close the Home Assistant phone
app fully and open it again. If a card still looks old, reload once more. If
the app still shows the old card, reset its cache:

- Android: **Settings → Companion app → Troubleshooting → Reset frontend
  cache**.
- iPhone and iPad: **Settings → Companion app → Debugging → Clear web view
  cache**.

To install another version, such as a pre-release, open
Apollo mmWave Dashboard in HACS, choose **Redownload** from the menu (⋮) and
open **Need a different version?**. In the Marketplace, choose **Install
another version** from the menu (⋮).

Upgrading from 1.x or 2.0? Read [CHANGELOG.md](CHANGELOG.md) first. Some
cards and automations need a change by hand.

Most people can skip this. If your `configuration.yaml` sets
`resource_mode: yaml` under `lovelace:`, Home Assistant cannot add the cards
for you. Add the two lines shown in
[Lovelace resources](docs/configuration.md#lovelace-resources).

### Switching from the original repository

If you installed Apollo mmWave from the original repository,
bharvey88/apollo-mmwave, which is no longer on GitHub, move HACS to this one.
It is the same integration in the same folder, so your entry, dashboard,
zones, calibration history and entity ids carry over. Coming from 1.x or 2.0?
Read [Upgrading to 2.0](CHANGELOG.md#upgrading-to-20) first.

Switch with HACS 2.0.5, before you update Home Assistant to 2026.11. The
Marketplace does not install this repository while the original one is
installed, keeps an installed repository on its list (**Uninstall it
first**), and uninstalls an integration only after its entry is deleted.
Already on 2026.11 or later? Ask Apollo support before you uninstall or
delete anything.

1. Make a full Home Assistant backup. Check that HACS is 2.0.5 or later.
2. In HACS, open the menu (⋮) in the top right and choose
   **Custom repositories**. Press the trash can icon on the
   **bharvey88/apollo-mmwave (integration)** row. This only takes it off the
   HACS list; the files stay and the integration keeps running.
3. Find Apollo mmWave Dashboard and download it with steps 1 and 2 of
   [Install with HACS or the Marketplace](#install-with-hacs-or-the-marketplace),
   then restart Home Assistant.

Keep the integration's entry in **Settings → Devices & services**: deleting
it also deletes the dashboard, your zones and the values **Undo** uses. In
HACS, leave **Remove** and **Redownload** (**Uninstall** and **Reinstall**
in the Marketplace) alone on both entries, Apollo mmWave from the original
repository and Apollo mmWave Dashboard, because they can delete the
`custom_components/apollo_mmwave` folder the two entries share. The
[wiki has every step](https://wiki.apolloautomation.com/products/general/setup/apollo-mmwave-dashboard-setup/#from-the-original-apollo-mmwave-repository),
including what each HACS box says.

## First steps

1. Open **Apollo mmWave Dashboard** in the sidebar (**Apollo mmWave** on
   setups from before 2.4.2). Each sensor has its own tab. Only
   administrators see it, unless you unticked that box. No dashboard? Add it
   from the integration's options
   (**Settings → Devices & services → Apollo mmWave Dashboard → Configure**).
2. On an MSR-1 or MSR-2 tab, or an R PRO-1 tab if the sensor has the
   optional LD2412, look at the **Radar setup** card under Start here first
   and fix anything it flags (see
   [Gate radar setup checks](docs/configuration.md#gate-radar-setup-checks)).
   Then find the **Auto-calibrate** card below it. On an R PRO-1 without the
   LD2412, skip to step 6. Before you start:
   - Make sure nobody is in the room, pets included. Turn off robot vacuums.
   - Leave fans and curtains the way they usually are.
   - **R PRO-1 only:** with the room empty, press **Start Dynamic Background
     Correction** on the Controls card. Wait until **Background Correction
     Running** turns off.
3. Press **Calibrate with empty room** and leave the room. The card counts
   down 15 seconds, then listens for 1 minute. When it is done, it shows the
   new thresholds and how to test them.
4. If the sensor now misses you, or turns on with nobody there, press
   **Undo (restore your previous values)** to put your old thresholds back.
5. The **Start here** list on the tab covers the next settings: how far the
   radar looks and how long presence stays on. The sliders start locked, so
   press **Unlock** above them first. More about calibration:
   [Auto-calibration](docs/configuration.md#auto-calibration).

   ![A locked Detection Range card: a tap turns the Max Move Gate slider orange, a second tap shows the reminder These sliders are locked. Press Unlock above them to change one., then Unlock is pressed and the sliders turn blue under Sliders unlocked](https://raw.githubusercontent.com/ApolloAutomation/apollo-mmwave-main/main/docs/images/apollo-mmwave-slider-lock.gif)
6. On an R PRO-1 or MTR-1 tab, look at the **Radar setup** card above the
   zone map. If it shows a warning, press its button. Zone Type should be
   **Disabled**, because the zone map replaces the radar's own built-in
   zones, and Multi Target Tracking should be on. See
   [Radar setup](docs/configuration.md#radar-setup).

   ![The Radar setup card for an R PRO-1's LD2450: Zone Type is Filter. This radar ignores people inside its built-in zones. Disabled is recommended because the zone map replaces them., with a Set Zone Type to Disabled button](https://raw.githubusercontent.com/ApolloAutomation/apollo-mmwave-main/main/docs/images/apollo-mmwave-radar-setup.png)
7. Below it is the zone map: the grid that shows where the radar sees
   people, sized to what the radar can see (120 degrees, about 6 m or 20 ft).
   It is in feet or meters to match Home Assistant; the **m / ft** switch on
   the map changes the map, never the sensors. Apollo mmWave Dashboard shows
   the radar's Target X and Y sensors in mm, the unit the radar reports, also
   where Home Assistant picked inches for them (see
   [Target X and Y units](docs/configuration.md#target-x-and-y-units)). On
   a wide screen the map's column is twice as wide as the others. A new
   radar has no zones yet: press **Add zone** in the **Zones** panel under
   the map, then drag on the map to draw the zone as a rectangle (**Shapes**,
   at the map's bottom left, offers an ellipse or a polygon). Corners snap to
   round values, such as every 10 cm at 1 m grid lines; hold Alt (Option on a
   Mac) to place one freely. Each zone gets a presence sensor, listed on the
   **Zone presence** card next to the map.

   To pick a zone, tap its chip under **Zones** or tap it on the map. While
   you edit on an unlocked map, a picked zone that has a shape is drawn
   bright with a dot on each corner, and the others fade. The box under the
   chips is that zone's editor: its **Name** (saved
   when you press Enter or leave the field), **Type** and **Hold**, whether
   someone is in it **Now**, and **Delete zone**, which asks first. Once a
   radar has zones the map starts locked, so a scroll cannot draw on it or
   turn the cone. Press **Locked** in its corner, or **Unlock** in the
   editor, to change shapes; the name, Type and Hold work while it is
   locked. **Cone rotation** and the map's other options are under **Map
   settings** at the bottom of the card. Zone names move apart where zones
   overlap, so no name covers another. See
   [Drawing zones](docs/configuration.md#drawing-zones) and
   [The Zones panel](docs/configuration.md#the-zones-panel).

   A drag on the map draws only after you say which zone it draws. To give
   a zone a new shape, pick it and press **Redraw shape** in its editor
   (**Draw shape** for a zone with no shape yet), or ✎ beside its chip. A
   banner in the map's top left corner names the zone, such as "Drawing Couch";
   **Cancel** or Esc stops without a change. **Add zone** does this for you,
   so a new zone is one press and one drag. After each shape saves, the
   message, such as "Couch redrawn", offers **Undo**, and the zone's editor
   keeps **Restore previous shape**, which still works after the page
   reloads or from another device. See
   [Undo a shape change](docs/configuration.md#undo-a-shape-change).

   ![The zone map on an R PRO-1 in feet, unlocked, redrawing the Couch zone, with the Shapes icon (a triangle over a square and a circle) in the map's bottom-left corner: Desk is picked first, drawn bright with a dot on each corner while the other zones are faint. The mouse pointer clicks the Couch chip, so Couch turns bright and Desk fades, then clicks the ✎ joined to the chip: the banner Drawing Couch, with a Cancel button at its left end, shows in the map's top-left corner, and ✎ turns into ✕. A rectangle dragged around dot 1, with its size 4 ft 2 in × 7 ft 10 in above the pointer, becomes the Couch zone, filled in because dot 1 is inside it, the banner goes away, and the message Couch redrawn offers Undo. Undo is clicked: the Couch zone goes back where it was, pale and dashed, and the message reads Undid the change to Couch](https://raw.githubusercontent.com/ApolloAutomation/apollo-mmwave-main/main/docs/images/apollo-mmwave-zone-map-redraw-2.4.2.gif)

   To draw more precisely, zoom in with **+** over the map's lower right
   corner, with Ctrl or Cmd and the scroll wheel, or with two fingers on a
   phone. Grid lines and the snap get finer as you zoom in. Drag with Shift
   held, or with two fingers, to move the map, and press **Fit** to show your
   zones, then again for the whole map. On a phone you can also mark a
   zone's corners by walking them: press **🚶 Mark corners by walking**
   under the map, stand still for about 3 seconds in each corner and press
   **Corner here**. See
   [Zoom and pan](docs/configuration.md#zoom-and-pan) and
   [Mark corners by walking](docs/configuration.md#mark-corners-by-walking).

   To give the map the whole window, press **Expand** in its top right
   corner (on a phone, the expand icon alone). The map fills the browser or
   app window, with Walk, the **Zones** panel and **Map settings** beside
   it, or under it on a phone held upright, where a strip of zone chips
   stays pinned under the map, so you can draw, pick and rename zones
   there. Your zoom, picked zone and an unfinished polygon come along. To
   return, press × beside the title, the same corner button, Esc, or Back
   on Android. See
   [Expand the map](docs/configuration.md#expand-the-map).

   ![The zone map card on a laptop's dashboard tab, in feet and locked, expanding to fill the window: the mouse pointer clicks Expand in the map's top-right corner, across from the Shapes icon in its bottom-left corner, and the map takes the left of the window, with ×, the title R PRO-1 Living Room, Coverage, the Zones panel and the picked zone's editor on the right. Locked is clicked to unlock the map, and the message Drawing and cone rotation unlocked. You can edit zones now. shows at the bottom right of the window. Add zone adds Zone 5 and the banner Drawing Zone 5, with a Cancel button at its left end, shows in the map's top-left corner. A rectangle dragged around dot 3 becomes the Zone 5 zone, bright with a dot on each corner while the other zones fade, and the message Zone 5 drawn offers Undo. Zone 5 is renamed Armchair in the editor's Name box, a click on the Couch zone on the map picks it, and Esc puts the card back on the tab with the Armchair zone on its map](https://raw.githubusercontent.com/ApolloAutomation/apollo-mmwave-main/main/docs/images/apollo-mmwave-zone-map-expand-2.4.2.gif)

   ![The zone map card on an R PRO-1 in feet, unlocked, with zones inside other zones and Couch picked: the Couch zone is bright with a dot on each corner and its name at its top, clear of Couch, middle seat, which is centered on the seat inside it. The other zones are faint, with Living room's name along its top edge and Rug's name above Coffee table, so no two names overlap. Expand sits in the map's top-right corner and the Shapes icon in its bottom-left corner. Under the map: a Coverage button, then Zones with an Add zone button, a chip with a color dot for each zone with ✎ joined to Couch, and Couch's editor with its Name, Size 4 ft 3 in × 7 ft 10 in, Restore previous shape with Replaced 5 min ago beside it, Type Detect, Hold 5 min, Now Nobody is in this zone, the hint that starts Press Redraw shape, then drag on the map to give this zone a new rectangle. Shapes, at the map's bottom left, offers an ellipse or a polygon., a Redraw shape button and Delete zone, above Map settings](https://raw.githubusercontent.com/ApolloAutomation/apollo-mmwave-main/main/docs/images/apollo-mmwave-zone-map-zones-2.4.2.png)

   ![The live zone map in feet, locked, with the Shapes icon in its bottom-left corner: target 1 walks from the Doorway zone to the Couch zone and back with a short fading trail behind its numbered dot, moving in steps as the radar reports about once a second, and each zone turns solid while the dot is inside it and pale and dashed once it leaves; target 2 sits still in the Desk zone, which stays lit, and the Fan zone is hatched and labeled Fan (ignored); under the map, a Coverage button, then Zones with an Add zone button and the chips Desk, Couch, Doorway and Fan, each with its zone's color dot, with Couch picked](https://raw.githubusercontent.com/ApolloAutomation/apollo-mmwave-main/main/docs/images/apollo-mmwave-zone-map-live-2.4.2b.gif)

## Mounting an LD2450 high or on the ceiling

The LD2450 measures how far away someone is, not how far below it they
are, so a radar mounted up high sees everyone a little farther out than
they are. Tell the zone map how it is mounted and it takes the height out.

1. Open **Map settings** under the zone map and pick **Mounted on**:
   **Wall** (the default, about chest height), **High** (high on a wall or
   in a ceiling corner, tilted down) or **Ceiling** (straight down).
2. On **High**, enter **Mount height**, set **Tilt down** to how far the
   sensor points down, and leave **Person height** at 1 m (3.3 ft) unless
   the room is mostly seated. The map draws what the radar covers and
   says how far, such as "Covers from about 0.6 m to 5.9 m out from the
   wall."
3. On **Ceiling**, enter **Ceiling height**. The map then looks straight
   down, with the radar as the dot in the middle and the band it covers
   running through it: about 5.9 m long and 1.2 m to each side of the radar
   (at 2.7 m). Looking straight down, the radar cannot tell which side of
   it someone is on, so each person shows on both sides, as a solid dot
   and a dashed twin, and a zone turns on when either dot is in it. That
   band suits a hallway or a bedside; for a whole room, mount the sensor
   high on a wall and choose High.
4. Press **Test near and far edge** (High) or **Test center and edge**
   (Ceiling) and walk to check, then **Add coverage zone** or draw your
   zones.

Zone presence, hold times, Walk and History all use the corrected
positions. The radar's own built-in zones (Zone Type) cannot be corrected,
so keep Zone Type on **Disabled** and draw zones on the map. Positions are
least accurate right under the radar and for people sitting or lying down.
See [Mounting: Wall, High or Ceiling](docs/configuration.md#mounting-wall-high-or-ceiling).

![The zone map card in feet for an LD2450 on a high mount: the map shows what the radar covers, a shape that starts a little out from the wall line at the top and widens to a rounded far edge, with target 1 near the top and target 2 further out to the left; Expand sits in the map's top-right corner. Under the map: Coverage and Test near and far edge, Zones with Add zone and Add coverage zone, then Map settings open with Mounted on set to High among Wall, High and Ceiling, In use: High, as chosen here., Mount height 7.2 ft, the Tilt down: 30° slider with its hint, Person height 3.3 ft with its hint, and Covers from about 1.8 ft to 19.3 ft out from the wall.](https://raw.githubusercontent.com/ApolloAutomation/apollo-mmwave-main/main/docs/images/apollo-mmwave-zone-map-mounts-2.5.0.png)

![The zone map card in feet for an LD2450 on a ceiling, Map settings open: the map looks straight down, with the radar as a dot in the middle and the band it covers running through it to both sides. Target 1 shows twice, as a solid dot inside the Bed zone, which is lit, and as a dashed twin with the same number at the same distance on the other side of the radar; target 2 shows the same way, closer to the radar. Under the map: Coverage and Test center and edge, Zones with the Bed zone's editor, then Map settings with Mounted on set to Ceiling among Wall, High and Ceiling, Ceiling height 8.9 ft, Person height 3.3 ft, the box that explains why each person shows on both sides, Covers a band about 19.3 ft long and 3.9 ft to each side of the radar., and the note that a ceiling sensor of this kind only sees that band.](https://raw.githubusercontent.com/ApolloAutomation/apollo-mmwave-main/main/docs/images/apollo-mmwave-zone-map-ceiling-2.7.0.png)

![The zone map card in feet for an LD2460 on a ceiling: a circle centered on the radar with targets 1 and 2 inside it. Add whole-room zone is clicked and Zone 1 fills the circle. Test center and edge is clicked: with two people in view it asks that only the person testing stay in the room, then target 1 walks to the center and the Right under the radar check is ticked with You are right under the radar. It sees you here., then walks out toward the edge, the message giving the distance from the spot under the radar and from the edge, until At the edge is ticked too.](https://raw.githubusercontent.com/ApolloAutomation/apollo-mmwave-main/main/docs/images/apollo-mmwave-ld2460-ceiling-2.5.0.gif)

## If something is wrong

- **A card or the dashboard does not load:** do a hard refresh
  (Ctrl/Cmd+Shift+R), or close the Home Assistant app fully and open it
  again. If the app still shows old cards, reset its cache as described
  under
  [Install with HACS or the Marketplace](#install-with-hacs-or-the-marketplace).
- **A card says the page still runs an older version:** press
  **Reload**. If it says to restart Home Assistant to finish updating,
  restart it. See
  [After an update](docs/configuration.md#after-an-update).
- **The Gate Energy chart says "Radar unavailable":** the radar is offline. The
  chart fills in once it reconnects.
- **The radar turns on with nobody there:** update to 2.2.4 or later and press
  **Calibrate with empty room** again. The wiki section
  [The radar still triggers with nobody there](https://wiki.apolloautomation.com/products/general/setup/apollo-mmwave-dashboard/#the-radar-still-triggers-with-nobody-there)
  has more.
- **Calibration says the radar has not reported its threshold values:** press
  **Read settings from the radar** on the card, or on the **Radar setup**
  card near the top of the tab.
- **The zone map says Apollo mmWave Dashboard is not loaded:** wait a moment
  after a restart, then reload the page.
- **The zone map stays empty, with no dot for you:** look at the **Radar
  setup** card above the map. Zone Type set to Detection makes the radar
  report only people inside its own built-in zones, and nobody when none are
  set. Press **Set Zone Type to Disabled** (or **Use recommended settings**
  if the card shows that instead).
- **The dashboard has no LD2450 Controls, Radar setup or Device card:** it
  is probably a saved copy, made when someone used **Take control** on it
  under an older release. Open **Settings → System → Repairs**, press "The
  dashboard at /apollo-mmwave is a saved copy" and press **Submit**. Your
  copy is kept as the **Apollo mmWave Dashboard (saved copy)** dashboard
  under **Settings → Dashboards**. No repair? See
  [The dashboard misses newer cards](docs/configuration.md#troubleshooting).
- **A sensor has no tab:** check that it is added through ESPHome, and that
  **Choose the dashboard's devices** in the integration's options
  (**Settings → Devices & services → Apollo mmWave Dashboard → Configure**)
  is empty or lists it.

  [![Open your Home Assistant instance and show an integration.](https://my.home-assistant.io/badges/integration.svg)](https://my.home-assistant.io/redirect/integration/?domain=apollo_mmwave)

- **Still stuck? Send a support file.** Open
  **Settings → Devices & services → Apollo mmWave Dashboard**, choose
  **Download diagnostics** from the ⋮ menu, and attach the file to your issue
  or your email to Apollo support. It leaves out MAC and IP addresses and Wi-Fi
  names. The **Device** card at the bottom of each tab links there too; see
  [Support file](docs/configuration.md#support-file).

The [full troubleshooting list](docs/configuration.md#troubleshooting) covers
more.

## More help and docs

- Apollo Automation wiki guides:
  [setup](https://wiki.apolloautomation.com/products/general/setup/apollo-mmwave-dashboard-setup/)
  and
  [radar tuning](https://wiki.apolloautomation.com/products/general/setup/apollo-mmwave-dashboard/).
- [docs/configuration.md](docs/configuration.md): the
  Apollo mmWave Dashboard, which devices appear, auto-calibration and its
  services, zones in automations, your own dashboards, card options and the
  full troubleshooting list.
- [CHANGELOG.md](CHANGELOG.md): what changed in each release, with upgrade
  notes.
- [CONTRIBUTING.md](CONTRIBUTING.md): how to build, test and send a change.
- [ARCHITECTURE.md](ARCHITECTURE.md): how the code fits together.
- Found a bug?
  [Open an issue](https://github.com/ApolloAutomation/apollo-mmwave-main/issues).

## License

MIT. See [LICENSE](LICENSE).
