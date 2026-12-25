import {
  LIMITS, STARTER_GRID, inspectPng, makeGrid, rectFor, frameAt, suggestedGrid, toggleFrame,
  moveFrame, loopIndex, contactLayout, coordinates,
} from './core.mjs';
import {DEMO_NAME, drawDemo} from './demo.mjs';
import {applyLanguage, errorText, t, toggleLanguage} from './locale.mjs';

const $ = id => document.getElementById(id);
const sourceCanvas = $('source-canvas');
const overlayCanvas = $('overlay-canvas');
const viewport = $('sheet-viewport');
const space = $('sheet-space');
const sheet = $('sheet-interactive');
const animationCanvas = $('animation-canvas');
const animationStage = $('animation-stage');
const strip = $('sequence-strip');
const sourceCtx = sourceCanvas.getContext('2d');
const animationCtx = animationCanvas.getContext('2d');
const overlayCtx = overlayCanvas.getContext('2d');

const state = {
  source: null, grid: null, ids: [], active: 0, cursor: null,
  focusOnSheet: false, fps: 8, playing: false, startTime: 0, startIndex: 0,
  fit: true, zoom: 1, sheetW: 1, sheetH: 1,
};
let scheduledFrame;
let importJob = 0;
let draggingThumb = null;
let viewLayoutQueued = false;
let animationId = null;
let gridMessage = null;
let sequenceMessage = null;
let importMessage = null;
let exportMessage = null;
let updatedStatus = false;

const labels = {
  defaultGrid: ['Only complete cells become frames.', 'В сетку попадают только целые кадры.'],
  changedGrid: ['New grid applied. Select frames on the sheet.', 'Сетка обновлена. Выбери кадры на листе.'],
  defaultSequence: ['Drag thumbnails, or use the arrows to reorder.', 'Перетащи кадры или поменяй порядок стрелками.'],
  defaultExport: ['Source coordinates and transparent PNGs.', 'Координаты кадров и прозрачные PNG.'],
  fileDecoded: ['PNG opened locally.', 'PNG открыт на устройстве.'],
  loading: ['Opening PNG…', 'Открываю PNG…'],
  unknownDecode: ['The browser could not decode this PNG.', 'Браузер не смог открыть этот PNG.'],
  actualSize: ['Decoded PNG dimensions do not match its header.', 'Размеры PNG не совпали с его заголовком.'],
};

function setLanguage() {
  renderCaption();
  renderNotes();
  updatePreview(true);
  renderStrip();
  syncControls();
}

function fileTextname(name) {
  return String(name).normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 180) || 'sheet.png';
}

function renderCaption() {
  if (!state.source) return;
  const {name, width, height, demo} = state.source;
  $('source-name').textContent = name;
  $('source-name').title = name;
  $('source-size').textContent = `${width} × ${height} px · ${demo ? t('Original demo', 'Демо') : t('Local PNG', 'Локальный PNG')}`;
  if (state.grid) {
    $('sheet-geometry').textContent = `${state.grid.columns} × ${state.grid.rows} / ${state.grid.count}`;
    $('sheet-geometry').setAttribute('aria-label', t(
      `${state.grid.columns} columns, ${state.grid.rows} rows, ${state.grid.count} cells`,
      `Столбцов: ${state.grid.columns}, строк: ${state.grid.rows}, ячеек: ${state.grid.count}`,
    ));
  }
}

function renderNote(node, note, fallback = null) {
  const resolved = note?.value || fallback;
  node.textContent = resolved instanceof Error ? errorText(resolved) : resolved ? t(...resolved) : '';
  node.classList.toggle('error', Boolean(note?.error));
}
function renderNotes() {
  $('import-note').hidden = !importMessage;
  renderNote($('import-note'), importMessage);
  renderNote($('grid-note'), gridMessage, labels.defaultGrid);
  renderNote($('sequence-note'), sequenceMessage, labels.defaultSequence);
  renderNote($('export-note'), exportMessage, labels.defaultExport);
}

