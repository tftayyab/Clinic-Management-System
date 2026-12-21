# CarePilot AI — Google Colab launcher
# Upload/extract the project ZIP, then run this file. The Atlas URI is prompted
# privately and is never printed or included in the React frontend bundle.

import getpass
import importlib.util
from importlib import metadata as importlib_metadata
import json
import os
import pathlib
import re
import secrets
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
import zipfile

from IPython.display import HTML, display
from google.colab import files, output

CONTENT = pathlib.Path('/content')
print('CARE PILOT AI — production Colab launcher')


def run(command, **kwargs):
    print('+', command if isinstance(command, str) else ' '.join(map(str, command)))
    return subprocess.run(command, check=True, **kwargs)


def safe_extract(zip_path, destination):
    destination = pathlib.Path(destination)
    destination.mkdir(parents=True, exist_ok=True)
    base = destination.resolve()
    with zipfile.ZipFile(zip_path) as archive:
        for member in archive.infolist():
            target = (destination / member.filename).resolve()
            if not target.is_relative_to(base):
                raise ValueError('Unsafe path found in uploaded ZIP.')
        archive.extractall(destination)


def is_project(folder):
    folder = pathlib.Path(folder)
    required = (
        'server/package.json',
        'server/src/index.js',
        'client/package.json',
        'client/src/main.jsx',
        'speech/requirements.txt',
        'speech/app/main.py',
    )
    return all((folder / rel).is_file() for rel in required)


# Use an already-extracted project when possible; otherwise ask for the ZIP.
candidates = []
if os.getenv('CAREPILOT_ROOT'):
    candidates.append(pathlib.Path(os.environ['CAREPILOT_ROOT']))
# When this file is run directly, prefer the project that contains this exact
# launcher over any older extraction left in /content from a previous run.
script_root = pathlib.Path(__file__).resolve().parent
if is_project(script_root):
    candidates.append(script_root)
candidates.extend([CONTENT / 'carepilot-upload', CONTENT / 'carepilot-ai-upgraded', CONTENT / 'carepilot-upgraded'])
ROOT = next((path.resolve() for path in candidates if is_project(path)), None)

if ROOT is None:
    print('\nUpload the updated CarePilot project ZIP.')
    uploaded = files.upload()
    zip_names = [name for name in uploaded if name.lower().endswith('.zip')]
    if not zip_names:
        raise FileNotFoundError('No project ZIP was uploaded.')
    extract_dir = CONTENT / 'carepilot-upload'
    if extract_dir.exists():
        shutil.rmtree(extract_dir)
    safe_extract(CONTENT / zip_names[0], extract_dir)
    ROOT = next((path.resolve() for path in [extract_dir, *extract_dir.rglob('*')] if path.is_dir() and is_project(path)), None)

if ROOT is None or not is_project(ROOT):
    raise FileNotFoundError('The uploaded ZIP does not contain the required CarePilot project folders.')

ROOT = pathlib.Path(ROOT).resolve()
SERVER, CLIENT, SPEECH = ROOT / 'server', ROOT / 'client', ROOT / 'speech'
print('Project:', ROOT)

# Ask for Atlas credentials using hidden terminal input. A runtime environment
# variable can be used by private automation, but is never printed here.
mongo = os.getenv('MONGODB_URI', '').strip()
if not mongo:
    mongo = getpass.getpass('Paste your MongoDB Atlas connection string (input is hidden): ').strip()
if not mongo:
    raise ValueError('A MongoDB Atlas connection string is required. Nothing was started.')
if not mongo.startswith(('mongodb://', 'mongodb+srv://')):
    raise ValueError('MongoDB URI must begin with mongodb:// or mongodb+srv://')
if '<password>' in mongo or 'YOUR_PASSWORD' in mongo:
    raise ValueError('Replace the placeholder password in your MongoDB URI.')
print('Database URI received (hidden).')

# System packages, FFmpeg/FFprobe and a supported Node.js runtime.
run(['bash', '-lc', 'apt-get update -qq && apt-get install -y -qq ffmpeg curl ca-certificates gnupg zstd psmisc'])
node_result = subprocess.run(['node', '--version'], capture_output=True, text=True)
node_match = re.search(r'v?(\d+)', node_result.stdout or '')
if node_result.returncode != 0 or not node_match or int(node_match.group(1)) < 20:
    run(['bash', '-lc', 'curl -fsSL https://deb.nodesource.com/setup_20.x -o /tmp/nodesource_setup.sh && bash /tmp/nodesource_setup.sh && apt-get install -y -qq nodejs'])
