/**
 * StepMania Browser - File Drop Import (no companion needed)
 * Drag & drop an OGG/MP3 file onto the page to import it directly.
 * BPM detection runs in-browser via Web Audio API.
 */
(function() {
    const SONGS_BASE = '/Songs/YouTube';

    function detectBPM(audioBuffer) {
        const data = audioBuffer.getChannelData(0);
        const sr = audioBuffer.sampleRate;
        const step = Math.floor(sr / 200);
        const envelope = [];
        for (let i = 0; i < data.length; i += step) {
            let sum = 0;
            const end = Math.min(i + step, data.length);
            for (let j = i; j < end; j++) sum += data[j] * data[j];
            envelope.push(Math.sqrt(sum / (end - i)));
        }
        // Correlate energy rises, so sustained loud sections don't dominate.
        const onsets = envelope.map((energy, i) => Math.max(0, energy - (envelope[i - 1] || 0)));
        let bestScore = 0;
        let bpm = 120;
        const windowsPerMinute = sr * 60 / step;
        for (let lag = Math.ceil(windowsPerMinute / 200); lag <= windowsPerMinute / 80; lag++) {
            let score = 0;
            for (let i = lag; i < onsets.length; i++) score += onsets[i] * onsets[i - lag];
            if (score > bestScore) {
                bestScore = score;
                bpm = windowsPerMinute / lag;
            }
        }
        return Math.round(bpm * 10) / 10;
    }

    window.smGenerateSM = function(title, artist, musicFile, bpm, duration, difficulty) {
        const ratings = { Beginner: 1, Easy: 3, Medium: 6, Hard: 8, Expert: 10 };
        const patterns = {
            Beginner: ["0100\n0000\n0000\n0000","0000\n0010\n0000\n0000","0000\n0000\n0001\n0000","0000\n0000\n0000\n1000"],
            Easy: ["0100\n0000\n0010\n0000","0001\n0000\n1000\n0000","0010\n0000\n0100\n0000","1000\n0000\n0001\n0000"],
            Medium: ["0100\n0010\n0001\n1000","1000\n0001\n0010\n0100","0010\n0100\n1000\n0001","0001\n1000\n0100\n0010"],
            Hard: ["1100\n0011\n1001\n0110","0110\n1001\n0011\n1100","1010\n0101\n1010\n0101","0101\n1010\n0101\n1010"],
            Expert: ["1100\n0110\n1001\n0110\n1100\n0011\n1001\n0011","0011\n1100\n0110\n1001\n0011\n1100\n0110\n1001","1010\n0101\n1010\n0101\n1100\n0011\n1100\n0011","1001\n0110\n1001\n0110\n1010\n0101\n1010\n0101"]
        };
        const pat = patterns[difficulty] || patterns.Medium;
        const beats = duration * bpm / 60;
        const measures = Math.ceil(beats / 4);
        const chart = Array.from({length: measures}, (_, i) => {
            const rows = pat[i % pat.length].split('\n');
            return rows.map((row, j) => 4 * (i + j / rows.length) < beats ? row : '0000').join('\n');
        }).join(',\n') + '\n';
        return `#TITLE:${title};\n#SUBTITLE:;\n#ARTIST:${artist};\n#TITLETRANSLIT:;\n#SUBTITLETRANSLIT:;\n#ARTISTTRANSLIT:;\n#GENRE:;\n#CREDIT:Browser Import;\n#BANNER:;\n#BACKGROUND:;\n#LYRICSPATH:;\n#CDTITLE:;\n#MUSIC:${musicFile};\n#OFFSET:0.000;\n#SAMPLESTART:30.000;\n#SAMPLELENGTH:12.000;\n#SELECTABLE:YES;\n#BPMS:0.000=${bpm.toFixed(3)};\n#STOPS:;\n#BGCHANGES:;\n#KEYSOUNDS:;\n\n#NOTES:\n     dance-single:\n     :\n     ${difficulty}:\n     ${ratings[difficulty] || 6}:\n     0.100,0.100,0.100,0.100,0.100:\n${chart};\n`;
    };

    window.smInjectSong = function(dirName, musicFile, audioBytes, smText) {
        if (!window.Module || !window.Module.FS) return false;
        const FS = window.Module.FS;
        const songPath = `${SONGS_BASE}/${dirName}`;
        if (!FS.readdir('/Songs').includes('YouTube')) FS.mkdir(SONGS_BASE);
        if (!FS.readdir(SONGS_BASE).includes(dirName)) FS.mkdir(songPath);
        FS.writeFile(`${songPath}/${musicFile}`, new Uint8Array(audioBytes));
        FS.writeFile(`${songPath}/song.sm`, smText);
        // Persist to IndexedDB (if IDBFS mounted)
        if (FS.syncfs) FS.syncfs(false, err => { if (err) console.error('[IDBFS] sync error:', err); });
        // Auto-reload song list
        const result = window.Module.ccall('sm_reload_songs', 'number', [], []);
        if (result === 1) {
            document.getElementById('reload-library').hidden = false;
            throw new Error('Song added. Return to the title menu, open Songs, and tap Reload library.');
        }
        if (result !== 0) throw new Error('Song library could not be reloaded.');
        return true;
    };

    function encodeWave(buffer) {
        const channels = buffer.numberOfChannels;
        const size = buffer.length * channels * 2;
        const bytes = new ArrayBuffer(44 + size);
        const view = new DataView(bytes);
        function tag(offset, text) {
            for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
        }
        tag(0, 'RIFF'); view.setUint32(4, 36 + size, true);
        tag(8, 'WAVE'); tag(12, 'fmt '); view.setUint32(16, 16, true);
        view.setUint16(20, 1, true); view.setUint16(22, channels, true);
        view.setUint32(24, buffer.sampleRate, true);
        view.setUint32(28, buffer.sampleRate * channels * 2, true);
        view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true);
        tag(36, 'data'); view.setUint32(40, size, true);
        for (let channel = 0; channel < channels; channel++) {
            const samples = buffer.getChannelData(channel);
            for (let i = 0; i < samples.length; i++) {
                view.setInt16(44 + 2 * (i * channels + channel), Math.max(-1, Math.min(1, samples[i])) * 32767, true);
            }
        }
        return bytes;
    }

    async function handleFileDrop(file) {
        const statusEl = document.getElementById('import-status');
        const setStatus = (msg, err) => {
            if (statusEl) { statusEl.textContent = msg; statusEl.className = 'import-status ' + (err ? 'error' : 'ok'); }
        };

        const name = file.name.replace(/\.[^.]+$/, '').replace(/[;:\r\n]/g, ' ');
        let title = name, artist = 'Unknown';
        if (name.includes(' - ')) { [artist, title] = name.split(' - ', 2); }

        setStatus('⏳ Analyzing audio...', false);
        const arrayBuf = await file.arrayBuffer();
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        let audioBuffer;
        try { audioBuffer = await audioCtx.decodeAudioData(arrayBuf.slice(0)); }
        catch(e) { setStatus(`❌ Cannot decode audio: ${e.message}`, true); return; }
        finally { await audioCtx.close(); }

        const bpm = detectBPM(audioBuffer);
        const duration = audioBuffer.duration;
        const difficulty = document.getElementById('import-difficulty')?.value || 'Medium';
        const ext = file.name.split('.').pop().toLowerCase();
        const musicFile = ext === 'ogg' ? 'song.ogg' : 'song.wav';
        const dirName = `${artist} - ${title}`.replace(/[<>:"/\\|?*]/g, '_');

        const sm = window.smGenerateSM(title, artist, musicFile, bpm, duration, difficulty);
        if (!window.smInjectSong(dirName, musicFile, ext === 'ogg' ? arrayBuf : encodeWave(audioBuffer), sm)) {
            setStatus('❌ Game not loaded yet', true); return;
        }

        setStatus(`✅ ${artist} - ${title} (${bpm} BPM) imported. Songs reloaded!`, false);
    }

    window.smImportFile = handleFileDrop;

    function setupDragDrop() {
        async function importFile(file) {
            const dialog = document.getElementById('songs-dialog');
            if (dialog && !dialog.open) document.getElementById('songs-btn').click();
            try { await handleFileDrop(file); }
            catch(err) {
                const status = document.getElementById('import-status');
                if (status) {
                    status.textContent = 'Could not import audio: ' + err.message;
                    status.className = 'import-status error';
                }
            }
        }
        const picker = document.getElementById('audio-file');
        if (picker) picker.addEventListener('change', async () => {
            const file = picker.files[0];
            if (!file) return;
            picker.disabled = true;
            try { await importFile(file); }
            finally { picker.disabled = false; picker.value = ''; }
        });
        const body = document.body;
        ['dragenter','dragover'].forEach(e => body.addEventListener(e, ev => { ev.preventDefault(); }));
        body.addEventListener('drop', e => {
            e.preventDefault();
            const file = e.dataTransfer?.files?.[0];
            if (file && (file.type.startsWith('audio/') || /\.(ogg|mp3|wav|m4a|flac|aac)$/i.test(file.name))) importFile(file);
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupDragDrop);
    else setupDragDrop();

})();
