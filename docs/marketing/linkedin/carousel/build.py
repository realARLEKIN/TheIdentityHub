# Génère les diapositives du carrousel (1080 x 1350) depuis une seule spécification.
# crop = zone utile de la capture en pixels CSS (x, y, largeur, hauteur) ; elle est mise à l'échelle
# pour remplir au plus `max_w` de large et `max_h` de haut, centrée, posée au-dessus du pied de page.
import pathlib
HERE = pathlib.Path(__file__).parent
LOGO = '<img src="../../../../client/src/assets/app-logo.png" alt="">'
BOTTOM = 1240  # bas de la capture : 110 px au-dessus du bord, au-dessus du pied de page
SLIDES = [
  dict(file="1-cover", big=True, kicker=None, title='Your identity platforms,<br><span class="grad">in one place.</span>', lead=None,
       chips=[("◎", "Identity model visualizer"), ("⇄", "Environment comparator"), ("◇", "No-code flows"), ("✦", "AI assistant"), ("≈", "Data quality")],
       shot="08a-identity-model-map.png", size=(1440, 900), crop=(0, 0, 1440, 900), max_w=936, max_h=620, footer="Swipe to see them in action"),
  dict(file="2-identity-model", kicker=("◎", "Identity model visualizer"), title='See how every attribute<br>is <span class="grad">built and provisioned.</span>',
       lead="From the HR source to the target accounts: every transform, rule and policy on one map, explained in plain words.",
       shot="08b-identity-model-lineage.png", size=(1440, 900), crop=(282, 130, 1134, 710), max_w=936, max_h=680),
  dict(file="3-comparator", kicker=("⇄", "Environment comparator"), title='Sandbox vs Prod,<br><span class="grad">in seconds.</span>',
       lead="11 object types compared side by side. Align a field or a whole object in one click, with the exact request shown first.",
       shot="02-comparator-side-by-side.png", size=(1440, 900), crop=(262, 62, 846, 470), max_w=936, max_h=680),
  dict(file="4-flows", kicker=("◇", "No-code flows"), title='Chain tasks in bulk.<br><span class="grad">Skip the Python script.</span>',
       lead="Conditions, loops and waits on a visual flow, run for every row of a CSV. Saved once, reused by the whole team.",
       shot="04-flow-designer.png", size=(1440, 1800), crop=(298, 368, 1100, 820), max_w=936, max_h=680),
  dict(file="5-ai-assistant", kicker=("✦", "AI assistant"), title='Ask in plain English.<br><span class="grad">Review. Apply.</span>',
       lead="It builds the flow, the API call or the dashboard for you. Nothing changes until you click Apply.",
       shot="09-ai-assistant.png", size=(1440, 900), crop=(866, 0, 574, 520), max_w=936, max_h=660, footer_cta="Curious? DM me for a demo"),
]

def shot_html(s):
    x, y, w, h = s["crop"]; W, H = s["size"]
    k = min(s["max_w"] / w, s["max_h"] / h)
    bw, bh = round(w * k), round(h * k)
    left = (1080 - bw) // 2
    return (f'<div class="shot" style="left:{left}px; width:{bw}px; top:{BOTTOM - bh}px; height:{bh}px">'
            f'<img src="../shots/{s["shot"]}" style="position:absolute; width:{round(W * k)}px; height:{round(H * k)}px; '
            f'left:{-round(x * k)}px; top:{-round(y * k)}px; object-fit:fill"></div>')

for i, s in enumerate(SLIDES, 1):
    brand = f'<div class="brand{" big" if s.get("big") else ""}">{LOGO}<span>Identity Hub</span></div>'
    parts = []
    if s.get("kicker"): parts.append(f'<div class="kicker"><b>{s["kicker"][0]}</b>{s["kicker"][1]}</div>')
    parts.append(f'<h1>{s["title"]}</h1>')
    if s.get("lead"): parts.append(f'<p class="lead">{s["lead"]}</p>')
    if s.get("chips"): parts.append('<div class="chips">' + "".join(f'<div class="kicker"><b>{g}</b>{t}</div>' for g, t in s["chips"]) + '</div>')
    text = f'<div class="text"{" style=\"top:230px\"" if s.get("big") else ""}>{"".join(parts)}</div>'
    left = f'<span class="cta">{s["footer_cta"]}</span>' if s.get("footer_cta") else f'<span>{s.get("footer", "")}</span>'
    footer = f'<div class="footer">{left}<span>{i} / {len(SLIDES)}</span></div>'
    (HERE / f'{s["file"]}.html').write_text(
        f'<!DOCTYPE html>\n<!-- Généré par build.py : modifier la spécification là-bas, pas ce fichier. -->\n'
        f'<html><head><meta charset="utf-8"><link rel="stylesheet" href="slides.css"></head><body>\n'
        f'{brand}\n{text}\n{shot_html(s)}\n{footer}\n</body></html>\n')
print("ok")