function writeGridInputs(config) {
  for (const [k,v] of Object.entries(config)) {
    if ($('grid-form').elements.namedItem(k)) $('grid-form').elements.namedItem(k).value = String(v);
  }
}

function openSource(image, info, config, ids) {
  const grid = makeGrid(info, config);
  stopPlayback();
  sourceCanvas.width = info.width;
  sourceCanvas.height = info.height;
  sourceCtx.drawImage(image, 0, 0);
  state.source = info;
  state.grid = grid;
  state.cursor = ids[0] ?? 0;
  state.fps = 8;
  $('fps').value = '8';
  state.fit = true;
  gridMessage = null;
  sequenceMessage = null;
  exportMessage = null;
  writeGridInputs(config);
  renderCaption();
  renderNotes();
  replaceSequence(ids, 0, false);
  layoutSheet(true);
}

function openDemo() {
  ++importJob;
  importMessage = null;
  const image = drawDemo();
  openSource(image, {name: DEMO_NAME, width: image.width, height: image.height, demo: true}, STARTER_GRID,
    Array.from({length: 8}, (_, i) => i));
}

async function openFile(file) {
  if (!file) return;
  const job = ++importJob;
  importMessage = {value: labels.loading};
  renderNotes();
  let image;
  try {
    if (file.size > LIMITS.sourceBytes) throw new RangeError('PNG must be 8 MiB or smaller.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (job !== importJob) return;
    const size = inspectPng(bytes);
    try {
      image = await createImageBitmap(new Blob([bytes], {type:'image/png'}), {imageOrientation: 'none'});
    } catch {
      if (job !== importJob) return;
      importMessage = {value: labels.unknownDecode, error: true};
      renderNotes();
      return;
    }
    if (job !== importJob) return;
    if (image.width !== size.width || image.height !== size.height) {
      importMessage = {value: labels.actualSize, error: true};
      renderNotes();
      return;
    }
    importMessage = {value: labels.fileDecoded};
    openSource(image, {...size, name: fileTextname(file.name), demo: false}, suggestedGrid(size), []);
  } catch (error) {
    if (job !== importJob) return;
    importMessage = {value: error, error: true};
    renderNotes();
  } finally {
    image?.close();
  }
}

function capZoom() { return Math.min(20, 8192 / Math.max(state.source.width, state.source.height)); }

function layoutSheet(recenter = false) {
  if (!state.source) return;
  const {width, height} = state.source;
  const prevX = (viewport.scrollLeft + viewport.clientWidth / 2) / Math.max(1, space.offsetWidth);
  const prevY = (viewport.scrollTop + viewport.clientHeight / 2) / Math.max(1, space.offsetHeight);
  const margin = 44;
  const w = Math.max(1, viewport.clientWidth - margin), h = Math.max(1, viewport.clientHeight - margin);
  const fitted = Math.min(w / width, h / height, 12);
  if (state.fit) {
    // Keep integer magnification on desktop; on small viewports fill more of the sheet area.
    state.zoom = fitted >= 1 && viewport.clientWidth >= 500 ? Math.floor(fitted) : fitted;
  }
  state.sheetW = Math.max(1, Math.round(width * state.zoom));
  state.sheetH = Math.max(1, Math.round(height * state.zoom));
  sheet.style.width = `${state.sheetW}px`;
  sheet.style.height = `${state.sheetH}px`;
  space.style.width = `${state.sheetW + margin}px`;
  space.style.height = `${state.sheetH + margin}px`;
  const ratio = Math.min(devicePixelRatio || 1, 2, 4096 / Math.max(state.sheetW, state.sheetH),
    Math.sqrt(LIMITS.pixels / (state.sheetW * state.sheetH)));
  const overlayW = Math.max(1, Math.floor(state.sheetW * ratio)), overlayH = Math.max(1, Math.floor(state.sheetH * ratio));
  if (overlayCanvas.width !== overlayW) overlayCanvas.width = overlayW;
  if (overlayCanvas.height !== overlayH) overlayCanvas.height = overlayH;
  viewport.scrollLeft = (recenter ? .5 : prevX) * space.offsetWidth - viewport.clientWidth / 2;
  viewport.scrollTop = (recenter ? .5 : prevY) * space.offsetHeight - viewport.clientHeight / 2;
  $('zoom-level').textContent = `${state.zoom < .1 ? (state.zoom * 100).toFixed(1) : Math.round(state.zoom * 100)}%`;
  $('zoom-out').disabled = state.zoom <= .02001;
  $('zoom-in').disabled = state.zoom >= capZoom() - .00001;
  renderOverlay();
}

function changeZoom(factor) {
  state.fit = false;
  state.zoom = Math.max(.02, Math.min(capZoom(), state.zoom * factor));
  layoutSheet();
}

function renderOverlay() {
  const {grid, source} = state;
  if (!grid || !source) return;
  const sx = overlayCanvas.width / source.width, sy = overlayCanvas.height / source.height;
  const scaledWidth = grid.width * sx, scaledHeight = grid.height * sy;
  overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
  const selected = new Set(state.ids);
  for (let id = 0; id < grid.count; id++) {
    const chosen = selected.has(id);
    const cursor = id === state.cursor && state.focusOnSheet;
    if (!chosen && !cursor && (scaledWidth < 3 || scaledHeight < 3)) continue;
    const r = rectFor(grid, id);
    const x = r.x * sx, y = r.y * sy;
    overlayCtx.fillStyle = chosen ? '#83baff15' : '#0000001a';
    overlayCtx.fillRect(x, y, scaledWidth, scaledHeight);
    overlayCtx.strokeStyle = cursor ? '#e5f4ff' : chosen ? '#86b9efcc' : '#6a81a080';
    overlayCtx.lineWidth = cursor ? 2 : 1;
    const inset = overlayCtx.lineWidth / 2;
    overlayCtx.strokeRect(x + inset, y + inset, Math.max(0, scaledWidth - inset * 2), Math.max(0, scaledHeight - inset * 2));
    if (state.zoom * grid.width >= 31 && state.zoom * grid.height >= 23) {
      const ratio = overlayCanvas.width / state.sheetW;
      overlayCtx.font = `600 ${Math.max(7, 9 * ratio)}px monospace`;
      const label = String(id + 1).padStart(2, '0');
      const pad = 3 * ratio;
      const labelW = overlayCtx.measureText(label).width + 2 * pad, labelH = 13 * ratio;
      overlayCtx.fillStyle = chosen ? '#244571' : '#151d2dcc';
      overlayCtx.fillRect(x + 2, y + 2, labelW, labelH);
      overlayCtx.textBaseline = 'middle';
      overlayCtx.fillStyle = chosen ? '#deedff' : '#adbed4';
      overlayCtx.fillText(label, x + 2 + pad, y + 2 + labelH / 2);
    }
  }
}

function updateOverlayCursor(id) {
  state.cursor = id;
  state.focusOnSheet = true;
  renderOverlay();
}

function padId(n) { return String(n).padStart(2, '0'); }

function renderStrip(keepFocusId = null) {
  strip.replaceChildren();
  $('sequence-count').textContent = String(state.ids.length);
  if (!state.ids.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-sequence';
    empty.textContent = t('No frames selected. Start with the sheet above.', 'Кадры не выбраны. Начни с листа спрайтов.');
    strip.append(empty);
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const [index, id] of state.ids.entries()) {
    const rect = rectFor(state.grid, id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'frame-thumb';
    btn.draggable = true;
    btn.dataset.frame = String(id);
    btn.setAttribute('aria-label', t(`Sequence ${index + 1}, source frame ${id + 1}`, `Кадр ${index + 1} в очереди, номер на листе ${id + 1}`));
    btn.title = t(`Source #${id + 1} · x ${rect.x}, y ${rect.y}`, `На листе №${id + 1} · x ${rect.x}, y ${rect.y}`);
    btn.setAttribute('aria-pressed', String(index === state.active));
    const art = document.createElement('span');
    art.className = 'frame-art checks';
    const canvas = document.createElement('canvas');
    const scale = Math.min(42 / rect.width, 40 / rect.height, 3);
    canvas.width = Math.max(1, Math.round(rect.width * scale));
    canvas.height = Math.max(1, Math.round(rect.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sourceCanvas, rect.x, rect.y, rect.width, rect.height, 0, 0, canvas.width, canvas.height);
    canvas.setAttribute('aria-hidden', 'true');
    const label = document.createElement('small');
    label.textContent = `#${padId(id + 1)}`;
    art.append(canvas);
    btn.append(art, label);
    fragment.append(btn);
  }
  strip.append(fragment);
  if (keepFocusId !== null) strip.querySelector(`[data-frame="${keepFocusId}"]`)?.focus({preventScroll: true});
}

function replaceSequence(ids, active = 0, preserveFocus = true) {
  stopPlayback();
  const focusId = preserveFocus && document.activeElement?.classList.contains('frame-thumb')
    ? Number(document.activeElement.dataset.frame) : null;
  const scrollLeft = strip.scrollLeft;
  state.ids = ids;
  state.active = ids.length ? Math.max(0, Math.min(active, ids.length - 1)) : 0;
  animationId = null;
  renderStrip(focusId);
  strip.scrollLeft = scrollLeft;
  renderOverlay();
  updatePreview(true);
  syncControls();
}

function pickFrame(id) {
  if (id === null || id === undefined) return;
  const activeId = state.ids[state.active];
  try {
    const ids = toggleFrame(state.ids, id, state.grid.count);
    const newIndex = ids.includes(activeId) && activeId !== id ? ids.indexOf(activeId) : Math.max(0, Math.min(state.active, ids.length - 1));
    sequenceMessage = null;
    exportMessage = null;
    replaceSequence(ids, ids.includes(id) ? ids.indexOf(id) : newIndex);
    renderNotes();
  } catch (error) {
    sequenceMessage = {value:error, error:true};
    renderNotes();
  }
}

function updatePreview(force = false) {
  const id = state.ids[state.active];
  $('frame-counter').textContent = id === undefined ? '—' : `${padId(state.active + 1)} / ${padId(state.ids.length)}`;
  $('empty-animation').hidden = id !== undefined;
  animationCanvas.hidden = id === undefined;
  if (id === undefined) {
    animationId = null;
    return;
  }
  for (const [index, btn] of [...strip.children].entries()) {
    if (btn.classList.contains('frame-thumb')) btn.setAttribute('aria-pressed', String(index === state.active));
  }
  if (animationId === id && !force) return;
  animationId = id;
  const {x, y, width, height} = rectFor(state.grid, id);
  const scale = Math.max(.001, Math.min((animationStage.clientWidth - 14) / width, (animationStage.clientHeight - 8) / height, 8));
  const renderedW = Math.max(1, Math.round(width * scale)), renderedH = Math.max(1, Math.round(height * scale));
  const ratio = Math.min(devicePixelRatio || 1, 2);
  animationCanvas.style.width = `${renderedW}px`;
  animationCanvas.style.height = `${renderedH}px`;
  animationCanvas.width = Math.max(1, Math.round(renderedW * ratio));
  animationCanvas.height = Math.max(1, Math.round(renderedH * ratio));
  animationCtx.imageSmoothingEnabled = false;
  animationCtx.drawImage(sourceCanvas, x, y, width, height, 0, 0, animationCanvas.width, animationCanvas.height);
}

function syncControls() {
  const count = state.ids.length;
  $('select-all').disabled = count === Math.min(state.grid?.count ?? 0, LIMITS.selected);
  $('clear').disabled = !count;
  $('remove-frame').disabled = !count;
  $('move-left').disabled = !count || state.active === 0;
  $('move-right').disabled = !count || state.active >= count - 1;
  $('prev').disabled = count < 2;
  $('next').disabled = count < 2;
  $('play').disabled = count < 2;
  $('play-icon').setAttribute('href', state.playing ? '#i-pause' : '#i-play');
  const label = state.playing ? t('Pause', 'Пауза') : t('Play', 'Воспроизвести');
  $('play').setAttribute('aria-label', label);
  $('play').title = label;
  for (const id of ['export-json', 'export-frame', 'export-contact']) $(id).disabled = !count;
}

function stopPlayback() {
  cancelAnimationFrame(scheduledFrame);
  if (state.playing) {
    state.playing = false;
    syncControls();
  }
}

function play() {
  if (state.ids.length < 2) return;
  state.playing = true;
  state.startTime = performance.now();
  state.startIndex = state.active;
  syncControls();
  scheduledFrame = requestAnimationFrame(tick);
}

function tick(timestamp) {
  if (!state.playing) return;
  const index = loopIndex(timestamp - state.startTime, state.fps, state.ids.length, state.startIndex);
  if (index !== state.active) {
    state.active = index;
    updatePreview();
    syncControls();
  }
  scheduledFrame = requestAnimationFrame(tick);
}

function setActive(index) {
  stopPlayback();
  state.active = index;
  updatePreview();
  syncControls();
}

function reorderTo(from, to) {
  if (from === to || to < 0 || to >= state.ids.length) return;
  const activeId = state.ids[state.active];
  const next = moveFrame(state.ids, from, to);
  replaceSequence(next, next.indexOf(activeId));
}

function exportStem() {
  return state.source.name.replace(/\.png$/i, '').replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '').slice(0, 80) || 'sprites';
}

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}
function encodeCanvas(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob) resolve(blob); else reject(new Error('PNG encode failed.'));
  }, 'image/png'));
}