print('Node:', subprocess.run(['node', '--version'], capture_output=True, text=True, check=True).stdout.strip())
print('FFmpeg:', subprocess.run(['ffmpeg', '-version'], capture_output=True, text=True, check=True).stdout.splitlines()[0])

# Install speech dependencies without pinning or replacing PyTorch/torchaudio.
# CTranslate2 >=4.6 includes wheels for the current Python 3.13 Colab runtime.
run([sys.executable, '-m', 'pip', 'install', '-r', str(SPEECH / 'requirements.txt')])

# Select GPU inference only when both an NVIDIA GPU and a CUDA-capable
# CTranslate2 build are actually available; otherwise use CPU INT8.
gpu_info = subprocess.run(
    ['bash', '-lc', 'nvidia-smi --query-gpu=name,memory.total --format=csv,noheader 2>/dev/null | head -1'],
    capture_output=True, text=True,
).stdout.strip()
gpu_mb = 0
match = re.search(r',\s*(\d+)\s*MiB', gpu_info)
if match:
    gpu_mb = int(match.group(1))
ct_cuda_count = 0
try:
    import ctranslate2
    ct_cuda_count = int(ctranslate2.get_cuda_device_count())
except Exception as error:
    print('CTranslate2 CUDA check:', str(error)[:500])
if ct_cuda_count > 0 and gpu_mb >= 24576:
    whisper_model, whisper_device, whisper_compute = 'large-v3-turbo', 'cuda', 'float16'
elif ct_cuda_count > 0 and gpu_mb >= 7000:
    whisper_model, whisper_device, whisper_compute = 'small', 'cuda', 'float16'
else:
    whisper_model, whisper_device, whisper_compute = 'base', 'cpu', 'int8'
print('GPU:', gpu_info or 'not detected')
print('CTranslate2 CUDA devices:', ct_cuda_count)
print(f'Whisper: {whisper_model} / {whisper_device} / {whisper_compute}')

# Install optional SpeechBrain dependencies without dependency resolution,
# leaving the preinstalled PyTorch/CUDA stack unchanged.
optional_voice_dependencies = {
    'hyperpyyaml': 'hyperpyyaml',
    'huggingface_hub': 'huggingface_hub',
    'sentencepiece': 'sentencepiece',
    'scipy': 'scipy',
    'soundfile': 'soundfile',
    'joblib': 'joblib',
    'packaging': 'packaging',
    'requests': 'requests',
    'tqdm': 'tqdm',
}
missing_voice_dependencies = [package for module, package in optional_voice_dependencies.items() if importlib.util.find_spec(module) is None]
if missing_voice_dependencies:
    run([sys.executable, '-m', 'pip', 'install', *missing_voice_dependencies])
try:
    speechbrain_version = importlib_metadata.version('speechbrain')
except importlib_metadata.PackageNotFoundError:
    speechbrain_version = None
if speechbrain_version != '1.1.0':
    run([sys.executable, '-m', 'pip', 'install', '--no-deps', '-r', str(SPEECH / 'voice-requirements.txt')])
voice_import = subprocess.run(
    [sys.executable, '-c', 'from speechbrain.inference.speaker import EncoderClassifier; print("SpeechBrain ECAPA import OK")'],
    capture_output=True, text=True,
)
voice_import_ok = voice_import.returncode == 0
if voice_import_ok:
    print('Voice recognition package: SpeechBrain ECAPA-TDNN import available')
else:
    print('WARNING: Voice recognition package could not be imported; transcription will still run with Uncertain speaker labels.')
    print((voice_import.stderr or voice_import.stdout)[-1800:])

