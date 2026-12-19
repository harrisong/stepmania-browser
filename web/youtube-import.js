// YouTube embeds do not expose PCM. Capture the tab selected by the player
// and feed the resulting audio through the same importer as a local file.
(function () {
    const panel = document.getElementById('youtube-import-panel');
    panel.className = 'import-panel';
    panel.innerHTML = `
        <label for="import-difficulty">Chart difficulty</label>
        <select id="import-difficulty"><option>Beginner</option><option>Easy</option><option selected>Medium</option><option>Hard</option><option>Expert</option></select>
        <label for="audio-file">Choose a music file</label><input id="audio-file" type="file" accept="audio/*">
        <label for="youtube-url">YouTube video link</label>
        <form class="import-row" id="youtube-import-form"><input id="youtube-url" type="url" required><button>Open video</button></form>
        <div id="capture-panel" hidden><p>Pause the video at the beginning. Select its tab with Share tab audio enabled, then play the song. Finish to generate the chart.</p><button id="capture">Share video tab</button></div>
        <p role="status" id="import-status"></p><button id="reload-library" hidden>Reload library</button>`;
    const status = document.getElementById('import-status');
    const reload = document.getElementById('reload-library');
    reload.onclick = () => {
        const ready = window.Module.ccall('sm_reload_songs', 'number', [], []) === 0;
        status.textContent = ready ? 'Songs reloaded.' : 'Return to the title menu first.';
        reload.hidden = ready;
    };
    const capture = document.getElementById('capture');
    const form = document.getElementById('youtube-import-form');
    let videoId, recorder;
    form.onsubmit = event => {
        event.preventDefault();
        const url = new URL(document.getElementById('youtube-url').value);
        const id = url.hostname === 'youtu.be' ? url.pathname.slice(1) :
            /^(www\.|m\.|music\.)?youtube\.com$/.test(url.hostname) &&
            (url.pathname === '/watch' ? url.searchParams.get('v') : url.pathname.match(/^\/(?:shorts|embed)\/([^/]+)$/)?.[1]);
        if (!id || !/^[\w-]{11}$/.test(id)) {
            status.textContent = 'Enter a YouTube video link.';
            return;
        }
        videoId = id;
        window.open('https://www.youtube.com/watch?v=' + id, '_blank', 'noopener');
        const supported = navigator.mediaDevices?.getDisplayMedia && window.MediaRecorder;
        document.getElementById('capture-panel').hidden = !supported;
        status.textContent = supported ? 'Video opened. Return here to share its audio.' : 'Tab audio capture is unavailable. Choose a music file instead.';
    };
    capture.onclick = async () => {
        capture.disabled = true;
        if (recorder?.state === 'recording') { recorder.stop(); return; }
        let stream;
        const title = 'YouTube - ' + videoId;
        try {
            stream = await navigator.mediaDevices.getDisplayMedia({video: true, audio: true});
            if (!stream.getAudioTracks().length) throw new Error('Select a browser tab and enable Share tab audio.');
            recorder = new MediaRecorder(new MediaStream(stream.getAudioTracks()));
            const chunks = [];
            recorder.ondataavailable = event => chunks.push(event.data);
            recorder.onstop = async () => {
                capture.disabled = true;
                stream.getTracks().forEach(track => track.stop());
                try { await window.smImportFile(new File(chunks, title + '.webm', {type: recorder.mimeType})); }
                catch (error) { status.textContent = error.message; }
                capture.textContent = 'Share video tab';
                capture.disabled = false;
            };
            stream.getVideoTracks()[0].onended = () => { if (recorder.state === 'recording') recorder.stop(); };
            recorder.start();
            capture.textContent = 'Finish and import';
            status.textContent = 'Recording shared tab audio…';
        } catch (error) {
            stream?.getTracks().forEach(track => track.stop());
            status.textContent = error.message;
        }
        capture.disabled = false;
    };
})();