async function exportContent(kind) {
  try {
    if (!state.ids.length) return;
    const stem = exportStem();
    if (kind === 'json') {
      const result = coordinates(state.source, state.grid, state.ids, state.fps);
      saveBlob(new Blob([JSON.stringify(result, null, 2) + '\n'], {type: 'application/json'}), `${stem}.frames.json`);
    } else {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      let filename;
      if (kind === 'frame') {
        const {id, x, y, width, height} = rectFor(state.grid, state.ids[state.active]);
        canvas.width = width; canvas.height = height;
        ctx.drawImage(sourceCanvas, x, y, width, height, 0, 0, width, height);
        filename = `${stem}.frame-${padId(id + 1)}.png`;
      } else {
        const layout = contactLayout(state.grid, state.ids);
        canvas.width = layout.width; canvas.height = layout.height;
        for (const [index, id] of state.ids.entries()) {
          const {x, y, width, height} = rectFor(state.grid, id);
          ctx.drawImage(sourceCanvas, x, y, width, height,
            index % layout.cols * width, Math.floor(index / layout.cols) * height, width, height);
        }
        filename = `${stem}.contact.png`;
      }
      const blob = await encodeCanvas(canvas);
      saveBlob(blob, filename);
      canvas.width = canvas.height = 1;
    }
    exportMessage = {value: ['Download started.', 'Загрузка началась.']};
  } catch (error) {
    exportMessage = {value: error, error: true};
  }
  renderNotes();
}

