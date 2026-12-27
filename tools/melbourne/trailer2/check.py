# Checks the finished MP4s: size, format, loudness, and what faster-whisper hears, line by line, on the final mix.
import sys, subprocess, pathlib, re, soundfile as sf
import numpy as np
from faster_whisper import WhisperModel
import audio2
D = pathlib.Path(sys.argv[1]); m = WhisperModel('small.en', device='cpu', compute_type='int8', cpu_threads=2)
for f in ('trailer.mp4', 'trailer-clean.mp4'):
    p = D / f
    print(f, p.stat().st_size, subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration:stream=codec_name,width,height,r_frame_rate', '-of', 'csv=p=0', str(p)], capture_output=True, text=True).stdout.split())
    e = subprocess.run(['ffmpeg', '-hide_banner', '-i', str(p), '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
    print(' ', ' | '.join(x.strip() for x in e[e.rindex('Summary:'):].split('\n') if re.search(r'I:|Peak:', x)))
    a16 = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-f', 'f32le', '-ac', '1', '-ar', '16000', '-'], capture_output=True, check=True).stdout, np.float32).copy()
    print('  whole mix:', ' '.join(s.text.strip() for s in m.transcribe(a16, language='en', condition_on_previous_text=False)[0]))
    mix, sr = sf.read(str(p).replace('.mp4', '.wav')); voice, _ = sf.read(str(p).replace('.mp4', '-voice.wav'))
    starts = [l[1] for l in audio2.LINES] + [30]
    for (ident, at, cut, swear), nxt in zip(audio2.LINES, starts[1:]):
        dur = (cut[1] - cut[0]) if cut else sf.info(str(audio2.clip_path(ident))).duration
        cut16 = a16[int((at - .08) * 16000):int(min(nxt, at + dur + .1) * 16000)]
        heard = ' '.join(s.text.strip() for s in m.transcribe(np.pad(cut16, 8000), language='en', condition_on_previous_text=False)[0])
        a, b = int(at * sr), int(min(30, at + dur) * sr)
        on = np.abs(voice[a:b]).max(1) > .02
        r = lambda x: np.sqrt((x[on] ** 2).mean())
        print('  %s %5.2f-%5.2f voice/rest %+.1f dB  "%s"' % (ident, at, at + dur, 20 * np.log10(r(voice[a:b]) / r(mix[a:b] / .9 - voice[a:b])), heard))
