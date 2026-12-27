# Drives the app on a connected Android device or emulator and saves screenshots of the main
# screens in every new theme, plus a few seconds of video so animations can be checked.
# The app must be a build that talks to tools/screens/mock_server.py (sample data, no accounts).
#   python3 tools/screens/drive.py <apk> <out folder>
import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

APP = 'com.abhiram35.vinq'
APK, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)


def adb(*args, check=False, timeout=120):
    return subprocess.run(['adb', *args], capture_output=True, timeout=timeout, check=check)


def motion(on):
    """The phone's own "remove animations" setting. The app then rests, which reading the screen needs."""
    adb('shell', 'settings', 'put', 'global', 'transition_animation_scale', '1' if on else '0')
    time.sleep(0.8)


def nodes():
    """Everything on screen as (label, bounds) from the accessibility tree."""
    adb('shell', 'rm', '-f', '/sdcard/ui.xml')
    out = adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml')
    if b'ERROR' in out.stdout + out.stderr:
        print((out.stdout + out.stderr).decode('utf8', 'replace').strip(), flush=True)
    raw = adb('exec-out', 'cat', '/sdcard/ui.xml').stdout.decode('utf8', 'replace')
    found = []
    try:
        for n in ET.fromstring(raw[raw.index('<?xml'):]).iter('node'):
            b = [int(x) for x in re.findall(r'\d+', n.get('bounds', ''))]
            for key in ('text', 'content-desc', 'hint'):
                if n.get(key) and len(b) == 4:
                    found.append((n.get(key), b))
    except (ValueError, ET.ParseError):
        pass
    return found


def find(pattern, timeout=30.0):
    motion(False)
    try:
        end = time.time() + timeout
        while time.time() < end:
            seen = nodes()
            stuck = any("isn't responding" in label for label, _ in seen)
            for label, b in seen:
                if stuck and label == 'Wait':
                    adb('shell', 'input', 'tap', str((b[0] + b[2]) // 2), str((b[1] + b[3]) // 2))
                elif not stuck and re.search(pattern, label, re.I):
                    return b
            time.sleep(1)
        return None
    finally:
        motion(True)


def tap(pattern, timeout=30.0, last=False):
    b = find(pattern, timeout)
    if not b:
        print(f'not found: {pattern}', flush=True)
        return False
    adb('shell', 'input', 'tap', str((b[0] + b[2]) // 2), str((b[1] + b[3]) // 2))
    return True


def shot(name):
    png = adb('exec-out', 'screencap', '-p').stdout
    with open(os.path.join(OUT, f'{name}.png'), 'wb') as f:
        f.write(png)
    print(f'{name}: {len(png)} bytes', flush=True)


def go(route, wait=4.0):
    adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', f'vinq://{route}', APP)
    time.sleep(wait)


def film(name, seconds=8):
    adb('shell', 'screenrecord', '--time-limit', str(seconds), '--bit-rate', '6000000', '/sdcard/film.mp4', timeout=seconds + 60)
    adb('pull', '/sdcard/film.mp4', os.path.join(OUT, f'{name}.mp4'))


def scroll(times=1):
    for _ in range(times):
        adb('shell', 'input', 'swipe', '540', '1700', '540', '700', '350')
        time.sleep(1)


# A slow emulator's own launcher can stop answering for a while: no "isn't responding" boxes over the app.
adb('shell', 'settings', 'put', 'global', 'hide_error_dialogs', '1')
time.sleep(20)
adb('install', '-r', APK, check=True, timeout=300)
adb('shell', 'pm', 'grant', APP, 'android.permission.POST_NOTIFICATIONS')
adb('logcat', '-c')
adb('shell', 'monkey', '-p', APP, '-c', 'android.intent.category.LAUNCHER', '1')
time.sleep(1.2)
shot('00-splash')

try:
    if find(r'you@example\.com', 90):
        time.sleep(3)
        shot('01-signin')
        tap(r'you@example\.com')
        time.sleep(1)
        adb('shell', 'input', 'text', 'player@example.com')
        tap(r'^Your password$')
        time.sleep(1)
        adb('shell', 'input', 'text', 'sample-password')
        shot('02-signin-typed')
        adb('shell', 'input', 'keyevent', '66')  # "Go" on the keyboard signs in
    if not find(r'^Search posts$', 60):
        shot('03-not-home')
        motion(False)
        print([label for label, _ in nodes()], flush=True)
        motion(True)
    time.sleep(3)

    for i, theme in enumerate(['Arena', 'Strike', 'Sakura']):
        if i:
            go('settings/theme')
            for _ in range(4):
                if tap(rf'^{theme} theme\.', 4):
                    break
                scroll()
            time.sleep(2)
        k = f'{i + 1}{theme.lower()}'
        shot(f'{k}-theme') if i else None
        go('')
        shot(f'{k}-home')
        film(f'{k}-home')
        scroll()
        shot(f'{k}-home-scrolled')
        go('play', 3)
        film(f'{k}-play', 6)
        shot(f'{k}-play')
        go('profile')
        shot(f'{k}-me')
        scroll()
        shot(f'{k}-me-scrolled')
        # The space of all games shows the theme's own colours.
        go('')
        if tap(r'^All games$', 5):
            time.sleep(3)
            shot(f'{k}-home-all')
            go('play', 3)
            shot(f'{k}-play-all')
            film(f'{k}-play-all', 6)
            go('')
            tap(r'^VALORANT space$', 5)
            time.sleep(2)
        if i == 0:
            for route in ('community/n1', 'lfg', 'scrims', 'settings', 'settings/theme', 'friends', 'chats', 'user/f1', 'notifications', 'community/new',
                          'teams/tm', 'tournaments/t1', 'clips', 'welcome'):
                go(route)
                shot(f'{k}-{re.sub("[^a-z0-9]+", "-", route)}')
                if route == 'user/f1':
                    scroll()
                    shot(f'{k}-user-f1-scrolled')
            go('')
    # A small phone (360 wide) with large text, in the theme people start with.
    go('settings/theme')
    for _ in range(4):
        if tap(r'^Arena theme\.', 4):
            break
        scroll()
    adb('shell', 'am', 'force-stop', APP)
    adb('shell', 'wm', 'density', '480')
    adb('shell', 'settings', 'put', 'system', 'font_scale', '1.3')
    adb('shell', 'monkey', '-p', APP, '-c', 'android.intent.category.LAUNCHER', '1')
    find(r'^Search posts$', 60)
    for route in ('', 'play', 'profile', 'user/f1', 'scrims', 'teams/tm', 'friends', 'notifications', 'community/new', 'settings/theme'):
        go(route, 3)
        shot(f'4small-{re.sub("[^a-z0-9]+", "-", route) or "home"}')
finally:
    log = adb('logcat', '-d', '-s', 'ReactNativeJS:V', 'ReactNative:W', 'AndroidRuntime:E', 'unknown:ReactNative:E').stdout.decode('utf8', 'replace')
    with open(os.path.join(OUT, 'log.txt'), 'w') as f:
        f.write(log[-200_000:])
    print(log[-3000:], flush=True)