# Ollama powers the existing structured note and optional AI checklist workflows.
ollama_bin = shutil.which('ollama')
if not ollama_bin:
    installer = subprocess.run(
        ['bash', '-lc', 'curl -fsSL https://ollama.com/install.sh -o /tmp/ollama-install.sh && sh /tmp/ollama-install.sh'],
        capture_output=True, text=True,
    )
    if installer.returncode != 0:
        print('Ollama installer failed; trying the official Linux tar.zst package.')
        print((installer.stderr or installer.stdout)[-1800:])
        architecture = subprocess.run(['dpkg', '--print-architecture'], capture_output=True, text=True, check=True).stdout.strip()
        if architecture not in ('amd64', 'arm64'):
            raise RuntimeError(f'Unsupported Ollama architecture: {architecture}')
        package_url = f'https://ollama.com/download/ollama-linux-{architecture}.tar.zst'
        fallback = subprocess.run(
            ['bash', '-lc', f'set -o pipefail; curl -fL --retry 3 --retry-all-errors {package_url} | tar --zstd -xf - -C /usr'],
            capture_output=True, text=True,
        )
        if fallback.returncode != 0:
            raise RuntimeError('Ollama installation failed.\n' + (fallback.stderr or fallback.stdout)[-2500:])
    ollama_bin = shutil.which('ollama') or '/usr/bin/ollama'
if not pathlib.Path(ollama_bin).is_file():
    raise RuntimeError('Ollama binary was not installed.')

ollama_log = open(CONTENT / 'carepilot-ollama.log', 'w')
ollama_proc = None
ollama_ready = subprocess.run(['bash', '-lc', 'curl -fsS http://127.0.0.1:11434/api/tags >/dev/null'], capture_output=True).returncode == 0
if not ollama_ready:
    ollama_proc = subprocess.Popen([ollama_bin, 'serve'], stdout=ollama_log, stderr=subprocess.STDOUT, env=os.environ.copy())
