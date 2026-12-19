const { test, expect } = require('@playwright/test');

// Exercise the page and the same window-capture keyboard contract as the WASM
// backend, without downloading/building the 60 MB game data for every UI test.
test.beforeEach(async ({ page }) => {
    await page.route('**/stepmania.js', route => route.fulfill({
        contentType: 'application/javascript',
        body: `window.StepMania = async function(config) {
            window.gameKeys = [];
            for (const type of ['keydown', 'keyup']) {
                window.addEventListener(type, event => {
                    window.gameKeys.push({ type, code: event.code });
                    event.preventDefault();
                }, true);
            }
            config.canvas.style.width = '1280px';
            config.canvas.style.height = '720px';
            return { FS: { readdir() { return []; }, mkdir() {} } };
        };`
    }));
    await page.goto('/');
    await expect(page.locator('#loading-screen')).toBeHidden();
});

async function pointer(page, type, code, id) {
    await page.locator(`[data-code="${code}"]`).dispatchEvent(type, {
        pointerId: id, pointerType: 'touch', bubbles: true
    });
}

test('quitting the engine presents a usable replay button', async ({ page }) => {
    await page.evaluate(() => window.dispatchEvent(new Event('stepmania-ended')));
    await expect(page.getByRole('button', { name: 'Play again' })).toBeFocused();
    await page.getByRole('button', { name: 'Play again' }).click();
    await expect(page.locator('#loading-screen')).toBeHidden();
});

test('a short recording generates no steps after the audio ends', async ({ page }) => {
    const sm = await page.evaluate(() => window.smGenerateSM('Test', 'Artist', 'song.wav', 120, 0.75, 'Medium'));
    expect(sm.trim().split('\n').slice(-5)).toEqual(['0100', '0010', '0000', '0000', ';']);
});

test('a shared tab recording becomes WAV audio and a chart in the song library', async ({ page }) => {
    // Supply a real audio track in place of the interactive browser picker.
    await page.evaluate(() => {
        window.open = () => null;
        const context = new AudioContext();
        const tone = context.createOscillator();
        const output = context.createMediaStreamDestination();
        tone.connect(output);
        tone.start();
        navigator.mediaDevices.getDisplayMedia = async () => {
            await context.resume();
            const video = document.getElementById('canvas').captureStream();
            return new MediaStream([...video.getTracks(), ...output.stream.getTracks()]);
        };
        window.importFiles = {};
        window.Module.FS.writeFile = (path, data) => { window.importFiles[path] = data; };
        window.Module.ccall = () => 0;
    });
    await page.locator('#songs-btn').click();
    await page.locator('#youtube-url').fill('https://youtu.be/ABCDEFGHIJK');
    await page.getByRole('button', { name: 'Open video' }).click();
    await page.getByRole('button', { name: 'Share video tab' }).click();
    await expect(page.getByRole('button', { name: 'Finish and import' })).toBeEnabled();
    // Give the encoder a nonempty clip to decode.
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: 'Finish and import' }).click();
    await expect(page.locator('#import-status')).toContainText('Songs reloaded');
    const files = await page.evaluate(() => {
        const base = '/Songs/YouTube/YouTube - ABCDEFGHIJK/';
        return [String.fromCharCode(...window.importFiles[base + 'song.wav'].slice(0, 4)), window.importFiles[base + 'song.sm']];
    });
    expect(files[0]).toBe('RIFF');
    expect(files[1]).toContain('#MUSIC:song.wav;');
});

test('canvas and controls fit phones, landscape, tablets, and desktop', async ({ page }) => {
    for (const [width, height] of [[320, 568], [390, 844], [844, 390], [667, 375], [1024, 768], [1440, 900]]) {
        await page.setViewportSize({ width, height });
        await expect.poll(async () => {
            const canvas = await page.locator('#canvas').boundingBox();
            return Math.abs(canvas.width / canvas.height - 16 / 9);
        }).toBeLessThan(0.01);
        for (const selector of ['.toolbar', '#canvas', '#touch-controls']) {
            const box = await page.locator(selector).boundingBox();
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.y).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
            expect(box.y + box.height).toBeLessThanOrEqual(height + 1);
        }
        const canvas = await page.locator('#canvas').boundingBox();
        const pads = await page.locator('#touch-controls').boundingBox();
        const sideBySide = width >= 700 && height <= 480 && width > height;
        if (sideBySide) expect(canvas.x + canvas.width).toBeLessThanOrEqual(pads.x);
        else expect(canvas.y + canvas.height).toBeLessThanOrEqual(pads.y);
        expect(await page.locator('#canvas').evaluate(el => [el.width, el.height])).toEqual([1280, 720]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
});

test('real multi-touch presses support jumps, holds, and cancellation', async ({ page, context }) => {
    const session = await context.newCDPSession(page);
    const left = await page.locator('[data-code="ArrowLeft"]').boundingBox();
    const up = await page.locator('[data-code="ArrowUp"]').boundingBox();
    const first = { x: left.x + left.width / 2, y: left.y + left.height / 2, id: 1 };
    const second = { x: up.x + up.width / 2, y: up.y + up.height / 2, id: 2 };
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first, second] });
    await expect(page.locator('.is-pressed')).toHaveCount(2);
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [first] });
    await expect(page.locator('.is-pressed')).toHaveCount(1);
    await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await expect(page.locator('.is-pressed')).toHaveCount(0);
    expect(await page.evaluate(() => window.gameKeys)).toEqual([
        { type: 'keydown', code: 'ArrowLeft' },
        { type: 'keydown', code: 'ArrowUp' },
        { type: 'keyup', code: 'ArrowLeft' },
        { type: 'keyup', code: 'ArrowUp' }
    ]);
});

