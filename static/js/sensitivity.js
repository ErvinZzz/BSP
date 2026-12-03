/* Body-queried vision: one block per task, each looping its episode with the sensitivity maps at the denoiser input
   of the models in the data (rows) for its body parts (columns). Where the card is wide enough, the tasks' blocks stand
   side by side as one table, with the models' names once at its left; otherwise they are stacked. */
(function () {
  "use strict";
  const data = window.BSP_SENSITIVITY;
  const host = document.getElementById("sensitivity");
  if (!data || !host) return;
  const HELD = "This browser is holding playback back. Click the panels to start it.";
  const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const notes = new Map();   // what is still loading or went wrong, by source
  let started = false, stopped = lessMotion.matches;   // stopped by the reader, or for less motion
  window.BSP_SENSITIVITY_MAPS = window.BSP_SENSITIVITY_MAPS || Object.create(null);

  // Same colour stops as the paper's maps; byte b of a map is drawn as colour(b / 255), zero included (the darkest stop).
  const stops = [[0,0,4],[28,16,68],[79,18,123],[129,37,129],[181,54,122],[229,80,100],[251,135,97],[254,194,135],[252,253,191]];
  const lut = new Uint8ClampedArray(256 * 4);
  for (let b = 0; b < 256; b++) {
    const position = b / 255 * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(position)), f = position - i;
    for (let c = 0; c < 3; c++) lut[b * 4 + c] = Math.round(stops[i][c] + (stops[i + 1][c] - stops[i][c]) * f);
    lut[b * 4 + 3] = 255;
  }
  // Safari may carry out a canvas-to-canvas copy later than the script asks for it, reading the source as it is by
  // then. A scratch canvas shared by several panels would by then hold the last panel's map, and every panel would
  // show that one map. So each panel has its own map canvas, and each task its own frame canvas.
  function scratch(size) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    return canvas;
  }

  function node(tag, className, text) {
    const result = document.createElement(tag);
    if (className) result.className = className;
    if (text !== undefined) result.textContent = text;
    return result;
  }

  // The position in the map file of each model's part, so the panels follow the index, not the file's order.
  const position = new Map(data.series.map((entry, s) => [`${entry.model}/${entry.part}`, s]));
  const cellsMissing = data.models.some(model => data.parts.some(part => !position.has(`${model.id}/${part.id}`)));
  if (cellsMissing) return;

  const player = node("div", "sensitivity-player");
  const grid = node("div", "sensitivity-grid");
  // The table's shape comes from the data: one column per part in each task's group, one row per model. Side by side,
  // the columns are the names' column, then each task's group of parts, with a spacer between two groups.
  const P = data.parts.length, T = data.tasks.length;
  const group = `repeat(${P}, minmax(0, 1fr))`;
  grid.style.setProperty("--parts", String(P));
  grid.style.setProperty("--models", String(data.models.length));
  grid.style.setProperty("--paired-columns", `var(--label-column) ${data.tasks.map(() => group).join(" var(--group-spacer) ")}`);
  const status = node("p", "episode-status"); status.setAttribute("role", "status");
  // The play button sits in the table's top-left corner, above the models' names (on a phone: at the card's top right).
  const toggle = node("button", "viewer-play");
  toggle.type = "button";
  toggle.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path/></svg>';
  player.append(toggle, grid, status);
  host.append(player);

  function modelName(model) {
    return node("p", model.own ? "model-name is-ours" : "model-name", model.label);
  }
  // Side by side, the models' names stand once, in the left column; it is hidden while the blocks are stacked.
  const names = node("div", "sensitivity-models");
  names.append(node("span", "sensitivity-corner"));
  data.models.forEach(model => names.append(modelName(model)));
  grid.append(names);

  const rows = data.tasks.map((task, t) => {
    const row = { task, index: 0, maps: null, loading: false, blob: null, visible: false, videoCallback: null, animation: null, panels: [] };
    row.frame = scratch(data.crop);   // the task's video frame is drawn here once, then copied under each of its panels
    row.frameContext = row.frame.getContext("2d");
    const video = row.video = node("video", "episode-source");
    video.muted = true; video.loop = true; video.playsInline = true; video.preload = "auto";
    video.setAttribute("muted", ""); video.setAttribute("playsinline", "");
    video.setAttribute("aria-hidden", "true"); video.tabIndex = -1;
    player.append(video);

    // A task's block: its name over its group of parts, the part names, then each model's name and its panels.
    const block = row.block = node("section", "sensitivity-task");
    block.style.setProperty("--paired-column", `${2 + t * (P + 1)} / span ${P}`);   // its group's columns, side by side
    const name = node("h4", "task-name");   // a long task name may wrap where a capital follows a small letter
    let word = "";
    for (const letter of task.label) {
      if (/[A-Z]/.test(letter) && /[a-z0-9]$/.test(word)) { name.append(word, document.createElement("wbr")); word = ""; }
      word += letter;
    }
    name.append(word);
    name.id = `sensitivity-${task.id}`;
    block.setAttribute("aria-labelledby", name.id);
    block.append(name, node("span", "sensitivity-corner"));
    for (const part of data.parts) block.append(node("p", "series-name", part.label));
    for (const model of data.models) {
      block.append(modelName(model));
      for (const part of data.parts) {
        const figure = node("figure", model.own ? "sensitivity-panel is-ours" : "sensitivity-panel");
        const media = node("div", "episode-media");
        const canvas = node("canvas", "map-canvas"); canvas.width = canvas.height = data.crop;
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", `${task.label}, ${model.label}, ${part.label}: sensitivity over the head-camera view`);
        media.append(canvas);
        figure.append(media);
        block.append(figure);
        const patches = scratch(data.patch_grid), patchContext = patches.getContext("2d");
        row.panels.push({ ctx: canvas.getContext("2d"), series: position.get(`${model.id}/${part.id}`),
                          patches, patchContext, patchImage: patchContext.createImageData(data.patch_grid, data.patch_grid) });
      }
    }
    grid.append(block);

    video.addEventListener("loadeddata", () => {
      if (!seekable(video) && refetch(row)) return;   // the copy in memory reports here again
      present(row, video.currentTime);
      sync();
    });
    video.addEventListener("seeked", () => present(row, video.currentTime));
    video.addEventListener("play", () => schedule(row));
    video.addEventListener("playing", () => report("held", ""));
    video.addEventListener("pause", () => cancel(row));
    video.addEventListener("play", showState); video.addEventListener("pause", showState);
    video.addEventListener("error", () => { if (!refetch(row)) report(`${task.id} video`, `${task.label}: episode video unavailable.`); });
    return row;
  });

  function report(source, text) {
    if (text) notes.set(source, text); else notes.delete(source);
    status.textContent = [...new Set(notes.values())].join(" ");
  }

  async function decompress(encoded) {
    const binary = atob(encoded), bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  }

  // One classic script per task, so the maps also load from file://. A failed load is tried again on a click.
  function showMaps(row) {
    if (!started || row.maps || row.loading) return;
    const task = row.task, source = `${task.id} maps`;
    row.loading = true;
    report(source, "Loading sensitivity maps…");
    new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = task.maps;
      script.async = true;
      script.onerror = () => { script.remove(); reject(new Error("could not be loaded; click the panels to try again")); };
      script.onload = async () => {
        script.remove();
        const encoded = window.BSP_SENSITIVITY_MAPS[task.id];
        delete window.BSP_SENSITIVITY_MAPS[task.id];
        try {
          if (typeof encoded !== "string") throw new Error("are missing from their file");
          if (typeof DecompressionStream === "undefined") throw new Error("cannot be read by this browser; use a current one");
          const bytes = await decompress(encoded).catch(() => { throw new Error("could not be read"); });
          const count = data.series.length, size = task.n_frames * 256;
          if (bytes.length !== count * size) throw new Error("have the wrong size");
          if (data.delta) {  // frames are stored as differences from the previous frame of the same series
            for (let s = 0; s < count; s++) {
              for (let i = s * size + 256; i < (s + 1) * size; i++) bytes[i] = bytes[i] + bytes[i - 256];
            }
          }
          resolve(Array.from({ length: count }, (_, s) => bytes.subarray(s * size, (s + 1) * size)));
        } catch (error) { reject(error); }
      };
      document.head.append(script);
    }).then(result => {
      row.maps = result; row.loading = false; report(source, ""); draw(row);
    }).catch(error => {
      row.loading = false; report(source, `${task.label}: the sensitivity maps ${error.message}.`);
    });
  }

  function drawPanel(panel, frame, map) {
    const ctx = panel.ctx, pixels = panel.patchImage.data;
    for (let p = 0; p < 256; p++) {
      const b = map[p] * 4;
      pixels[p * 4] = lut[b]; pixels[p * 4 + 1] = lut[b + 1]; pixels[p * 4 + 2] = lut[b + 2]; pixels[p * 4 + 3] = lut[b + 3];
    }
    panel.patchContext.putImageData(panel.patchImage, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 1;
    ctx.drawImage(frame, 0, 0);
    ctx.globalAlpha = 0.55;
    ctx.drawImage(panel.patches, 0, 0, data.crop, data.crop);
    ctx.globalAlpha = 1;
  }

  function draw(row) {
    if (!row.maps || row.video.readyState < 2 || row.video.seeking) return;
    row.frameContext.drawImage(row.video, 0, 0, data.crop, data.crop);
    const at = row.index * 256;
    for (const panel of row.panels) drawPanel(panel, row.frame, row.maps[panel.series].subarray(at, at + 256));
  }

  function present(row, time) {
    if (row.video.seeking || row.video.readyState < 2) return;
    row.index = Math.min(row.task.n_frames - 1, Math.max(0, Math.floor(time * data.fps + 1e-7)));
    draw(row);
  }

  function schedule(row) {
    const video = row.video;
    if (video.paused) return;
    if (typeof video.requestVideoFrameCallback === "function") {
      if (row.videoCallback !== null) return;
      row.videoCallback = video.requestVideoFrameCallback((_, metadata) => { row.videoCallback = null; present(row, metadata.mediaTime); schedule(row); });
    } else if (row.animation === null) {
      row.animation = requestAnimationFrame(() => { row.animation = null; present(row, video.currentTime); schedule(row); });
    }
  }

  function cancel(row) {
    if (row.videoCallback !== null) row.video.cancelVideoFrameCallback(row.videoCallback);
    if (row.animation !== null) cancelAnimationFrame(row.animation);
    row.videoCallback = row.animation = null;
  }

  // Like the rollout clips, every task loops while its block is on screen and waits while it is not, or while the
  // reader stopped it. A press of play starts every task at once, which also works where the browser held them back.
  function sync(pressed) {
    if (!started) return;
    for (const row of rows) {
      if ((row.visible || pressed) && !stopped) row.video.play().catch(error => { if (error.name === "NotAllowedError") report("held", HELD); showState(); });
      else row.video.pause();
    }
    showState();
  }

  // The play button shows what the videos are doing, so it offers play wherever they stand still.
  function showState() {
    const paused = rows.every(row => row.video.paused), name = paused ? "Play" : "Pause";
    toggle.setAttribute("aria-pressed", String(paused));
    toggle.setAttribute("aria-label", name);
    toggle.title = name;
    toggle.querySelector("path").setAttribute("d", paused ? "M6.5 4v12l9.5-6z" : "M5.5 4h3v12h-3zm6 0h3v12h-3z");
  }

  // A server without range requests lets a video play but not seek, so it could not loop, and some browsers refuse
  // it outright. The file is then fetched whole, once, and played from memory.
  function seekable(video) {
    const ranges = video.seekable;
    return ranges.length > 0 && ranges.end(ranges.length - 1) >= video.duration - 0.5;
  }
  function refetch(row) {
    if (row.blob !== null || !/^https?:$/.test(location.protocol) || typeof fetch !== "function") return false;
    row.blob = "";
    fetch(row.task.video).then(response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.blob();
    }).then(result => {
      row.blob = URL.createObjectURL(result);
      row.video.src = row.blob;
    }).catch(() => report(`${row.task.id} video`, `${row.task.label}: episode video unavailable.`));
    return true;
  }

  // Nothing downloads until the viewer is close to the screen; then every task's video and maps.
  function start() {
    if (started) return;
    started = true;
    for (const row of rows) { row.video.src = row.task.video; showMaps(row); }
    sync();
  }
  // The one thing a click does: start what the browser held back, and fetch again what failed to load.
  grid.addEventListener("click", () => {
    if (!started) return;
    rows.forEach(showMaps);
    sync();
  });
  toggle.addEventListener("click", () => { stopped = !rows.every(row => row.video.paused); sync(true); });
  lessMotion.addEventListener("change", () => { if (lessMotion.matches) { stopped = true; sync(); } });
  showState();
  // The tasks stand side by side where the card holds all their groups in one row with panels at least --paired-min
  // wide (sizes from the stylesheet), and where rows can line up across the blocks (subgrid); otherwise they are stacked.
  const canPair = T > 1 && typeof CSS !== "undefined" && CSS.supports("grid-template-rows", "subgrid");
  function arrange() {
    const style = getComputedStyle(grid), size = name => parseFloat(style.getPropertyValue(name)) || 0;
    const room = grid.clientWidth - size("--label-column") - (T - 1) * size("--group-spacer") - (T * P + T - 1) * size("--tile-gap");
    grid.classList.toggle("is-paired", canPair && room / (T * P) >= size("--paired-min"));
  }
  arrange();
  if ("ResizeObserver" in window) new ResizeObserver(arrange).observe(grid);
  else window.addEventListener("resize", arrange);
  if ("IntersectionObserver" in window) {
    const approach = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { approach.disconnect(); start(); }
    }, { rootMargin: "600px 0px" });
    approach.observe(host);
    // Each task's block plays while a part of it is on screen.
    const watch = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const row = rows.find(candidate => candidate.block === entry.target);
        if (row) row.visible = entry.isIntersecting;
      }
      sync();
    }, { threshold: 0.15 });
    rows.forEach(row => watch.observe(row.block));
  } else {
    rows.forEach(row => { row.visible = true; });
    start();
  }
})();
