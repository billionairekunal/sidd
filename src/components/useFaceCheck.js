"use client";

import { useEffect, useRef, useState } from "react";
import { nextFace, startFace } from "../lib/face";

// Face recognition runs on the phone itself: @vladmandic/face-api 1.7.15 (MIT) and its models, in public/face (~8 MB, loaded once).
let loading;
export function loadFace() {
  loading ??= (async () => {
    const f = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ "/face/face-api.js");
    await f.tf.ready();
    await Promise.all([f.nets.tinyFaceDetector, f.nets.faceLandmark68Net, f.nets.faceRecognitionNet].map((n) => n.loadFromUri("/face")));
    return f;
  })();
  loading.catch(() => (loading = null)); // try again next time
  return loading;
}

// The first run is slow (seconds on a small phone), so it starts as soon as the camera opens, while GPS is being found.
async function warmUp() {
  const f = await loadFace();
  const blank = document.createElement("canvas");
  blank.width = blank.height = 160;
  blank.getContext("2d").fillRect(0, 0, 160, 160);
  await f.nets.faceLandmark68Net.detectLandmarks(blank);
  await f.nets.faceRecognitionNet.computeFaceDescriptor(blank);
}

function grab(video) {
  const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(video.videoWidth * scale);
  c.height = Math.round(video.videoHeight * scale);
  c.getContext("2d").drawImage(video, 0, 0, c.width, c.height);
  return c;
}

const width = (d) => d.detection.box.width;
// Nose tip between the two ends of the jaw: 0 = straight, + = turned to the person's own left.
function headTurn({ landmarks: { positions: p } }) {
  return (p[30].x - p[0].x) / (p[16].x - p[0].x) - 0.5;
}

// wanted = this camera uses the face check. Watches the camera while `on`; onDone({ face: [samples], canvas }) once it's a real person. → { say, stage, error }
export default function useFaceCheck(videoRef, wanted, on, onDone) {
  const [view, setView] = useState({ say: "", stage: 0 });
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (wanted) warmUp().catch(() => {}); // the real run shows the error
  }, [wanted]);

  useEffect(() => {
    if (!on) return;
    let off = false;
    const show = (v) => !off && setView(v);
    show({ say: "Getting the face check ready…", stage: 0 });
    (async () => {
      const f = await loadFace();
      const opts = new f.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
      let s = startFace(Math.random() < 0.5 ? 1 : -1);
      let face = [];
      while (!off) {
        const canvas = grab(videoRef.current);
        const found = (await f.detectAllFaces(canvas, opts).withFaceLandmarks()).sort((a, b) => width(b) - width(a));
        if (off) return;
        const near = found.filter((d) => width(d) >= width(found[0]) / 2); // people far behind don't matter
        s = nextFace(s, { faces: near.length, size: near[0] ? width(near[0]) / Math.min(canvas.width, canvas.height) : 0, turn: near[0] ? headTurn(near[0]) : 0, now: performance.now() });
        show({ say: s.say, stage: s.stage });
        if (s.stage === 0) face = [];
        if (s.shoot) {
          const all = (await f.detectAllFaces(canvas, opts).withFaceLandmarks().withFaceDescriptors()).sort((a, b) => width(b) - width(a));
          if (off) return;
          if (all[0]) face.push([...all[0].descriptor]);
          if (s.stage === 3) {
            show({ say: "Checking…", stage: 3 });
            return done.current({ face, canvas });
          }
        }
        await new Promise((r) => setTimeout(r, 60)); // lets the screen draw
      }
    })().catch(() => show({ say: "", stage: 0, error: "The face check couldn't start. Check the internet and tap Try again." }));
    return () => {
      off = true;
    };
  }, [on, videoRef]);
  return view;
}