$('open-button').addEventListener('click', () => $('file-input').click());
$('demo-button').addEventListener('click', openDemo);
$('file-input').addEventListener('change', event => {
  const file = event.target.files?.[0];
  event.target.value = '';
  void openFile(file);
});
$('lang-button').addEventListener('click', () => {
  toggleLanguage();
  setLanguage();
});
$('zoom-out').addEventListener('click', () => changeZoom(0.8));
$('zoom-in').addEventListener('click', () => changeZoom(1.25));
$('zoom-fit').addEventListener('click', () => { state.fit = true; layoutSheet(true); });

sheet.addEventListener('click', event => {
  const bounds = sheet.getBoundingClientRect();
  const id = frameAt(state.grid, (event.clientX - bounds.left) / bounds.width * state.source.width,
    (event.clientY - bounds.top) / bounds.height * state.source.height);
  if (id !== null) {
    state.cursor = id;
    pickFrame(id);
  }
});
viewport.addEventListener('focus', () => { state.focusOnSheet = true; renderOverlay(); });
viewport.addEventListener('blur', () => { state.focusOnSheet = false; renderOverlay(); });
viewport.addEventListener('keydown', event => {
  if (!state.grid || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const {count, columns, rows} = state.grid;
  const current = state.cursor ?? 0;
  const row = Math.floor(current / columns), col = current % columns;
  const keys = {
    ArrowLeft: row * columns + Math.max(0, col - 1),
    ArrowRight: row * columns + Math.min(columns - 1, col + 1),
    ArrowUp: Math.max(0, row - 1) * columns + col,
    ArrowDown: Math.min(rows - 1, row + 1) * columns + col,
    Home: 0, End: count - 1,
  };
  if (Object.hasOwn(keys, event.key)) {
    event.preventDefault();
    updateOverlayCursor(keys[event.key]);
    const cell = rectFor(state.grid, state.cursor);
    // Reveal the cursor, rather than scrolling the entire page.
    const left = sheet.offsetLeft + cell.x / state.source.width * state.sheetW;
    const top = sheet.offsetTop + cell.y / state.source.height * state.sheetH;
    if (left < viewport.scrollLeft + 5 || left + cell.width * state.zoom > viewport.scrollLeft + viewport.clientWidth - 5) {
      viewport.scrollLeft = left - viewport.clientWidth / 2;
    }
    if (top < viewport.scrollTop + 5 || top + cell.height * state.zoom > viewport.scrollTop + viewport.clientHeight - 5) {
      viewport.scrollTop = top - viewport.clientHeight / 2;
    }
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    pickFrame(current);
  }
});

const sheetPanel = document.querySelector('.sheet-panel');
let dragDepth = 0;
function isFileDrag(event) { return [...(event.dataTransfer?.types ?? [])].includes('Files'); }
sheetPanel.addEventListener('dragenter', event => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  dragDepth++;
  sheetPanel.classList.add('dragging');
});
sheetPanel.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) sheetPanel.classList.remove('dragging');
});
sheetPanel.addEventListener('dragover', event => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
});
sheetPanel.addEventListener('drop', event => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  dragDepth = 0;
  sheetPanel.classList.remove('dragging');
  if (event.dataTransfer.files.length !== 1) {
    importMessage = {value: ['Open one PNG at a time.', 'Перетащи один PNG-файл за раз.'], error: true};
    renderNotes();
    return;
  }
  void openFile(event.dataTransfer.files[0]);
});
// Dropping outside the import area never navigates the tab.
document.addEventListener('dragover', event => { if (isFileDrag(event)) event.preventDefault(); });
document.addEventListener('drop', event => { if (isFileDrag(event)) event.preventDefault(); });

