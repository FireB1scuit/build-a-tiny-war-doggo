# Build a Tiny War Doggo

Pose and customise a Warhound kit in the browser, then download it ready to print, so you don't have to print and glue every small part.

**Open it:** https://fireb1scuit.github.io/build-a-tiny-war-doggo/

## What you can do

- **Build:** pick a weapon for each arm (six to choose from).
- **Decorate the armour:** the robot starts plain, with every eagle, skull, scroll and fleur-de-lis taken off. The kit's trims and rivets stay as they were sculpted. Click a panel, then:
  - **Surface:** cover it with a pattern (scales, hexes, studs, cracks and more), raised or sunk.
  - **Symbols:** add the kit's own badges, chapter symbols, about 4,000 icons, lettering or your own pictures. Drag them around on the model.
  - **Accessories:** place skulls, chains, scrolls and purity seals.
  - **Damage:** scratches, dents and bullet hits, each with its own size and number per cm², so large and small panels wear alike.
  - **Kit original** puts back the sculpted decoration the kit came with, on one panel or on all of them. Each piece can be moved, turned, resized or removed.
- **Pose a whole limb:** drag or rotate a foot on all three axes and the hip, both knees and the ankle follow. Drag the body and the feet stay planted.
- **Pose a single joint:** click any part to turn just that joint. Front toes bend at two joints and rear toes at one, and the toe pistons swivel on their end blocks and slide to match.
- **Toes move by themselves:** they press flat on the mat as the foot tilts and curl when it lifts. Move a toe yourself and that foot keeps your setting until you tick the box again.
- **Check the balance:** a marker on the mat shows where the robot's weight falls, and a note says whether it stands, only just stands or falls over. A 250 mm circle centred on that marker shows where a round base would sit.
- **Print:** download one piece, sub-assemblies (legs, torso, head, weapons), the robot with its armour panels separate, or the full kit. You can also choose the cuts yourself.

Joint limits are measured from the parts themselves: each joint stops where two parts would collide, or where a piston would bottom out or run into a part. The ankle's three turns share one limit, because together they reach the shin plate sooner. If limbs run into each other, the page highlights them.

"Copy link" saves the build, pose and armour in the link. Pictures you upload are too big for a link, so use "Save to a file" for those. The last session is also kept in your browser.

## Printing notes

- The balance check uses the volume of every part, as solid plastic and as a 1.5 mm shell, and reports the less steady of the two. Uneven infill, paint or a base will shift it.
- STLs are in millimetres at the kit's original size. Use the scale slider for anything else.
- Parts in a piece overlap each other, and hidden pegs bridge the gaps in the ball joints. Slicers merge these on their own. If yours has a "union overlapping volumes" option, leave it on.
- A joint you cut keeps its original ball and socket. Pistons that cross a cut come out as separate pieces, already set to the right length.

## Credits

- Icons: [game-icons.net](https://game-icons.net), CC BY 3.0.
- Chapter symbols: adapted from [wh40k-icon](https://github.com/Certseeds/wh40k-icon), CC BY-NC-SA 4.0: for your own models, not for sale. Chapter names and badges belong to Games Workshop.
- Armour tools and accessories: from [Pauldron Forge](https://github.com/FireB1scuit/pauldron-forge).

## Fire's Toolbox

This tool is part of [Fire's Toolbox](https://fireb1scuit.github.io/FireB1scuit-s-minihobby-toolbox/). The hub button, the banner, the logo and the shared colours come from `src/toolbox`, which is a copy: change them in the [hub repository](https://github.com/FireB1scuit/FireB1scuit-s-minihobby-toolbox) and run `npm run sync` there.

## Working on it

```
npm install
npm run dev      # local site
npm test         # assembly, IK, limits and STL checks
npm run build
```

Pushing to `main` tests, builds and deploys to GitHub Pages.

| File | Purpose |
| --- | --- |
| `src/rig.js` | Where every part sits, how joints move, pistons, IK |
| `src/limits.json` | Measured joint limits |
| `src/armour/` | Armour panels: designs, the sculpting code and the workers that run it |
| `src/art/` | Patterns, symbols, lettering and accessories |
| `src/ui/` | The Armour tab and its libraries |
| `src/toes.js` | Toes settling on the mat and curling |
| `src/balance.js` | Weight centre and whether the pose stands up |
| `src/pieces.js` | Cuts and print presets |
| `src/stl.js` | STL writer |
| `tools/build-panels.mjs` | Measures the open plate inside the trims and writes it, with the kit's sculpted decoration, to `public/panels` |
| `tools/build-models.mjs` | Source STLs, with the decoration taken off, to the compact meshes in `public/models` |
| `tools/measure-limits.mjs` | Re-measures `limits.json` |
| `tools/piston-clip.mjs` | Finds pistons running through other parts |

The source STLs are not in the repository. With them in `original files/`, run `npm run panels` and then `npm run models` to rebuild the meshes, then `node tools/measure-limits.mjs` if any part changed shape.
