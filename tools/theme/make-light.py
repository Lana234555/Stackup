#!/usr/bin/env python3
"""Світла тема адмінки Stackup.

Читає темні стилі адмінки і будує light.css: для кожного правила з «темним» кольором
пише те саме правило під html.light з освітленим кольором. Ручні правки — у light-extra.css
(дописуються в кінець). Після зміни будь-якого CSS адмінки запусти:

    python3 tools/theme/make-light.py
"""
import colorsys, os, re

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
FILES = ['admin.css', 'hub.css', 'chat.css', 'academy.css', 'push.css', 'sounds.css', 'home.css', 'nav.css', 'projects.css']
OUT = os.path.join(ROOT, 'light.css')
EXTRA = os.path.join(os.path.dirname(__file__), 'light-extra.css')

TEXT_PROPS = {'color', '-webkit-text-fill-color', 'caret-color', 'fill', 'stroke', 'text-decoration-color'}
PAINT_PROPS = {'background', 'background-color', 'background-image', 'border', 'border-color', 'border-top', 'border-bottom',
               'border-left', 'border-right', 'border-top-color', 'border-bottom-color', 'border-left-color', 'border-right-color',
               'box-shadow', 'outline', 'outline-color', 'text-shadow', 'scrollbar-color', 'filter'}
# пастельні змінні як колір тексту на світлому фоні — темніші відтінки
TEXT_VARS = {'--mint': '#2a8a52', '--blue': '#2f6c96', '--peach': '#c0602c', '--acid': '#cf6a33', '--olive': '#cf6a33', '--lav': '#6a58a6', '--rose': '#b8483d'}

HEX = re.compile(r'#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b')


def parse(h):
    if len(h) in (3, 4):
        h = ''.join(c * 2 for c in h)
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    a = int(h[6:8], 16) / 255 if len(h) == 8 else None
    return r, g, b, a


def fmt(r, g, b, a):
    s = '#' + ''.join('%02x' % round(max(0, min(1, v)) * 255) for v in (r, g, b))
    return s + ('%02x' % round(max(0, min(1, a)) * 255) if a is not None else '')


def text_color(h):
    r, g, b, a = parse(h)
    hh, l, s = colorsys.rgb_to_hls(r, g, b)
    if s > 0.35 and l > 0.55:            # пастельний акцент → насичений темніший
        r, g, b = colorsys.hls_to_rgb(hh, 0.40, min(1, s * 0.75 + 0.15))
    elif l > 0.55:                         # світлий текст → темний
        r, g, b = colorsys.hls_to_rgb(hh, max(0.08, 1.02 - l), s * 0.4)
    elif l > 0.3:                          # сірий другорядний → трохи темніший
        r, g, b = colorsys.hls_to_rgb(hh, l - 0.13, s * 0.6)
    else:
        return '#' + h
    return fmt(r, g, b, a)


def paint_color(h, prop):
    r, g, b, a = parse(h)
    hh, l, s = colorsys.rgb_to_hls(r, g, b)
    if 'shadow' in prop and l < 0.3:      # тіні: темні й легкі
        return fmt(0.2, 0.18, 0.14, min(0.14, (a if a is not None else 1) * 0.35))
    if l > 0.97 and a is not None:         # білий напівпрозорий шар → темний напівпрозорий
        return fmt(0.09, 0.09, 0.08, a * 0.9)
    if l < 0.02 and a is not None:   # чорний напівпрозорий шар → легший
        return fmt(0.2, 0.18, 0.14, a * (0.35 if 'shadow' in prop else 0.45))
    if l < 0.3 and s < 0.35:               # темний фон → світлий
        nl = 1 - l * 0.42
        return fmt(*colorsys.hls_to_rgb(hh, nl, s * 0.5), a)
    return '#' + h


def convert(prop, val):
    p = prop.strip().lower()
    if p in TEXT_PROPS:
        nv = HEX.sub(lambda m: text_color(m.group(1)), val)
        nv = re.sub(r'var\((--[\w-]+)\)', lambda m: TEXT_VARS.get(m.group(1), m.group(0)), nv)
        return nv
    if p in PAINT_PROPS:
        return HEX.sub(lambda m: paint_color(m.group(1), p), val)
    return val


def prefix(sel):
    out = []
    for s in sel.split(','):
        s = s.strip()
        if not s:
            continue
        if s.startswith('html'):
            out.append('html.light' + s[4:])
        elif s.startswith(':root'):
            out.append('html.light' + s[5:])
        else:
            out.append('html.light ' + s)
    return ','.join(out)


def strip_comments(t):
    return re.sub(r'/\*.*?\*/', '', t, flags=re.S)


def walk(text, i=0, depth=0):
    """Повертає список (вкладені @media, правила) і позицію кінця блоку."""
    items = []
    n = len(text)
    while i < n:
        j = text.find('{', i)
        k = text.find('}', i)
        if k != -1 and (j == -1 or k < j):
            return items, k + 1
        if j == -1:
            break
        head = text[i:j].strip()
        if head.startswith('@media') or head.startswith('@supports'):
            sub, i = walk(text, j + 1, depth + 1)
            items.append(('at', head, sub))
        elif head.startswith('@'):
            # @keyframes, @font-face тощо — пропускаємо цілий блок
            d, i = 1, j + 1
            while i < n and d:
                if text[i] == '{':
                    d += 1
                elif text[i] == '}':
                    d -= 1
                i += 1
        else:
            e = text.find('}', j)
            items.append(('rule', head, text[j + 1:e]))
            i = e + 1
    return items, i


def decls(body):
    out = []
    for d in re.split(r';(?![^(]*\))', body):
        if ':' not in d:
            continue
        p, v = d.split(':', 1)
        out.append((p.strip(), v.strip()))
    return out


def emit(items):
    lines = []
    for it in items:
        if it[0] == 'at':
            inner = emit(it[2])
            if inner:
                lines.append(it[1] + '{' + ''.join(inner) + '}')
            continue
        _, sel, body = it
        ch = []
        for p, v in decls(body):
            if p.startswith('--'):
                continue
            nv = convert(p, v)
            if nv != v:
                ch.append(f'{p}:{nv}')
        # «інверсна» кнопка: фон var(--ink) з темним текстом → у світлій темі текст світлий
        dd = dict(decls(body))
        if 'var(--ink)' in dd.get('background', dd.get('background-color', '')) and 'var(--dark)' in dd.get('color', ''):
            ch.append('color:#f7f6f1')
        if ch:
            lines.append(prefix(sel) + '{' + ';'.join(ch) + '}')
    return lines


def main():
    out = ['/* STACKUP — світла тема адмінки. ЗГЕНЕРОВАНО tools/theme/make-light.py з темних стилів; ручні правки — tools/theme/light-extra.css */\n']
    for f in FILES:
        t = strip_comments(open(os.path.join(ROOT, f), encoding='utf-8').read())
        items, _ = walk(t)
        lines = emit(items)
        if lines:
            out.append(f'/* {f} */\n' + '\n'.join(lines) + '\n')
    if os.path.exists(EXTRA):
        out.append('/* ручні правки */\n' + open(EXTRA, encoding='utf-8').read())
    open(OUT, 'w', encoding='utf-8').write(''.join(out))
    print('light.css', sum(len(x) for x in out), 'bytes')


if __name__ == '__main__':
    main()
