# CarePilot AI — Google Colab launcher (run as one cell or %run this file)
# MongoDB Atlas is optional. No credentials are written into the frontend bundle.
import os, sys, subprocess, time, pathlib, shutil, zipfile, secrets, re
from getpass import getpass
from IPython.display import display, HTML
from google.colab import output, files

CONTENT = pathlib.Path("/content")
print("CARE PILOT AI — Urdu + English speech setup")

def run(cmd, **kwargs):
    print("+", cmd if isinstance(cmd, str) else " ".join(map(str, cmd)))
    return subprocess.run(cmd, check=True, **kwargs)

repo = input("GitHub repository URL (optional; Enter to use/upload ZIP): ").strip()
mongo = getpass("MongoDB Atlas URI (optional; Enter for local sample-data mode): ").strip()
if mongo and not mongo.startswith(("mongodb://", "mongodb+srv://")):
    raise ValueError("MongoDB URI must begin with mongodb:// or mongodb+srv://")

if repo:
    target = CONTENT / "carepilot-source"
    if target.exists(): shutil.rmtree(target)
    run(["git", "clone", "--depth", "1", repo, str(target)])
    ROOT = target
else:
    candidates = [CONTENT / "carepilot-upgraded", CONTENT / "carepilot-ai", CONTENT / "clinic-ai-prototype"]
    ROOT = next((p for p in candidates if (p / "server" / "package.json").exists()), None)
    if ROOT is None:
        print("Upload your CarePilot project ZIP.")
        uploaded = files.upload()
        if not uploaded: raise RuntimeError("No project ZIP was uploaded.")
        zip_name = next(iter(uploaded))
        extract = CONTENT / "carepilot-extracted"
        if extract.exists(): shutil.rmtree(extract)
        extract.mkdir()
        with zipfile.ZipFile(CONTENT / zip_name) as archive:
            archive.extractall(extract)
        ROOT = next((p for p in [extract, *extract.iterdir()] if (p / "server" / "package.json").exists()), None)
        if ROOT is None: raise RuntimeError("Could not find server/package.json and client/package.json in the uploaded ZIP.")

ROOT = pathlib.Path(ROOT).resolve()
SERVER, CLIENT, SPEECH = ROOT / "server", ROOT / "client", ROOT / "speech"
for required in [SERVER / "package.json", CLIENT / "package.json", SPEECH / "requirements.txt"]:
    if not required.exists(): raise FileNotFoundError(f"Required project file is missing: {required}")
print("Project:", ROOT)

# System packages, FFmpeg and Node.js.
run(["bash", "-lc", "apt-get update -qq && apt-get install -y -qq ffmpeg curl ca-certificates gnupg"])
node_version = subprocess.run(["node", "--version"],capture_output=True,text=True)
if node_version.returncode != 0 or int(re.sub(r"\D","",node_version.stdout)[:2] or 0) < 20:
    run(["bash", "-lc", "curl -fsSL https://deb.nodesource.com/setup_20.x -o /tmp/nodesource_setup.sh && bash /tmp/nodesource_setup.sh && apt-get install -y nodejs"])
print("Node:", subprocess.run(["node","--version"],capture_output=True,text=True).stdout.strip())

# Hardware-aware Whisper choice. Small is the safe default on common Colab GPUs;
# use large-v3-turbo only with >= 24 GiB VRAM to leave room for Ollama.
gpu_name = subprocess.run(["bash","-lc","nvidia-smi --query-gpu=name,memory.total --format=csv,noheader 2>/dev/null | head -1"],capture_output=True,text=True).stdout.strip()
gpu_mb = 0
if gpu_name:
    m = re.search(r",\s*(\d+)\s*MiB", gpu_name)
    gpu_mb = int(m.group(1)) if m else 0
if gpu_mb >= 24576:
    whisper_model, whisper_device, whisper_compute = "large-v3-turbo", "cuda", "float16"
elif gpu_mb >= 7000:
    whisper_model, whisper_device, whisper_compute = "small", "cuda", "float16"
else:
    whisper_model, whisper_device, whisper_compute = "base", "cpu", "int8"
print(f"GPU: {gpu_name or 'not detected'}")
print(f"Whisper: {whisper_model} / {whisper_device} / {whisper_compute}")

# Python speech service. FFmpeg is required to decode browser WebM/Opus audio.
run([sys.executable, "-m", "pip", "install", "--upgrade", "pip"])
run([sys.executable, "-m", "pip", "install", "-r", str(SPEECH / "requirements.txt")])

