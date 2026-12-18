# ICSI 405 Smart Lab — final-PC layout

Node.js 18+ required. No external npm dependencies. Run `npm test`, then `npm run dev`. Open http://localhost:5173. Server listens on `0.0.0.0:5173` by default.

## Layout (top view)

Teaching board / front:

| Left              | Right            |
| ----------------- | ---------------- |
| PC3 (LED, GPIO4)  | PC4 (virtual)    |
| PC1 (virtual)     | PC5 (LED, GPIO2) |
| PC2 (LED, GPIO15) | PC6 (virtual)    |

Door / rear.

## Firmware configuration

Keep all six registered card UIDs in their existing order. The only required mapping change from the latest firmware is:

```cpp
const int NUM_PCS = 6;
const int LED_PINS[NUM_PCS] = {-1, 15, 4, -1, 2, -1};
```
