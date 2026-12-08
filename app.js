(() => {
  "use strict";

  const SYMBOL_SECONDS = 0.024;
  const TONE_BASE = 900;
  const TONE_STEP = 165;
  const LEADER_HZ = 700;
  const LEADER_SECONDS = 0.6;
  const LEADER_GAP = 0.12;
  const TRAINING_COUNT = 32;
  const SYNC = [12, 3, 10, 5];
  const HEADER_BYTES = 13;
  const MAX_IMAGE_BYTES = 100_000;
  const SETTINGS = {
    quick: { edge: 128, quality: 0.53 },
    balanced: { edge: 240, quality: 0.62 },
    clear: { edge: 400, quality: 0.69 }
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
    if (blob.size > MAX_IMAGE_BYTES) throw new Error("That image is still too large. Try the Small detail setting.");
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
    const symbolCount = TRAINING_COUNT + SYNC.length + bytes * 2;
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
      packet.set([0x53, 0x44, 0x31, 0x21, 1], 0); // SD1!, protocol version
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
    const nibbles = new Uint8Array(TRAINING_COUNT + SYNC.length + bytes.length * 2);
    for (let i = 0; i < TRAINING_COUNT; i++) nibbles[i] = i % 2 ? 15 : 0;
    nibbles.set(SYNC, TRAINING_COUNT);
    let cursor = TRAINING_COUNT + SYNC.length;
    for (const byte of bytes) {
      nibbles[cursor++] = byte >>> 4;
      nibbles[cursor++] = byte & 0x0f;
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
    try {
      const packet = await makePacket(preparedImage);
      const nibbles = bytesToNibbles(packet);
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      const context = new AudioCtor();
      await context.resume();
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
        gain.gain.setValueAtTime(0.62, at + 0.019);
        gain.gain.linearRampToValueAtTime(0.0001, at + 0.022);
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
    let best = 0;
    let energy = 0;
    let usedCount = 0;
    for (const frequency of [660, 680, 700, 720, 740]) {
      const result = goertzelPower(samples, start, count, frequency, sampleRate);
      energy = result.energy;
      usedCount = result.count;
      const purity = result.energy ? 2 * result.power / (result.count * result.energy) : 0;
      if (purity > best) best = purity;
    }
    const rms = usedCount ? Math.sqrt(energy / usedCount) : 0;
    return { purity: Math.min(1, best), rms };
  }

  function findLeader(samples, sampleRate) {
    const windowSize = Math.round(sampleRate * 0.05);
    const hop = Math.round(sampleRate * 0.01);
    const requiredRun = 28; // overlapping windows: about 320 ms of the 600 ms leader
    let run = 0;
    let runStart = -1;
    let loudestRms = 0;
    for (let start = 0; start + windowSize < samples.length; start += hop) {
      const { purity, rms } = leaderPurity(samples, start, windowSize, sampleRate);
      if (purity > 0.28 && rms > 0.0025) {
        if (!run) {
          runStart = start;
          loudestRms = rms;
        } else loudestRms = Math.max(loudestRms, rms);
        run++;
        if (run >= requiredRun) return { start: runStart / sampleRate, loudestRms };
      } else {
        run = 0;
        runStart = -1;
      }
    }
    return null;
  }

  function tonePurity(samples, start, count, frequency, sampleRate) {
    const result = goertzelPower(samples, start, count, frequency, sampleRate);
    return result.energy ? 2 * result.power / (result.count * result.energy) : 0;
  }

  function trainingScore(samples, sampleRate, startTime, period, count) {
    const start = Math.round(startTime * sampleRate);
    const windowOffset = Math.round(0.004 * sampleRate);
    const windowSize = Math.round(0.016 * sampleRate);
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
    for (let offset = -0.065; offset <= 0.0651; offset += 0.004) {
      for (let period = 0.023; period <= 0.02501; period += 0.0001) {
        const score = trainingScore(samples, sampleRate, nominal + offset, period, TRAINING_COUNT);
        if (score > best.score) best = { score, start: nominal + offset, period };
      }
    }
    const coarse = best;
    best = { ...coarse };
    for (let offset = -0.002; offset <= 0.00201; offset += 0.0001) {
      for (let period = Math.max(0.0225, coarse.period - 0.0001); period <= Math.min(0.0255, coarse.period + 0.0001001); period += 0.00001) {
        const score = trainingScore(samples, sampleRate, coarse.start + offset, period, TRAINING_COUNT);
        if (score > best.score) best = { score, start: coarse.start + offset, period };
      }
    }
    if (best.score < 0.18) return null;
    return best;
  }

  function decodeNibbles(samples, sampleRate, firstSymbol, count, training) {
    const nibbles = new Uint8Array(count);
    const start = Math.round(training.start * sampleRate);
    const windowOffset = Math.round(0.004 * sampleRate);
    const windowSize = Math.round(0.016 * sampleRate);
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

  function nibblesToBytes(nibbles) {
    const bytes = new Uint8Array(Math.floor(nibbles.length / 2));
    for (let i = 0; i < bytes.length; i++) bytes[i] = (nibbles[i * 2] << 4) | nibbles[i * 2 + 1];
    return bytes;
  }

  function parsePacketHeader(header) {
    if (header[0] !== 0x53 || header[1] !== 0x44 || header[2] !== 0x31 || header[3] !== 0x21) {
      throw new Error("The sound was heard, but its image header did not line up. Try again with the phones closer.");
    }
    if (header[4] !== 1) throw new Error("This transfer uses an image format this page does not recognize.");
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
    const leader = findLeader(samples, sampleRate);
    if (!leader) throw new Error("No transfer tone found. Start listening first, then play the sound on the other phone.");
    const training = locateTraining(samples, sampleRate, leader.start);
    if (!training) throw new Error("A tone was found, but it was too noisy to lock on. Keep the phones close and try again.");
    const sync = decodeNibbles(samples, sampleRate, TRAINING_COUNT, SYNC.length, training).nibbles;
    if (SYNC.some((value, i) => sync[i] !== value)) {
      throw new Error("The signal started but lost its timing. Try again with less background noise.");
    }
    const headerNibbles = decodeNibbles(samples, sampleRate, TRAINING_COUNT + SYNC.length, HEADER_BYTES * 2, training);
    const header = nibblesToBytes(headerNibbles.nibbles);
    const meta = parsePacketHeader(header);
    const packetByteCount = HEADER_BYTES + meta.length + 4;
    const allNibbles = decodeNibbles(samples, sampleRate, TRAINING_COUNT + SYNC.length, packetByteCount * 2, training);
    const packet = nibblesToBytes(allNibbles.nibbles);
    const crcOffset = HEADER_BYTES + meta.length;
    const expected = crcFromPacket(packet, crcOffset);
    const actual = crc32(packet.subarray(0, crcOffset));
    if (actual !== expected) {
      throw new Error("The image arrived with a few scrambled tones. Try again with the phones 10–20 cm apart and the room quiet.");
    }
    return { bytes: packet.subarray(HEADER_BYTES, crcOffset), ...meta };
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
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });
      const context = new AudioCtor();
      await context.resume();
      const source = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(4096, 1, 1);
      const mute = context.createGain();
      mute.gain.value = 0;
      const state = {
        stream, context, source, processor, mute, chunks: [], samples: 0,
        sampleRate: context.sampleRate / 3, carry: new Float32Array(0), started: context.currentTime
      };
      processor.onaudioprocess = (event) => {
        if (activeReceive !== state) return;
        const input = event.inputBuffer.getChannelData(0);
        const combined = new Float32Array(state.carry.length + input.length);
        combined.set(state.carry);
        combined.set(input, state.carry.length);
        const outputLength = Math.floor(combined.length / 3);
        const copy = new Float32Array(outputLength);
        for (let i = 0; i < outputLength; i++) {
          const sourceIndex = i * 3;
          copy[i] = (combined[sourceIndex] + combined[sourceIndex + 1] + combined[sourceIndex + 2]) / 3;
        }
        state.carry = combined.slice(outputLength * 3);
        state.chunks.push(copy);
        state.samples += copy.length;
        refs.listenClock.textContent = formatClock(context.currentTime - state.started);
        event.outputBuffer.getChannelData(0).fill(0);
      };
      source.connect(processor);
      processor.connect(mute);
      mute.connect(context.destination);
      activeReceive = state;
      refs.receiveButton.disabled = false;
      refs.listenMeter.classList.add("listening");
      refs.listenStatus.textContent = "Listening for the long start tone…";
      refs.listenClock.textContent = "0:00";
      refs.receiveButton.querySelector("span").textContent = "Finish & rebuild image";
      refs.receiveButton.querySelector("b").textContent = "■";
      refs.receiveButton.classList.add("receiving");
    } catch (error) {
      console.error(error);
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
    const samples = new Float32Array(state.samples);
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
      refs.receiveButton.querySelector("b").textContent = "⌁";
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
    refs.receiveButton.querySelector("b").textContent = "⌁";
    refs.receiveButton.classList.remove("receiving");
  }

  refs.receiveButton.addEventListener("click", () => activeReceive ? finishListening() : startListening());
})();
