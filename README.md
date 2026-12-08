# SoundDrop

SoundDrop moves a compact image between two nearby phones using sound. The sending phone converts the image into a sequence of tones; the receiving phone records those tones and rebuilds the image.

There is no account, server, or upload. Image resizing, audio encoding, microphone capture, and decoding happen in the phones' browsers.

## Try it on GitHub Pages

1. Create a GitHub repository and add the files in this folder to its root.
2. In the repository, open **Settings → Pages**.
3. Choose **Deploy from a branch**, select the default branch and `/ (root)`, then save.
4. Open the Pages link on both phones. Pages uses HTTPS, which browsers require for microphone access. Reload both pages after publishing an update so they use the same modem version.
5. On the receiving phone, tap **Receive → Start listening** and allow microphone access. It keeps listening while you wait; a five-second pause before sending is fine.
6. On the sending phone, choose an image, pick a size, and tap **Play image sound**. Keep the sender volume up.
7. Keep the phones nearby with their speakers uncovered. When the sender finishes, tap **Finish & rebuild image** on the receiver, then save the result.

For a local preview, serve this folder with any static web server and open its address in a browser. Microphone access usually requires HTTPS or `localhost`; opening `index.html` directly may not allow it.

## Transfer details

- The image is resized to a small JPEG before sending. **Small** is fastest and is selected by default; **Large** keeps more detail and takes longer. Images over 40 KB after resizing need to be cropped or sent with the Small setting.
- The modem maps 4 data bits to one of 16 audible frequencies and includes a checksum to detect damaged transfers.
- Shorter tones make transfers about a third faster than the first version. Small timing markers are inserted during longer sends to keep the receiver aligned.
- Keep the room quiet and place the phones roughly 10–20 cm apart, with the speaker aimed toward the other phone's microphone. Avoid covering either one.
- The receiver captures sound until you tap **Finish & rebuild image**. Do not leave the page or lock the screen during a transfer.
- This is a one-way prototype: it detects a damaged transfer and asks you to retry; it does not request retransmission automatically.

## Files

- `index.html` — page structure
- `style.css` — responsive interface
- `app.js` — image preparation, sound modem, and image decoder
