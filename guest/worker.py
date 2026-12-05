import os,sys,json,subprocess,time,signal,pathlib
os.environ['DISPLAY']=':99'
p=pathlib.Path.home()/'.pi-computer'; p.mkdir(exist_ok=True)
a=json.load(sys.stdin); t=a['type']
def run(*args): return subprocess.check_output(args)
def x(*args): return run('xdotool',*map(str,args))
if t in ('move','click','double_click'):
    x('mousemove',a['x'],a['y'])
    if t!='move': x('click','--repeat',2 if t=='double_click' else 1,1)
elif t=='type': x('type','--clearmodifiers','--',a['text'])
elif t=='key': x('key','--clearmodifiers',a['key'])
elif t=='scroll': x('click','--repeat',abs(a['amount']),4 if a['amount']>0 else 5)
elif t=='wait': time.sleep(a['ms']/1000)
elif t=='record_start':
    raw=p/'raw.mkv'; log=open(p/'ffmpeg.log','wb')
    proc=subprocess.Popen(['ffmpeg','-y','-f','x11grab','-draw_mouse','1','-framerate','30','-video_size','1280x720','-i',':99','-c:v','libx264','-preset','ultrafast',str(raw)],stdin=subprocess.DEVNULL,stdout=log,stderr=log,start_new_session=True)
    (p/'pid').write_text(str(proc.pid)); time.sleep(1)
    if proc.poll() is not None: raise RuntimeError('Recorder failed')
    sys.exit(0)
elif t=='record_stop':
    pid=int((p/'pid').read_text()); os.kill(pid,signal.SIGINT)
    for _ in range(100):
        try:
            if pathlib.Path(f'/proc/{pid}/stat').read_text().split()[2]=='Z': break
        except FileNotFoundError: break
        time.sleep(.1)
    else: raise RuntimeError('Recorder did not stop')
    out=p/'demo.mp4'
    run('ffmpeg','-y','-i',str(p/'raw.mkv'),'-c','copy',str(out))
    sys.stdout.buffer.write(out.read_bytes()); sys.exit(0)
elif t!='screenshot': raise ValueError('Unknown action')
time.sleep(.2)
shot=p/'shot.png'; run('scrot','-o',str(shot)); sys.stdout.buffer.write(shot.read_bytes())
