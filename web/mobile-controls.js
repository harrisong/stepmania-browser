/* Responsive display and pointer-to-keyboard input for the browser engine. */
(function() {
    const container = document.getElementById('container');
    const viewport = document.getElementById('game-viewport');
    const canvas = document.getElementById('canvas');
    const controls = document.getElementById('touch-controls');
    const toggle = document.getElementById('touch-toggle');
    const hint = document.getElementById('controls-hint');
    const dialog = document.getElementById('songs-dialog');
    const fullscreen = document.getElementById('fullscreen-btn');
    const buttons = Array.from(controls.querySelectorAll('[data-code]'));
    const keyCodes = { ArrowLeft: 37, ArrowDown: 40, ArrowUp: 38, ArrowRight: 39, Enter: 13, Escape: 27 };
    const pointers = new Map();
    const virtualKeys = new Map();
    const physicalKeys = new Map();
    const uiKeys = new Set();
    const syntheticEvents = new WeakSet();
    let ready = false;

    function fitCanvas() {
        const width = Math.min(viewport.clientWidth, viewport.clientHeight * 16 / 9);
        canvas.style.setProperty('--canvas-width', width + 'px');
        canvas.style.setProperty('--canvas-height', width * 9 / 16 + 'px');
    }
    new ResizeObserver(fitCanvas).observe(viewport);
    window.addEventListener('resize', fitCanvas);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', fitCanvas);
    fitCanvas();

    // The engine already maps KeyboardEvent.code on window. Sending events along
    // that same path keeps touch timing, menu repeats and holds identical to keys.
    function sendKey(type, code, original) {
        const event = new KeyboardEvent(type, {
            key: original ? original.key : code,
            code: code,
            keyCode: original ? original.keyCode : keyCodes[code],
            which: original ? original.keyCode : keyCodes[code],
            bubbles: true,
            cancelable: true
        });
        syntheticEvents.add(event);
        canvas.dispatchEvent(event);
    }

    function paintKey(code) {
        buttons.filter(button => button.dataset.code === code).forEach(button => {
            button.classList.toggle('is-pressed', virtualKeys.has(code) || physicalKeys.has(code));
        });
    }

    function pressKey(code) {
        const count = virtualKeys.get(code) || 0;
        virtualKeys.set(code, count + 1);
        if (!count && !physicalKeys.has(code)) sendKey('keydown', code);
        paintKey(code);
    }

    function releaseKey(code) {
        const count = virtualKeys.get(code);
        if (!count) return;
        if (count > 1) virtualKeys.set(code, count - 1);
        else {
            virtualKeys.delete(code);
            if (!physicalKeys.has(code)) sendKey('keyup', code);
        }
        paintKey(code);
    }

    function releasePointer(event) {
        const button = pointers.get(event.pointerId);
        if (!button) return;
        pointers.delete(event.pointerId);
        releaseKey(button.dataset.code);
        if (button.hasPointerCapture(event.pointerId)) button.releasePointerCapture(event.pointerId);
    }

    function releaseAll() {
        const heldKeys = new Set([...virtualKeys.keys(), ...physicalKeys.keys()]);
        const captured = Array.from(pointers.entries());
        pointers.clear();
        virtualKeys.clear();
        uiKeys.clear();
        for (const code of heldKeys) sendKey('keyup', code, physicalKeys.get(code));
        physicalKeys.clear();
        buttons.forEach(button => button.classList.remove('is-pressed'));
        for (const [id, button] of captured) {
            if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
        }
    }

    buttons.forEach(button => {
        button.addEventListener('pointerdown', event => {
            if (!ready || (event.pointerType === 'mouse' && event.button !== 0)) return;
            event.preventDefault();
            canvas.focus({ preventScroll: true });
            button.setPointerCapture(event.pointerId);
            pointers.set(event.pointerId, button);
            pressKey(button.dataset.code);
        });
        button.addEventListener('lostpointercapture', releasePointer);
        // Keyboard / assistive-technology activation has no pointerdown.
        button.addEventListener('click', event => {
            if (event.detail !== 0 || !ready) return;
            pressKey(button.dataset.code);
            setTimeout(() => releaseKey(button.dataset.code), 80);
        });
    });
    window.addEventListener('pointerup', releasePointer);
    window.addEventListener('pointercancel', releasePointer);
    controls.addEventListener('contextmenu', event => event.preventDefault());
    window.addEventListener('blur', releaseAll);
    window.addEventListener('pagehide', releaseAll);
    document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
    window.addEventListener('resize', releaseAll);

    // The engine captures keys globally. Let browser controls (especially import
    // fields) handle their own keys, and merge simultaneous touch + keyboard holds.
    function handleKeyboard(event) {
        if (syntheticEvents.has(event)) return;
        const inUI = dialog.open || (event.target instanceof Element && event.target.closest('input, select, textarea, button, summary, [contenteditable="true"]'));
        if (inUI || event.key === 'Tab' || uiKeys.has(event.code)) {
            // Focus can change between keydown and keyup (e.g. Escape closes a
            // dialog). Keep the corresponding release out of the game too.
            if (event.type === 'keydown') uiKeys.add(event.code);
            else uiKeys.delete(event.code);
            if (physicalKeys.has(event.code)) {
                physicalKeys.delete(event.code);
                if (!virtualKeys.has(event.code)) sendKey('keyup', event.code, event);
                paintKey(event.code);
            }
            // Do not preventDefault: typing, tab navigation, and dialog Escape
            // still belong to the browser. This listener precedes Emscripten's.
            event.stopImmediatePropagation();
            return;
        }
        if (event.type === 'keydown') physicalKeys.set(event.code, event);
        else physicalKeys.delete(event.code);
        if (virtualKeys.has(event.code)) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
        paintKey(event.code);
    }
    window.addEventListener('keydown', handleKeyboard, true);
    window.addEventListener('keyup', handleKeyboard, true);

    function setTouchEnabled(enabled) {
        releaseAll();
        controls.hidden = !enabled;
        toggle.setAttribute('aria-pressed', String(enabled));
        hint.textContent = enabled ? 'Arrows to move · Start to select · Back to return' : 'Arrow keys to move · Enter to select · Esc to go back';
    }
    const touchDevice = window.matchMedia('(any-pointer: coarse)');
    let manualTouchChoice = false;
    setTouchEnabled(touchDevice.matches);
    touchDevice.addEventListener('change', event => { if (!manualTouchChoice) setTouchEnabled(event.matches); });
    toggle.addEventListener('click', () => {
        manualTouchChoice = true;
        setTouchEnabled(controls.hidden);
        canvas.focus({ preventScroll: true });
    });
    window.addEventListener('stepmania-ready', () => {
        ready = true;
        buttons.forEach(button => { button.disabled = false; });
    });

    document.getElementById('songs-btn').addEventListener('click', () => {
        releaseAll();
        dialog.showModal();
    });
    document.getElementById('close-songs-btn').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => canvas.focus({ preventScroll: true }));

    // Fullscreen the whole shell so the touch pads remain available.
    fullscreen.hidden = !(container.requestFullscreen && document.fullscreenEnabled) && !container.webkitRequestFullscreen;
    fullscreen.addEventListener('click', async () => {
        releaseAll();
        try {
            if (document.fullscreenElement || document.webkitFullscreenElement) {
                if (document.exitFullscreen) await document.exitFullscreen();
                else document.webkitExitFullscreen();
            } else if (container.requestFullscreen) await container.requestFullscreen();
            else if (container.webkitRequestFullscreen) container.webkitRequestFullscreen();
        } catch (err) {
            hint.textContent = 'Fullscreen is unavailable. You can keep playing in this view.';
        }
        canvas.focus({ preventScroll: true });
    });
    function updateFullscreen() {
        const active = !!(document.fullscreenElement || document.webkitFullscreenElement);
        fullscreen.textContent = active ? 'Exit full' : 'Fullscreen';
        fullscreen.setAttribute('aria-pressed', String(active));
        releaseAll();
        fitCanvas();
    }
    document.addEventListener('fullscreenchange', updateFullscreen);
    document.addEventListener('webkitfullscreenchange', updateFullscreen);
})();