$('grid-form').addEventListener('submit', event => {
  event.preventDefault();
  const fields = new FormData(event.currentTarget);
  const config = Object.fromEntries([...fields].map(([key, value]) => [key, Number(value)]));
  try {
    const grid = makeGrid(state.source, config);
    const changed = Object.entries(config).some(([key, value]) => state.grid[key] !== value);
    state.grid = grid;
    if (changed) {
      state.cursor = 0;
      sequenceMessage = null;
      exportMessage = null;
      replaceSequence([]);
    }
    gridMessage = {value: changed ? labels.changedGrid : labels.defaultGrid};
    renderCaption();
  } catch (error) {
    gridMessage = {value: error, error: true};
  }
  renderNotes();
});
$('select-all').addEventListener('click', () => {
  const n = Math.min(state.grid.count, LIMITS.selected);
  replaceSequence(Array.from({length:n}, (_, i) => i));
  sequenceMessage = state.grid.count > n ? {
    value: ['First 256 frames selected (sequence limit).', 'Выбраны первые 256 кадров (лимит последовательности).'],
  } : null;
  renderNotes();
});
$('clear').addEventListener('click', () => { replaceSequence([]); sequenceMessage = null; renderNotes(); });
$('remove-frame').addEventListener('click', () => pickFrame(state.ids[state.active]));
$('move-left').addEventListener('click', () => reorderTo(state.active, state.active - 1));
$('move-right').addEventListener('click', () => reorderTo(state.active, state.active + 1));
strip.addEventListener('click', event => {
  const btn = event.target.closest('.frame-thumb');
  if (!btn) return;
  const index = state.ids.indexOf(Number(btn.dataset.frame));
  if (index >= 0) setActive(index);
});
strip.addEventListener('dragstart', event => {
  const btn = event.target.closest('.frame-thumb');
  if (!btn) return;
  draggingThumb = Number(btn.dataset.frame);
  event.dataTransfer.setData('text/plain', btn.dataset.frame);
  event.dataTransfer.effectAllowed = 'move';
});
strip.addEventListener('dragend', () => {
  draggingThumb = null;
  strip.querySelectorAll('.drag-over').forEach(node => node.classList.remove('drag-over'));
});
strip.addEventListener('dragover', event => {
  const btn = event.target.closest('.frame-thumb');
  if (!btn || draggingThumb === null) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  strip.querySelectorAll('.drag-over').forEach(node => { if (node !== btn) node.classList.remove('drag-over'); });
  btn.classList.add('drag-over');
});
strip.addEventListener('dragleave', event => {
  const btn = event.target.closest('.frame-thumb');
  if (btn && !btn.contains(event.relatedTarget)) btn.classList.remove('drag-over');
});
strip.addEventListener('drop', event => {
  const btn = event.target.closest('.frame-thumb');
  if (!btn || draggingThumb === null) return;
  event.preventDefault();
  const from = state.ids.indexOf(draggingThumb);
  const to = state.ids.indexOf(Number(btn.dataset.frame));
  reorderTo(from, to);
  draggingThumb = null;
  strip.querySelectorAll('.drag-over').forEach(node => node.classList.remove('drag-over'));
});

