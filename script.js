const fileInput = document.getElementById('fileInput');
const uploadLabel = document.getElementById('uploadLabel');
const sampleBtn = document.getElementById('sampleBtn');
const statusEl = document.getElementById('status');
const sizeSlider = document.getElementById('sizeSlider');
const sizeLabel = document.getElementById('sizeLabel');
const paletteSel = document.getElementById('paletteSelect');
const customRow = document.getElementById('customRow');
const colorSlider = document.getElementById('colorSlider');
const colorLabel = document.getElementById('colorLabel');
const brightness = document.getElementById('brightness');
const brightLabel = document.getElementById('brightLabel');
const contrast = document.getElementById('contrast');
const contrastLabel = document.getElementById('contrastLabel');
const beforeCanvas = document.getElementById('beforeCanvas');
const afterCanvas = document.getElementById('afterCanvas');
const exportScale = document.getElementById('exportScale');
const downloadBtn = document.getElementById('downloadBtn');

/* ----------State---------- */

const state = {
    source: null,
    sourcePixels: null,
    artCanvas: null,
    artWidth: 0,
    artHeight: 0,
    gridSize: 64,
    paletteMode: 'original',
    colorCount: 16,
    brightness: 0,
    contrast: 0
};

function clamp(v) { return v < 0 ? 0 : v > 255 ? 255 : Math.round(v); }

/*------------Loading images------------*/

function loadFile(file) {
    if (!file) return;
    if (!file.type || !file.type.startsWith('image/')) {
        alert('Please choose an image file.');
        return;
    }
    statusEl.textContent = 'Loading…';

    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = function () {
        URL.revokeObjectURL(url);
        setSourceFromImage(img);
    };
    img.onerror = function () {
        URL.revokeObjectURL(url);
        statusEl.textContent = 'Failed to load image';
        alert('Could not load this image.');
    };
    img.src = url;
}

function setSourceFromImage(img) {
    const maxDim = 1200;
    let w = img.naturalWidth;
    let h = img.naturalHeight;
    if (!w || !h) { alert('Image has no dimensions.'); return; }

    const scale = Math.min(1, maxDim / Math.max(w, h));
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));

    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    setSourceCanvas(c);
}

function setSourceCanvas(canvas) {
    state.source = canvas;

    try {
        state.sourcePixels = canvas.getContext('2d')
            .getImageData(0, 0, canvas.width, canvas.height).data;
    } catch (err) {
        console.error('getImageData failed:', err);
        alert('Could not read pixels from this image.');
        return;
    }

    statusEl.textContent = 'Loaded: ' + canvas.width + ' × ' + canvas.height + ' px';
    drawBefore();
    rebuild();
}

/*----------Draw the original----------*/

function drawBefore() {
    const src = state.source;
    if (!src) return;

    const wrap = beforeCanvas.parentElement;
    const availW = Math.max(100, wrap.clientWidth - 16);
    const availH = Math.max(100, wrap.clientHeight - 16);

    const scale = Math.min(availW / src.width, availH / src.height);
    const dw = Math.max(1, Math.round(src.width * scale));
    const dh = Math.max(1, Math.round(src.height * scale));

    beforeCanvas.width = dw;
    beforeCanvas.height = dh;
    beforeCanvas.style.width = dw + 'px';
    beforeCanvas.style.height = dh + 'px';

    const ctx = beforeCanvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(src, 0, 0, dw, dh);
}

/*----------Crisp grid-capped nearest-neighbor downscale----------*/

function downscale(srcCanvas, gridSize) {
    const sw = srcCanvas.width;
    const sh = srcCanvas.height;

    let gw, gh;
    if (sw >= sh) {
        gw = gridSize;
        gh = Math.max(1, Math.round(gridSize * sh / sw));
    } else {
        gh = gridSize;
        gw = Math.max(1, Math.round(gridSize * sw / sh));
    }

    const imgData = new ImageData(gw, gh);
    const src = state.sourcePixels;
    const dst = imgData.data;

    for (let y = 0; y < gh; y++) {
        const sy = Math.min(sh - 1, Math.floor((y + 0.5) * sh / gh));
        for (let x = 0; x < gw; x++) {
            const sx = Math.min(sw - 1, Math.floor((x + 0.5) * sw / gw));
            const si = (sy * sw + sx) * 4;
            const di = (y * gw + x) * 4;
            dst[di] = src[si];
            dst[di + 1] = src[si + 1];
            dst[di + 2] = src[si + 2];
            dst[di + 3] = src[si + 3];
        }
    }

    return { data: imgData, w: gw, h: gh };
}

