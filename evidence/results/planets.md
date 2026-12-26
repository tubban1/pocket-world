# Procedural planets

2026-12-26T15:24:08.169Z. 48 planets (12 seeds on each of 4 biomes), grown by the real engine and drawn by the built site in real Edge at 1280×800, one after another in the same page. GPU: ANGLE (Intel, Intel(R) UHD Graphics Direct3D11 vs_5_0 ps_5_0, D3D11).

| Check | Result |
|---|---|
| Contact sheets | `evidence/planets/<biome>-12-seeds.jpg`, `-lives.jpg`, `-land.jpg` |
| Three views of one planet, least difference between any two (0–255, 12×8 picture) | 34.7 |
| Two most alike planets of all 1128 pairs | volcanic-1 and volcanic-6, 26.6 apart |
| Creatures in exactly the same place after another planet was shown in between | yes, every biome |
| Raising a planet, shaders already warm | median 626 ms, slowest 1575 ms |
| JavaScript heap after 48 planets | 28 MB |
| Errors in the page | 0 |

Result: **PASS**. The numbers only prove that the pictures differ and come back the same. Whether they are beautiful is for people to say; see the review.
