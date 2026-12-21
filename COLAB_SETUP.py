# CAREPILOT AI — Google Colab one-cell launcher
# Run this cell. It asks for your GitHub repository and MongoDB Atlas URI.
import os, subprocess, textwrap, time, getpass, pathlib, shutil, sys
from IPython.display import display, HTML
from google.colab import output

print("CARE PILOT AI — setup")
repo = input("GitHub repository URL (optional; press Enter to use the uploaded/extracted project): ").strip()
mongo = getpass.getpass("MongoDB Atlas URI (mongodb+srv://...): ").strip()
if not mongo.startswith("mongodb"):
    raise ValueError("A valid MongoDB Atlas URI is required. Create a free Atlas cluster and paste its connection string.")
if repo:
    if os.path.exists("/content/carepilot-source"): shutil.rmtree("/content/carepilot-source")
    subprocess.run(["git","clone",repo,"/content/carepilot-source"],check=True)
    ROOT="/content/carepilot-source"
else:
    # Upload/extract the project ZIP first, or set ROOT to its extracted folder.
    ROOT="/content/clinic-ai-prototype"
    if not os.path.isdir(ROOT):
        from google.colab import files
        print("Upload clinic-ai-prototype.zip")
        up=files.upload()
        import zipfile
        zname=next(iter(up))
        with zipfile.ZipFile(zname) as z: z.extractall("/content")
        if not os.path.isdir(ROOT):
            candidates=[p for p in pathlib.Path("/content").glob("*/README.md") if "CarePilot" in p.read_text(errors="ignore")]
            if candidates: ROOT=str(candidates[0].parent)
if not os.path.isdir(ROOT):
    raise RuntimeError("Project folder not found. Upload the project ZIP or provide its GitHub repository URL.")

# Install Node.js 20 and project dependencies
subprocess.run("curl -fsSL https://deb.nodesource.com/setup_20.x | bash -",shell=True,check=True)
subprocess.run(["apt-get","install","-y","nodejs"],check=True,stdout=subprocess.DEVNULL)
subprocess.run("apt-get update -qq && apt-get install -y -qq lsof",shell=True,check=True)
# Ollama installation and model
subprocess.run("curl -fsSL https://ollama.com/install.sh | sh",shell=True,check=True)
ollama_log=open("/content/ollama.log","w")
subprocess.Popen(["ollama","serve"],stdout=ollama_log,stderr=subprocess.STDOUT)
time.sleep(8)
MODEL="qwen2.5:7b"
subprocess.run(["ollama","pull",MODEL],check=True)
# Configure backend environment (Mongo URI is not written into the repository)
env=os.environ.copy()
env["MONGODB_URI"]=mongo
env["OLLAMA_MODEL"]=MODEL
env["OLLAMA_URL"]="http://127.0.0.1:11434"
env["JWT_SECRET"]="colab-prototype-change-before-production"
server=os.path.join(ROOT,"server")
client=os.path.join(ROOT,"client")
subprocess.run(["npm","install"],cwd=server,check=True)
subprocess.run(["npm","install"],cwd=client,check=True)
open(os.path.join(server,".env"),"w").write(
    f"PORT=5000\nMONGODB_URI={mongo}\nJWT_SECRET={env['JWT_SECRET']}\nOLLAMA_URL={env['OLLAMA_URL']}\nOLLAMA_MODEL={MODEL}\n")
api_log=open("/content/carepilot-api.log","w")
web_log=open("/content/carepilot-web.log","w")
subprocess.Popen(["npm","start"],cwd=server,env=env,stdout=api_log,stderr=subprocess.STDOUT)
time.sleep(5)
subprocess.Popen(["npm","run","dev","--","--host","0.0.0.0"],cwd=client,env=env,stdout=web_log,stderr=subprocess.STDOUT)
time.sleep(5)
print("API health:",subprocess.run(["bash","-lc","curl -s http://127.0.0.1:5000/api/health"],capture_output=True,text=True).stdout)
print("Creating public Colab preview link...")
display(HTML("<h3>Launching CarePilot frontend…</h3>"))
url=output.eval_js("google.colab.kernel.proxyPort(5173)")
display(HTML(f'<a href="{url}" target="_blank" style="font-size:18px">Open CarePilot AI prototype</a>'))
print("Demo doctor login: doctor@carepilot.demo / CarePilot123!")
print("Logs: /content/carepilot-api.log, /content/carepilot-web.log, /content/ollama.log")