/*----------Brightness & contrast----------*/

function adjust(data, brightness, contrast) {
    const shift = brightness * 2;
    const c = contrast * 2;
    const factor = (259 * (c + 255)) / (255 * (259 - c));

    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        data[i] = clamp(factor * (data[i] - 128) + 128 + shift);
        data[i + 1] = clamp(factor * (data[i + 1] - 128) + 128 + shift);
        data[i + 2] = clamp(factor * (data[i + 2] - 128) + 128 + shift);
    }
}

/*----------Palette quantisation----------*/

const PICO8 = [
    [0, 0, 0], [29, 43, 83], [126, 37, 83], [0, 135, 81],
    [171, 82, 54], [95, 87, 79], [194, 195, 199], [255, 241, 232],
    [255, 0, 77], [255, 163, 0], [255, 236, 39], [0, 228, 54],
    [41, 173, 255], [131, 118, 156], [255, 119, 168], [255, 204, 170]
];

const GAMEBOY = [
    [15, 56, 15], [48, 98, 48], [139, 172, 15], [155, 188, 15]
];

function nearest(r, g, b, palette) {
    let best = palette[0], bestD = Infinity;
    for (let i = 0; i < palette.length; i++) {
        const p = palette[i];
        const dr = r - p[0], dg = g - p[1], db = b - p[2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestD) { bestD = d; best = p; }
    }
    return best;
}

function medianCut(colors, maxColors) {
    if (!colors.length) return [[0, 0, 0]];

    function makeBox(cols) {
        let rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0;
        let sr = 0, sg = 0, sb = 0;
        for (let i = 0; i < cols.length; i++) {
            const c = cols[i];
            if (c[0] < rMin) rMin = c[0];
            if (c[0] > rMax) rMax = c[0];
            if (c[1] < gMin) gMin = c[1];
            if (c[1] > gMax) gMax = c[1];
            if (c[2] < bMin) bMin = c[2];
            if (c[2] > bMax) bMax = c[2];
            sr += c[0]; sg += c[1]; sb += c[2];
        }
        const rr = rMax - rMin, gr = gMax - gMin, br = bMax - bMin;
        let ch = 0, rng = rr;
        if (gr > rng) { rng = gr; ch = 1; }
        if (br > rng) { rng = br; ch = 2; }
        return {
            colors: cols,
            channel: ch,
            range: rng,
            avg: [Math.round(sr / cols.length), Math.round(sg / cols.length), Math.round(sb / cols.length)]
        };
    }

    const boxes = [makeBox(colors)];
    while (boxes.length < maxColors) {
        let idx = -1, widest = -1;
        for (let i = 0; i < boxes.length; i++) {
            if (boxes[i].colors.length < 2) continue;
            if (boxes[i].range > widest) { widest = boxes[i].range; idx = i; }
        }
        if (idx === -1) break;
        const box = boxes.splice(idx, 1)[0];
        const sorted = box.colors.slice().sort((a, b) => a[box.channel] - b[box.channel]);
        const mid = Math.floor(sorted.length / 2);
        boxes.push(makeBox(sorted.slice(0, mid)), makeBox(sorted.slice(mid)));
    }
    return boxes.map(b => b.avg);
}

function quantize(data, mode, count) {
    let palette = null;
    if (mode === 'gameboy') palette = GAMEBOY;
    else if (mode === 'retro16') palette = PICO8;
    else if (mode === 'custom') {
        const colors = [];
        for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] < 8) continue;
            colors.push([data[i], data[i + 1], data[i + 2]]);
        }
        palette = medianCut(colors, Math.max(2, count));
    } else return;

    const cache = new Map();
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const key = (r << 16) | (g << 8) | b;
        let best = cache.get(key);
        if (!best) { best = nearest(r, g, b, palette); cache.set(key, best); }
        data[i] = best[0]; data[i + 1] = best[1]; data[i + 2] = best[2];
    }
}

/*-----------Draw big pixel blocks directly on canvas-----------*/

