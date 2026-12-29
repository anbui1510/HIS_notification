/** Trang ẩn chỉ để phát chuông: service worker của Chrome không tự phát được âm thanh. */
const REPEAT_MS = 10_000;
const audio = new AudioContext();
let loop = null;
let played = 0;

function note(frequency, at, length, volume, shape) {
  const tone = audio.createOscillator();
  const gain = audio.createGain();
  tone.type = shape;
  tone.frequency.value = frequency;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, at + length);
  tone.connect(gain).connect(audio.destination);
  tone.start(at);
  tone.stop(at + length);
}

/** Hai tiếng "đinh đoong", lặp hai lần. */
function chime() {
  played += 1;
  for (const start of [0, 1.6]) {
    note(880, audio.currentTime + start, 0.9, 0.6, 'sine');
    note(660, audio.currentTime + start + 0.45, 1.1, 0.6, 'sine');
  }
}

/** Ba hồi bíp gấp, khác hẳn tiếng thường để nghe là biết ca khẩn. */
function alarm() {
  played += 1;
  for (let round = 0; round < 3; round += 1) {
    for (let beep = 0; beep < 4; beep += 1) {
      note(beep % 2 ? 1175 : 988, audio.currentTime + round * 1.1 + beep * 0.18, 0.16, 0.5, 'square');
    }
  }
}

chrome.runtime.onMessage.addListener((request, _sender, reply) => {
  if (request.to !== 'sound') return false;
  if (request.ask) {
    // Chỉ hỏi trạng thái.
  } else if (request.urgent && !loop) {
    alarm();
    loop = setInterval(alarm, REPEAT_MS);
  } else if (!request.urgent) {
    clearInterval(loop);
    loop = null;
    if (request.chime) chime();
  }
  reply({ looping: loop !== null, played, state: audio.state });
  return false;
});
