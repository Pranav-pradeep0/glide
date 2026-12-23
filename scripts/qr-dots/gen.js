// Writes android/app/src/main/assets/qr_dots.bin, the points of the QR screens' dots (QrDotsView.kt).
//   node scripts/qr-dots/gen.js
// Needs Playwright with its Chromium, which is not a dependency of the app: install it anywhere and
// point NODE_PATH at that node_modules (and CHROME at a browser, if not Playwright's own).
//
// The file is little-endian int16, no header: for the dark theme then the light one, the shapes
// phone, plane, tv, chat, parcel, server, each COUNT points of x, y, z, light scaled by SCALE.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const COUNT = 16020; // 60 columns of 267; DotsMath.COUNT
const SCALE = 16384; // DotsMath.SCALE
const OUT = path.join(__dirname, '../../android/app/src/main/assets/qr_dots.bin');

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROME }); // unset: Playwright's own
    try {
        const page = await browser.newPage();
        await page.addScriptTag({ path: path.join(__dirname, 'shapes.js') });
        const values = [];
        for (const light of [false, true]) {
            const shapes = await page.evaluate(`qrShapes(${light}, ${COUNT})`);
            shapes.forEach((points) => points.forEach((p) => values.push(...p)));
        }
        const bytes = Buffer.alloc(values.length * 2);
        values.forEach((v, i) => bytes.writeInt16LE(Math.round(v * SCALE), i * 2)); // throws outside ±2
        fs.writeFileSync(OUT, bytes);
        console.log(`${OUT}: ${bytes.length} bytes`);
    } finally {
        await browser.close();
    }
})();