function renderAfter() {
    if (!state.artCanvas) return;

    const wrap = afterCanvas.parentElement;
    const availW = Math.max(100, wrap.clientWidth - 16);
    const availH = Math.max(100, wrap.clientHeight - 16);

    const scale = Math.max(1, Math.floor(
        Math.min(availW / state.artWidth, availH / state.artHeight)
    ));

    const dw = state.artWidth * scale;
    const dh = state.artHeight * scale;

    afterCanvas.width = dw;
    afterCanvas.height = dh;
    afterCanvas.style.width = dw + 'px';
    afterCanvas.style.height = dh + 'px';

    const ctx = afterCanvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(state.artCanvas, 0, 0, dw, dh);
}

/*-----------Main pipeline-----------*/

let rebuildTimer = null;
function scheduleRebuild() {
    clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(rebuild, 50);
}

function rebuild() {
    if (!state.source || !state.sourcePixels) return;

    const result = downscale(state.source, state.gridSize);

    if (state.brightness !== 0 || state.contrast !== 0) {
        adjust(result.data.data, state.brightness, state.contrast);
    }

    quantize(result.data.data, state.paletteMode, state.colorCount);

    const art = document.createElement('canvas');
    art.width = result.w;
    art.height = result.h;
    art.getContext('2d').putImageData(result.data, 0, 0);

    state.artCanvas = art;
    state.artWidth = result.w;
    state.artHeight = result.h;

    renderAfter();
}

/*-----------Built-in sample image-----------*/

function makeSample() {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 400;
    const ctx = c.getContext('2d');

    const sky = ctx.createLinearGradient(0, 0, 0, 400);
    sky.addColorStop(0, '#1e3a8a');
    sky.addColorStop(0.5, '#7c3aed');
    sky.addColorStop(1, '#f97316');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 640, 400);

    ctx.fillStyle = '#fef08a';
    ctx.beginPath(); ctx.arc(480, 150, 60, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#1e1b4b';
    ctx.beginPath(); ctx.moveTo(0, 400); ctx.lineTo(150, 200); ctx.lineTo(300, 400); ctx.fill();

    ctx.fillStyle = '#0f172a';
    ctx.beginPath(); ctx.moveTo(200, 400); ctx.lineTo(400, 180); ctx.lineTo(600, 400); ctx.fill();

    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 340, 640, 60);

    return c;
}

/* ----------Event listeners-----------*/

fileInput.addEventListener('change', e => {
    const file = e.target.files[0];
    if (file) loadFile(file);
    e.target.value = '';
});

uploadLabel.addEventListener('dragover', e => {
    e.preventDefault();
    uploadLabel.classList.add('dragover');
});
uploadLabel.addEventListener('dragleave', () => uploadLabel.classList.remove('dragover'));
uploadLabel.addEventListener('drop', e => {
    e.preventDefault();
    uploadLabel.classList.remove('dragover');
    const files = e.dataTransfer.files;
    if (files && files.length) loadFile(files[0]);
});

document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => e.preventDefault());

sampleBtn.addEventListener('click', () => setSourceCanvas(makeSample()));

sizeSlider.addEventListener('input', () => {
    state.gridSize = Number(sizeSlider.value);
    sizeLabel.textContent = state.gridSize;
    scheduleRebuild();
});

paletteSel.addEventListener('change', () => {
    state.paletteMode = paletteSel.value;
    customRow.hidden = state.paletteMode !== 'custom';
    scheduleRebuild();
});

colorSlider.addEventListener('input', () => {
    state.colorCount = Number(colorSlider.value);
    colorLabel.textContent = state.colorCount;
    scheduleRebuild();
});

brightness.addEventListener('input', () => {
    state.brightness = Number(brightness.value);
    brightLabel.textContent = state.brightness;
    scheduleRebuild();
});

contrast.addEventListener('input', () => {
    state.contrast = Number(contrast.value);
    contrastLabel.textContent = state.contrast;
    scheduleRebuild();
});

downloadBtn.addEventListener('click', () => {
    if (!state.artCanvas) { alert('Load an image first.'); return; }

    const scale = Number(exportScale.value);
    const out = document.createElement('canvas');
    out.width = state.artWidth * scale;
    out.height = state.artHeight * scale;

    const ctx = out.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(state.artCanvas, 0, 0, out.width, out.height);

    out.toBlob(blob => {
        if (!blob) { alert('Export failed.'); return; }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'pixel-art-' + state.artWidth + 'x' + state.artHeight + '.png';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
});

window.addEventListener('resize', () => {
    if (state.source) drawBefore();
    if (state.artCanvas) renderAfter();
});

requestAnimationFrame(() => {
    setSourceCanvas(makeSample());
});