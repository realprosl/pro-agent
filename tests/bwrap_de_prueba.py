#!/usr/bin/env python3
"""Un bwrap mínimo, sobre unshare y mount, para probar la jaula donde no está instalado bubblewrap. Solo entiende
las opciones que usa guard/jail.ts. No es para usarlo de verdad: no quita capacidades ni filtra llamadas."""
import fcntl, os, socket, struct, subprocess, sys, tempfile

pairs, unset, chdir, unshare, args = [], [], "/", ["-U", "-r", "-m", "--fork", "--kill-child"], sys.argv[1:]
inner = args and args[0] == "--dentro"
if inner: args = args[1:]
i = 0
while i < len(args):
    a = args[i]
    if a == "--": i += 1; break
    if a in ("--ro-bind", "--bind"): pairs.append((a, args[i + 1], args[i + 2])); i += 3
    elif a in ("--tmpfs", "--dir", "--dev", "--proc"): pairs.append((a, "", args[i + 1])); i += 2
    elif a == "--unsetenv": unset.append(args[i + 1]); i += 2
    elif a == "--chdir": chdir = args[i + 1]; i += 2
    elif a == "--unshare-net": unshare.append("-n"); i += 1
    elif a == "--unshare-pid": unshare.append("-p"); i += 1
    elif a in ("--die-with-parent", "--new-session", "--unshare-ipc", "--unshare-uts"): i += 1
    else: sys.exit("bwrap: Unknown option " + a)
command = args[i:]
if not inner:
    os.execvp("unshare", ["unshare", *unshare, sys.executable, "-I", os.path.realpath(__file__), "--dentro", *args])

def run(*what):
    done = subprocess.run(what, capture_output=True, text=True)
    if done.returncode: sys.exit("bwrap: " + " ".join(what) + ": " + done.stderr.strip())
new = tempfile.mkdtemp(dir="/tmp")
for kind, source, target in pairs:
    at = os.path.realpath(new + target) if target != "/" else new
    if not at.startswith(new): at = new + target
    if kind in ("--ro-bind", "--bind"):
        if not os.path.exists(at):
            if os.path.isdir(source): os.makedirs(at)
            else: os.makedirs(os.path.dirname(at), exist_ok=True); open(at, "w").close()
        run("mount", "--rbind", source, at)
        # Lo heredado de fuera no deja quitar sus marcas: se conservan.
        flags = [f for f in subprocess.run(["findmnt", "-no", "OPTIONS", "--target", at], capture_output=True, text=True).stdout.strip().split("\n")[-1].split(",") if f in ("nosuid", "nodev", "noexec", "noatime", "nodiratime", "relatime")]
        if kind == "--ro-bind": run("mount", "-o", ",".join(["remount", "bind", "ro", *flags]), at)
    elif kind == "--tmpfs": os.makedirs(at, exist_ok=True); run("mount", "-t", "tmpfs", "tmpfs", at)
    elif kind == "--dir": os.makedirs(at, exist_ok=True)
    elif kind == "--dev": run("mount", "--rbind", "/dev", at)
    elif kind == "--proc" and "-p" in unshare: run("mount", "-t", "proc", "proc", at)
if "-n" in unshare:   # como bwrap: con su propio localhost
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s: fcntl.ioctl(s, 0x8914, struct.pack("16sh14x", b"lo", 1 | 64))
os.chroot(new); os.chdir(chdir)
for name in unset: os.environ.pop(name, None)
os.setsid()
os.execvp(command[0], command)
