# Tessyr Scroll Earth preview

This local 16:9 desktop chain contains five Google Flow / Veo Fast clips:

1. `identity`
2. `context`
3. `decision`
4. `receipt`
5. `outcome`

Each clip after `identity` starts from the extracted final rendered frame of the preceding clip. The landing page scrubs the local clips by scroll position and crossfades only as seam insurance. Posters are extracted from each generated clip's first rendered frame.

Flow's current UI did not expose the requested 4-second preview duration, so these approved preview clips use Flow's default 8-second duration. No native 9:16 mobile render set was requested; phones use the responsive 16:9 fallback.
