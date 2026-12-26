# Checks the finished MP4s: size, format, loudness, and what faster-whisper hears on the final mix. usage: python check.py DIR
import sys, subprocess, pathlib, re
from faster_whisper import WhisperModel
D = pathlib.Path(sys.argv[1]); m = WhisperModel('small.en', device='cpu', compute_type='int8', cpu_threads=2)
for f in ('trailer.mp4', 'trailer-clean.mp4'):
    p = D / f
    print(f, p.stat().st_size, subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration:stream=codec_name,width,height,r_frame_rate', '-of', 'csv=p=0', str(p)], capture_output=True, text=True).stdout.split())
    e = subprocess.run(['ffmpeg', '-hide_banner', '-i', str(p), '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
    print(' ', ' | '.join(x.strip() for x in e[e.rindex('Summary:'):].split('\n') if re.search(r'I:|Peak:', x)))
    seg, _ = m.transcribe(str(p), language='en', word_timestamps=True, condition_on_previous_text=False)
    for s in seg: print('  %.2f-%.2f %s' % (s.start, s.end, s.text.strip()))
