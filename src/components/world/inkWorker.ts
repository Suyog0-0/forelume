// Reads a small copy of a drawn frame off the main thread, for the journey's ink (`inkFrom` in journeyStore.ts).
const SW = 240, SH = 150;
const read = new OffscreenCanvas(SW, SH).getContext("2d", { willReadFrequently: true });

self.onmessage = (e: MessageEvent<ImageBitmap>) => {
  if (!read) return;
  read.clearRect(0, 0, SW, SH);
  read.drawImage(e.data, 0, 0, SW, SH); // also where the size options of createImageBitmap are not supported
  e.data.close();
  const px = read.getImageData(0, 0, SW, SH).data;
  self.postMessage(px, { transfer: [px.buffer] });
};
