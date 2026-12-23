# The photos of the white model

How it works and Features show one small white model: a frame is a
step of the flow, a tile in the frame is the code of that step, and a print in a
tile means that the step ran. A light marks the way back. `model.py` builds the
model and draws it in Blender. No picture is drawn by hand or by an AI.

| File | What it does |
|---|---|
| `model.py` | the scenes, the model, the light by day and by night |
| `make.sh` | draws every picture, two at a time |
| `pack.mjs` | makes the small AVIF and WebP files, and `src/model/spots.json` |

```sh
zsh pictures/make.sh /tmp/large              # Blender 5.2; set BLENDER if it is somewhere else
zsh pictures/make.sh /tmp/draft 16 40        # a quick look: 16 samples, 40 % of the size
node pictures/pack.mjs /tmp/large            # writes src/model/pictures and src/model/spots.json
```

`make.sh` leaves a picture alone when it is already in the folder. Delete the file
to draw it again.

## A picture cannot show something else than the run

A name is never part of a picture. The page writes it over the frame, at the place
that `spots.json` gives. The same file says how many prints each frame has and
whether it has a light. While the site is built, `shows()` in `src/model/places.ts`
compares both with the run that the page shows, and the build stops when they are
different. So after a change of a flow, change its scene in `model.py` as well.

## The picture for shared links

`public/card.jpg` is a photo of the film on the home page, at "Flow first." (28.6 seconds)
in a window of 1200 × 630 pixels, without the header and the controls, with the name of the
library in the corner. It was taken by hand. Take a new one when that moment changes.

## The ground

The picture ends in the color of the page around it. The two colors are in
`src/model/model.css` (`--table`, by day and by night). When you change the light in
`model.py`, measure the edge of the new picture and set them again.
