"""Runs the island on a real GNOME desktop (Wayland, no screen) and uses it like a person.

usage: dbus-run-session -- python3 desktop.py <program> <folder for screenshots>
"""
import json, os, subprocess, sys, tempfile, time
import gi
gi.require_version("GdkPixbuf", "2.0")
from gi.repository import GdkPixbuf, Gio, GLib

program, shots = sys.argv[1], os.path.abspath(sys.argv[2])
os.makedirs(shots, exist_ok=True)
home = tempfile.mkdtemp()
runtime = tempfile.mkdtemp()
env = {**os.environ, "HOME": home, "XDG_RUNTIME_DIR": runtime, "XDG_DATA_HOME": home + "/data", "XDG_CONFIG_HOME": home + "/config",
       "XDG_SESSION_TYPE": "wayland", "LIBGL_ALWAYS_SOFTWARE": "1", "GTK_USE_PORTAL": "0", "NO_AT_BRIDGE": "1"}
for k in ("DISPLAY", "WAYLAND_DISPLAY"):
    env.pop(k, None)
for name in ("Desktop", "Documents", "Downloads"):
    os.makedirs(f"{home}/{name}")
subprocess.run(["dbus-update-activation-environment", *[f"{k}={env[k]}" for k in ("HOME", "XDG_RUNTIME_DIR", "XDG_CONFIG_HOME")]], env=env, check=False)
running, failed = [], []


def start(*cmd, log="apps"):
    p = subprocess.Popen(cmd, env=env, stdout=open(f"{shots}/{log}.log", "a"), stderr=subprocess.STDOUT)
    running.append(p)
    return p


def check(name, ok, detail=""):
    print(f"{'PASS' if ok else 'FAIL'}  {name}  ({detail})", flush=True)
    if not ok:
        failed.append(name)


def until(test, limit=15):
    begin = time.time()
    while time.time() - begin < limit:
        try:
            value = test()
            if value:
                return value
        except Exception:
            pass
        time.sleep(0.05)
    return None


# Containers have no system bus, so give GNOME a private one.
system = f"unix:path={runtime}/system-bus"
start("dbus-daemon", "--session", "--nofork", f"--address={system}", log="bus")
time.sleep(0.5)
env["DBUS_SYSTEM_BUS_ADDRESS"] = system
gnome = start("gnome-shell", "--headless", "--unsafe-mode", "--wayland", "--wayland-display", "island-test",
              "--virtual-monitor", "1600x900", log="gnome")
bus = Gio.bus_get_sync(Gio.BusType.SESSION)


def call(name, path, iface, method, args=None):
    out = bus.call_sync(name, path, iface, method, args, None, 0, 8000, None)
    return out.unpack() if out else None


def js(code):
    ok, out = call("org.gnome.Shell", "/org/gnome/Shell", "org.gnome.Shell", "Eval", GLib.Variant("(s)", (code,)))
    if not ok:
        raise RuntimeError(out)
    return json.loads(out) if out else None


WINDOWS = """global.get_window_actors().map(a => a.meta_window).map(w => { const r = w.get_frame_rect();
 return {title: w.get_title(), x: r.x, y: r.y, w: r.width, h: r.height, layer: w.get_layer(), focus: w.has_focus(),
 max: w.get_maximized ? w.get_maximized() : w.is_maximized(), dock: w.get_window_type() === 2}; })"""


def window(title):
    return next((w for w in js(WINDOWS) if w["title"] and title in w["title"]), None)


def shot(name):
    call("org.gnome.Shell.Screenshot", "/org/gnome/Shell/Screenshot", "org.gnome.Shell.Screenshot", "Screenshot",
         GLib.Variant("(bbs)", (True, False, f"{shots}/{name}.png")))


def light(name, x, y):
    """Brightness of one point in a screenshot, from 0 (black) to 255."""
    image = GdkPixbuf.Pixbuf.new_from_file(f"{shots}/{name}.png")
    at = y * image.get_rowstride() + x * image.get_n_channels()
    return max(image.get_pixels()[at:at + 3])


