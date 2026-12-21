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

print("\nSTEP 1/2 — Choose the GitHub project to run")
repo = os.getenv("CAREPILOT_REPO", "").strip() or input("Paste the GitHub repository URL: ").strip()
if not repo:
    raise ValueError("GitHub repository URL is required.")
if not repo.startswith(("https://github.com/", "git@github.com:")):
    raise ValueError("Please provide a valid GitHub repository URL.")

print("\nSTEP 2/2 — Choose the MongoDB database")
mongo = os.getenv("MONGODB_URI", "").strip() or getpass("Paste MongoDB Atlas URI (leave blank for local demo mode): ").strip()
if mongo and not mongo.startswith(("mongodb://", "mongodb+srv://")):
    raise ValueError("MongoDB URI must begin with mongodb:// or mongodb+srv://")

# Pull the selected GitHub repository fresh on every run.
target = pathlib.Path(os.getenv("CAREPILOT_ROOT", str(CONTENT / "carepilot-source")))
if target.exists():
    shutil.rmtree(target)
run(["git", "clone", "--depth", "1", repo, str(target)])
ROOT = target

ROOT = pathlib.Path(ROOT).resolve()
SERVER, CLIENT, SPEECH = ROOT / "server", ROOT / "client", ROOT / "speech"
for required in [SERVER / "package.json", CLIENT / "package.json", SPEECH / "requirements.txt"]:
    if not required.exists(): raise FileNotFoundError(f"Required project file is missing: {required}")
print("Project:", ROOT)

# Colab uses a dynamic proxy hostname. Permit it in Vite's development server.
# This is intentionally limited to the Colab/dev launcher, not a production config.
vite_config = CLIENT / "vite.config.js"
if not vite_config.exists():
    vite_config = CLIENT / "vite.config.ts"
if not vite_config.exists():
    raise FileNotFoundError("Vite config not found in client/ (expected vite.config.js or vite.config.ts)")
vite_text = vite_config.read_text()
if "allowedHosts" not in vite_text:
    # Add the option to the existing server object without replacing its proxy settings.
    match = re.search(r"server\s*:\s*\{", vite_text)
    if match:
        pos = match.end()
        vite_text = vite_text[:pos] + "\n    // Colab proxy uses a generated hostname.\n    allowedHosts: true," + vite_text[pos:]
    else:
        # If the config has no server block, add a minimal one to defineConfig.
        match = re.search(r"defineConfig\s*\(\s*\{", vite_text)
        if not match:
            raise RuntimeError("Could not safely patch Vite config; add server.allowedHosts = true manually.")
        pos = match.end()
        vite_text = vite_text[:pos] + "\n  server: { host: '0.0.0.0', allowedHosts: true }," + vite_text[pos:]
    vite_config.write_text(vite_text)
    print("Patched Vite allowedHosts for the Colab proxy:", vite_config)
else:
    print("Vite allowedHosts already configured.")

# System packages, FFmpeg and Node.js.
run(["bash", "-lc", "apt-get update -qq && apt-get install -y -qq ffmpeg curl ca-certificates gnupg zstd"])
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

# Install Ollama. Prefer the official installer; use the current official .tar.zst
# manual package as a fallback (the old .tgz URL is no longer the documented path).
ollama_bin = shutil.which("ollama")
if not ollama_bin:
    installer = subprocess.run(
        ["bash", "-lc", "curl -fsSL https://ollama.com/install.sh -o /tmp/ollama-install.sh && sh /tmp/ollama-install.sh"],
        capture_output=True, text=True
    )
    if installer.returncode != 0:
        print("Ollama install script failed; using the official Linux .tar.zst package.")
        print("Installer output:\n", (installer.stderr or installer.stdout)[-2500:])
        arch = subprocess.run(["dpkg", "--print-architecture"], capture_output=True, text=True, check=True).stdout.strip()
        if arch not in ("amd64", "arm64"):
            raise RuntimeError(f"Unsupported Ollama Linux architecture: {arch}")
        package_url = f"https://ollama.com/download/ollama-linux-{arch}.tar.zst"
        # Stream directly to tar; avoids stale .tgz links and validates HTTP errors.
        fallback = subprocess.run(
            ["bash", "-lc", f"set -o pipefail; curl -fL --retry 3 --retry-all-errors {package_url} | tar --zstd -xf - -C /usr"],
            capture_output=True, text=True
        )
        if fallback.returncode != 0:
            raise RuntimeError(
                "Ollama installation failed. Official archive fallback also failed.\n"
                f"URL: {package_url}\n{(fallback.stderr or fallback.stdout)[-3000:]}"
            )
    ollama_bin = shutil.which("ollama") or ("/usr/bin/ollama" if pathlib.Path("/usr/bin/ollama").exists() else "/usr/local/bin/ollama")
if not pathlib.Path(ollama_bin).exists():
    raise RuntimeError("Ollama binary was not installed. Check the installer output above.")
print("Ollama binary:", ollama_bin)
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
api_url = output.eval_js("google.colab.kernel.proxyPort(5000)")
speech_url = output.eval_js("google.colab.kernel.proxyPort(8001)")
display(HTML(f'''<h2>CarePilot AI services are running</h2>
<p><b>Frontend:</b> <a href="{frontend_url}" target="_blank">Open CarePilot AI</a></p>
<p><b>Backend API:</b> <a href="{api_url}" target="_blank">Open Express API</a></p>
<p><b>Speech service:</b> <a href="{speech_url}" target="_blank">Open Whisper service</a></p>'''))
print("Login: doctor@carepilot.demo / CarePilot123!")
print("MongoDB:", "Atlas" if mongo else "local JSON demo mode (persistent at server/data/carepilot-local.json)")
print("Logs: /content/carepilot-api.log · /content/carepilot-speech.log · /content/carepilot-web.log · /content/carepilot-ollama.log")