for _ in range(60):
    if subprocess.run(['bash', '-lc', 'curl -fsS http://127.0.0.1:11434/api/tags >/dev/null'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
        break
    time.sleep(2)
else:
    raise RuntimeError('Ollama did not become ready. Check /content/carepilot-ollama.log')
ollama_model = os.getenv('OLLAMA_MODEL', 'qwen2.5:3b')
run([ollama_bin, 'pull', ollama_model])

# Persist private runtime secrets across cell reruns, but not Colab runtime resets.
def runtime_secret(filename, environment_name):
    provided = os.getenv(environment_name, '').strip()
    path = CONTENT / filename
    if provided:
        value = provided
    elif path.exists():
        value = path.read_text().strip()
    else:
        value = secrets.token_urlsafe(48)
        path.write_text(value)
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass
    if len(value) < 32:
        raise ValueError(f'{environment_name} must contain at least 32 characters.')
    return value

jwt_secret = runtime_secret('carepilot-jwt-secret', 'JWT_SECRET')
speech_internal_token = runtime_secret('carepilot-speech-token', 'SPEECH_INTERNAL_TOKEN')
voice_store = CONTENT / 'carepilot-private'
voice_store.mkdir(mode=0o700, parents=True, exist_ok=True)
try:
    os.chmod(voice_store, 0o700)
except OSError:
    pass

service_env = os.environ.copy()
service_env.update({
    'PORT': '5000',
    'JWT_SECRET': jwt_secret,
    'MONGODB_URI': mongo,
    'OLLAMA_URL': 'http://127.0.0.1:11434',
    'OLLAMA_MODEL': ollama_model,
    'SPEECH_SERVICE_URL': 'http://127.0.0.1:8001',
    'SPEECH_SERVICE_PORT': '8001',
    'SPEECH_INTERNAL_TOKEN': speech_internal_token,
    'WHISPER_MODEL': whisper_model,
    'WHISPER_DEVICE': whisper_device,
    'WHISPER_COMPUTE_TYPE': whisper_compute,
    'VOICE_STORE_DIR': str(voice_store),
    'VOICE_MODEL_DIR': str(CONTENT / 'carepilot-models' / 'ecapa'),
    'PYTHONUNBUFFERED': '1',
})

# The API needs the URI in its server-only .env for dotenv/manual restarts.
server_env_keys = (
    'PORT', 'JWT_SECRET', 'MONGODB_URI', 'OLLAMA_URL', 'OLLAMA_MODEL',
    'SPEECH_SERVICE_URL', 'SPEECH_SERVICE_PORT', 'SPEECH_INTERNAL_TOKEN',
)
(SERVER / '.env').write_text('\n'.join(f'{key}={service_env[key]}' for key in server_env_keys) + '\n')
try:
    os.chmod(SERVER / '.env', 0o600)
except OSError:
    pass
with (ROOT / '.gitignore').open('a') as ignore:
    ignore.write('\n.env\nserver/.env\n**/__pycache__/\n*.log\n')

# Use a different port from Vite's development server. If an old notebook or
# browser tab is still connected to :5173, the current app will use :4173 and
# cannot accidentally serve the dev client. Kill stale listeners from both.
FRONTEND_PORT = 4173
for port in (5000, 8001, 5173, FRONTEND_PORT):
    subprocess.run(['bash', '-lc', f'fuser -k {port}/tcp 2>/dev/null || true'], check=False)
time.sleep(2)

# Pass the private token explicitly to each backend process. Do not pass the
# MongoDB/JWT/speech secrets to the static frontend preview process.
api_env = os.environ.copy()
api_env.update(service_env)
speech_env = os.environ.copy()
speech_env.update({
    'SPEECH_INTERNAL_TOKEN': speech_internal_token,
    'WHISPER_MODEL': whisper_model,
    'WHISPER_DEVICE': whisper_device,
    'WHISPER_COMPUTE_TYPE': whisper_compute,
    'VOICE_STORE_DIR': str(voice_store),
    'VOICE_MODEL_DIR': str(CONTENT / 'carepilot-models' / 'ecapa'),
    'PYTHONUNBUFFERED': '1',
})
frontend_env = os.environ.copy()
for private_name in ('MONGODB_URI', 'JWT_SECRET', 'SPEECH_INTERNAL_TOKEN'):
    frontend_env.pop(private_name, None)

# Install project dependencies without a dev server. There is deliberately no
# `vite dev` process in this launcher.
run(['npm', 'install', '--no-audit', '--no-fund'], cwd=SERVER)
run(['npm', 'install', '--no-audit', '--no-fund'], cwd=CLIENT)

processes = {}

def launch(name, command, cwd, log_path, env=None):
    handle = open(log_path, 'w')
    process = subprocess.Popen(command, cwd=cwd, env=env or os.environ.copy(), stdout=handle, stderr=subprocess.STDOUT)
    processes[name] = {'process': process, 'handle': handle, 'log': pathlib.Path(log_path)}
    return process


def process_log_tail(name, limit=5000):
    try:
        return processes[name]['log'].read_text(errors='replace')[-limit:]
    except Exception:
        return '(log unavailable)'


def wait_http(url, label, timeout=240, headers=None):
    deadline = time.time() + timeout
    last_error = 'No response yet'
    while time.time() < deadline:
        try:
            request = urllib.request.Request(url, headers=headers or {})
            with urllib.request.urlopen(request, timeout=5) as response:
                body = response.read().decode(errors='replace')
                if response.status == 200:
                    print(f'{label} ready:', body[:350])
                    return body
        except Exception as error:
            last_error = str(error)
        for name, info in processes.items():
            process = info['process']
            if process.poll() is not None:
                raise RuntimeError(f'{name} exited with code {process.returncode}.\n{process_log_tail(name)}')
        time.sleep(3)
    raise RuntimeError(f'{label} did not start: {last_error}')


# Start the API and speech services, then build and serve only the production bundle.
launch('api', ['npm', 'start'], SERVER, CONTENT / 'carepilot-api.log', env=api_env)
launch('speech', [sys.executable, '-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8001'], SPEECH, CONTENT / 'carepilot-speech.log', env=speech_env)

api_health_text = wait_http('http://127.0.0.1:5000/api/health', 'Express API', timeout=180)
api_health = json.loads(api_health_text)
if api_health.get('db') != 'atlas':
    raise RuntimeError('MongoDB Atlas was requested, but the API did not connect to Atlas. Check the Atlas URI, network access list, and database user.')
speech_health = json.loads(wait_http('http://127.0.0.1:8001/api/health', 'FastAPI speech service', timeout=600))
if not speech_health.get('ok'):
    raise RuntimeError('The FastAPI service started, but the faster-whisper model failed to load: ' + str(speech_health.get('error') or 'No model details returned.'))
if not speech_health.get('internal_auth_configured'):
    raise RuntimeError('FastAPI did not receive SPEECH_INTERNAL_TOKEN. The launcher has stopped before opening the frontend. Check /content/carepilot-speech.log.')
if not api_health.get('speech_proxy_configured'):
    raise RuntimeError('Express did not receive SPEECH_INTERNAL_TOKEN. The launcher has stopped before opening the frontend. Check /content/carepilot-api.log.')

# Verify the internal token directly, then verify the actual browser-facing path
# through Express using a short-lived demo doctor JWT. This catches the exact
# token/proxy configuration failure before the user reaches the app.
voice_status = None
try:
    direct_status_request = urllib.request.Request(
        'http://127.0.0.1:8001/api/voice/status',
        headers={'X-CarePilot-Internal-Token': speech_internal_token, 'X-CarePilot-Doctor-Id': 'doctor@carepilot.demo'},
    )
    with urllib.request.urlopen(direct_status_request, timeout=600) as response:
        voice_status = json.loads(response.read().decode())
except Exception as error:
    raise RuntimeError('FastAPI rejected the launcher internal-token health check. The frontend was not started. ' + str(error))

login_request = urllib.request.Request(
    'http://127.0.0.1:5000/api/auth/login',
    data=json.dumps({'email': 'doctor@carepilot.demo', 'password': 'CarePilot123!'}).encode(),
    headers={'Content-Type': 'application/json'},
    method='POST',
)
with urllib.request.urlopen(login_request, timeout=20) as response:
    login_result = json.loads(response.read().decode())
api_speech_request = urllib.request.Request(
    'http://127.0.0.1:5000/api/speech/api/voice/status',
    headers={'X-CarePilot-Token': login_result['token']},
)
with urllib.request.urlopen(api_speech_request, timeout=600) as response:
    proxy_voice_status = json.loads(response.read().decode())
if 'available' not in proxy_voice_status or 'enrolled' not in proxy_voice_status:
    raise RuntimeError('The authenticated Express-to-FastAPI speech proxy returned an unexpected response.')
print('Speech internal token: verified in FastAPI and Express')
print('Authenticated speech proxy: verified end-to-end')
print('Doctor voice recognition available:', bool(voice_status.get('available')))
print('Doctor voice enrolled:', bool(voice_status.get('enrolled')))
print('Voice status:', voice_status.get('explanation', 'No details returned'))

run(['npm', 'run', 'build'], cwd=CLIENT)
launch('frontend', ['npm', 'run', 'preview', '--', '--host', '0.0.0.0', '--port', str(FRONTEND_PORT), '--strictPort'], CLIENT, CONTENT / 'carepilot-web.log', env=frontend_env)
wait_http(f'http://127.0.0.1:{FRONTEND_PORT}/', 'React production preview', timeout=120)

# Refuse to expose the page if a Vite development client is being served.
index_html = urllib.request.urlopen(f'http://127.0.0.1:{FRONTEND_PORT}/', timeout=10).read().decode(errors='replace')
if '/@vite/client' in index_html or 'vite-hot-update' in index_html:
    raise RuntimeError('The frontend appears to be serving a Vite development client, not the production build.')
if 'type="module"' not in index_html or '/assets/' not in index_html:
    raise RuntimeError('The frontend preview did not return the built React assets.')

print('\nOpening the CarePilot production preview…')
frontend_url = output.eval_js(f'google.colab.kernel.proxyPort({FRONTEND_PORT})')
display(HTML(f'''<h2>CarePilot AI is running</h2>
<p><b>Frontend:</b> <a href="{frontend_url}" target="_blank">Open CarePilot AI</a></p>
<p><b>Frontend port:</b> {FRONTEND_PORT} (production preview only; do not open the old :5173 URL)</p>
<p><b>Speech:</b> private token and authenticated transcription/enrollment proxy both passed startup checks.</p>
<p><b>Mode:</b> Production preview. Express and FastAPI remain bound to localhost; no backend or speech-service port is exposed.</p>'''))
print('Login: doctor@carepilot.demo / CarePilot123!')
print('MongoDB Atlas: connected (connection string hidden)')
print('Voice matching:', 'available' if voice_status and voice_status.get('available') else 'unavailable; speaker segments will be Uncertain')
print('Raw consultation audio: temporary processing only; not saved as a project record.')
print('Logs: /content/carepilot-api.log · /content/carepilot-speech.log · /content/carepilot-web.log · /content/carepilot-ollama.log')
print('Important: open the new 4173 production-preview link above. A browser page that requests /@vite/client or connects to :5173 is an older Vite development tab.')