$('prev').addEventListener('click', () => setActive((state.active + state.ids.length - 1) % state.ids.length));
$('next').addEventListener('click', () => setActive((state.active + 1) % state.ids.length));
$('play').addEventListener('click', () => state.playing ? stopPlayback() : play());
$('fps').addEventListener('change', event => {
  const value = Number(event.target.value);
  const next = !event.target.value || !Number.isFinite(value) ? state.fps : Math.min(LIMITS.fpsMax, Math.max(LIMITS.fpsMin, Math.round(value)));
  stopPlayback();
  state.fps = next;
  event.target.value = String(next);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) stopPlayback(); });
$('export-json').addEventListener('click', () => { void exportContent('json'); });
$('export-frame').addEventListener('click', () => { void exportContent('frame'); });
$('export-contact').addEventListener('click', () => { void exportContent('contact'); });
new ResizeObserver(() => {
  if (viewLayoutQueued || !state.grid) return;
  viewLayoutQueued = true;
  requestAnimationFrame(() => { viewLayoutQueued = false; layoutSheet(); updatePreview(true); });
}).observe(viewport);
new ResizeObserver(() => { if (state.grid) updatePreview(true); }).observe(animationStage);
applyLanguage();
openDemo();

// HTTPS/localhost only. Processing still works without a worker or browser storage.
if (navigator.serviceWorker && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js', {scope:'./', updateViaCache:'none'}).catch(() => {});
}
