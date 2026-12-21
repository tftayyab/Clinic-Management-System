# CarePilot AI — Google Colab launcher (run as one cell or %run this file)
# MongoDB Atlas is optional. No credentials are written into the frontend bundle.
import os, sys, subprocess, time, pathlib, shutil, zipfile, secrets, re
from IPython.display import display, HTML
from google.colab import output, files

CONTENT = pathlib.Path("/content")
print("CARE PILOT AI — Urdu + English speech setup")

def run(cmd, **kwargs):
    print("+", cmd if isinstance(cmd, str) else " ".join(map(str, cmd)))
    return subprocess.run(cmd, check=True, **kwargs)

# Colab prompts for the private Atlas URI at runtime. It is never printed.
# Set MONGODB_URI in the environment to skip the prompt.
GITHUB_REPO = "https://github.com/tftayyab/Clinic-Management-System.git"

print("\nSTEP 1/2 — GitHub project")
repo = (os.getenv("CAREPILOT_REPO") or GITHUB_REPO).strip()
# Be tolerant if a Markdown-formatted link is pasted into the constant/environment.
md = re.fullmatch(r"\[([^\]]+)\]\((https?://[^)]+)\)", repo)
if md:
    repo = md.group(2)
repo = repo.strip().strip("<>")
if not repo.startswith(("https://github.com/", "git@github.com:")):
    raise ValueError(f"Invalid GitHub repository URL: {repo!r}")
print("Repository:", repo)

print("\nSTEP 2/2 — MongoDB Atlas")
mongo = os.getenv("MONGODB_URI", "").strip()
if not mongo:
    from getpass import getpass
    mongo = getpass("Paste your MongoDB Atlas connection string (input is hidden): ").strip()
if not mongo:
    raise ValueError("A MongoDB connection string is required. Nothing was started.")
if not mongo.startswith(("mongodb://", "mongodb+srv://")):
    raise ValueError("MongoDB URI must begin with mongodb:// or mongodb+srv://")
if "<password>" in mongo or "YOUR_PASSWORD" in mongo:
    raise ValueError("Replace the placeholder password in your MongoDB URI.")
print("Database: MongoDB Atlas (connection string hidden)")

# Prefer the project ZIP/folder already uploaded to Colab. Clone only if no
# usable local project is present.
def is_project(folder):
    folder = pathlib.Path(folder)
    return all((folder / rel).is_file() for rel in
               ("server/package.json", "client/package.json", "speech/requirements.txt"))

candidates = []
if os.getenv("CAREPILOT_ROOT"):
    candidates.append(pathlib.Path(os.environ["CAREPILOT_ROOT"]))
candidates.extend([CONTENT / "carepilot-upgraded", CONTENT / "carepilot-ai-upgraded"])
ROOT = next((p for p in candidates if is_project(p)), None)

if ROOT is None:
    print("No extracted CarePilot project found. Upload your project ZIP now.")
    uploaded = files.upload()
    zip_names = [name for name in uploaded if name.lower().endswith(".zip")]
    if zip_names:
        archive = zipfile.ZipFile(CONTENT / zip_names[0])
        extract_dir = CONTENT / "carepilot-upload"
        if extract_dir.exists():
            shutil.rmtree(extract_dir)
        extract_dir.mkdir(parents=True)
        base = extract_dir.resolve()
        for member in archive.infolist():
            destination = (extract_dir / member.filename).resolve()
            if not destination.is_relative_to(base):
                raise ValueError("Unsafe path found in uploaded ZIP.")
        archive.extractall(extract_dir)
        ROOT = next((p for p in [extract_dir, *extract_dir.rglob("*")] if p.is_dir() and is_project(p)), None)

if ROOT is None:
    print("No valid ZIP found; cloning the configured GitHub repository.")
    target = pathlib.Path(os.getenv("CAREPILOT_ROOT", str(CONTENT / "carepilot-source")))
    if target.exists():
        shutil.rmtree(target)
    clone = subprocess.run(["git", "clone", "--depth", "1", repo, str(target)], text=True, capture_output=True)
    if clone.returncode != 0:
        raise RuntimeError("Git clone failed. Check the repository URL or upload a project ZIP.\\n" + (clone.stderr or clone.stdout)[-4000:])
    ROOT = target

ROOT = pathlib.Path(ROOT).resolve()
SERVER, CLIENT, SPEECH = ROOT / "server", ROOT / "client", ROOT / "speech"
if not is_project(ROOT):
    raise FileNotFoundError(f"CarePilot project files are incomplete in: {ROOT}")
print("Project:", ROOT)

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

# Deterministic Vite config for Colab's HTTPS port proxy.
# HMR WebSockets are disabled because Colab does not reliably tunnel Vite's
# development WebSocket. HTTP preview still works; refresh after code changes.
vite_config = CLIENT / "vite.config.js"
vite_config.write_text("""import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    hmr: false,
    watch: { usePolling: true, interval: 1000 },
    proxy: {
      '/api': { target: 'http://127.0.0.1:5000', changeOrigin: true },
      '/speech': {
        target: 'http://127.0.0.1:8001',
        changeOrigin: true,
        rewrite: path => path.replace(/^\\/speech/, '')
      }
    }
  }
});
""")

