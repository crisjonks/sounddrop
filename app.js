(() => {
  "use strict";

  const SYMBOL_SECONDS = 0.018;
  const TONE_BASE = 900;
  const TONE_STEP = 165;
  const LEADER_HZ = 700;
  const LEADER_SECONDS = 0.6;
  const LEADER_GAP = 0.12;
  const TRAINING_COUNT = 40;
  const PILOT_INTERVAL = 256;
  const PILOT_COUNT = 8;
  const SYNC = [12, 3, 10, 5];
  const HEADER_BYTES = 13;
  const MAX_IMAGE_BYTES = 40_000;
  const SETTINGS = {
    quick: { edge: 128, quality: 0.45 },
    balanced: { edge: 200, quality: 0.52 },
    clear: { edge: 320, quality: 0.6 }
  };
  const tones = Array.from({ length: 16 }, (_, i) => TONE_BASE + TONE_STEP * i);
  const $ = (id) => document.getElementById(id);
  const refs = {
    sendTab: $("sendTab"), receiveTab: $("receiveTab"), sendPane: $("sendPane"), receivePane: $("receivePane"),
    imageInput: $("imageInput"), dropzone: $("dropzone"), dropTitle: $("dropTitle"), dropSubtitle: $("dropSubtitle"),
    selectedImage: $("selectedImage"), imagePreview: $("imagePreview"), selectedName: $("selectedName"), selectedMeta: $("selectedMeta"),
    removeImage: $("removeImage"), qualitySelect: $("qualitySelect"), sendButton: $("sendButton"), cancelSend: $("cancelSend"),
    sendState: $("sendState"), sendStateTitle: $("sendStateTitle"), sendStateTime: $("sendStateTime"), sendStateDetail: $("sendStateDetail"),
    sendProgress: $("sendProgress"), sendPercent: $("sendPercent"), receiveButton: $("receiveButton"), listenMeter: $("listenMeter"),
    listenStatus: $("listenStatus"), listenClock: $("listenClock"), receiveResult: $("receiveResult"), receivedImage: $("receivedImage"),
    resultDetail: $("resultDetail"), downloadImage: $("downloadImage"), receiveError: $("receiveError"), toast: $("toast")
  };

  let selectedFile = null;
  let preparedImage = null;
  let previewUrl = null;
  let activeSend = null;
  let activeReceive = null;
  let receivedUrl = null;
  let toastTimer = null;

  function toast(message) {
    refs.toast.textContent = message;
    refs.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => refs.toast.classList.remove("show"), 2800);
  }

  function setMode(mode) {
    const sending = mode === "send";
    refs.sendTab.classList.toggle("active", sending);
    refs.receiveTab.classList.toggle("active", !sending);
    refs.sendTab.setAttribute("aria-selected", String(sending));
    refs.receiveTab.setAttribute("aria-selected", String(!sending));
    refs.sendPane.hidden = !sending;
    refs.receivePane.hidden = sending;
    refs.sendPane.classList.toggle("active", sending);
    refs.receivePane.classList.toggle("active", !sending);
  }

  refs.sendTab.addEventListener("click", () => setMode("send"));
  refs.receiveTab.addEventListener("click", () => setMode("receive"));

  function formatBytes(size) {
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  }

  function formatClock(seconds) {
    const value = Math.max(0, Math.floor(seconds));
    const minutes = Math.floor(value / 60);
    const remainder = String(value % 60).padStart(2, "0");
    return `${minutes}:${remainder}`;
  }

  function compressionSettings() {
    return SETTINGS[refs.qualitySelect.value] || SETTINGS.balanced;
  }

  function blobFromCanvas(canvas, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("This image could not be prepared.")), "image/jpeg", quality);
    });
  }

  async function prepareImage(file) {
    if (!file || !file.type.startsWith("image/")) throw new Error("Choose an image file to send.");
    refs.sendButton.disabled = true;
    refs.sendButton.querySelector("span").textContent = "Preparing image…";
    const bitmap = await createImageBitmap(file);
    const { edge, quality } = compressionSettings();
    const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await blobFromCanvas(canvas, quality);
    if (blob.size > MAX_IMAGE_BYTES) throw new Error("This image is too large to send quickly. Choose Small or crop it first.");
    return { blob, width, height };
  }

  function updateSelection(file) {
    selectedFile = file;
    preparedImage = null;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(file);
    refs.imagePreview.src = previewUrl;
    refs.selectedName.textContent = file.name;
    refs.selectedMeta.textContent = `${formatBytes(file.size)} original · preparing a compact JPEG`;
    refs.selectedImage.classList.remove("hidden");
    refs.dropzone.classList.add("hidden");
    prepareImage(file).then((prepared) => {
      if (selectedFile !== file) return;
      preparedImage = prepared;
      refs.selectedMeta.textContent = `${prepared.width} × ${prepared.height} · ${formatBytes(prepared.blob.size)} · about ${estimatedMinutes(prepared.blob.size)} min`;
      refs.sendButton.disabled = false;
      refs.sendButton.querySelector("span").textContent = "Play transfer sound";
    }).catch((error) => {
      if (selectedFile !== file) return;
      refs.selectedMeta.textContent = error.message;
      refs.sendButton.querySelector("span").textContent = "Play transfer sound";
      toast(error.message);
    });
  }

  function estimatedSeconds(payloadBytes) {
    const bytes = HEADER_BYTES + payloadBytes + 4;
    const dataSymbols = bytes * 2;
    const pilotGroups = Math.floor((dataSymbols - 1) / PILOT_INTERVAL);
    const symbolCount = TRAINING_COUNT + SYNC.length + dataSymbols + pilotGroups * PILOT_COUNT;
    return 0.25 + LEADER_SECONDS + LEADER_GAP + symbolCount * SYMBOL_SECONDS + 0.05;
  }

  function estimatedMinutes(payloadBytes) {
    return Math.max(1, Math.ceil(estimatedSeconds(payloadBytes) / 60));
  }

  refs.imageInput.addEventListener("change", (event) => {
    const [file] = event.target.files || [];
    if (file) updateSelection(file);
  });
  refs.removeImage.addEventListener("click", () => {
    selectedFile = null;
    preparedImage = null;
    refs.imageInput.value = "";
    refs.selectedImage.classList.add("hidden");
    refs.dropzone.classList.remove("hidden");
    refs.sendButton.disabled = true;
    refs.sendButton.querySelector("span").textContent = "Play transfer sound";
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
  });
  refs.qualitySelect.addEventListener("change", () => {
    if (selectedFile) updateSelection(selectedFile);
  });
  ["dragenter", "dragover"].forEach((type) => refs.dropzone.addEventListener(type, (event) => {
    event.preventDefault();
    refs.dropzone.classList.add("dragging");
  }));
  ["dragleave", "drop"].forEach((type) => refs.dropzone.addEventListener(type, (event) => {
    event.preventDefault();
    refs.dropzone.classList.remove("dragging");
  }));
  refs.dropzone.addEventListener("drop", (event) => {
    const [file] = event.dataTransfer.files || [];
    if (file) updateSelection(file);
  });

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc ^= bytes[i];
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function makePacket(prepared) {
    const imageBytes = new Uint8Array(prepared.blob.size);
    return prepared.blob.arrayBuffer().then((buffer) => {
      imageBytes.set(new Uint8Array(buffer));
      const packet = new Uint8Array(HEADER_BYTES + imageBytes.length + 4);
      packet.set([0x53, 0x44, 0x31, 0x21, 2], 0); // SD1!, protocol version 2
      packet[5] = prepared.width & 0xff;
      packet[6] = prepared.width >>> 8;
      packet[7] = prepared.height & 0xff;
      packet[8] = prepared.height >>> 8;
      const length = imageBytes.length;
      packet[9] = length & 0xff;
      packet[10] = (length >>> 8) & 0xff;
      packet[11] = (length >>> 16) & 0xff;
      packet[12] = (length >>> 24) & 0xff;
      packet.set(imageBytes, HEADER_BYTES);
      const checksum = crc32(packet.subarray(0, HEADER_BYTES + imageBytes.length));
      const crcOffset = HEADER_BYTES + imageBytes.length;
      packet[crcOffset] = checksum & 0xff;
      packet[crcOffset + 1] = (checksum >>> 8) & 0xff;
      packet[crcOffset + 2] = (checksum >>> 16) & 0xff;
      packet[crcOffset + 3] = (checksum >>> 24) & 0xff;
      return packet;
    });
  }

  function bytesToNibbles(bytes) {
    const dataCount = bytes.length * 2;
    const pilotGroups = Math.floor((dataCount - 1) / PILOT_INTERVAL);
    const nibbles = new Uint8Array(TRAINING_COUNT + SYNC.length + dataCount + pilotGroups * PILOT_COUNT);
    for (let i = 0; i < TRAINING_COUNT; i++) nibbles[i] = i % 2 ? 15 : 0;
    nibbles.set(SYNC, TRAINING_COUNT);
    let cursor = TRAINING_COUNT + SYNC.length;
    let dataSymbols = 0;
    for (const byte of bytes) {
      nibbles[cursor++] = byte >>> 4;
      nibbles[cursor++] = byte & 0x0f;
      dataSymbols += 2;
      if (dataSymbols < dataCount && dataSymbols % PILOT_INTERVAL === 0) {
        for (let pilot = 0; pilot < PILOT_COUNT; pilot++) nibbles[cursor++] = pilot % 2 ? 15 : 0;
      }
    }
    return nibbles;
  }

  async function startSending() {
    if (!preparedImage || activeSend) return;
    if (!("AudioContext" in window) && !("webkitAudioContext" in window)) {
      toast("This browser cannot play the transfer tones.");
      return;
    }
    refs.sendButton.disabled = true;
    refs.sendState.classList.remove("hidden");
    refs.sendStateTitle.textContent = "Packing image data…";
    refs.sendStateDetail.textContent = `${formatBytes(preparedImage.blob.size)} image data`;
    refs.sendProgress.style.width = "0%";
    refs.sendPercent.textContent = "0%";
    let context = null;
    try {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      context = new AudioCtor();
      await context.resume();
      const packet = await makePacket(preparedImage);
      const nibbles = bytesToNibbles(packet);
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      gain.gain.setValueAtTime(0, context.currentTime);
      oscillator.connect(gain);
      gain.connect(context.destination);
      const startAt = context.currentTime + 0.2;
      const leaderAt = startAt + 0.25;
      const dataAt = leaderAt + LEADER_SECONDS + LEADER_GAP;
      gain.gain.setValueAtTime(0.0001, leaderAt);
      gain.gain.linearRampToValueAtTime(0.62, leaderAt + 0.008);
      oscillator.frequency.setValueAtTime(LEADER_HZ, leaderAt);
      gain.gain.setValueAtTime(0.0001, leaderAt + LEADER_SECONDS);
      for (let i = 0; i < nibbles.length; i++) {
        const at = dataAt + i * SYMBOL_SECONDS;
        oscillator.frequency.setValueAtTime(tones[nibbles[i]], at);
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.linearRampToValueAtTime(0.62, at + 0.002);
        gain.gain.setValueAtTime(0.62, at + 0.015);
        gain.gain.linearRampToValueAtTime(0.0001, at + 0.017);
        gain.gain.setValueAtTime(0, at + SYMBOL_SECONDS);
      }
      const endsAt = dataAt + nibbles.length * SYMBOL_SECONDS + 0.04;
      oscillator.start(leaderAt);
      oscillator.stop(endsAt);
      activeSend = { context, oscillator, startAt: dataAt, endsAt, dataSymbols: nibbles.length, timer: null };
      refs.cancelSend.classList.remove("hidden");
      refs.sendStateTitle.textContent = "Playing the image";
      refs.sendStateDetail.textContent = `${formatBytes(preparedImage.blob.size)} · keep both phones nearby`;
      activeSend.timer = setInterval(updateSendProgress, 100);
      updateSendProgress();
    } catch (error) {
      console.error(error);
      await cleanSend();
      if (context) {
        try { await context.close(); } catch (_) { /* context may already be closed */ }
      }
      refs.sendState.classList.add("hidden");
      refs.cancelSend.classList.add("hidden");
      refs.sendButton.disabled = false;
      toast("Could not start audio. Tap again and allow sound playback.");
    }
  }

  function updateSendProgress() {
    if (!activeSend) return;
    const now = activeSend.context.currentTime;
    const progress = Math.max(0, Math.min(1, (now - activeSend.startAt) / (activeSend.endsAt - activeSend.startAt)));
    refs.sendProgress.style.width = `${Math.round(progress * 100)}%`;
    refs.sendPercent.textContent = `${Math.round(progress * 100)}%`;
    const total = activeSend.endsAt - activeSend.startAt;
    refs.sendStateTime.textContent = `${formatClock(Math.max(0, total - (now - activeSend.startAt)))} left`;
    if (progress >= 1) {
      refs.sendStateTitle.textContent = "Sound sent";
      refs.sendStateDetail.textContent = "The other phone can finish listening now.";
      cleanSend().then(() => {
        refs.cancelSend.classList.add("hidden");
        refs.sendButton.disabled = false;
      });
    }
  }

  async function cleanSend() {
    if (!activeSend) return;
    const current = activeSend;
    activeSend = null;
    clearInterval(current.timer);
    try { current.oscillator.stop(); } catch (_) { /* already stopped */ }
    try { await current.context.close(); } catch (_) { /* context may already be closed */ }
  }

  refs.sendButton.addEventListener("click", startSending);
  refs.cancelSend.addEventListener("click", async () => {
    await cleanSend();
    refs.sendStateTitle.textContent = "Transfer stopped";
    refs.sendStateDetail.textContent = "Choose Play transfer sound to start again.";
    refs.cancelSend.classList.add("hidden");
    refs.sendButton.disabled = false;
  });

  function goertzelPower(samples, start, count, frequency, sampleRate) {
    const omega = 2 * Math.PI * frequency / sampleRate;
    const coefficient = 2 * Math.cos(omega);
    let previous = 0;
    let previous2 = 0;
    let energy = 0;
    const end = Math.min(samples.length, start + count);
    for (let i = Math.max(0, start); i < end; i++) {
      const value = samples[i];
      energy += value * value;
      const current = value + coefficient * previous - previous2;
      previous2 = previous;
      previous = current;
    }
    const power = previous2 * previous2 + previous * previous - coefficient * previous * previous2;
    return { power: Math.max(0, power), energy, count: end - Math.max(0, start) };
  }

  function leaderPurity(samples, start, count, sampleRate) {
    const result = goertzelPower(samples, start, count, LEADER_HZ, sampleRate);
    const purity = result.energy ? 2 * result.power / (result.count * result.energy) : 0;
    const rms = result.count ? Math.sqrt(result.energy / result.count) : 0;
    return { purity: Math.min(1, purity), rms };
  }

  function findLeaders(samples, sampleRate) {
    const windowSize = Math.round(sampleRate * 0.08);
    const hop = Math.round(sampleRate * 0.04);
    const requiredRun = 5;
    const candidates = [];
    let run = 0;
    let runStart = -1;
    let loudestRms = 0;
    let strongestPurity = 0;
    let reported = false;
    for (let start = 0; start + windowSize < samples.length; start += hop) {
      const { purity, rms } = leaderPurity(samples, start, windowSize, sampleRate);
      if (purity > 0.09 && rms > 10) {
        if (!run) {
          runStart = start;
          loudestRms = rms;
          strongestPurity = purity;
          reported = false;
        } else {
          loudestRms = Math.max(loudestRms, rms);
          strongestPurity = Math.max(strongestPurity, purity);
        }
        run++;
        if (run >= requiredRun && !reported) {
          candidates.push({ start: runStart / sampleRate + windowSize / sampleRate / 2, loudestRms, purity: strongestPurity });
          reported = true;
        }
      } else {
        run = 0;
        runStart = -1;
        reported = false;
      }
    }
    return candidates.sort((a, b) => b.purity - a.purity).slice(0, 5);
  }

  function tonePurity(samples, start, count, frequency, sampleRate) {
    const result = goertzelPower(samples, start, count, frequency, sampleRate);
    return result.energy ? 2 * result.power / (result.count * result.energy) : 0;
  }

  function trainingScore(samples, sampleRate, startTime, period, count) {
    const start = Math.round(startTime * sampleRate);
    const windowOffset = Math.round(0.003 * sampleRate);
    const windowSize = Math.round(0.012 * sampleRate);
    let sum = 0;
    for (let i = 0; i < count; i++) {
      const position = start + Math.round(i * period * sampleRate) + windowOffset;
      const expected = i % 2 ? 15 : 0;
      sum += tonePurity(samples, position, windowSize, tones[expected], sampleRate);
    }
    return sum / count;
  }

  function locateTraining(samples, sampleRate, leaderStart) {
    const nominal = leaderStart + LEADER_SECONDS + LEADER_GAP;
    let best = { score: -1, start: nominal, period: SYMBOL_SECONDS };
    for (let offset = -0.07; offset <= 0.0701; offset += 0.004) {
      for (let period = SYMBOL_SECONDS * 0.95; period <= SYMBOL_SECONDS * 1.0501; period += 0.0001) {
        const score = trainingScore(samples, sampleRate, nominal + offset, period, TRAINING_COUNT);
        if (score > best.score) best = { score, start: nominal + offset, period };
      }
    }
    let offsetStep = 0.002;
    for (let i = 0; i < 7; i++) {
      for (const offset of [-offsetStep, offsetStep]) {
        const start = best.start + offset;
        const score = trainingScore(samples, sampleRate, start, best.period, TRAINING_COUNT);
        if (score > best.score) best = { score, start, period: best.period };
      }
      offsetStep /= 2;
    }
    let periodStep = 0.0001;
    for (let i = 0; i < 8; i++) {
      for (const delta of [-periodStep, periodStep]) {
        const period = best.period + delta;
        if (period < SYMBOL_SECONDS * 0.94 || period > SYMBOL_SECONDS * 1.06) continue;
        const score = trainingScore(samples, sampleRate, best.start, period, TRAINING_COUNT);
        if (score > best.score) best = { score, start: best.start, period };
      }
      periodStep /= 2;
    }
    if (best.score < 0.12) return null;
    return best;
  }

  function decodeNibbles(samples, sampleRate, firstSymbol, count, training) {
    const nibbles = new Uint8Array(count);
    const start = Math.round(training.start * sampleRate);
    const windowOffset = Math.round(0.003 * sampleRate);
    const windowSize = Math.round(0.012 * sampleRate);
    let weak = 0;
    for (let i = 0; i < count; i++) {
      const symbolIndex = firstSymbol + i;
      const position = start + Math.round(symbolIndex * training.period * sampleRate) + windowOffset;
      let winner = 0;
      let bestPower = -1;
      let bestEnergy = 0;
      let usedCount = 0;
      for (let tone = 0; tone < tones.length; tone++) {
        const result = goertzelPower(samples, position, windowSize, tones[tone], sampleRate);
        if (result.power > bestPower) {
          winner = tone;
          bestPower = result.power;
          bestEnergy = result.energy;
          usedCount = result.count;
        }
      }
      const confidence = bestEnergy ? 2 * bestPower / (usedCount * bestEnergy) : 0;
      if (confidence < 0.1) weak++;
      nibbles[i] = winner;
    }
    return { nibbles, weak };
  }

  function findPilot(samples, sampleRate, expectedStart, training, symbolIndex) {
    let best = { score: -1, start: expectedStart };
    for (let offset = -0.004; offset <= 0.00401; offset += 0.0005) {
      const start = expectedStart + offset;
      const score = trainingScore(samples, sampleRate, start, training.period, PILOT_COUNT);
      if (score > best.score) best = { score, start };
    }
    let step = 0.00025;
    for (let pass = 0; pass < 5; pass++) {
      for (const offset of [-step, step]) {
        const start = best.start + offset;
        const score = trainingScore(samples, sampleRate, start, training.period, PILOT_COUNT);
        if (score > best.score) best = { score, start };
      }
      step /= 2;
    }
    if (best.score < 0.12) return false;
    const drift = best.start - expectedStart;
    training.period += (drift / symbolIndex) * 0.8;
    training.start += drift * 0.15;
    return true;
  }

  function decodeDataNibbles(samples, sampleRate, training, symbolCount, headerNibbles) {
    const result = new Uint8Array(symbolCount);
    result.set(headerNibbles, 0);
    let dataRead = headerNibbles.length;
    let wireIndex = TRAINING_COUNT + SYNC.length + dataRead;
    while (dataRead < symbolCount) {
      const nextBoundary = Math.min((Math.floor(dataRead / PILOT_INTERVAL) + 1) * PILOT_INTERVAL, symbolCount);
      const count = nextBoundary - dataRead;
      result.set(decodeNibbles(samples, sampleRate, wireIndex, count, training).nibbles, dataRead);
      dataRead += count;
      wireIndex += count;
      if (dataRead < symbolCount && dataRead % PILOT_INTERVAL === 0) {
        const expectedStart = training.start + wireIndex * training.period;
        findPilot(samples, sampleRate, expectedStart, training, wireIndex);
        wireIndex += PILOT_COUNT;
      }
    }
    return result;
  }

  function nibblesToBytes(nibbles) {
    const bytes = new Uint8Array(Math.floor(nibbles.length / 2));
    for (let i = 0; i < bytes.length; i++) bytes[i] = (nibbles[i * 2] << 4) | nibbles[i * 2 + 1];
    return bytes;
  }

  function parsePacketHeader(header) {
    if (header[0] !== 0x53 || header[1] !== 0x44 || header[2] !== 0x31 || header[3] !== 0x21) {
      throw new Error("The sound was heard, but its image header did not line up. Try again with the phones closer.");
    }
    if (header[4] !== 2) throw new Error("Reload SoundDrop on both phones so they are using the same version.");
    const width = header[5] | (header[6] << 8);
    const height = header[7] | (header[8] << 8);
    const length = (header[9] | (header[10] << 8) | (header[11] << 16) | (header[12] << 24)) >>> 0;
    if (!width || !height || width * height > 16_000_000 || !length || length > MAX_IMAGE_BYTES) {
      throw new Error("The image details look incomplete. Try sending again in a quieter spot.");
    }
    return { width, height, length };
  }

  function crcFromPacket(bytes, crcOffset) {
    return (bytes[crcOffset] | (bytes[crcOffset + 1] << 8) | (bytes[crcOffset + 2] << 16) | (bytes[crcOffset + 3] << 24)) >>> 0;
  }

  function decodePacket(samples, sampleRate) {
    const leaders = findLeaders(samples, sampleRate);
    if (!leaders.length) throw new Error("No start tone found. Start listening before playback, raise the sender volume, and face the phones toward each other.");
    let lockedOn = false;
    let lastError = null;
    for (const leader of leaders) {
      const training = locateTraining(samples, sampleRate, leader.start);
      if (!training) continue;
      lockedOn = true;
      const sync = decodeNibbles(samples, sampleRate, TRAINING_COUNT, SYNC.length, training).nibbles;
      if (SYNC.some((value, i) => sync[i] !== value)) continue;
      try {
        const headerNibbles = decodeNibbles(samples, sampleRate, TRAINING_COUNT + SYNC.length, HEADER_BYTES * 2, training);
        const header = nibblesToBytes(headerNibbles.nibbles);
        const meta = parsePacketHeader(header);
        const packetByteCount = HEADER_BYTES + meta.length + 4;
        const allNibbles = decodeDataNibbles(samples, sampleRate, training, packetByteCount * 2, headerNibbles.nibbles);
        const packet = nibblesToBytes(allNibbles);
        const crcOffset = HEADER_BYTES + meta.length;
        const expected = crcFromPacket(packet, crcOffset);
        const actual = crc32(packet.subarray(0, crcOffset));
        if (actual !== expected) throw new Error("The image data was interrupted. Move the phones a little closer and try again.");
        return { bytes: packet.subarray(HEADER_BYTES, crcOffset), ...meta };
      } catch (error) {
        lastError = error;
      }
    }
    if (lastError) throw lastError;
    if (lockedOn) throw new Error("Start tone heard, but the data timing did not lock. Keep both phones still and try again.");
    throw new Error("No start tone found. Start listening before playback, raise the sender volume, and face the phones toward each other.");
  }

  async function startListening() {
    if (activeReceive) return;
    refs.receiveError.classList.add("hidden");
    refs.receiveResult.classList.add("hidden");
    if (receivedUrl) {
      URL.revokeObjectURL(receivedUrl);
      receivedUrl = null;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) {
      showReceiveError("This browser does not support the audio tools needed to receive a picture.");
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showReceiveError("Microphone access needs a current browser and a secure page (HTTPS). Open the GitHub Pages link, then try again.");
      return;
    }
    refs.receiveButton.disabled = true;
    let stream = null;
    let context = null;
    try {
      context = new AudioCtor();
      await context.resume();
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });
      const source = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(4096, 1, 1);
      const mute = context.createGain();
      mute.gain.value = 0;
      const state = {
        stream, context, source, processor, mute, chunks: [], samples: 0,
        sampleRate: context.sampleRate / 3, carry: new Float32Array(0), started: context.currentTime,
        leaderRun: 0, startDetected: false
      };
      processor.onaudioprocess = (event) => {
        if (activeReceive !== state) return;
        const input = event.inputBuffer.getChannelData(0);
        const combined = new Float32Array(state.carry.length + input.length);
        combined.set(state.carry);
        combined.set(input, state.carry.length);
        const outputLength = Math.floor(combined.length / 3);
        const copy = new Int16Array(outputLength);
        for (let i = 0; i < outputLength; i++) {
          const sourceIndex = i * 3;
          const average = (combined[sourceIndex] + combined[sourceIndex + 1] + combined[sourceIndex + 2]) / 3;
          copy[i] = Math.max(-32768, Math.min(32767, Math.round(average * 32767)));
        }
        state.carry = combined.slice(outputLength * 3);
        state.chunks.push(copy);
        state.samples += copy.length;
        if (!state.startDetected && copy.length) {
          const tone = goertzelPower(copy, 0, copy.length, LEADER_HZ, state.sampleRate);
          const purity = tone.energy ? 2 * tone.power / (tone.count * tone.energy) : 0;
          const rms = tone.count ? Math.sqrt(tone.energy / tone.count) : 0;
          state.leaderRun = purity > 0.09 && rms > 10 ? state.leaderRun + 1 : 0;
          if (state.leaderRun >= 3) {
            state.startDetected = true;
            refs.listenStatus.textContent = "Start tone heard — keep listening";
          }
        }
        refs.listenClock.textContent = formatClock(context.currentTime - state.started);
        event.outputBuffer.getChannelData(0).fill(0);
      };
      source.connect(processor);
      processor.connect(mute);
      mute.connect(context.destination);
      activeReceive = state;
      refs.receiveButton.disabled = false;
      refs.listenMeter.classList.add("listening");
      refs.listenStatus.textContent = "Listening — start the sender whenever ready";
      refs.listenClock.textContent = "0:00";
      refs.receiveButton.querySelector("span").textContent = "Finish & rebuild image";
      refs.receiveButton.classList.add("receiving");
    } catch (error) {
      console.error(error);
      activeReceive = null;
      if (stream) stream.getTracks().forEach((track) => track.stop());
      if (context) {
        try { await context.close(); } catch (_) { /* context may already be closed */ }
      }
      showReceiveError(error.name === "NotAllowedError"
        ? "Microphone permission was not allowed. Turn it on for this page in your browser settings, then try again."
        : "Could not start the microphone. Check that another app is not using it, then try again.");
    }
  }

  async function finishListening() {
    if (!activeReceive) return;
    const state = activeReceive;
    activeReceive = null;
    refs.listenMeter.classList.remove("listening");
    refs.listenStatus.textContent = "Rebuilding the image…";
    refs.receiveButton.disabled = true;
    refs.receiveButton.querySelector("span").textContent = "Rebuilding image…";
    state.processor.onaudioprocess = null;
    try { state.source.disconnect(); } catch (_) { /* already disconnected */ }
    try { state.processor.disconnect(); } catch (_) { /* already disconnected */ }
    try { state.mute.disconnect(); } catch (_) { /* already disconnected */ }
    state.stream.getTracks().forEach((track) => track.stop());
    await state.context.close();
    const samples = new Int16Array(state.samples);
    let offset = 0;
    for (const chunk of state.chunks) { samples.set(chunk, offset); offset += chunk.length; }
    state.chunks.length = 0;
    try {
      if (samples.length < state.sampleRate * 1.5) throw new Error("There is not enough recorded audio yet. Listen for the whole transfer, then finish.");
      const decoded = decodePacket(samples, state.sampleRate);
      const blob = new Blob([decoded.bytes], { type: "image/jpeg" });
      receivedUrl = URL.createObjectURL(blob);
      refs.receivedImage.src = receivedUrl;
      refs.downloadImage.href = receivedUrl;
      refs.downloadImage.download = `sounddrop-${decoded.width}x${decoded.height}.jpg`;
      refs.resultDetail.textContent = `${decoded.width} × ${decoded.height} · ${formatBytes(decoded.bytes.length)}`;
      refs.receiveResult.classList.remove("hidden");
      refs.listenStatus.textContent = "Image rebuilt successfully";
      toast("Picture rebuilt from sound.");
    } catch (error) {
      console.error(error);
      showReceiveError(error.message || "Could not rebuild this image. Try again with the phones closer together.");
    } finally {
      refs.receiveButton.disabled = false;
      refs.receiveButton.querySelector("span").textContent = "Listen again";
      refs.receiveButton.classList.remove("receiving");
      refs.listenClock.textContent = "";
    }
  }

  function showReceiveError(message) {
    refs.receiveError.textContent = message;
    refs.receiveError.classList.remove("hidden");
    refs.listenStatus.textContent = "Ready when you are";
    refs.receiveButton.disabled = false;
    refs.receiveButton.querySelector("span").textContent = "Start listening";
    refs.receiveButton.classList.remove("receiving");
  }

  refs.receiveButton.addEventListener("click", () => activeReceive ? finishListening() : startListening());
})();