# Install Ollama. If the shell installer fails, use the official Linux binary archive.
ollama_bin = shutil.which("ollama")
if not ollama_bin:
    installer = subprocess.run(["bash","-lc","curl -fsSL https://ollama.com/install.sh -o /tmp/ollama-install.sh && sh /tmp/ollama-install.sh"],capture_output=True,text=True)
    if installer.returncode != 0:
        print("Ollama install script failed; attempting official binary archive.")
        print((installer.stderr or installer.stdout)[-2500:])
        archive = "/tmp/ollama-linux-amd64.tgz"
        run(["bash","-lc",f"curl -fL --retry 3 https://ollama.com/download/ollama-linux-amd64.tgz -o {archive} && tar -C /usr -xzf {archive}"])
    ollama_bin = shutil.which("ollama") or "/usr/bin/ollama"
if not pathlib.Path(ollama_bin).exists():
    raise RuntimeError("Ollama binary was not installed. See the installer output above.")
ollama_log = open("/content/carepilot-ollama.log","w")
existing = subprocess.run(["bash","-lc","curl -fsS http://127.0.0.1:11434/api/tags"],capture_output=True)
ollama_proc = None
if existing.returncode != 0:
    ollama_proc = subprocess.Popen([ollama_bin,"serve"],stdout=ollama_log,stderr=subprocess.STDOUT,env=os.environ.copy())
for _ in range(40):
    if subprocess.run(["bash","-lc","curl -fsS http://127.0.0.1:11434/api/tags >/dev/null"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode == 0: break
    time.sleep(2)
else:
    raise RuntimeError("Ollama did not become ready. Check /content/carepilot-ollama.log")
# Keep the LLM modest to reduce GPU contention with Whisper.
ollama_model = os.getenv("OLLAMA_MODEL","qwen2.5:3b")
run([ollama_bin,"pull",ollama_model])

# Server dependencies and private environment configuration.
run(["npm","install"],cwd=SERVER)
run(["npm","install"],cwd=CLIENT)
env = os.environ.copy()
env.update({
    "PORT":"5000",
    "JWT_SECRET":os.getenv("JWT_SECRET") or secrets.token_urlsafe(32),
    "OLLAMA_URL":"http://127.0.0.1:11434",
    "OLLAMA_MODEL":ollama_model,
    "SPEECH_SERVICE_URL":"http://127.0.0.1:8001",
    "WHISPER_MODEL":whisper_model,
    "WHISPER_DEVICE":whisper_device,
    "WHISPER_COMPUTE_TYPE":whisper_compute,
    "PYTHONUNBUFFERED":"1",
})
if mongo: env["MONGODB_URI"] = mongo
else: env.pop("MONGODB_URI",None)
# The API .env is server-only and ignored by git. Mongo URI is omitted in local mode.
env_lines = [f"{k}={v}" for k,v in env.items() if k in {"PORT","JWT_SECRET","OLLAMA_URL","OLLAMA_MODEL","SPEECH_SERVICE_URL","MONGODB_URI"}]
(SERVER / ".env").write_text("\n".join(env_lines)+"\n")
gitignore = ROOT / ".gitignore"
with gitignore.open("a") as f: f.write("\n.env\nserver/.env\n**/__pycache__/\n*.log\n")

logs = {}
def launch(name, command, cwd, logfile):
    handle = open(logfile,"w")
    proc = subprocess.Popen(command,cwd=cwd,env=env,stdout=handle,stderr=subprocess.STDOUT)
    logs[name] = (proc,handle,logfile)
    return proc

launch("api",["npm","start"],SERVER,"/content/carepilot-api.log")
launch("speech",[sys.executable,"-m","uvicorn","app.main:app","--host","0.0.0.0","--port","8001"],SPEECH,"/content/carepilot-speech.log")
launch("frontend",["npm","run","dev","--","--host","0.0.0.0","--port","5173"],CLIENT,"/content/carepilot-web.log")

def wait_http(url, label, timeout=240):
    import urllib.request
    deadline=time.time()+timeout
    last=""
    while time.time()<deadline:
        try:
            with urllib.request.urlopen(url,timeout=3) as response:
                body=response.read().decode(errors="replace")
                if response.status==200: print(label,"ready:",body[:300]); return
        except Exception as exc: last=str(exc)
        time.sleep(3)
    raise RuntimeError(f"{label} did not start: {last}. See its log file.")

wait_http("http://127.0.0.1:5000/api/health","Express API")
wait_http("http://127.0.0.1:8001/api/health","Whisper speech service",timeout=600)
wait_http("http://127.0.0.1:5173/","React frontend")
print("Opening the Colab frontend proxy…")
frontend_url = output.eval_js("google.colab.kernel.proxyPort(5173)")
display(HTML(f'<h3>CarePilot AI is running</h3><p><a href="{frontend_url}" target="_blank" style="font-size:18px">Open CarePilot AI</a></p>'))
print("Login: doctor@carepilot.demo / CarePilot123!")
print("MongoDB:", "Atlas" if mongo else "local JSON demo mode (persistent at server/data/carepilot-local.json)")
print("Logs: /content/carepilot-api.log · /content/carepilot-speech.log · /content/carepilot-web.log · /content/carepilot-ollama.log")
