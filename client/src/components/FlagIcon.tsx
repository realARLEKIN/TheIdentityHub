// Drapeaux en SVG inline plutôt qu'en emoji : Windows (Segoe UI Emoji) ne fournit pas
// les glyphes de drapeaux de pays — un emoji 🇫🇷 y retombe sur les lettres « FR ». L'app
// étant déployée en portable sous Windows (Chromium Windows, même limite), seul le SVG
// garantit un vrai drapeau, sans dépendance ni asset externe.

export type FlagCode = "fr" | "en";

function FranceFlag({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 3 2" className={className} aria-hidden="true">
      <rect width="1" height="2" x="0" fill="#0055A4" />
      <rect width="1" height="2" x="1" fill="#FFFFFF" />
      <rect width="1" height="2" x="2" fill="#EF4135" />
    </svg>
  );
}

// Union Jack (drapeau du Royaume-Uni), tracé compact standard en viewBox 60×30.
function UnionJackFlag({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 60 30" className={className} aria-hidden="true">
      <clipPath id="uj-frame">
        <path d="M0,0 v30 h60 v-30 z" />
      </clipPath>
      <clipPath id="uj-diagonals">
        <path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" />
      </clipPath>
      <g clipPath="url(#uj-frame)">
        <path d="M0,0 v30 h60 v-30 z" fill="#012169" />
        <path d="M0,0 L60,30 M60,0 L0,30" stroke="#FFFFFF" strokeWidth="6" />
        <path d="M0,0 L60,30 M60,0 L0,30" clipPath="url(#uj-diagonals)" stroke="#C8102E" strokeWidth="4" />
        <path d="M30,0 v30 M0,15 h60" stroke="#FFFFFF" strokeWidth="10" />
        <path d="M30,0 v30 M0,15 h60" stroke="#C8102E" strokeWidth="6" />
      </g>
    </svg>
  );
}

export function FlagIcon({ code, className }: { code: FlagCode; className?: string }) {
  // ~18×12 par défaut (ratio drapeau), coins arrondis pour s'accorder au reste de l'UI.
  const cls = `h-3 w-[18px] shrink-0 overflow-hidden rounded-[2px] ring-1 ring-black/10 ${className ?? ""}`;
  return code === "fr" ? <FranceFlag className={cls} /> : <UnionJackFlag className={cls} />;
}
