/* Emscripten startup and loading UI. */
(function() {
    const canvas = document.getElementById('canvas');
    const statusEl = document.getElementById('loading-status');
    const detailsEl = document.getElementById('loading-details');
    const progressBar = document.getElementById('progress-bar');
    const loadingScreen = document.getElementById('loading-screen');
    let totalDeps = 0;
    const restart = document.getElementById('restart-game');
    restart.addEventListener('click', () => location.reload());
    window.addEventListener('stepmania-ended', () => {
        loadingScreen.hidden = false;
        statusEl.textContent = 'Game finished';
        detailsEl.textContent = '';
        restart.hidden = false;
        restart.focus();
    });

    function showError(err) {
        loadingScreen.hidden = false;
        restart.hidden = false;
        statusEl.textContent = 'Unable to start the game';
        detailsEl.textContent = (err.message || String(err)) + ' Try reloading the page.';
        console.error('[Init] Failed to load StepMania:', err);
    }

    const moduleConfig = {
        canvas: canvas,
        print: function(text) { console.log('[StepMania]', text); },
        printErr: function(text) { console.error('[StepMania]', text); },
        setStatus: function(text) {
            statusEl.textContent = text || 'Starting game…';
        },
        monitorRunDependencies: function(left) {
            totalDeps = Math.max(totalDeps, left);
            if (totalDeps > 0) progressBar.style.width = ((totalDeps - left) / totalDeps * 100) + '%';
            moduleConfig.setStatus(left ? 'Loading game assets…' : 'Starting game…');
        },
        onAbort: showError
    };

    window.smSyncFS = function(callback) {
        if (window.Module && window.Module.FS) {
            window.Module.FS.syncfs(false, function(err) {
                if (err) console.error('[IDBFS] sync error:', err);
                if (callback) callback(err);
            });
        }
    };

    if (typeof StepMania !== 'function') {
        showError(new Error('The game runtime could not be downloaded.'));
        return;
    }

    StepMania(moduleConfig).then(function(instance) {
        window.Module = instance;
        progressBar.style.width = '100%';
        loadingScreen.hidden = true;
        window.dispatchEvent(new Event('stepmania-ready'));
    }).catch(showError);

    let lastFrame = performance.now();
    let frameCount = 0;
    function updateFPS(now) {
        frameCount++;
        if (now - lastFrame >= 1000) {
            document.getElementById('fps-counter').textContent = Math.round(frameCount * 1000 / (now - lastFrame)) + ' FPS';
            frameCount = 0;
            lastFrame = now;
        }
        requestAnimationFrame(updateFPS);
    }
    requestAnimationFrame(updateFPS);
})();
