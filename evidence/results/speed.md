# Speed

2026-12-26T15:26:13.822Z. Reference device: Intel(R) Core(TM) i5-10310U CPU @ 1.70GHz, 16 GB, ANGLE (Intel, Intel(R) UHD Graphics Direct3D11 vs_5_0 ps_5_0, D3D11), real Edge without a window. The server and its database ran on the same machine, so network time is not included. The phone row is this laptop pretending to be a phone, not a phone.

| Screen | First visit: words / planet drawn | Return visit | Press to a named creature | Whole planet | One creature | Triangles | Script memory |
|---|---|---|---|---|---|---|---|
| laptop 1280×720 | 3543 / 5317 ms, 1470 KB | 611 / 1647 ms | 8298 ms | 51 fps (95% of frames under 34 ms) at 99% | 53.5 fps (34 ms) at 99% | 518k in 24 calls | 13 MB |
| phone-sized 390×844, two pixels per point | 1115 / 1735 ms, 1470 KB | 1155 / 2121 ms | 6198 ms | 60 fps (95% of frames under 17 ms) at 134% | 59.3 fps (17 ms) at 134% | 286k in 24 calls | 12 MB |

The renderer lowers its resolution when a device cannot keep up; the percentage is what it settled on. Target: 30 frames per second. Result: **PASS**.