test('two fingers on one pad keep the note held until both release', async ({ page, context }) => {
    const session = await context.newCDPSession(page);
    const pad = await page.locator('[data-code="ArrowDown"]').boundingBox();
    const first = { x: pad.x + 20, y: pad.y + 30, id: 1 };
    const second = { x: pad.x + 50, y: pad.y + 60, id: 2 };
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [first, second] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [second] });
    await expect(page.locator('.is-pressed')).toHaveCount(1);
    expect(await page.evaluate(() => window.gameKeys)).toEqual([{ type: 'keydown', code: 'ArrowDown' }]);
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(await page.evaluate(() => window.gameKeys)).toEqual([
        { type: 'keydown', code: 'ArrowDown' }, { type: 'keyup', code: 'ArrowDown' }
    ]);
});

test('keyboard and touch can hold the same arrow without premature release', async ({ page }) => {
    const pad = page.locator('[data-code="ArrowLeft"]');
    const box = await pad.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.keyboard.down('ArrowLeft');
    await page.mouse.up();
    await expect(pad).toHaveClass(/is-pressed/);
    await page.keyboard.up('ArrowLeft');
    await expect(pad).not.toHaveClass(/is-pressed/);
    expect(await page.evaluate(() => window.gameKeys)).toEqual([
        { type: 'keydown', code: 'ArrowLeft' }, { type: 'keyup', code: 'ArrowLeft' }
    ]);
});

test('lost capture, backgrounding, rotation, and hiding controls release notes', async ({ page }) => {
    const pad = page.locator('[data-code="ArrowRight"]');
    for (const interruption of ['capture', 'blur', 'resize', 'hide']) {
        const box = await pad.boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        if (interruption === 'capture') await pointer(page, 'lostpointercapture', 'ArrowRight', 1);
        if (interruption === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
        if (interruption === 'resize') await page.setViewportSize({ width: 844, height: 390 });
        if (interruption === 'hide') await page.locator('#touch-toggle').evaluate(el => el.click());
        await expect(page.locator('.is-pressed')).toHaveCount(0);
        expect(await page.evaluate(() => window.gameKeys.at(-1))).toEqual({ type: 'keyup', code: 'ArrowRight' });
        await page.mouse.up();
    }
});

test('Start and Back navigate, while import fields keep their keyboard input', async ({ page }) => {
    await page.locator('[data-code="Enter"]').tap();
    await page.locator('[data-code="Escape"]').tap();
    expect(await page.evaluate(() => window.gameKeys)).toEqual([
        { type: 'keydown', code: 'Enter' }, { type: 'keyup', code: 'Enter' },
        { type: 'keydown', code: 'Escape' }, { type: 'keyup', code: 'Escape' }
    ]);
    await page.locator('#songs-btn').click();
    await page.locator('#youtube-url').pressSequentially('https://youtube.com/');
    await expect(page.locator('#youtube-url')).toHaveValue('https://youtube.com/');
    await page.keyboard.press('Enter');
    await expect(page.locator('#import-status')).toContainText('Enter a YouTube video link');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Escape');
    await expect(page.locator('#songs-dialog')).not.toBeVisible();
    await expect(page.locator('#canvas')).toBeFocused();
    expect(await page.evaluate(() => window.gameKeys.length)).toBe(4);
    await page.keyboard.press('ArrowUp');
    expect(await page.evaluate(() => window.gameKeys.slice(-2))).toEqual([
        { type: 'keydown', code: 'ArrowUp' }, { type: 'keyup', code: 'ArrowUp' }
    ]);
});

test('fullscreen keeps the game and touch controls together', async ({ page }) => {
    await page.locator('#fullscreen-btn').click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe('container');
    await expect(page.locator('#touch-controls')).toBeVisible();
    await page.locator('[data-code="Enter"]').tap();
    expect(await page.evaluate(() => window.gameKeys.at(-1))).toEqual({ type: 'keyup', code: 'Enter' });
    await page.locator('#fullscreen-btn').click();
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
});

test('mouse-only desktop defaults to keyboard, with touch available on demand', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: false });
    const page = await context.newPage();
    await page.route('**/stepmania.js', route => route.fulfill({
        contentType: 'application/javascript',
        body: 'window.StepMania = async () => ({FS: {mkdirTree() {}}});'
    }));
    await page.goto('http://127.0.0.1:8081/');
    await expect(page.locator('#touch-controls')).toBeHidden();
    await page.locator('#touch-toggle').click();
    await expect(page.locator('#touch-controls')).toBeVisible();
    await context.close();
});