try:
    assert until(lambda: js("Main.layoutManager._startingUp === false"), 40), "GNOME did not start"
    js("Main.overview.hide(); true")
    env["WAYLAND_DISPLAY"] = "island-test"
    for name in ("DISPLAY", "XAUTHORITY"):
        env[name] = until(lambda: js(f"imports.gi.GLib.getenv('{name}')")) or ""
    remote = call("org.gnome.Mutter.RemoteDesktop", "/org/gnome/Mutter/RemoteDesktop", "org.gnome.Mutter.RemoteDesktop", "CreateSession")[0]

    def mouse(method, args=None):
        call("org.gnome.Mutter.RemoteDesktop", remote, "org.gnome.Mutter.RemoteDesktop.Session", method, args)

    def move(x, y, steps=8):
        for left in range(steps, 0, -1):
            px, py = js("global.get_pointer().slice(0, 2)")
            mouse("NotifyPointerMotionRelative", GLib.Variant("(dd)", ((x - px) / left, (y - py) / left)))
            time.sleep(0.015)

    def button(down):
        mouse("NotifyPointerButton", GLib.Variant("(ib)", (0x110, down)))
        time.sleep(0.05)

    def click(x, y):
        move(x, y)
        time.sleep(0.15)
        button(True)
        button(False)
        time.sleep(0.3)

    def key(code):
        for down in (True, False):
            mouse("NotifyKeyboardKeycode", GLib.Variant("(ub)", (code, down)))
            time.sleep(0.03)

    mouse("Start")
    key(42)  # Shift, so the pretend keyboard is ready
    move(200, 700)
    app = """
import sys, gi
gi.require_version('Gtk', '3.0')
from gi.repository import Gtk, Gdk, GLib
w = Gtk.Window(title=sys.argv[1]); w.set_default_size(500, 300); box = Gtk.TextView(); w.add(box)
if 'max' in sys.argv: w.maximize()
if 'full' in sys.argv: w.fullscreen()
w.connect('destroy', Gtk.main_quit)
def line(fd, _):
    text = sys.stdin.readline()
    if not text: Gtk.main_quit(); return False
    Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD).set_text(text.strip(), -1)
    return True
GLib.io_add_watch(0, GLib.IO_IN | GLib.IO_HUP, line)
w.show_all(); Gtk.main()
"""

    def gtk_app(title, *more):
        p = subprocess.Popen([sys.executable, "-c", app, title, *more], env={**env, "GDK_BACKEND": "wayland"}, stdin=subprocess.PIPE, text=True,
                             stdout=open(f"{shots}/apps.log", "a"), stderr=subprocess.STDOUT)
        running.append(p)
        assert until(lambda: window(title)), title + " did not open"
        front = f"const w = global.get_window_actors().map(a => a.meta_window).find(w => w.get_title() === '{title}');"

        def focused():
            js(front + "w.raise(); w.focus(global.display.get_current_time_roundtrip()); true")
            time.sleep(0.3)
            return window(title)["focus"]
        assert until(focused), title + " did not come to the front"
        time.sleep(0.5)
        assert window(title)["focus"], title + " lost the keyboard"
        return p

    big = gtk_app("MaxTest", "max")
    time.sleep(1)
    before = window("MaxTest")
    check("the test window has the keyboard", before["focus"], before["focus"])
    begin = time.time()
    island = start(program, log="island")
    ok = until(lambda: window("Dynamic Island"), 20)
    check("island opens", ok, f"{ok} after {time.time() - begin:.1f} s")
    time.sleep(3)
    pill = window("Dynamic Island")
    mid = pill["x"] + pill["w"] // 2
    y0 = pill["y"]
    shot("1-resting")
    check("island is in the centre, under the top bar", mid == 800 and y0 == before["y"], f"middle {mid}, top {y0}, bar ends at {before['y']}")
    check("the pill is drawn", light("1-resting", mid - 40, y0 + 20) < 20 < light("1-resting", mid - 90, y0 + 20), "black pill, wallpaper beside it")
    top = window("MaxTest")["y"]
    check("maximized window starts below the island", top == y0 + 40, f"window top {top}, was {before['y']}")

    big.stdin.write("Hello from a Wayland app\n"); big.stdin.flush()
    # The app may only copy while it has the keyboard.
    time.sleep(0.6)
    shot("2-copied")
    check("a copy in another app is noticed", light("2-copied", mid - 79, y0 + 20) < 20, "the pill grew")
    time.sleep(2)

    normal = gtk_app("FloatTest")
    time.sleep(1)
    float_before = window("FloatTest")
    move(mid, y0 + 20)
    time.sleep(1.5)
    shot("3-open")
    check("the panel is drawn", light("3-open", mid - 215, y0 + 200) < 60, light("3-open", mid - 215, y0 + 200))
    top = window("MaxTest")["y"]
    check("maximized window moves aside when it opens", top >= y0 + 240, f"window top {top}")
    print("INFO  normal window:", float_before, "->", window("FloatTest"))
    focus = next((w["title"] for w in js(WINDOWS) if w["focus"]), None)
    check("opening it does not take the keyboard", focus == "FloatTest", focus)

    move(200, 700)
    time.sleep(1.5)
    top = window("MaxTest")["y"]
    check("moving away closes it", top == y0 + 40, f"window top {top}")
    move(mid, y0 + 20)
    time.sleep(1)
    click(mid - 163, y0 + 27)  # Clipboard tab
    time.sleep(0.5)
    shot("4-clipboard")
    click(mid - 150, y0 + 61)  # search box
    time.sleep(0.5)
    focus = window("Dynamic Island")["focus"]
    for code in (35, 18, 38, 38, 24):  # h e l l o
        key(code)
    time.sleep(0.5)
    shot("5-typing")
    check("search box takes the keyboard", focus, focus)
    key(1)  # Escape
    time.sleep(1)
    focus = next((w["title"] for w in js(WINDOWS) if w["focus"]), None)
    check("Escape gives the keyboard back", focus == "FloatTest", focus)
    move(200, 700)
    time.sleep(1.5)
    shot("6-closed")
    check("windows return when it closes", window("MaxTest")["y"] == y0 + 40 and window("FloatTest")["y"] == float_before["y"],
          f"maximized {window('MaxTest')['y']}, normal {window('FloatTest')['y']}")

    good = 0
    for i in range(6):
        w = window("Dynamic Island")
        start_x = w["x"] + w["w"] // 2
        by = 120 if i % 2 == 0 else -120
        move(start_x, y0 + 20)
        time.sleep(0.05 if i % 4 < 2 else 0.9)
        button(True)
        move(start_x + by, y0 + 20, 12)
        time.sleep(0.15)
        button(False)
        time.sleep(0.3)
        w2 = window("Dynamic Island")
        good += abs(w2["x"] - w["x"] - by) <= 3
        print("INFO  drag", by, "island moved", w2["x"] - w["x"])
        move(200, 700)
        time.sleep(0.8)
    time.sleep(1)
    check("closes after dragging", window("MaxTest")["y"] == y0 + 40, window("MaxTest")["y"])
    check("dragging follows the mouse", good == 6, f"{good} of 6")

    full = gtk_app("FullTest", "full")
    time.sleep(1.5)
    shot("7-fullscreen")
    order = js("""global.display.sort_windows_by_stacking(global.get_window_actors().map(a => a.meta_window)).map(w => w.get_title())""")
    check("stays under full-screen apps", order.index("FullTest") > order.index("Dynamic Island"), order)
    full.terminate()
    time.sleep(1)
    second = start(program, log="island")
    code = second.wait(5)
    time.sleep(1.2)
    shot("8-opened-again")
    check("starting it again opens the running one", code == 0 and window("MaxTest")["y"] >= y0 + 240, f"exit {code}, window top {window('MaxTest')['y']}")
    check("still running", island.poll() is None)
    if island.poll() is None:
        island.terminate()
        island.wait(5)
    time.sleep(1)
    check("closing gives the space back", window("MaxTest")["y"] == before["y"], window("MaxTest")["y"])
except Exception as err:
    failed.append(repr(err))
    print("FAIL  test stopped:", repr(err), flush=True)
    try:
        shot("stopped")
    except Exception:
        pass
finally:
    for p in reversed(running):
        p.terminate()
print("failed:", failed)
sys.exit(bool(failed))