# Patch frontend auth handling for Colab reloads and stable JWTs.
main_js = CLIENT / "src" / "main.jsx"
if main_js.exists():
    js = main_js.read_text()
    old_api = "const api=axios.create({baseURL:'/api'});"
    new_api = "const api=axios.create({baseURL:'/api'});api.interceptors.request.use(config=>{const saved=localStorage.getItem('token');config.headers=config.headers||{};if(saved)config.headers.Authorization=`Bearer ${saved}`;else delete config.headers.Authorization;return config;});"
    if old_api in js and "api.interceptors.request.use" not in js:
        js = js.replace(old_api, new_api, 1)
    old_auth = "api.defaults.headers.common.Authorization=token?`Bearer ${token}`:'';async function load(){if(!token)return;try{const r=await api.get('/bootstrap');setData(r.data)}catch(e){logout()}}useEffect(()=>{load()},[token]);async function signIn(e){e.preventDefault();try{const r=await api.post('/auth/login',login);localStorage.token=r.data.token;localStorage.user=JSON.stringify(r.data.user);setToken(r.data.token);setUser(r.data.user)}catch{alert('Login failed. Check the demo credentials.')}}function logout(){localStorage.clear();setToken('');setUser(null)}"
    new_auth = "async function load(){if(!token)return;try{const r=await api.get('/bootstrap');setData(r.data)}catch(e){if(e.response?.status===401){logout()}else{console.error('Bootstrap request failed:',e.response?.status||e.message);}}}useEffect(()=>{load()},[token]);async function signIn(e){e.preventDefault();try{const r=await api.post('/auth/login',login);localStorage.setItem('token',r.data.token);localStorage.setItem('user',JSON.stringify(r.data.user));api.defaults.headers.common.Authorization=`Bearer ${r.data.token}`;setToken(r.data.token);setUser(r.data.user)}catch(e){alert(e.response?.data?.error||'Login failed. Check the demo credentials.')}}function logout(){localStorage.removeItem('token');localStorage.removeItem('user');delete api.defaults.headers.common.Authorization;setToken('');setUser(null)}"
    if old_auth in js:
        js = js.replace(old_auth, new_auth, 1)
    if "key={n}" not in js:
        js = js.replace("{nav.map(([n,I])=><button", "{nav.map(([n,I])=><button key={n}", 1)
    main_js.write_text(js)

# Server dependencies and private environment configuration.
run(["npm","install"],cwd=SERVER)
run(["npm","install"],cwd=CLIENT)
secret_file = CONTENT / "carepilot-jwt-secret"
if not secret_file.exists():
    secret_file.write_text(secrets.token_urlsafe(48))
stable_jwt_secret = os.getenv("JWT_SECRET") or secret_file.read_text().strip()
if len(stable_jwt_secret) < 32:
    raise ValueError("JWT_SECRET must contain at least 32 characters.")
env = os.environ.copy()
env.update({
    "PORT":"5000",
    "JWT_SECRET":stable_jwt_secret,
    "OLLAMA_URL":"http://127.0.0.1:11434",
    "OLLAMA_MODEL":ollama_model,
    "SPEECH_SERVICE_URL":"http://127.0.0.1:8001",
    "WHISPER_MODEL":whisper_model,
    "WHISPER_DEVICE":whisper_device,
    "WHISPER_COMPUTE_TYPE":whisper_compute,
    "PYTHONUNBUFFERED":"1",
})
env["MONGODB_URI"] = mongo
# The API .env is server-only and ignored by git. Mongo URI is omitted in local mode.
env_lines = [f"{k}={v}" for k,v in env.items() if k in {"PORT","JWT_SECRET","OLLAMA_URL","OLLAMA_MODEL","SPEECH_SERVICE_URL","MONGODB_URI"}]
(SERVER / ".env").write_text("\n".join(env_lines)+"\n")
gitignore = ROOT / ".gitignore"
with gitignore.open("a") as f: f.write("\n.env\nserver/.env\n**/__pycache__/\n*.log\n")

# Remove stale processes from earlier notebook executions to prevent port/secret mismatches.
for port in (5000, 8001, 5173):
    subprocess.run(["bash", "-lc", f"fuser -k {port}/tcp 2>/dev/null || true"], check=False)
time.sleep(2)

logs = {}
def launch(name, command, cwd, logfile):
    handle = open(logfile,"w")
    proc = subprocess.Popen(command,cwd=cwd,env=env,stdout=handle,stderr=subprocess.STDOUT)
    logs[name] = (proc,handle,logfile)
    return proc

launch("api",["npm","start"],SERVER,"/content/carepilot-api.log")
launch("speech",[sys.executable,"-m","uvicorn","app.main:app","--host","0.0.0.0","--port","8001"],SPEECH,"/content/carepilot-speech.log")
launch("frontend",["npm","run","dev","--","--host","0.0.0.0","--port","5173","--strictPort"],CLIENT,"/content/carepilot-web.log")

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
    for service, (proc, handle, logfile) in logs.items():
        if proc.poll() is not None:
            try:
                tail = pathlib.Path(logfile).read_text(errors="replace")[-4000:]
            except Exception:
                tail = "(log unavailable)"
            raise RuntimeError(f"{service} process exited with code {proc.returncode}. Log tail:\\n{tail}")
    raise RuntimeError(f"{label} did not start: {last}. See its log file.")

wait_http("http://127.0.0.1:5000/api/health","Express API")
import json as _json, urllib.request as _urlrequest
with _urlrequest.urlopen("http://127.0.0.1:5000/api/health", timeout=5) as _r:
    _health = _json.loads(_r.read().decode())
if _health.get("db") != "atlas":
    raise RuntimeError("MongoDB Atlas was requested, but the API did not connect to Atlas.")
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
print("MongoDB: Atlas connection configured (URI hidden)")
print("Logs: /content/carepilot-api.log · /content/carepilot-speech.log · /content/carepilot-web.log · /content/carepilot-ollama.log")
